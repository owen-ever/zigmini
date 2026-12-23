import { Database } from "bun:sqlite";
import { copyFileSync, renameSync, rmSync } from "node:fs";
import { testCrashPoint } from "../test-crash.ts";

/**
 * Bug 704: the gateway goes back to the old version after it already ran on the new one, for as long as main's check took. The old
 * version must find tables it knows, and no conversation of that time may be lost. The gateway is stopped, so its DB is free.
 *
 * - The new version only added to the tables: the DB stays as it is.
 * - It changed them: the backup gives the old tables, and every row of the live DB goes into them, with the columns both have.
 *
 * Returns what it did; it throws when the records cannot be kept, and then the live DB is unchanged. A crash or a power loss at any
 * moment leaves one whole DB with every record: the live one until the last step, and the one with the old tables after it. The new
 * version, which is still installed then, opens both.
 */
export function keepRecords(backup: string, live: string): "unchanged" | "carried" {
	// Everything happens in a copy of the backup: it opens there also in WAL mode, and the live DB stays whole until the last step.
	const restored = `${live}.restored`;
	const discard = () => remove(restored, "", "-wal", "-shm", "-journal");
	// The journal of a copy that a crash left behind would be rolled back into the new one.
	discard();
	copyFileSync(backup, restored);
	try {
		const db = new Database(restored);
		try {
			db.exec("PRAGMA busy_timeout = 5000");
			db.exec("PRAGMA foreign_keys = OFF");
			// The copy must be on the disk, not only in the drive's cache, before it takes the place of the live DB.
			db.exec("PRAGMA fullfsync = ON");
			db.exec("PRAGMA checkpoint_fullfsync = ON");
			db.run("ATTACH DATABASE ? AS live", [live]);
			if (onlyAdded(db)) return "unchanged";
			carry(db);
			// The live DB gets whole in its main file, so that it is still good without its side files.
			const { busy } = db.query<{ busy: number }, []>("PRAGMA live.wal_checkpoint(TRUNCATE)").all()[0]!;
			if (busy !== 0) throw new Error("records_live_db_busy");
			db.exec("DETACH DATABASE live");
			const { journal_mode } = db.query<{ journal_mode: string }, []>("PRAGMA main.journal_mode = DELETE").all()[0]!;
			if (journal_mode !== "delete") throw new Error("records_copy_not_whole");
		} finally {
			db.close();
		}
		testCrashPoint("records.carried");
		replaceDatabase(restored, live);
		testCrashPoint("records.replaced");
		return "carried";
	} finally {
		discard();
	}
}

/**
 * Puts the DB file `whole` in the place of `live` in one step. SQLite would replay the side files of the old DB into the new one, so
 * they go first; a crash between the two leaves the old DB.
 */
export function replaceDatabase(whole: string, live: string): void {
	remove(live, "-wal", "-shm");
	testCrashPoint("records.side-files-removed");
	renameSync(whole, live);
}

function remove(path: string, ...suffixes: string[]): void {
	for (const suffix of suffixes) rmSync(`${path}${suffix}`, { force: true });
}

/** Puts every row of `live` into the old tables of `main`. */
function carry(db: Database): void {
	const current = new Set(tables(db, "live"));
	db.transaction(() => {
		// The backup's triggers would act on rows that the live DB already holds the result of.
		const triggers = db.query<{ name: string; sql: string }, []>("SELECT name, sql FROM main.sqlite_master WHERE type = 'trigger'").all();
		for (const { name } of triggers) db.exec(`DROP TRIGGER ${quoted(name)}`);
		for (const table of tables(db, "main").filter((name) => current.has(name))) {
			const has = new Set(columns(db, "live", table).map((column) => column.name));
			const shared = columns(db, "main", table).filter((column) => column.hidden === 0 && has.has(column.name)).map((column) => quoted(column.name)).join(", ");
			if (shared === "") continue;
			db.exec(`DELETE FROM main.${quoted(table)}`);
			db.exec(`INSERT INTO main.${quoted(table)} (${shared}) SELECT ${shared} FROM live.${quoted(table)}`);
		}
		for (const { sql } of triggers) db.exec(sql);
		testCrashPoint("records.carrying");
	})();
}

/** `hidden` is not 0 for a generated column, which takes no value. */
interface Column { readonly name: string; readonly type: string; readonly notnull: number; readonly dflt_value: string | null; readonly pk: number; readonly hidden: number }

const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`;

function tables(db: Database, schema: "main" | "live"): string[] {
	return db.query<{ name: string }, []>(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all().map((row) => row.name);
}

function columns(db: Database, schema: "main" | "live", table: string): Column[] {
	return db.query<Column, []>(`PRAGMA ${schema}.table_xinfo(${quoted(table)})`).all();
}

/** The old version can go on with `live`: its tables, columns, indexes and triggers are all there, and nothing new refuses its rows. */
function onlyAdded(db: Database): boolean {
	const now = new Set(tables(db, "live"));
	for (const table of tables(db, "main")) {
		if (!now.has(table)) return false;
		const old = new Map(columns(db, "main", table).map((column) => [column.name, column]));
		for (const column of columns(db, "live", table)) {
			const before = old.get(column.name);
			old.delete(column.name);
			if (before === undefined ? column.notnull === 1 && column.dflt_value === null && column.hidden === 0
				: before.type !== column.type || before.notnull !== column.notnull || before.dflt_value !== column.dflt_value || before.pk !== column.pk || before.hidden !== column.hidden) return false;
		}
		if (old.size > 0) return false;
	}
	const rules = (schema: "main" | "live") => new Map(db.query<{ name: string; sql: string }, []>(
		`SELECT name, sql FROM ${schema}.sqlite_master WHERE type IN ('index', 'trigger', 'view') AND sql IS NOT NULL`).all().map((row) => [row.name, row.sql]));
	const before = rules("main");
	for (const [name, sql] of rules("live")) {
		if (before.get(name) === sql) before.delete(name);
		else if (before.has(name) || !/^CREATE INDEX/i.test(sql)) return false;
	}
	return before.size === 0;
}

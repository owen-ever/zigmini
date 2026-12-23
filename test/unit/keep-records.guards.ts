import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as RecordsModule from "../../src/update/keep-records.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 704 guard tests: when main did not work on the new engine, the old version gets tables it knows and every conversation since.

export interface Modules { readonly records: typeof RecordsModule }

const OLD = `CREATE TABLE events (seq INTEGER PRIMARY KEY AUTOINCREMENT, conv TEXT NOT NULL, data TEXT DEFAULT 'x');
	CREATE TABLE works (id TEXT PRIMARY KEY, title TEXT);
	CREATE INDEX by_conv ON events (conv);
	CREATE TABLE audit (what TEXT);
	CREATE TABLE requests (id TEXT PRIMARY KEY, data TEXT, kind TEXT GENERATED ALWAYS AS (json_extract(data, '$.kind')) STORED);
	CREATE TRIGGER audited AFTER INSERT ON events BEGIN INSERT INTO audit VALUES (new.conv); END;
	INSERT INTO events (conv, data) VALUES ('main', 'before'); INSERT INTO works VALUES ('w1', 'one');`;
const SINCE = `INSERT INTO requests (id, data) VALUES ('r1', '{"kind":"task"}'); INSERT INTO events (conv, data) VALUES ('main', 'since');
	UPDATE works SET title = 'renamed' WHERE id = 'w1'; INSERT INTO works (id, title) VALUES ('w2', 'two');`;

function box(change: string, run: (paths: { backup: string; live: string; read: <T>(sql: string) => T[] }) => void, since = SINCE): void {
	const dir = mkdtempSync(join(tmpdir(), "zgw-keep-records-"));
	const backup = join(dir, "backup.sqlite"), live = join(dir, "gateway.sqlite");
	try {
		for (const path of [backup, live]) {
			const db = new Database(path);
			db.exec("PRAGMA journal_mode = WAL");
			db.exec(OLD);
			if (path === live) {
				db.exec(change);
				db.exec(since);
			}
			db.close();
		}
		run({ backup, live, read: <T>(sql: string) => {
			const db = new Database(live, { readonly: true });
			try {
				return db.query<T, []>(sql).all();
			} finally {
				db.close();
			}
		} });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

const EVENTS = "SELECT seq, conv, data FROM events ORDER BY seq";
const ROWS = [{ seq: 1, conv: "main", data: "before" }, { seq: 2, conv: "main", data: "since" }];
const SCHEMA = "SELECT name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name";

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "704 a version that only added leaves the DB as it is, with every record since", run({ records }) {
		for (const change of ["SELECT 1;", "ALTER TABLE works ADD COLUMN size INTEGER GENERATED ALWAYS AS (length(title)) VIRTUAL NOT NULL;", "ALTER TABLE events ADD COLUMN extra TEXT; ALTER TABLE works ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;", "CREATE TABLE added (id TEXT PRIMARY KEY); CREATE INDEX by_title ON works (title);"]) {
			box(change, ({ backup, live, read }) => {
				const before = read(SCHEMA);
				strictEqual(records.keepRecords(backup, live), "unchanged", change);
				deepStrictEqual([read(EVENTS), read(SCHEMA), existsSync(`${live}.restored`)], [ROWS, before, false]);
			});
		}
	} },
	{ name: "704 a version that changed the tables gives the old tables back with every record since", run({ records }) {
		const changes = {
			"a dropped column": "ALTER TABLE works ADD COLUMN x TEXT; ALTER TABLE audit RENAME COLUMN what TO which;",
			"a dropped table": "DROP TRIGGER audited; DROP TABLE audit;",
			"a column that old rows cannot fill": "CREATE TABLE w AS SELECT * FROM works; DROP TABLE works; CREATE TABLE works (id TEXT PRIMARY KEY, title TEXT, kind TEXT NOT NULL); INSERT INTO works SELECT id, title, 'k' FROM w; DROP TABLE w;",
			"another type": "CREATE TABLE w AS SELECT * FROM works; DROP TABLE works; CREATE TABLE works (id TEXT PRIMARY KEY, title BLOB); INSERT INTO works SELECT * FROM w; DROP TABLE w;",
			"another default": "CREATE TABLE w AS SELECT * FROM works; DROP TABLE works; CREATE TABLE works (id TEXT PRIMARY KEY, title TEXT DEFAULT 'none'); INSERT INTO works SELECT * FROM w; DROP TABLE w;",
			"a stricter column": "CREATE TABLE w AS SELECT * FROM works; DROP TABLE works; CREATE TABLE works (id TEXT PRIMARY KEY, title TEXT NOT NULL); INSERT INTO works SELECT * FROM w; DROP TABLE w;",
			"another key": "CREATE TABLE w AS SELECT * FROM works; DROP TABLE works; CREATE TABLE works (id TEXT, title TEXT); INSERT INTO works SELECT * FROM w; DROP TABLE w;",
			"a computed column that takes values": "CREATE TABLE r AS SELECT id, data FROM requests; DROP TABLE requests; CREATE TABLE requests (id TEXT PRIMARY KEY, data TEXT, kind TEXT); INSERT INTO requests SELECT id, data, '' FROM r; DROP TABLE r;",
			"a unique index": "CREATE UNIQUE INDEX one_title ON works (title);",
			"a new trigger": "CREATE TRIGGER later AFTER INSERT ON works BEGIN SELECT RAISE(ABORT, 'no'); END; DROP TRIGGER later; CREATE TRIGGER later AFTER DELETE ON works BEGIN SELECT RAISE(ABORT, 'no'); END;",
			"a dropped index": "DROP INDEX by_conv;",
			"another trigger": "DROP TRIGGER audited; CREATE TRIGGER audited AFTER INSERT ON events BEGIN SELECT 1; END;",
		};
		for (const [what, change] of Object.entries(changes)) {
			const since = what === "a column that old rows cannot fill" ? SINCE.replace("(id, title) VALUES ('w2', 'two')", "(id, title, kind) VALUES ('w2', 'two', 'k')") : SINCE;
			box(change, ({ backup, live, read }) => {
				const old = new Database(backup, { readonly: true });
				const schema = old.query(SCHEMA).all();
				old.close();
				strictEqual(records.keepRecords(backup, live), "carried", what);
				deepStrictEqual(read(SCHEMA), schema, what);
				deepStrictEqual(read(EVENTS), ROWS, what);
				deepStrictEqual(read("SELECT id, title FROM works ORDER BY id"), [{ id: "w1", title: "renamed" }, { id: "w2", title: "two" }], what);
				deepStrictEqual(read("SELECT id, kind FROM requests"), [{ id: "r1", kind: "task" }], what);
				strictEqual(existsSync(`${live}.restored`), false, what);
			}, since);
		}
		// The rows moved without the old trigger, which has already done its work in the live DB; the next insert fires it again.
		box("CREATE UNIQUE INDEX one_title ON works (title);", ({ backup, live, read }) => {
			records.keepRecords(backup, live);
			strictEqual(read("SELECT what FROM audit").length, 2);
			const db = new Database(live);
			db.exec("INSERT INTO events (conv) VALUES ('main')");
			db.close();
			deepStrictEqual([read("SELECT what FROM audit").length, read<{ seq: number }>("SELECT max(seq) AS seq FROM events")[0]!.seq], [3, 3]);
		});
	} },
	{ name: "704 a live DB that another process still reads is refused, and nothing takes its place", run({ records }) {
		box("ALTER TABLE audit RENAME COLUMN what TO which;", ({ backup, live, read }) => {
			const reader = new Database(live), writer = new Database(live);
			try {
				reader.exec("BEGIN");
				reader.query("SELECT count(*) FROM events").get();
				writer.exec("INSERT INTO events (conv, data) VALUES ('main', 'while read')");
				throws(() => records.keepRecords(backup, live, 20), /records_live_db_busy/);
				deepStrictEqual([read(EVENTS).length, existsSync(`${live}.restored`)], [3, false]);
			} finally {
				reader.close();
				writer.close();
			}
		});
	} },
	{ name: "704 a DB that cannot be read is left alone", run({ records }) {
		const dir = mkdtempSync(join(tmpdir(), "zgw-keep-records-"));
		try {
			const [backup, live] = [join(dir, "backup.sqlite"), join(dir, "gateway.sqlite")];
			writeFileSync(backup, "not a database, but long enough to be read as one".repeat(20));
			writeFileSync(live, "live");
			throws(() => records.keepRecords(backup, live));
			deepStrictEqual([readFileSync(live, "utf8"), existsSync(`${live}.restored`)], ["live", false]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/update/keep-records.ts", anchor: "export function keepRecords(" },
	{ file: "src/update/keep-records.ts", anchor: "export function replaceDatabase(" },
	{ file: "src/update/keep-records.ts", anchor: "function carry(" },
	{ file: "src/update/keep-records.ts", anchor: "function onlyAdded(" },
	{ file: "src/update/keep-records.ts", anchor: "function tables(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({ records: await import(join(src, "update", "keep-records.ts")) as Modules["records"] });

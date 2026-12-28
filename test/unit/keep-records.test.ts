import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../../src/store.ts";
import type { TestCrashPoint } from "../../src/test-crash.ts";
import * as records from "../../src/update/keep-records.ts";
import { GUARDS } from "./keep-records.guards.ts";

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(guard.name, () => guard.run({ records }));

test("704 the gateway's own DB comes back with the conversations and works of the time on the new version", () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-keep-records-"));
	const live = join(dir, "gateway.sqlite"), backup = join(dir, "backup.sqlite");
	const PATH = "/sessions/main.jsonl";
	const startWork = (store: Store, title: string) => store.createWork({ ownerConv: "main", title, goal: "g", cwd: dir, sessionPath: `/sessions/${title}.jsonl`,
		requestKey: JSON.stringify([PATH, title]), sourceSessionPath: PATH, payload: { instructions: title } });
	const texts = (store: Store) => store.recentEvents("main").filter((event) => event.type === "message.user").map((event) => (event.data as { text: string }).text);
	try {
		let store = new Store(dir);
		store.createConversation("main", "main");
		store.setThread("main", PATH);
		store.appendEvent("main", "message.user", { text: "before the update" });
		startWork(store, "old");
		store.close();
		copyFileSync(live, backup);
		// The new version changes a table that the old one writes, and works for some minutes.
		const changed = new Database(live);
		changed.exec("ALTER TABLE work_items ADD COLUMN lane TEXT; CREATE UNIQUE INDEX one_title ON work_items (title);");
		changed.close();
		store = new Store(dir);
		store.appendEvent("main", "message.user", { text: "during the check of main" });
		startWork(store, "new");
		store.close();
		expect(records.keepRecords(backup, live)).toBe("carried");
		store = new Store(dir);
		expect(texts(store)).toEqual(["before the update", "during the check of main"]);
		expect(store.listWorks("main").map((work) => work.title).sort()).toEqual(["new", "old"]);
		startWork(store, "after");
		store.appendEvent("main", "message.user", { text: "after" });
		expect(texts(store).length).toBe(3);
		store.close();
		const db = new Database(live, { readonly: true });
		expect(db.query("SELECT name FROM sqlite_master WHERE name = 'one_title'").all()).toEqual([]);
		db.close();
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

/** A live DB as a killed gateway leaves it: the table is in the main file, the newest rows are only in the WAL. */
function killedGateway(dir: string): { backup: string; live: string } {
	const written = join(dir, "written.sqlite"), live = join(dir, "gateway.sqlite"), backup = join(dir, "backup.sqlite");
	const db = new Database(written);
	db.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO t (name) VALUES ('before'); CREATE TABLE gone (name TEXT); INSERT INTO gone VALUES ('only the old version has it');");
	db.query("VACUUM INTO ?").run(backup);
	db.exec("CREATE UNIQUE INDEX one ON t (name); DROP TABLE gone; PRAGMA wal_checkpoint(TRUNCATE);");
	db.exec("INSERT INTO t (name) VALUES ('since');");
	for (const suffix of ["", "-wal"]) copyFileSync(`${written}${suffix}`, `${live}${suffix}`);
	db.close();
	return { backup, live };
}

/** The whole state of a DB that a new process opens. */
function opened(path: string): { check: string; rows: string[]; oldTables: boolean } {
	const db = new Database(path);
	try {
		return {
			check: db.query<{ integrity_check: string }, []>("PRAGMA integrity_check").get()!.integrity_check,
			rows: db.query<{ name: string }, []>("SELECT name FROM t ORDER BY id").all().map((row) => row.name),
			oldTables: db.query("SELECT 1 FROM sqlite_master WHERE name = 'one'").all().length === 0,
		};
	} finally {
		db.close();
	}
}

const CRASHES: readonly (readonly [TestCrashPoint, boolean])[] = [["records.carrying", false], ["records.carried", false], ["records.side-files-removed", false], ["records.replaced", true]];
for (const [point, oldTables] of CRASHES) {
	test(`704 a kill at ${point} leaves one whole DB with every record, and the next try ends the job`, async () => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-keep-records-"));
		try {
			const { backup, live } = killedGateway(dir);
			const child = Bun.spawn([process.execPath, "-e", `const { keepRecords } = await import(${JSON.stringify(join(import.meta.dir, "../../src/update/keep-records.ts"))}); keepRecords(${JSON.stringify(backup)}, ${JSON.stringify(live)});`],
				{ env: { ...process.env, ZGW_TEST_CRASH_AT: point }, stdout: "ignore", stderr: "pipe" });
			let said = "";
			for await (const chunk of child.stderr) {
				said += Buffer.from(chunk).toString();
				if (said.includes(`ZGW_TEST_CRASH_POINT ${point}\n`)) break;
			}
			child.kill("SIGKILL");
			await child.exited;
			expect(said).toBe(`ZGW_TEST_CRASH_POINT ${point}\n`);
			// What the crash left is opened in a copy, as the next gateway start does, so the next try sees it untouched.
			const seen = join(dir, "seen.sqlite");
			for (const suffix of ["", "-wal"]) if (existsSync(`${live}${suffix}`)) copyFileSync(`${live}${suffix}`, `${seen}${suffix}`);
			expect(opened(seen)).toEqual({ check: "ok", rows: ["before", "since"], oldTables });
			expect(records.keepRecords(backup, live)).toBe(oldTables ? "unchanged" : "carried");
			expect(opened(live)).toEqual({ check: "ok", rows: ["before", "since"], oldTables: true });
			for (const suffix of ["", "-wal", "-shm", "-journal"]) expect(existsSync(`${live}.restored${suffix}`)).toBe(false);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}, 30_000);
}

test("704 the journal that a killed try of an earlier update left does not get into the next copy", () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-keep-records-"));
	try {
		const { backup, live } = killedGateway(dir);
		const earlier = new Database(join(dir, "earlier.sqlite"));
		// As in a large DB, whose changes don't fit in the cache: SQLite writes them to the file inside the transaction, and the journal undoes them.
		earlier.exec("PRAGMA cache_size = 10; PRAGMA cache_spill = 10; CREATE TABLE other (v TEXT);");
		const insert = earlier.query("INSERT INTO other VALUES (?)");
		for (let row = 0; row < 500; row++) insert.run("x".repeat(500));
		earlier.exec("BEGIN; UPDATE other SET v = v || 'y';");
		copyFileSync(join(dir, "earlier.sqlite-journal"), `${live}.restored-journal`);
		earlier.close();
		expect(records.keepRecords(backup, live)).toBe("carried");
		expect(opened(live)).toEqual({ check: "ok", rows: ["before", "since"], oldTables: true });
		const db = new Database(live, { readonly: true });
		expect(db.query("SELECT name FROM gone").all()).toEqual([{ name: "only the old version has it" }]);
		db.close();
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}, 30_000);

test("704 a live DB that another process still holds stays as it is", () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-keep-records-"));
	const { backup, live } = killedGateway(dir);
	const holder = new Database(live);
	try {
		holder.exec("BEGIN");
		holder.query("SELECT * FROM t").all();
		expect(() => records.keepRecords(backup, live)).toThrow("records_live_db_busy");
		holder.exec("COMMIT");
		expect(opened(live)).toEqual({ check: "ok", rows: ["before", "since"], oldTables: false });
	} finally {
		holder.close();
		rmSync(dir, { recursive: true, force: true });
	}
}, 30_000);

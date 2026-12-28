import { Database } from "bun:sqlite";
import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import type { SlotRecord } from "../../src/runtime/slots.ts";
import type * as TextModule from "../../src/server-text.ts";
import type * as StoreModule from "../../src/update/engine-store.ts";
import { engineCommands, otherCommands } from "../fixtures/engine-commands.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the copy of the engine's shared store (src/update/engine-store.ts). Every store is a real SQLite file in
// WAL mode in a temp folder, and a writer changes it at the exact point of the copy a guard names. The clock is a fake one.
// A stop of every engine ends the writer as a kill does: nothing has the store open any more, and its WAL is still there.

export interface Modules { readonly store: typeof StoreModule; readonly text: typeof TextModule }

const OLD = "5.1.79-zgw.23";
const NEW = "5.1.188-zgw";
const PINNED: SlotRecord = { slot: "a", state: "active", port: 18990, version: "3.0.0", snapshot: "/h/generations/3.0.0-111111111111", engine: OLD, since: "x" };
const LEGACY: SlotRecord = { ...PINNED, snapshot: null, engine: null };
const START = Date.parse("2026-12-24T00:00:00.000Z");

interface Script {
	readonly support?: Readonly<Record<string, number>>;
	readonly copy?: (from: string, to: string, n: number) => void;
	/** The programs that have the store open at look n (from 1); null: cannot be told. */
	readonly holders?: (n: number) => readonly StoreModule.Holder[] | null;
	/** An engine (null: all of them) that does not stop. */
	readonly unstoppable?: string | null;
	readonly startError?: string;
	readonly onSleep?: () => void;
}

/** The user's omo.jsonc before the update, as the new engine rewrites it, and with a change the user made after that. */
const SETTINGS = "omo.jsonc";
const BEFORE = '{ "categories": { "deep-low": { "model": "a" }, "deep-high": { "model": "b" } } }';
const REWRITTEN = '{ "categories": { "deep": { "model": "a" } } }';
/** What 5.1.79 makes of REWRITTEN while it still runs. */
const TURNED_BACK = '{ "categories": { "deep-low": { "model": "a" } } }';
const EDITED = '{ "categories": { "deep": { "model": "c" } } }';
/** An update to the new engine with that file; `run` gets the file's own steps and what is in its folder. */
async function withSettings(m: Modules, script: Script, run: (r: Rig, file: { set(text: string): void; now(): string; mode(): number; others(): string[] }) => Promise<void>): Promise<void> {
	await withStore(m, script, async (r) => {
		const path = join(r.dir, SETTINGS);
		const file = { set: (text: string) => writeFileSync(path, text, { mode: 0o600 }), now: () => readFileSync(path, "utf8"), mode: () => statSync(path).mode & 0o777,
			others: () => readdirSync(r.dir).filter((name) => name.startsWith(SETTINGS + ".")).sort() };
		file.set(BEFORE);
		strictEqual(await r.store.copy(PINNED, NEW), null);
		await run(r, file);
	});
}

async function withStore(m: Modules, script: Script, run: (made: Rig) => Promise<void>): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-engine-store-"));
	const made = rig(m, dir, script);
	try {
		await run(made);
	} finally {
		made.writer?.close();
		rmSync(dir, { recursive: true, force: true });
	}
}

function openWriter(file: string, schema: number): Database {
	const db = new Database(file);
	db.exec(`PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS t (v TEXT); PRAGMA user_version = ${schema}`);
	return db;
}

type Rig = ReturnType<typeof rig>;
/** A store at schema 14 with one row, one delivery marker and an open writer, as the old engine leaves it while it runs. */
function rig(m: Modules, dir: string, script: Script) {
	const gateway = join(dir, "agent", "gateway");
	const db = join(gateway, "gateway.sqlite");
	mkdirSync(join(gateway, "inbox", "s1"), { recursive: true });
	writeFileSync(join(gateway, "inbox", "s1", "d1"), "first");
	const writer: Database = openWriter(db, 14);
	/** A normal close folds the WAL into the database and removes it; a killed engine leaves both as they were. */
	const kill = () => {
		if (made.writer === null) return;
		const left = [db, `${db}-wal`].filter((file) => existsSync(file)).map((file) => [file, readFileSync(file)] as const);
		made.writer.close();
		made.writer = null;
		for (const [file, bytes] of left) writeFileSync(file, bytes);
	};
	const events: string[] = [];
	const logs: string[] = [];
	const clock = { now: START };
	let copies = 0;
	let looks = 0;
	const support = script.support ?? { [OLD]: 14, [NEW]: 22 };
	const deps: StoreModule.EngineStoreDeps = {
		folder: join(dir, "engine-store"),
		store: () => { events.push("store"); return gateway; },
		shownPath: (path) => path.replace(dir, "~"),
		settings: () => existsSync(join(dir, SETTINGS)) ? join(dir, SETTINGS) : null,
		support: (engine) => support[engine] ?? null,
		previousEngine: () => OLD,
		holders: (files) => {
			looks++;
			ok(files.every((file) => existsSync(file)));
			return script.holders === undefined ? [] : script.holders(looks);
		},
		stop: async (engine) => {
			events.push(`stop ${engine ?? "all"}`);
			if (script.unstoppable !== undefined && script.unstoppable === engine) return false;
			if (engine === null) kill();
			return true;
		},
		start: async (record) => { events.push(`start ${record.slot} at ${read(db).schema}`); return script.startError ?? null; },
		copy: (from, to) => {
			copies++;
			if (script.copy) script.copy(from, to, copies);
			else m.store.copyBytes(from, to);
		},
		log: (line) => logs.push(line),
		now: () => clock.now,
		sleep: async (ms) => { events.push(`sleep ${ms}`); clock.now += ms; script.onSleep?.(); },
	};
	const insert = (value: string) => { writer.query("INSERT INTO t VALUES (?)").run(value); };
	insert("one");
	const made = {
		dir, gateway, db, writer: writer as Database | null, events, logs, clock, deps, insert, store: m.store.engineStore(deps),
		folders: () => existsSync(deps.folder) ? readdirSync(deps.folder) : [],
		manifest: () => JSON.parse(readFileSync(join(deps.folder, readdirSync(deps.folder)[0]!, "manifest.json"), "utf8")) as { state: string; schema: number; files: Record<string, string> },
		/** What the new engine does at its first session: raises the schema, writes a row and exchanges the delivery markers. */
		raise: (schema = 22) => {
			writer.exec(`PRAGMA user_version = ${schema}`);
			insert("new");
			rmSync(join(gateway, "inbox", "s1", "d1"), { force: true });
			mkdirSync(join(gateway, "inbox", "s2"), { recursive: true });
			writeFileSync(join(gateway, "inbox", "s2", "d2"), "second");
		},
		sleeps: () => events.filter((event) => event.startsWith("sleep")).length,
	};
	return made;
}

function read(file: string): { readonly schema: number; readonly rows: string[] } {
	const db = new Database(file);
	try {
		return { schema: (db.query("PRAGMA user_version").get() as { user_version: number }).user_version,
			rows: (db.query("SELECT v FROM t ORDER BY rowid").all() as { v: string }[]).map((row) => row.v) };
	} finally {
		db.close();
	}
}

const other = (pid: number): StoreModule.Holder => ({ pid, name: "omo", ours: false });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-copy-under-an-open-writer-is-complete-private-and-leaves-the-live-files-alone", run: async (m) => {
		await withStore(m, {}, async (r) => {
			const live = ["gateway.sqlite", "gateway.sqlite-wal"].map((name) => join(r.gateway, name));
			const before = live.map((file) => [m.store.digest(file), statSync(file).mtimeMs]);
			strictEqual(await r.store.copy(PINNED, NEW), null);
			deepStrictEqual(live.map((file) => [m.store.digest(file), statSync(file).mtimeMs]), before);
			const [id] = r.folders();
			strictEqual(r.folders().length, 1);
			const manifest = r.manifest();
			deepStrictEqual([manifest.state, manifest.schema, Object.keys(manifest.files).sort()], ["ready", 14, ["gateway.sqlite", join("inbox", "s1", "d1")]]);
			deepStrictEqual(read(join(r.deps.folder, id!, "gateway.sqlite")), { schema: 14, rows: ["one"] });
			strictEqual(r.sleeps(), 0);
		});
	} },
	{ name: "a-commit-during-the-copy-makes-the-attempt-void-and-the-next-one-has-the-commit", run: async (m) => {
		const late: { insert?: (value: string) => void } = {};
		await withStore(m, { copy: (from, to, n) => { m.store.copyBytes(from, to); if (n === 2) late.insert!("two"); } }, async (r) => {
			late.insert = r.insert;
			strictEqual(await r.store.copy(PINNED, NEW), null);
			strictEqual(r.sleeps(), 1);
			deepStrictEqual(read(join(r.deps.folder, r.folders()[0]!, "gateway.sqlite")).rows, ["one", "two"]);
		});
	} },
	{ name: "a-checkpoint-with-a-wal-that-starts-over-between-the-two-files-never-becomes-a-copy", run: async (m) => {
		const late: { reset?: () => void } = {};
		await withStore(m, { copy: (from, to, n) => { m.store.copyBytes(from, to); if (n === 1) late.reset!(); } }, async (r) => {
			late.reset = () => {
				r.writer!.query("PRAGMA wal_checkpoint(TRUNCATE)").get();
				r.insert("after the reset");
			};
			strictEqual(await r.store.copy(PINNED, NEW), null);
			strictEqual(r.sleeps(), 1, "the old database with the new WAL was not accepted");
			deepStrictEqual(read(join(r.deps.folder, r.folders()[0]!, "gateway.sqlite")), { schema: 14, rows: ["one", "after the reset"] });
		});
	} },
	{ name: "a-new-delivery-marker-or-a-copy-that-differs-from-its-source-makes-the-attempt-void", run: async (m) => {
		await withStore(m, {}, async (r) => {
			const target = join(r.dir, "attempt");
			const marker = (from: string, to: string) => {
				m.store.copyBytes(from, to);
				writeFileSync(join(r.gateway, "inbox", "s1", "d9"), "late");
			};
			strictEqual(m.store.copyQuiet(r.gateway, target, marker), false);
			strictEqual(m.store.copyQuiet(r.gateway, target, m.store.copyBytes), true);
			strictEqual(m.store.copyQuiet(r.gateway, target, (from, to) => { m.store.copyBytes(from, to); if (to.endsWith("d1")) writeFileSync(to, "wrong"); }), false);
			strictEqual(m.store.copyQuiet(r.gateway, target, (from, to) => { m.store.copyBytes(from, to); rmSync(join(r.gateway, "inbox", "s1", "d9"), { force: true }); }), false, "a marker that went away");
		});
	} },
	{ name: "a-store-that-never-gets-quiet-refuses-the-update-after-a-bounded-wait-and-leaves-no-copy", run: async (m) => {
		const late: { insert?: (value: string) => void } = {};
		await withStore(m, { copy: (from, to) => { m.store.copyBytes(from, to); late.insert!("more"); } }, async (r) => {
			late.insert = r.insert;
			const refusal = await r.store.copy(PINNED, NEW);
			ok(refusal?.includes("it kept changing for 20 seconds"), String(refusal));
			strictEqual(r.sleeps(), m.store.QUIET_ATTEMPTS - 1);
			deepStrictEqual(r.folders(), []);
		});
	} },
	{ name: "no-space-and-a-copy-that-fails-its-own-check-refuse-the-update-with-the-reason", run: async (m) => {
		await withStore(m, { copy: () => { throw Object.assign(new Error("write"), { code: "ENOSPC" }); } }, async (r) => {
			ok((await r.store.copy(PINNED, NEW))?.includes("not enough free disk space"));
			deepStrictEqual(r.folders(), []);
		});
		await withStore(m, {}, async (r) => {
			r.writer!.close();
			r.writer = null;
			for (const name of ["-wal", "-shm"]) rmSync(`${r.db}${name}`, { force: true });
			writeFileSync(r.db, "this is not a database ".repeat(400));
			ok((await r.store.copy(PINNED, NEW))?.includes("did not pass its check"));
			deepStrictEqual(r.folders(), []);
		});
		await withStore(m, {}, async (r) => {
			// It opens and reads well; only SQLite's own check finds the row that breaks a rule of its table.
			r.writer!.exec("CREATE TABLE ruled (v INTEGER CHECK (v > 0)); PRAGMA ignore_check_constraints = ON; INSERT INTO ruled VALUES (-1)");
			const refusal = await r.store.copy(PINNED, NEW);
			ok(refusal?.includes("did not pass its check") && refusal.includes("ruled"), String(refusal));
			deepStrictEqual(r.folders(), []);
		});
	} },
	{ name: "an-update-that-does-not-raise-the-schema-does-not-look-at-the-store", run: async (m) => {
		await withStore(m, { support: { [OLD]: 14, [NEW]: 14 } }, async (r) => {
			strictEqual(await r.store.copy(PINNED, NEW), null);
			strictEqual(await r.store.copy(PINNED, OLD), null);
			strictEqual(await r.store.copy(LEGACY, OLD), null);
			deepStrictEqual([r.events, r.folders()], [[], []]);
			deepStrictEqual(await r.store.putBack(PINNED, NEW, true), { note: null, full: false });
			deepStrictEqual(r.events, []);
		});
	} },
	{ name: "an-engine-whose-schema-cannot-be-read-counts-as-one-that-raises", run: async (m) => {
		await withStore(m, { support: { [OLD]: 14 } }, async (r) => {
			strictEqual(await r.store.copy(PINNED, NEW), null);
			strictEqual(r.manifest().state, "ready");
		});
	} },
	{ name: "a-raised-store-goes-back-after-every-engine-stopped-and-before-the-old-one-starts", run: async (m) => {
		await withStore(m, {}, async (r) => {
			strictEqual(await r.store.copy(PINNED, NEW), null);
			r.raise();
			r.events.length = 0;
			const back = await r.store.putBack(PINNED, NEW, true);
			deepStrictEqual([back.full, back.bridgeStopped], [false, true]);
			ok(back.note?.includes("put back") && back.note.includes("2026-12-24T00:00:00.000Z"), String(back.note));
			deepStrictEqual(r.events, [`stop ${NEW}`, "stop all", "start a at 14"]);
			deepStrictEqual(read(r.db), { schema: 14, rows: ["one"] });
			deepStrictEqual([readFileSync(join(r.gateway, "inbox", "s1", "d1"), "utf8"), existsSync(join(r.gateway, "inbox", "s2", "d2"))], ["first", false]);
			strictEqual(existsSync(`${r.db}.putback`), false);
			strictEqual(r.manifest().state, "done");
			deepStrictEqual(await r.store.putBack(PINNED, NEW, true), { note: null, full: false }, "a copy goes back once");
		});
	} },
	{ name: "a-store-that-was-not-raised-stays-and-its-copy-goes", run: async (m) => {
		await withStore(m, {}, async (r) => {
			await r.store.copy(PINNED, NEW);
			r.insert("two");
			// The check of the new engine has nothing to note without a settings file.
			const before = r.manifest();
			strictEqual("settings" in before, false);
			r.store.checked();
			deepStrictEqual(r.manifest(), before);
			r.events.length = 0;
			deepStrictEqual(await r.store.putBack(PINNED, NEW, true), { note: null, full: false });
			deepStrictEqual([r.events, r.folders()], [[`stop ${NEW}`], []]);
			deepStrictEqual(read(r.db).rows, ["one", "two"]);
		});
	} },
	{ name: "a-copy-whose-record-is-broken-is-never-put-back-and-the-same-one-with-a-whole-record-is", run: async (m) => {
		await withStore(m, {}, async (r) => {
			strictEqual(await r.store.copy(PINNED, NEW), null);
			const file = join(r.deps.folder, r.folders()[0]!, "manifest.json"), whole = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
			r.raise();
			r.writer!.exec("PRAGMA wal_checkpoint(TRUNCATE)");
			r.writer!.close();
			r.writer = null;
			for (const broken of [null, ...[{ id: 1 }, { at: 1 }, { store: 1 }, { schema: "14" }, { files: 1 }, { files: null }, { state: "other" }].map((field) => ({ ...whole, ...field }))]) {
				writeFileSync(file, JSON.stringify(broken));
				r.events.length = 0;
				deepStrictEqual(await r.store.putBack(PINNED, NEW, true), { note: null, full: false }, JSON.stringify(broken));
				deepStrictEqual([r.events, read(r.db).schema], [[], 22]);
			}
			writeFileSync(file, JSON.stringify(whole));
			// An engine that closed the store well leaves no WAL files.
			for (const name of ["-wal", "-shm"]) rmSync(`${r.db}${name}`, { force: true });
			await r.store.putBack(PINNED, NEW, true);
			deepStrictEqual(read(r.db), { schema: 14, rows: ["one"] });
		});
	} },
	{ name: "settings-the-new-engine-rewrote-go-back-also-when-the-store-was-not-raised", run: async (m) => {
		await withSettings(m, {}, async (r, file) => {
			file.set(REWRITTEN);
			r.store.checked();
			r.events.length = 0;
			deepStrictEqual(await r.store.putBack(PINNED, NEW, true), { note: null, full: false });
			deepStrictEqual([file.now(), file.others(), r.events], [BEFORE, [], [`stop ${NEW}`]]);
		});
	} },
	{ name: "the-copy-is-private-and-the-settings-come-back-with-their-own-file-mode", run: async (m) => {
		await withSettings(m, {}, async (r, file) => {
			strictEqual(statSync(join(r.deps.folder, r.folders()[0]!)).mode & 0o777, 0o700);
			file.set(REWRITTEN);
			r.store.checked();
			await r.store.putBack(PINNED, NEW, true);
			deepStrictEqual([file.now(), file.mode()], [BEFORE, 0o600]);
		});
	} },
	{ name: "settings-the-user-changed-after-the-new-engine-stay-and-the-note-names-the-file-from-before", run: async (m) => {
		for (const raised of [false, true]) await withSettings(m, {}, async (r, file) => {
			file.set(REWRITTEN);
			r.store.checked();
			file.set(EDITED);
			if (raised) r.raise();
			const { note } = await r.store.putBack(PINNED, NEW, true);
			const [before, ...rest] = file.others();
			deepStrictEqual([file.now(), rest, readFileSync(join(r.dir, before!), "utf8")], [EDITED, [], BEFORE]);
			const told = String(note);
			ok(told.includes(`~${sep}omo.jsonc was changed`) && told.includes(`~${sep}${before}`), told);
			strictEqual(told.includes("was put back"), raised, told);
		});
	} },
	{ name: "settings-of-an-engine-that-failed-before-its-check-go-back-and-what-was-there-stays-next-to-them", run: async (m) => {
		await withSettings(m, {}, async (r, file) => {
			file.set(REWRITTEN);
			strictEqual((await r.store.putBack(PINNED, NEW, true)).note, null);
			const [left, ...rest] = file.others();
			deepStrictEqual([file.now(), rest, readFileSync(join(r.dir, left!), "utf8")], [BEFORE, [], REWRITTEN]);
		});
	} },
	{ name: "settings-both-engines-rewrote-in-turn-go-back-and-an-edit-under-their-names-does-not", run: async (m) => {
		for (const [now, back] of [[TURNED_BACK, true], [TURNED_BACK.replace('"a"', '"c"'), false], ["{ broken", false]] as const) await withSettings(m, {}, async (r, file) => {
			file.set(REWRITTEN);
			r.store.checked();
			file.set(now);
			strictEqual((await r.store.putBack(PINNED, NEW, true)).note === null, back, now);
			const [left, ...rest] = file.others();
			deepStrictEqual([file.now(), rest, readFileSync(join(r.dir, left!), "utf8")], back ? [BEFORE, [], now] : [now, [], BEFORE]);
		});
	} },
	{ name: "settings-nobody-rewrote-or-the-user-removed-are-left-alone", run: async (m) => {
		await withSettings(m, {}, async (r, file) => {
			const { ino } = statSync(join(r.dir, SETTINGS));
			r.store.checked();
			strictEqual((await r.store.putBack(PINNED, NEW, true)).note, null);
			deepStrictEqual([file.now(), file.others(), statSync(join(r.dir, SETTINGS)).ino], [BEFORE, [], ino]);
		});
		await withSettings(m, {}, async (r, file) => {
			rmSync(join(r.dir, SETTINGS));
			r.store.checked();
			strictEqual((await r.store.putBack(PINNED, NEW, true)).note, null);
			deepStrictEqual([existsSync(join(r.dir, SETTINGS)), file.others()], [false, []]);
		});
	} },
	{ name: "settings-whose-copy-is-damaged-stay-as-they-are-with-the-reason", run: async (m) => {
		for (const damage of [(copy: string) => writeFileSync(copy, "{"), (copy: string) => rmSync(copy)]) await withSettings(m, {}, async (r, file) => {
			file.set(REWRITTEN);
			r.store.checked();
			damage(join(r.dir, "engine-store", r.folders()[0]!, "omo-settings"));
			ok((await r.store.putBack(PINNED, NEW, true)).note?.includes(`~${sep}omo.jsonc could not be put back`));
			deepStrictEqual([file.now(), file.others()], [REWRITTEN, []]);
		});
		// The disk is full before the file next to the settings is there at all: the reason is the disk, not the missing file.
		await withSettings(m, { copy: (from, to) => {
			if (to.includes(".bak.before-update-")) throw Object.assign(new Error("open"), { code: "ENOSPC" });
			m.store.copyBytes(from, to);
		} }, async (r, file) => {
			file.set(REWRITTEN);
			r.store.checked();
			const { note } = await r.store.putBack(PINNED, NEW, true);
			ok(note?.includes(`~${sep}omo.jsonc could not be put back`) && note.includes("not enough free disk space"), String(note));
			deepStrictEqual([file.now(), file.others()], [REWRITTEN, []]);
		});
	} },
	{ name: "a-program-of-others-that-keeps-the-store-stops-nothing-and-one-that-lets-go-is-waited-for", run: async (m) => {
		await withStore(m, { holders: () => [other(77), { pid: 5, name: "bun", ours: true }] }, async (r) => {
			await r.store.copy(PINNED, NEW);
			r.raise();
			r.events.length = 0;
			const back = await r.store.putBack(PINNED, NEW, true);
			ok(back.note?.includes("omo pid 77") && !back.note.includes("pid 5") && back.note.includes(`~${sep}engine-store${sep}`), String(back.note));
			deepStrictEqual([back.full, "bridgeStopped" in back], [false, false], "the bridge was not touched");
			deepStrictEqual(r.events.filter((event) => !event.startsWith("sleep")), [`stop ${NEW}`]);
			ok(r.clock.now - START >= m.store.HOLD_WAIT_MS);
			deepStrictEqual([read(r.db).schema, r.manifest().state], [22, "ready"]);
		});
		await withStore(m, { holders: (n) => n < 3 ? [other(77)] : [] }, async (r) => {
			await r.store.copy(PINNED, NEW);
			r.raise();
			ok((await r.store.putBack(PINNED, NEW, true)).note?.includes("put back"));
			strictEqual(r.sleeps(), 2);
			strictEqual(read(r.db).schema, 14);
		});
	} },
	{ name: "a-store-opened-again-after-the-stop-or-an-engine-that-stays-is-not-replaced-and-the-old-bridge-starts-again", run: async (m) => {
		for (const script of [{ holders: (n: number) => n === 1 ? [] : [other(78)] }, { unstoppable: null }, { holders: (n: number) => n === 1 ? [] : null },
			// An engine of ours that still has the store open after the stop counts too.
			{ holders: () => [{ ...other(79), ours: true }] }] satisfies Script[]) {
			await withStore(m, script, async (r) => {
				await r.store.copy(PINNED, NEW);
				r.raise();
				const back = await r.store.putBack(PINNED, NEW, true);
				ok(back.note?.includes("was not put back"), String(back.note));
				strictEqual(r.events.at(-1), "start a at 22");
				deepStrictEqual([read(r.db).schema, r.manifest().state], [22, "ready"]);
			});
		}
		await withStore(m, { unstoppable: NEW }, async (r) => {
			await r.store.copy(PINNED, NEW);
			ok((await r.store.putBack(PINNED, NEW, true)).note?.includes("did not stop"));
			strictEqual(r.manifest().state, "ready", "the refused engine may still raise the store");
		});
	} },
	{ name: "an-old-bridge-without-its-own-package-and-engine-is-left-to-the-helper", run: async (m) => {
		// Either half alone is not enough: the bridge would start from the new package or the new engine.
		for (const old of [LEGACY, { ...PINNED, engine: null }, { ...PINNED, snapshot: null }]) await withStore(m, {}, async (r) => {
			await r.store.copy(old, NEW);
			r.raise();
			strictEqual((await r.store.putBack(old, NEW, true)).full, true);
			strictEqual(r.events.at(-1), "stop all");
			strictEqual(read(r.db).schema, 14);
		});
		await withStore(m, { startError: "bootstrap 5" }, async (r) => {
			await r.store.copy(PINNED, NEW);
			r.raise();
			const quiet = await r.store.putBack(PINNED, NEW, false);
			deepStrictEqual([quiet.full, r.events.at(-1)], [false, "stop all"], "the helper of a full rollback starts it");
		});
		await withStore(m, { startError: "bootstrap 5" }, async (r) => {
			await r.store.copy(PINNED, NEW);
			r.raise();
			ok((await r.store.putBack(PINNED, NEW, true)).note?.endsWith("did not start again: bootstrap 5"));
		});
	} },
	{ name: "a-put-back-that-died-before-the-swap-is-done-again-and-one-that-died-after-it-is-not", run: async (m) => {
		const dies = (from: string, to: string) => {
			if (to.endsWith(join("gateway", "inbox", "s1", "d1"))) throw new Error("died");
			m.store.copyBytes(from, to);
		};
		await withStore(m, { copy: dies }, async (r) => {
			await r.store.copy(PINNED, NEW);
			r.raise();
			ok((await r.store.putBack(PINNED, NEW, false)).note?.includes("died"));
			strictEqual(r.manifest().state, "restoring");
			const next = m.store.engineStore({ ...r.deps, copy: m.store.copyBytes });
			strictEqual(next.interrupted(), true);
			ok((await next.putBack(PINNED, NEW, true)).note?.includes("put back"));
			deepStrictEqual([read(r.db), r.manifest().state, next.interrupted()], [{ schema: 14, rows: ["one"] }, "done", false]);
			// Died between the swap and the last manifest: the old engine may have written since, so its store stays.
			const file = join(r.deps.folder, r.folders()[0]!, "manifest.json");
			writeFileSync(file, JSON.stringify({ ...r.manifest(), state: "restoring" }));
			strictEqual(next.interrupted(), false);
			strictEqual(r.manifest().state, "done");
		});
	} },
	{ name: "no-space-for-the-way-back-leaves-the-raised-store-as-it-is-and-no-file-next-to-it", run: async (m) => {
		// The disk fills up in the middle of the file, or before it is there at all.
		for (const begun of [true, false]) await withStore(m, { copy: (from, to) => {
			const last = to.endsWith(".putback");
			if (begun || !last) m.store.copyBytes(from, to);
			if (last) throw Object.assign(new Error("write"), { code: "ENOSPC" });
		} }, async (r) => {
			await r.store.copy(PINNED, NEW);
			r.raise();
			ok((await r.store.putBack(PINNED, NEW, true)).note?.includes("not enough free disk space"));
			deepStrictEqual([existsSync(`${r.db}.putback`), r.manifest().state, r.store.interrupted()], [false, "ready", false]);
			deepStrictEqual(read(r.db), { schema: 22, rows: ["one", "new"] });
		});
	} },
	{ name: "a-damaged-copy-never-replaces-the-store", run: async (m) => {
		await withStore(m, {}, async (r) => {
			await r.store.copy(PINNED, NEW);
			r.raise();
			writeFileSync(join(r.deps.folder, r.folders()[0]!, "gateway.sqlite"), "damaged");
			ok((await r.store.putBack(PINNED, NEW, true)).note?.includes("was not put back"));
			deepStrictEqual(read(r.db), { schema: 22, rows: ["one", "new"] });
		});
	} },
	{ name: "a-retry-after-a-run-that-died-keeps-the-copy-from-before-the-raise", run: async (m) => {
		await withStore(m, {}, async (r) => {
			await r.store.copy(PINNED, NEW);
			const kept = r.folders();
			for (const schema of [17, 22]) {
				r.raise(schema);
				r.clock.now += 60_000;
				strictEqual(await r.store.copy(PINNED, NEW), null);
				deepStrictEqual([r.folders(), r.manifest().schema], [kept, 14]);
			}
			ok((await r.store.putBack(PINNED, NEW, true)).note?.includes("put back"));
			strictEqual(read(r.db).schema, 14);
		});
	} },
	{ name: "a-copy-goes-with-the-next-one-or-after-seven-days-and-a-cut-off-one-at-once", run: async (m) => {
		await withStore(m, {}, async (r) => {
			await r.store.copy(PINNED, NEW);
			r.store.promoted();
			strictEqual(r.manifest().state, "done");
			r.raise();
			deepStrictEqual(await r.store.putBack(PINNED, NEW, true), { note: null, full: false }, "after the promotion the new engine keeps its store");
			strictEqual(read(r.db).schema, 22);
			mkdirSync(join(r.deps.folder, "x.partial"));
			r.clock.now = START + m.store.KEEP_MS - 1;
			strictEqual(r.store.interrupted(), false);
			strictEqual(r.folders().length, 1);
			r.clock.now++;
			r.store.interrupted();
			deepStrictEqual(r.folders(), []);
		});
		await withStore(m, {}, async (r) => {
			await r.store.copy(PINNED, NEW);
			const first = r.folders();
			r.clock.now += 1000;
			await r.store.copy(PINNED, NEW);
			strictEqual(r.folders().length, 1);
			ok(r.folders()[0] !== first[0]);
			r.clock.now += 2 * m.store.KEEP_MS;
			r.store.interrupted();
			strictEqual(r.folders().length, 1, "a copy that is still needed has no age limit");
		});
	} },
	{ name: "without-a-store-before-the-update-the-one-the-new-engine-made-goes-away", run: async (m) => {
		// Also when nobody can say what the old engine reads, and when a run died after it took the store away but before it was done.
		for (const { made, died, script } of [{ made: 22, died: false, script: {} }, { made: 1, died: false, script: { support: { [NEW]: 1 } } }, { made: 22, died: true, script: {} }]) await withStore(m, script, async (r) => {
			r.writer!.close();
			r.writer = null;
			rmSync(r.gateway, { recursive: true, force: true });
			strictEqual(await r.store.copy(PINNED, NEW), null);
			deepStrictEqual([r.manifest().schema, r.manifest().files], [0, {}]);
			mkdirSync(r.gateway, { recursive: true });
			if (died) {
				writeFileSync(join(r.deps.folder, r.folders()[0]!, "manifest.json"), JSON.stringify({ ...r.manifest(), state: "restoring" }));
				writeFileSync(`${r.db}.putback`, "");
				strictEqual(r.store.interrupted(), true);
			} else openWriter(r.db, made).close();
			const back = await m.store.engineStore({ ...r.deps, start: async () => null }).putBack(PINNED, NEW, true);
			ok(back.note?.includes("put back") && !back.note.includes("not put back"), String(back.note));
			deepStrictEqual([readdirSync(r.gateway).filter((name) => name.startsWith("gateway.sqlite")), r.manifest().state], [[], "done"]);
		});
	} },
	{ name: "a-store-the-new-engine-left-unreadable-goes-back", run: async (m) => {
		await withStore(m, {}, async (r) => {
			await r.store.copy(PINNED, NEW);
			r.writer!.close();
			r.writer = null;
			for (const name of ["-wal", "-shm"]) rmSync(`${r.db}${name}`, { force: true });
			writeFileSync(r.db, "this is not a database ".repeat(400));
			const back = await r.store.putBack(PINNED, NEW, true);
			ok(back.note?.includes("put back") && !back.note.includes("not put back"), String(back.note));
			deepStrictEqual([read(r.db), r.manifest().state], [{ schema: 14, rows: ["one"] }, "done"]);
		});
	} },
	{ name: "the-same-engine-needs-no-copy-and-a-store-folder-that-cannot-be-told-refuses-the-update", run: async (m) => {
		await withStore(m, { support: {} }, async (r) => {
			strictEqual(await r.store.copy(PINNED, OLD), null);
			deepStrictEqual([r.events, r.folders()], [[], []]);
			ok((await m.store.engineStore({ ...r.deps, store: () => { throw new Error("no store folder"); } }).copy(PINNED, NEW))?.includes("no store folder"));
		});
	} },
	{ name: "the-check-of-a-copy-takes-one-without-a-wal-and-refuses-one-whose-wal-stays", run: async (m) => {
		await withStore(m, {}, async (r) => {
			const plain = join(r.dir, "plain");
			mkdirSync(plain);
			const db = new Database(join(plain, "gateway.sqlite"));
			db.exec("PRAGMA journal_mode = DELETE; CREATE TABLE t (v TEXT); PRAGMA user_version = 14");
			db.close();
			strictEqual(m.store.checkCopy(plain), 14);
			// A reader of an earlier state keeps the WAL from being folded in.
			const reader = new Database(r.db);
			try {
				reader.exec("BEGIN");
				reader.query("SELECT count(*) FROM t").get();
				r.insert("later");
				throws(() => m.store.checkCopy(r.gateway), /wal_checkpoint/);
			} finally {
				reader.close();
			}
		});
	} },
	{ name: "the-process-and-open-file-lists-name-only-what-they-prove", run: (m) => {
		const root = "/h/omo";
		const ps = [`  11 bun ${root}/${OLD}/node_modules/omo-ai/bin/omo.js --mode rpc`, `12 bun ${root}/${NEW}/node_modules/omo-ai/bin/omo.js`,
			"13 bun /g/install/node_modules/omo-ai/bin/omo.js", `14 less ${root}/${OLD}/README.md`, `15 bun ${root}/${NEW}.2/node_modules/omo-ai/bin/omo.js`, "bad"].join("\n");
		deepStrictEqual(m.store.engineProcesses(ps, [root], null), [11, 12, 15]);
		deepStrictEqual(m.store.engineProcesses(ps, [root], NEW), [12]);
		const lsof = (code: number, out: string, err = "") => m.store.openedBy(["/s"], () => ({ code, out, err }));
		deepStrictEqual(lsof(0, "7\n"), [7]);
		deepStrictEqual([lsof(0, "7\n9\n"), lsof(1, "7\n"), lsof(1, ""), lsof(1, "", "status error"), lsof(2, "")], [[7, 9], [7], [], null, null]);
		strictEqual(m.store.openedBy(["/s"], () => null), null);
		deepStrictEqual(m.store.openedBy([], () => { throw new Error("not asked"); }), []);
	} },
	{ name: "bug829-only-what-runs-a-file-of-the-engine-folder-is-stopped-with-the-engine", run: (m) => {
		for (const [name, command] of Object.entries(engineCommands("/h/omo", OLD))) {
			for (const engine of [null, OLD]) deepStrictEqual(m.store.engineProcesses(`  7 ${command}`, ["/h/omo"], engine), [7], name);
			deepStrictEqual(m.store.engineProcesses(`  7 ${command}`, ["/h/omo"], NEW), [], name);
			deepStrictEqual(m.store.engineProcesses(`  7 ${command}`, ["/link/omo", "/h/omo"], null), [7], name);
		}
		for (const [name, command] of Object.entries(otherCommands("/h/omo", OLD))) deepStrictEqual(m.store.engineProcesses(`  7 ${command}`, ["/h/omo"], null), [], name);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	"export function copyQuiet(", "export function checkCopy(", "function parseManifest(", "export function engineStore(",
	"export function openedBy(", "export function engineProcesses(",
].map((anchor) => ({ file: "src/update/engine-store.ts", anchor }));

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	store: await import(join(src, "update", "engine-store.ts")) as Modules["store"],
	text: await import(join(src, "server-text.ts")) as Modules["text"],
});

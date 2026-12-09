import { deepStrictEqual, match, notStrictEqual, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Files from "../../src/agent/files.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

type Modules = typeof Files;
export const BASE = "---\nname: Interviewer\ndescription: Practice\nfuture: { keep: true }\n---\nRole\n";
/** BASE as the store writes it: a definition without a schema is saved with `schema: 1` as its first field. */
export const SAVED = BASE.replace("---\n", "---\nschema: 1\n");
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/files.ts", anchor: 'if (!inside(realpathSync(existing)))', lines: 1 },
	{ file: "src/agent/files.ts", anchor: "private folder(" },
	{ file: "src/agent/files.ts", anchor: "private saveFile(" },
	{ file: "src/agent/files.ts", anchor: "restore(entry:" },
	{ file: "src/agent/files.ts", anchor: "list(): readonly", lines: 4 },
	{ file: "src/agent/files.ts", anchor: "function withSchema(", lines: 10 },
];

export function fixture(m: Modules, run: (store: Files.AgentFileStore, home: string) => void): void {
	const home = mkdtempSync(join(tmpdir(), "zgw-agent-files-"));
	try {
		run(new m.AgentFileStore({ ZIGMINI_HOME: home }), home);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "missing-schema-is-written-as-1", run(m) {
		fixture(m, (store) => {
			// Given a definition without a schema; when it is created and saved again.
			const id = store.create(BASE);
			// Then the file on disk starts with schema 1 and the rest stays byte for byte.
			strictEqual(readFileSync(join(store.root, id, "agent.md"), "utf8"), SAVED);
			store.save(id, BASE.replace("Role", "Changed"));
			strictEqual(store.read(id).source, SAVED.replace("Role", "Changed"));
			// And an explicit schema 1 is kept as written.
			const explicit = "---\nname: A\nschema: 1\ndescription: B\n---\n";
			store.save(id, explicit);
			strictEqual(store.read(id).source, explicit);
			// And a block frontmatter keeps its comment lines: the schema line is inserted, never re-serialized.
			const commented = store.create("---\n# note\nname: A\ndescription: B\n---\nRole\n");
			strictEqual(readFileSync(join(store.root, commented, "agent.md"), "utf8"), "---\nschema: 1\n# note\nname: A\ndescription: B\n---\nRole\n");
			// And a flow-map frontmatter, which cannot take a leading line, is re-serialized with schema 1 and its values.
			const flow = store.create("---\n{name: Flow, description: Map}\n---\nRole\n");
			const written = store.read(flow);
			deepStrictEqual([written.fields.schema, written.fields.name, written.fields.description], [1, "Flow", "Map"]);
			match(readFileSync(join(store.root, flow, "agent.md"), "utf8"), /^---\r?\nschema: 1\r?\n/);
		});
	} },
	{ name: "pre-rename-personas-folder-of-a-test-install-is-migrated", run(m) {
		const home = mkdtempSync(join(tmpdir(), "zgw-agent-files-"));
		try {
			// Given a test-install home that still has the pre-rename personas/ folder with a definition.
			mkdirSync(join(home, "personas", "aaaaaaaa"), { recursive: true });
			writeFileSync(join(home, "personas", "aaaaaaaa", "persona.md"), BASE);
			// When the agent store opens that home.
			const store = new m.AgentFileStore({ ZIGMINI_HOME: home });
			// Then it lists the migrated agent and preserves its definition.
			strictEqual(store.root.endsWith("/agents"), true);
			deepStrictEqual(store.list().map((entry) => entry.id), ["aaaaaaaa"]);
			strictEqual(store.read("aaaaaaaa").source, BASE);
			// And a dot folder inside agents/ holding a valid definition is never listed as an agent.
			mkdirSync(join(store.root, ".hidden"), { recursive: true });
			writeFileSync(join(store.root, ".hidden", "agent.md"), BASE);
			deepStrictEqual(store.list().map((entry) => entry.id), ["aaaaaaaa"]);
			const id = store.create(BASE);
			deepStrictEqual(store.list().map((entry) => entry.id).sort(), ["aaaaaaaa", id].sort());
			strictEqual(existsSync(join(home, "personas")), true);
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	} },
	{ name: "history-retains-exactly-newest-twenty", run(m) {
		fixture(m, (store) => {
			// Given an existing agent.
			const id = store.create(BASE);
			// When 25 revisions are saved without waiting for the clock.
			for (let n = 1; n <= 25; n++) store.save(id, BASE.replace("Role", `Revision ${n}`));
			// Then exactly the most recent 20 previous definitions remain.
			const history = join(store.root, id, "history");
			const names = readdirSync(history).sort();
			strictEqual(names.length, 20);
			deepStrictEqual(names.map((name) => readFileSync(join(history, name), "utf8")),
				Array.from({ length: 20 }, (_, n) => SAVED.replace("Role", `Revision ${n + 5}`)));
			for (const name of names) match(name, /^\d{4}-\d\d-\d\dT.*Z\.md$/);
			strictEqual(store.read(id).body, "Revision 25\n");
		});
	} },
	{ name: "clone-copies-only-definition-source-and-memory", run(m) {
		fixture(m, (store) => {
			// Given source documents, notes, sessions, history and memory.
			const id = store.create(BASE);
			const folder = join(store.root, id);
			mkdirSync(join(folder, "knowledge/source/nested"));
			writeFileSync(join(folder, "knowledge/source/nested/input.txt"), "original");
			writeFileSync(join(folder, "knowledge/MEMORY.md"), "remember");
			writeFileSync(join(folder, "knowledge/notes/daily/2026-10-30.md"), "private notes");
			writeFileSync(join(folder, "knowledge/outputs/report.md"), "result");
			writeFileSync(join(folder, "session.jsonl"), "session");
			store.save(id, BASE);
			// When the agent is cloned.
			const clone = store.clone(id);
			// Then the exact allowed copy set exists, with fresh empty notes.
			notStrictEqual(clone, id);
			deepStrictEqual(store.list().map((entry) => entry.id).sort(), [id, clone].sort());
			strictEqual(store.read(clone).fields.name, "Interviewer copy");
			deepStrictEqual(store.read(clone).fields.future, { keep: true });
			strictEqual(store.read(clone).body, "Role\n");
			const cloned = join(store.root, clone);
			deepStrictEqual(readdirSync(cloned).sort(), ["agent.md", "knowledge"]);
			deepStrictEqual(readdirSync(join(cloned, "knowledge")).sort(), ["MEMORY.md", "notes", "outputs", "source"]);
			deepStrictEqual(readdirSync(join(cloned, "knowledge/outputs")), []);
			deepStrictEqual(readdirSync(join(cloned, "knowledge/notes")), ["daily"]);
			deepStrictEqual(readdirSync(join(cloned, "knowledge/notes/daily")), []);
			strictEqual(readFileSync(join(cloned, "knowledge/source/nested/input.txt"), "utf8"), "original");
			strictEqual(readFileSync(join(cloned, "knowledge/MEMORY.md"), "utf8"), "remember");
			writeFileSync(join(cloned, "knowledge/source/nested/input.txt"), "changed");
			strictEqual(readFileSync(join(folder, "knowledge/source/nested/input.txt"), "utf8"), "original");
		});
	} },
	{ name: "trash-restores-original-folder-and-refuses-conflicts", run(m) {
		fixture(m, (store) => {
			// Given an agent with retained content.
			const id = store.create(BASE);
			writeFileSync(join(store.root, id, "knowledge/MEMORY.md"), "retained");
			// When trashed, then restored over a conflicting id, then restored normally.
			const entry = store.trash(id);
			match(entry, new RegExp(`^${id}-.*Z$`));
			deepStrictEqual(store.list(), []);
			mkdirSync(join(store.root, id));
			throws(() => store.restore(entry), /already exists/);
			strictEqual(existsSync(join(store.root, ".trash", entry, "agent.md")), true);
			// Remove only the empty conflict fixture, not production content.
			rmSync(join(store.root, id), { recursive: true });
			strictEqual(store.restore(entry), id);
			// Then the original definition and memory survive the round trip.
			strictEqual(store.read(id).source, SAVED);
			strictEqual(readFileSync(join(store.root, id, "knowledge/MEMORY.md"), "utf8"), "retained");
		});
	} },
	// Todo 30: only a missing definition is saved as new; any other read failure stops the save. An I/O error on the read of a file the
	// write could still replace (injected at the store's own read) must not turn into a new file without its history snapshot.
	{ name: "a-definition-whose-read-fails-is-never-replaced", run(m) {
		fixture(m, (store) => {
			const id = store.create(BASE);
			const file = join(store.root, id, "agent.md");
			const failing = Object.assign(new Error("EIO: i/o error, read"), { code: "EIO" });
			// save() reads every definition first (list); the injected failure is for saveFile's own read of the file it replaces.
			const inner = store as unknown as { readBytes: (...args: unknown[]) => unknown; saveFile: (path: string, source: string) => void };
			inner.readBytes = () => { throw failing; };
			throws(() => inner.saveFile(file, SAVED.replace("Role", "Changed")), (error: unknown) => error === failing);
			strictEqual(readFileSync(file, "utf8"), SAVED);
		});
	} },
	{ name: "symlink-escape-and-traversal-are-rejected", run(m) {
		fixture(m, (store, home) => {
			// Given a definition symlink to a sibling outside the agents root.
			const id = store.create(BASE);
			const outside = join(home, "outside");
			mkdirSync(outside);
			writeFileSync(join(outside, "agent.md"), BASE);
			const file = join(store.root, id, "agent.md");
			rmSync(file);
			symlinkSync(join(outside, "agent.md"), file);
			// When reads or saves attempt to follow it, then no outside bytes change.
			throws(() => store.read(id), /escapes/);
			throws(() => store.save(id, BASE.replace("Role", "Changed")), /escapes/);
			for (const invalid of ["../outside", "/outside", ".trash", "1234567g", ""]) throws(() => store.read(invalid), /id/);
			throws(() => store.restore("../outside"), /entry/);
			// And an archive entry that is a dangling link is refused as a path before the folder move and stays archived.
			const dangling = "0badc0de-2026-01-04T00:00:00.000Z";
			mkdirSync(join(store.root, ".trash"), { recursive: true });
			symlinkSync(join(store.root, ".trash", "missing-target"), join(store.root, ".trash", dangling));
			throws(() => store.restore(dangling), /Dangling agent symlink/);
			deepStrictEqual([existsSync(join(store.root, "0badc0de")), readdirSync(join(store.root, ".trash")).includes(dangling)], [false, true]);
			strictEqual(readFileSync(join(outside, "agent.md"), "utf8"), BASE);
		});
	} },
	{ name: "defaults-history-and-hidden-directories-stay-separate", run(m) {
		fixture(m, (store) => {
			// Given common defaults and an active agent.
			const defaults = "---\nnotify: false\n---\nCommon\n";
			strictEqual(store.readDefaults(), undefined);
			store.saveDefaults(defaults);
			const id = store.create(BASE);
			mkdirSync(join(store.root, ".trash"));
			// When defaults are edited repeatedly.
			for (let n = 1; n <= 22; n++) store.saveDefaults(defaults.replace("Common", `Common ${n}`));
			// Then only defaults history is pruned and listing contains only the agent.
			const history = join(store.root, ".history");
			const names = readdirSync(history).sort();
			strictEqual(names.length, 20);
			strictEqual(readFileSync(join(history, names[0] ?? ""), "utf8"), defaults.replace("Common", "Common 2"));
			strictEqual(store.readDefaults()?.body, "Common 22\n");
			deepStrictEqual(store.list().map((entry) => entry.id), [id]);
			strictEqual(existsSync(join(store.root, id, "history")), false);
		});
	} },
];

export async function load(src: string): Promise<Modules> {
	return import(join(src, "agent/files.ts"));
}

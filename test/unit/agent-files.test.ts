import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as files from "../../src/agent/files.ts";
import { runtimePaths } from "../../src/runtime/paths.ts";
import { BASE, fixture, GUARDS, SAVED } from "./agent-files.guards.ts";

for (const guard of GUARDS) test(`agent files guard: ${guard.name}`, () => guard.run(files));

test("save rejects self and missing collaboration targets before changing the definition", () => {
	fixture(files, store => {
		// Given: two stable agents and an unchanged source.
		const a = store.create(BASE), b = store.create(BASE);
		const target = (id: string) => BASE.replace("---\nRole", `collaboration: { targets: [${JSON.stringify(id)}] }\n---\nRole`);
		// When: each invalid selector crosses the existing save boundary.
		for (const id of [a, "00000000"]) expect(() => store.save(a, target(id))).toThrow("self or unknown agent");
		// Then: neither the source nor the peer's reverse permission changed.
		expect(store.read(a).source).toBe(SAVED);
		expect(store.read(b).fields.collaboration).toBeUndefined();
	});
});

test("saving a directed target does not grant the reverse direction", () => {
	fixture(files, store => {
		// Given: two agents with no peer permissions.
		const a = store.create(BASE), b = store.create(BASE);
		// When: A grants only its B target.
		store.save(a, BASE.replace("---\nRole", `collaboration: { targets: [${JSON.stringify(b)}] }\n---\nRole`));
		// Then: the exact target persists and B remains unchanged.
		expect(store.read(a).fields.collaboration).toEqual({ targets: [b] });
		expect(store.read(b).fields.collaboration).toBeUndefined();
	});
});

test("defaults cannot introduce an inherited self target", () => {
	fixture(files, store => {
		// Given: an agent that inherits package defaults.
		const a = store.create(BASE);
		// When: defaults would direct that agent to itself.
		expect(() => store.saveDefaults(`---\ncollaboration: { targets: [${JSON.stringify(a)}] }\n---\n`)).toThrow("self or unknown agent");
		// Then: no invalid defaults file is saved.
		expect(store.readDefaults()).toBeUndefined();
	});
});

test("creates a short stable id and empty knowledge layout in the configured home", () => {
	fixture(files, (store, home) => {
		// Given a temp runtime home.
		expect(store.root).toBe(realpathSync(runtimePaths({ ZIGMINI_HOME: home }).agents));
		// When an agent is created.
		const id = store.create(BASE);
		// Then the definition is kept byte for byte after the schema line, and all initial knowledge folders exist.
		expect(id).toMatch(/^[a-f0-9]{8}$/);
		expect(store.read(id).source).toBe(SAVED);
		expect(readdirSync(join(store.root, id, "knowledge/source"))).toEqual([]);
		expect(readdirSync(join(store.root, id, "knowledge/notes/daily"))).toEqual([]);
		expect(readFileSync(join(store.root, id, "knowledge/MEMORY.md"), "utf8")).toBe("");
	});
});

test("a save without a schema is recorded as schema 1, and other versions are still refused", () => {
	fixture(files, (store) => {
		// Given definitions without a schema, in block and flow style.
		const id = store.create(BASE);
		const flow = store.create("---\n{ name: Flow, description: Map }\n---\nBody\n");
		// Then both files carry schema 1 and keep every other field and the body.
		expect(store.read(id).source).toBe(SAVED);
		expect(store.read(flow).fields).toEqual({ schema: 1, name: "Flow", description: "Map" });
		expect(store.read(flow).body).toBe("Body\n");
		// And schema 2 is refused on create and save without touching the file.
		expect(() => store.create(BASE.replace("---\n", "---\nschema: 2\n"))).toThrow(/schema/);
		expect(() => store.save(id, BASE.replace("---\n", "---\nschema: 2\n"))).toThrow(/schema/);
		expect(store.read(id).source).toBe(SAVED);
	});
});

test("listing omits missing and invalid definitions while preserving healthy agents", () => {
	fixture(files, (store) => {
		// Given healthy, incomplete and invalid agent folders.
		const healthy = store.create(BASE);
		mkdirSync(join(store.root, "abcdef12"));
		const invalid = store.create(BASE);
		writeFileSync(join(store.root, invalid, "agent.md"), "invalid");
		// When listing the real store, then only the healthy definition is returned.
		expect(store.list().map((entry) => entry.id)).toEqual([healthy]);
	});
});

test("rejects malformed definitions before creating or updating files", () => {
	fixture(files, (store) => {
		// Given an existing valid agent.
		const id = store.create(BASE);
		// When malformed definitions or defaults cross the store boundary.
		expect(() => store.create("invalid")).toThrow(/frontmatter/);
		expect(() => store.save(id, "invalid")).toThrow(/frontmatter/);
		expect(() => store.saveDefaults(BASE)).toThrow(/defaults/);
		// Then the agent and its history are unchanged.
		expect(store.read(id).source).toBe(SAVED);
		expect(readdirSync(join(store.root, id)).sort()).toEqual(["agent.md", "knowledge"]);
		expect(existsSync(join(store.root, "defaults.md"))).toBe(false);
	});
});

test("rejects symlinked history before modifying outside content", () => {
	fixture(files, (store, home) => {
		// Given a history directory symlink that escapes the root.
		const id = store.create(BASE);
		mkdirSync(join(home, "outside"));
		symlinkSync(join(home, "outside"), join(store.root, id, "history"));
		// When saving, then reject without writing a snapshot or definition.
		expect(() => store.save(id, BASE.replace("Role", "Changed"))).toThrow(/escapes/);
		expect(readdirSync(join(home, "outside"))).toEqual([]);
		expect(store.read(id).source).toBe(SAVED);
	});
});

test("rejects nested source symlinks before allocating a clone", () => {
	fixture(files, (store, home) => {
		// Given a source file linked outside the root.
		const id = store.create(BASE);
		writeFileSync(join(home, "outside.txt"), "outside");
		symlinkSync(join(home, "outside.txt"), join(store.root, id, "knowledge/source/link"));
		// When cloning, then reject without creating a partial agent.
		expect(() => store.clone(id)).toThrow(/escapes/);
		expect(store.list().map((entry) => entry.id)).toEqual([id]);
	});
});

test("rejects dangling definition links and linked agent directories", () => {
	fixture(files, (store, home) => {
		// Given a dangling definition symlink.
		const id = store.create(BASE);
		const definition = join(store.root, id, "agent.md");
		rmSync(definition);
		symlinkSync(join(home, "missing.md"), definition);
		// When saving, then the dangling target cannot become an outside file.
		expect(() => store.save(id, BASE)).toThrow(/symlink/);
		expect(existsSync(join(home, "missing.md"))).toBe(false);
		mkdirSync(join(home, "outside"));
		symlinkSync(join(home, "outside"), join(store.root, "abcdef12"));
		expect(() => store.read("abcdef12")).toThrow(/escapes/);
	});
});

test("preserves unrelated history files while pruning only timestamp snapshots", () => {
	fixture(files, (store) => {
		// Given a non-snapshot file in history.
		const id = store.create(BASE);
		mkdirSync(join(store.root, id, "history"));
		writeFileSync(join(store.root, id, "history/readme.txt"), "keep");
		// When revisions exceed the history limit.
		for (let n = 0; n < 21; n++) store.save(id, BASE);
		// Then only timestamp snapshots count toward retention.
		expect(readdirSync(join(store.root, id, "history"))).toHaveLength(21);
		expect(readFileSync(join(store.root, id, "history/readme.txt"), "utf8")).toBe("keep");
	});
});

test("history names remain unique after reopening the store", () => {
	fixture(files, (store, home) => {
		// Given an existing history snapshot from another store instance.
		const id = store.create(BASE);
		store.save(id, BASE.replace("Role", "First"));
		// When another instance saves the next revision.
		new files.AgentFileStore({ ZIGMINI_HOME: home }).save(id, BASE.replace("Role", "Second"));
		// Then both previous definitions remain.
		const history = join(store.root, id, "history");
		expect(readdirSync(history).sort().map((name) => readFileSync(join(history, name), "utf8")))
			.toEqual([SAVED, SAVED.replace("Role", "First")]);
	});
});

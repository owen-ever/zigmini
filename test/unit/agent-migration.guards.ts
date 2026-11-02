import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Database } from "bun:sqlite";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

interface Modules {
	readonly store: typeof import("../../src/store.ts");
	readonly files: typeof import("../../src/agent/files.ts");
}

const SOURCE = "---\nname: Legacy\ndescription: Retained\n---\nRole\n";

export async function load(src: string): Promise<Modules> {
	return { store: await import(join(src, "store.ts")), files: await import(join(src, "agent/files.ts")) };
}

/** Keep the entire isolated fixture in macOS Trash, never delete its contents. */
function fixture(run: (home: string) => void): void {
	const home = mkdtempSync(join(tmpdir(), "zgw-agent-migration-"));
	try {
		run(home);
	} finally {
		const trash = join(homedir(), ".Trash");
		mkdirSync(trash, { recursive: true });
		renameSync(home, join(trash, basename(home)));
	}
}

function oldDatabase(home: string): void {
	const db = new Database(join(home, "gateway.sqlite"));
	try {
		db.exec(`CREATE TABLE conversations (
			id TEXT PRIMARY KEY, title TEXT NOT NULL, thread_id TEXT, created_at TEXT NOT NULL,
			persona_id TEXT, hidden INTEGER NOT NULL DEFAULT 0
		);
		INSERT INTO conversations VALUES ('legacy', 'Legacy', 'thread-old', '2020-01-01', 'aaaaaaaa', 0);`);
	} finally {
		db.close();
	}
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/store.ts", anchor: 'if (columns.some((c) => c.name === "persona_id"))' },
	{ file: "src/store.ts", anchor: "createConversation(id: string" },
	{ file: "src/agent/files.ts", anchor: "migrateLegacyAgentFiles(this.root);", lines: 1 },
	{ file: "src/agent/legacy-files.ts", anchor: "export function migrateLegacyAgentFiles" },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "old-install-conversation-and-definition-are-visible-after-open", run(m) {
		fixture((home) => {
			// Given an old database and the matching pre-rename definition.
			oldDatabase(home);
			mkdirSync(join(home, "personas/aaaaaaaa"), { recursive: true });
			writeFileSync(join(home, "personas/aaaaaaaa/persona.md"), SOURCE);
			// When both stores open the isolated installation.
			const store = new m.store.Store(home);
			try {
				const files = new m.files.AgentFileStore({ ZIGMINI_HOME: home });
				// Then the conversation binding and definition are visible through public reads.
				deepStrictEqual({
					bindings: store.listConversations().map((row) => [row.id, row.agentId]),
					agents: files.list().map((entry) => [entry.id, entry.definition.source]),
				}, { bindings: [["legacy", "aaaaaaaa"]], agents: [["aaaaaaaa", SOURCE]] });
			} finally {
				store.close();
			}
		});
	} },
	{ name: "database-reopen-preserves-legacy-values-and-existing-bindings", run(m) {
		fixture((home) => {
			// Given legacy, ordinary, hidden and already-bound rows.
			oldDatabase(home);
			const old = new Database(join(home, "gateway.sqlite"));
			old.exec(`ALTER TABLE conversations ADD COLUMN agent_id TEXT;
				INSERT INTO conversations VALUES ('ordinary', 'Ordinary', NULL, '2020-01-02', NULL, 0, NULL);
				INSERT INTO conversations VALUES ('bound', 'Bound', NULL, '2020-01-03', 'bbbbbbbb', 0, 'cccccccc');
				INSERT INTO conversations VALUES ('hidden', 'Hidden', NULL, '2020-01-04', 'dddddddd', 1, NULL);`);
			old.close();
			// When the same database opens twice.
			for (let pass = 0; pass < 2; pass++) {
				const store = new m.store.Store(home);
				try {
					// Then migration retains all values and respects existing bindings and visibility.
					deepStrictEqual(store.listConversations().map((row) => [row.id, row.agentId]),
						[["legacy", "aaaaaaaa"], ["ordinary", null], ["bound", "cccccccc"], ["hidden", "dddddddd"]]);
					strictEqual(store.listConversations(false).length, 3);
				} finally { store.close(); }
			}
			const db = new Database(join(home, "gateway.sqlite"), { readonly: true });
			try {
				deepStrictEqual(db.query("SELECT id, persona_id FROM conversations ORDER BY id").all(),
					[{ id: "bound", persona_id: "bbbbbbbb" }, { id: "hidden", persona_id: "dddddddd" },
						{ id: "legacy", persona_id: "aaaaaaaa" }, { id: "ordinary", persona_id: null }]);
			} finally { db.close(); }
		});
	} },
	{ name: "database-collisions-retain-both-rows-without-duplicate-binding", run(m) {
		fixture((home) => {
			// Given an existing hidden binding and two legacy rows for another id.
			oldDatabase(home);
			const old = new Database(join(home, "gateway.sqlite"));
			old.exec(`ALTER TABLE conversations ADD COLUMN agent_id TEXT;
				INSERT INTO conversations VALUES ('existing', 'Existing', NULL, '2020-01-02', NULL, 1, 'aaaaaaaa');
				INSERT INTO conversations VALUES ('pair-one', 'One', NULL, '2020-01-03', 'bbbbbbbb', 0, NULL);
				INSERT INTO conversations VALUES ('pair-two', 'Two', NULL, '2020-01-04', 'bbbbbbbb', 0, NULL);`);
			old.close();
			// When migration is retried.
			for (let pass = 0; pass < 2; pass++) {
				const store = new m.store.Store(home);
				try {
					// Then no row is deleted and only one row owns each agent.
					const rows = store.listConversations();
					strictEqual(rows.length, 4);
					strictEqual(store.getConversation("legacy")?.agentId, null);
					strictEqual(store.getConversation("existing")?.agentId, "aaaaaaaa");
					strictEqual(rows.filter((row) => row.agentId === "bbbbbbbb").length, 1);
				} finally { store.close(); }
			}
		});
	} },
	{ name: "second-conversation-is-refused-including-hidden-agent-bindings", run(m) {
		fixture((home) => {
			const store = new m.store.Store(home);
			try {
				// Given an agent conversation, visible or hidden.
				store.createConversation("original", "Original", "aaaaaaaa");
				for (const hidden of [false, true]) {
					store.setConversationHidden("original", hidden);
					// When another conversation attempts to use its agent id.
					// Then creation fails without losing or replacing the original.
					throws(() => store.createConversation("second", "Second", "aaaaaaaa"), /agent_conversation_exists/);
					strictEqual(store.getConversation("second"), null);
					strictEqual(store.getConversation("original")?.title, "Original");
				}
				strictEqual(store.createConversation("other", "Other", "bbbbbbbb").agentId, "bbbbbbbb");
				strictEqual(store.createConversation("plain", "Plain").agentId, null);
				strictEqual(store.createConversation("plain-two", "Plain two").agentId, null);
			} finally { store.close(); }
		});
	} },
	{ name: "folders-defaults-history-and-trash-move-with-byte-preserved-definitions", run(m) {
		fixture((home) => {
			// Given an old tree including active history, common history and archived agents.
			const old = join(home, "personas");
			const archived = ".trash/bbbbbbbb-2026-10-30T00:00:00.000Z";
			for (const folder of ["aaaaaaaa/history", ".history", archived]) mkdirSync(join(old, folder), { recursive: true });
			for (const file of ["aaaaaaaa/persona.md", `${archived}/persona.md`]) writeFileSync(join(old, file), SOURCE);
			for (const file of ["defaults.md", "aaaaaaaa/history/revision.md", ".history/revision.md"]) writeFileSync(join(old, file), "retained");
			// When the file store opens twice.
			for (let pass = 0; pass < 2; pass++) {
				const files = new m.files.AgentFileStore({ ZIGMINI_HOME: home });
				// Then all content survives, filenames change, and the old root remains empty.
				strictEqual(files.read("aaaaaaaa").source, SOURCE);
				strictEqual(readFileSync(join(files.root, archived, "agent.md"), "utf8"), SOURCE);
				for (const file of ["defaults.md", "aaaaaaaa/history/revision.md", ".history/revision.md"])
					strictEqual(readFileSync(join(files.root, file), "utf8"), "retained");
				strictEqual(existsSync(join(files.root, "aaaaaaaa/persona.md")), false);
				strictEqual(existsSync(join(files.root, archived, "persona.md")), false);
				deepStrictEqual(readdirSync(old).sort(), [".history", ".trash"]);
				deepStrictEqual(readdirSync(join(old, ".history")), []);
				deepStrictEqual(readdirSync(join(old, ".trash")), []);
			}
		});
	} },
	{ name: "colliding-files-and-directories-stay-at-their-original-location", run(m) {
		fixture((home) => {
			// Given collisions in every supported location and both definition names in a movable folder.
			const names = ["aaaaaaaa/persona.md", "defaults.md", ".history/revision.md", ".trash/bbbbbbbb/persona.md"];
			for (const root of ["personas", "agents"]) {
				for (const folder of ["aaaaaaaa", ".history", ".trash/bbbbbbbb"]) mkdirSync(join(home, root, folder), { recursive: true });
				for (const file of names) writeFileSync(join(home, root, file), root);
			}
			mkdirSync(join(home, "personas/cccccccc"));
			writeFileSync(join(home, "personas/cccccccc/persona.md"), "old-definition");
			writeFileSync(join(home, "personas/cccccccc/agent.md"), SOURCE);
			// When migration runs twice.
			for (let pass = 0; pass < 2; pass++) {
				const files = new m.files.AgentFileStore({ ZIGMINI_HOME: home });
				// Then neither side is overwritten and the existing new-name definition wins.
				for (const root of ["personas", "agents"])
					for (const file of names) strictEqual(readFileSync(join(home, root, file), "utf8"), root);
				strictEqual(files.read("cccccccc").source, SOURCE);
				strictEqual(readFileSync(join(files.root, "cccccccc/persona.md"), "utf8"), "old-definition");
			}
		});
	} },
	{ name: "unknown-entries-and-archive-container-collisions-remain-untouched", run(m) {
		fixture((home) => {
			// Given unknown legacy entries and non-directory destinations for archive containers.
			for (const folder of ["personas/unrecognized", "personas/.history", "personas/.trash", "agents"])
				mkdirSync(join(home, folder), { recursive: true });
			for (const file of ["personas/eeeeeeee", "personas/defaults.txt", "personas/.history/revision.md",
				"personas/.trash/entry", "agents/.history", "agents/.trash"]) writeFileSync(join(home, file), "retained");
			// When the file store opens.
			new m.files.AgentFileStore({ ZIGMINI_HOME: home });
			// Then migration neither moves unknown entries nor modifies container collisions.
			deepStrictEqual(readdirSync(join(home, "personas")).sort(),
				[".history", ".trash", "defaults.txt", "eeeeeeee", "unrecognized"]);
			for (const file of ["personas/eeeeeeee", "personas/defaults.txt", "personas/.history/revision.md",
				"personas/.trash/entry", "agents/.history", "agents/.trash"])
				strictEqual(readFileSync(join(home, file), "utf8"), "retained");
		});
	} },
	{ name: "symlinks-cannot-claim-an-existing-destination-or-escape-the-home", run(m) {
		fixture((home) => {
			// Given a dangling destination and archive links outside their containers.
			for (const folder of ["personas/aaaaaaaa", "personas/.history", "personas/.trash", "agents", "outside"])
				mkdirSync(join(home, folder), { recursive: true });
			writeFileSync(join(home, "personas/aaaaaaaa/persona.md"), SOURCE);
			symlinkSync(join(home, "missing"), join(home, "agents/aaaaaaaa"));
			symlinkSync(join(home, "outside"), join(home, "agents/.trash"));
			symlinkSync(join(home, "outside"), join(home, "personas/.history/linked"));
			// When migration opens the store.
			new m.files.AgentFileStore({ ZIGMINI_HOME: home });
			// Then the legacy definition and links remain, with no writes outside the root.
			strictEqual(readFileSync(join(home, "personas/aaaaaaaa/persona.md"), "utf8"), SOURCE);
			deepStrictEqual(readdirSync(join(home, "personas/.history")), ["linked"]);
			deepStrictEqual(readdirSync(join(home, "outside")), []);
		});
	} },
	{ name: "non-directory-legacy-root-is-left-untouched", run(m) {
		fixture((home) => {
			// Given a file instead of a legacy root.
			writeFileSync(join(home, "personas"), "retained");
			// When migration opens the store.
			const files = new m.files.AgentFileStore({ ZIGMINI_HOME: home });
			// Then the file survives and agents remain empty.
			strictEqual(readFileSync(join(home, "personas"), "utf8"), "retained");
			deepStrictEqual(files.list(), []);
		});
	} },
];

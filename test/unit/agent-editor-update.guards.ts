import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type * as Agents from "../../web/agents.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests of the open editor's answer to agent.updated (ledger gap T11-A4, agent-collaboration-292). They take
// web/agents.js as a parameter so test/mutation/agent-editor-update.test.ts can run them against mutated copies; node:assert
// is used so a killed mutant does not fail the test.

export interface Modules { readonly agents: typeof Agents }

const ROOT = join(import.meta.dir, "../..");
const open = (overrides: Record<string, unknown> = {}) => ({ kind: "agent", id: "aaaaaaaa", definitionSha: "sha-1", dirty: false, ...overrides });
const update = (overrides: Record<string, unknown> = {}) => ({ id: "aaaaaaaa", convId: "c1", name: "요약가", definitionSha: "sha-2", ...overrides });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-definition-changed-elsewhere-reloads-an-untouched-editor-and-warns-an-edited-one", run: ({ agents: m }) => {
		strictEqual(m.editorUpdateAction(open(), update()), "reload");
		strictEqual(m.editorUpdateAction(open({ dirty: true }), update()), "changed");
		const detail = { id: "aaaaaaaa", definitionSha: "sha-1", source: "---\nname: 요약가\n---\n본문\n", registry: [] };
		strictEqual(m.editorUpdateAction(m.editorState(detail, "agent"), update()), "reload");
		strictEqual(m.editorUpdateAction(m.editorState(detail, "agent"), update({ definitionSha: "sha-1" })), null);
	} },
	{ name: "only-a-changed-sha-of-the-open-agent-moves-the-editor", run: ({ agents: m }) => {
		const cases: [string, unknown, unknown][] = [
			["same sha", open(), update({ definitionSha: "sha-1" })],
			["another agent", open(), update({ id: "bbbbbbbb" })],
			["hidden agent", open(), update({ hidden: true })],
			["no sha", open(), update({ definitionSha: undefined })],
			["sha not text", open(), update({ definitionSha: 7 })],
			["new-agent editor", open({ kind: "new", id: null }), update({ id: null })],
			["defaults editor", open({ kind: "defaults" }), update()],
			["no editor", null, update()],
			["no data", open(), null],
			["data not an object", open(), "aaaaaaaa"],
		];
		deepStrictEqual(cases.map(([name, editor, data]) => [name, m.editorUpdateAction(editor as never, data as never)]), cases.map(([name]) => [name, null]));
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/agents.js", anchor: "export function editorUpdateAction" },
];

/** Imports web/agents.js from a mutant tree the suite prepared (beside `root`), else the checkout's. */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const web = existsSync(join(root, "agents.js")) ? join(root, "agents.js") : join(ROOT, "web/agents.js");
	const i18n = await import(join(web, "../i18n.js"));
	i18n.setLanguage("ko");
	return { agents: await import(web) as typeof Agents };
};

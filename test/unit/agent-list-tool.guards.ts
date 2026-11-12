import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as List from "../../src/agent/list.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards for todo 8 (main's zgw_agent_list). The list module is a parameter so the mutation run can use a mutated copy of src/.
type Modules = typeof List;
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/list.ts", anchor: "const entries: AgentListEntry[] = [];", lines: 7 },
];

const agent = (id: string, name: string, description: string) =>
	({ id, definition: { fields: { name, description }, body: "SECRET-BODY", source: "SECRET-SOURCE" } as never });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "two agents include stable agent and conversation identifiers", run: (m) => {
		const list = m.agentList([agent("aaaaaaaa", "Interviewer", "Practice"), agent("bbbbbbbb", "Coach", "Career")],
			[{ id: "c1", agentId: "aaaaaaaa" }, { id: "c2", agentId: "bbbbbbbb" }, { id: "main", agentId: null }]);
		deepStrictEqual(list, [
			{ id: "aaaaaaaa", name: "Interviewer", description: "Practice", convId: "c1", link: "/#conv=c1" },
			{ id: "bbbbbbbb", name: "Coach", description: "Career", convId: "c2", link: "/#conv=c2" },
		]);
	} },
	{ name: "an agent whose conversation is not visible (trashed) is absent", run: (m) => {
		const list = m.agentList([agent("aaaaaaaa", "Kept", "k"), agent("bbbbbbbb", "Trashed", "t")], [{ id: "c1", agentId: "aaaaaaaa" }]);
		deepStrictEqual(list.map((entry) => entry.name), ["Kept"]);
		deepStrictEqual(m.agentList([agent("aaaaaaaa", "Only", "o")], []), []);
	} },
	{ name: "no definition body or source text leaks into the result", run: (m) => {
		const text = JSON.stringify(m.agentList([agent("aaaaaaaa", "A", "d")], [{ id: "c1", agentId: "aaaaaaaa" }]));
		strictEqual(text.includes("SECRET"), false);
		deepStrictEqual(Object.keys(JSON.parse(text)[0]), ["id", "name", "description", "convId", "link"]);
	} },
	{ name: "the link encodes the conversation id", run: (m) => {
		strictEqual(m.agentList([agent("aaaaaaaa", "A", "d")], [{ id: "a b/c", agentId: "aaaaaaaa" }])[0]?.link, "/#conv=a%20b%2Fc");
	} },
];
export async function load(_src: string, root: string): Promise<Modules> { return import(join(root, "src/agent/list.ts")); }

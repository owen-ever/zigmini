import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as List from "../../src/persona/list.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards for todo 8 (main's zgw_persona_list). The list module is a parameter so the mutation run can use a mutated copy of src/.
type Modules = typeof List;
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/persona/list.ts", anchor: "const entries: PersonaListEntry[] = [];", lines: 7 },
];

const persona = (id: string, name: string, description: string) =>
	({ id, definition: { fields: { name, description }, body: "SECRET-BODY", source: "SECRET-SOURCE" } as never });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "two personas are listed with exactly name, description and link", run: (m) => {
		const list = m.personaList([persona("aaaaaaaa", "Interviewer", "Practice"), persona("bbbbbbbb", "Coach", "Career")],
			[{ id: "c1", personaId: "aaaaaaaa" }, { id: "c2", personaId: "bbbbbbbb" }, { id: "main", personaId: null }]);
		deepStrictEqual(list, [
			{ name: "Interviewer", description: "Practice", link: "/#conv=c1" },
			{ name: "Coach", description: "Career", link: "/#conv=c2" },
		]);
	} },
	{ name: "a persona whose conversation is not visible (trashed) is absent", run: (m) => {
		const list = m.personaList([persona("aaaaaaaa", "Kept", "k"), persona("bbbbbbbb", "Trashed", "t")], [{ id: "c1", personaId: "aaaaaaaa" }]);
		deepStrictEqual(list.map((entry) => entry.name), ["Kept"]);
		deepStrictEqual(m.personaList([persona("aaaaaaaa", "Only", "o")], []), []);
	} },
	{ name: "no definition body or source text leaks into the result", run: (m) => {
		const text = JSON.stringify(m.personaList([persona("aaaaaaaa", "A", "d")], [{ id: "c1", personaId: "aaaaaaaa" }]));
		strictEqual(text.includes("SECRET"), false);
		deepStrictEqual(Object.keys(JSON.parse(text)[0]), ["name", "description", "link"]);
	} },
	{ name: "the link encodes the conversation id", run: (m) => {
		strictEqual(m.personaList([persona("aaaaaaaa", "A", "d")], [{ id: "a b/c", personaId: "aaaaaaaa" }])[0]?.link, "/#conv=a%20b%2Fc");
	} },
];
export async function load(_src: string, root: string): Promise<Modules> { return import(join(root, "src/persona/list.ts")); }

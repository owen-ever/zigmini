import { deepStrictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as CardBind from "../../web/cardbind.js";
import type { Guard } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 154 (a rebound question's second chat card never followed its decision).
// They take the module as a parameter so the mutation run can execute them against a mutated copy of web/cardbind.js.

export type Modules = typeof CardBind;

type Card = { readonly name: string; readonly dataset: { decisionId?: string; actionId?: string } };

const card = (name: string, actionId: string, decisionId?: string): Card =>
	({ name, dataset: decisionId === undefined ? { actionId } : { actionId, decisionId } });

const names = (cards: readonly Card[]) => cards.map((c) => c.name);

// The production shape of 2026-10-20: the first card was cancelled by a rebind, the second carries the same decision id.
const REBOUND = [
	card("other", "conv:main::eeacc3f3", "8d05f459"),
	card("first", "conv:main::b94e0c53", "a914e636"),
	card("second", "conv:main::55dd5626", "a914e636"),
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "every-card-of-a-rebound-decision-follows-it", run: (m) => {
		deepStrictEqual(names(m.cardsOfDecision(REBOUND, "a914e636", "conv:main::55dd5626")), ["first", "second"]);
	} },
	{ name: "explicit-id-wins-over-the-action-alias", run: (m) => {
		const cards = [card("alias", "conv:main::x"), card("explicit", "conv:main::y", "d1")];
		deepStrictEqual(names(m.cardsOfDecision(cards, "d1", "conv:main::x")), ["explicit"]);
	} },
	{ name: "id-less-alias-cards-match-only-without-an-explicit-card", run: (m) => {
		const cards = [card("a1", "conv:main::x"), card("bound-elsewhere", "conv:main::x", "d2"), card("a2", "conv:main::x"), card("other", "conv:main::z")];
		deepStrictEqual(names(m.cardsOfDecision(cards, "d1", "conv:main::x")), ["a1", "a2"]);
	} },
	{ name: "no-card-matches-an-unknown-decision", run: (m) => {
		deepStrictEqual(names(m.cardsOfDecision(REBOUND, "missing", "conv:main::none")), []);
	} },
];

export const MUTATION_REGIONS = [
	{ file: "web/cardbind.js", anchor: "export function cardsOfDecision" },
] as const;

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "cardbind.js")) as Modules;

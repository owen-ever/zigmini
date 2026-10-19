import { deepStrictEqual, strictEqual } from "node:assert/strict";
import type * as TopicsModule from "../../src/client-topics.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Mutation guard tests for bug 119 (which chat socket gets which live event). They take the module as a parameter so the
// mutation run can execute them against a mutated copy of src/. node:assert is used so a killed mutant does not fail the test.

export type Modules = typeof TopicsModule;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "only-thinking-delta-goes-to-the-thinking-topic", run: (m) => {
		strictEqual(m.topicOf("thinking.delta"), m.THINKING_TOPIC);
		for (const type of ["message.delta", "message.final", "thinking.final", "turn.started", "action.request", "state.snapshot"]) {
			strictEqual(m.topicOf(type), m.CHAT_TOPIC, type);
		}
		strictEqual(new Set<string>([m.CHAT_TOPIC, m.THINKING_TOPIC]).size, 2);
	} },
	{ name: "only-the-android-app-leaves-the-thinking-topic", run: (m) => {
		strictEqual(m.showsThinking("android"), false);
		deepStrictEqual(["web-dev", "devlog", "", undefined, null, 1].map(m.showsThinking), [true, true, true, true, true, true]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/client-topics.ts", anchor: "export function topicOf" },
	{ file: "src/client-topics.ts", anchor: "export function showsThinking" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => await import(join(src, "client-topics.ts")) as Modules;

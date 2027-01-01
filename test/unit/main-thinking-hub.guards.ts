import { deepStrictEqual, rejects, strictEqual } from "node:assert/strict";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { within } from "../contract/question-notifications.harness.ts";
import { fixture, type Modules, next, saved } from "./empty-main-model.guards.ts";

export { load } from "./empty-main-model.guards.ts";

const levels = () => ["high", "medium", "low"];
const changes = (events: readonly { readonly type: string }[]) => events.filter(event => event.type === "model.changed").length;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "main offers the named levels in the engine's order, and an engine without levels keeps its models", async run(m) {
		await fixture(m, async ({ hub }) => {
			deepStrictEqual((await hub.models("main")).thinkingLevels, ["high", "low"]);
		}, { model: saved, levels: () => ["high", "invented", 7, "low"] });
		for (const levels of [() => undefined, () => { throw new Error("unknown_command"); }]) {
			await fixture(m, async ({ hub }) => {
				const info = await hub.models("main");
				deepStrictEqual([info.thinkingLevels, info.options.length, info.thinkingLevel], [[], 3, "high"]);
			}, { model: saved, levels });
		}
	} },
	{ name: "a level reaches the engine and every client, and one that is not offered changes nothing", async run(m) {
		await fixture(m, async ({ hub, calls, events }) => {
			await rejects(hub.setThinkingLevel("max"), /^Error: unknown_thinking_level$/);
			deepStrictEqual([calls, changes(events)], [[], 0]);
			const info = await within(hub.setThinkingLevel("low"), "level after a refusal");
			deepStrictEqual([calls, info.thinkingLevel, changes(events)], [["thinking:low"], "low", 1]);
			deepStrictEqual(events.find(event => event.type === "model.changed")?.data, info);
		}, { model: saved, levels });
	} },
	{ name: "a level picked during a model change is checked against the new model", async run(m) {
		await fixture(m, async ({ hub, calls, pause }) => {
			const gate = pause("switch");
			const switching = hub.setModel(next.provider, next.id);
			let picking: Promise<unknown> | undefined;
			try {
				await within(gate.entered, "entered model change");
				picking = hub.setThinkingLevel("low").then(() => "applied", (error: Error) => error.message);
				await new Promise<void>(resolve => setImmediate(resolve));
				deepStrictEqual(calls, ["switch:fixture-b/next"]);
			} finally {
				gate.release();
				await within(Promise.allSettled([switching, picking]), "released model change");
			}
			strictEqual(await picking, "unknown_thinking_level");
			deepStrictEqual(calls, ["switch:fixture-b/next"]);
		}, { model: saved, levels: id => id === next.id ? ["high", "medium"] : levels() });
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: '"get_available_thinking_levels", { sessionId }).catch', lines: 3 },
	{ file: "src/hub.ts", anchor: "await previous;", lines: 1 },
	{ file: "src/hub.ts", anchor: "next.resolve();", lines: 1 },
	{ file: "src/hub.ts", anchor: '.includes(level)) throw new Error("unknown_thinking_level")', lines: 2 },
];

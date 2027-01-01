import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { CACHE_WARM_INPUT } from "../../src/cache-warm.ts";
import { guard, load, type Modules, type Params, type Rig } from "../fixtures/cut-answer.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 880: a page of the history brings the answer that is being written, as far as it was sent.
// node:assert is used so a killed mutant does not fail the test.

export { load };
export type { Modules };

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/hub.ts", anchor: "const live = writing?.itemId", lines: 1 },
	{ file: "src/hub.ts", anchor: "if (missed.length <= HISTORY_MAX_RESUME) return", lines: 1 },
	{ file: "src/hub.ts", anchor: "return { mode: \"latest\", events, hasMore,", lines: 1 },
];

const deltas = (t: Rig) => t.events.filter((event) => event.type === "message.delta").map((event) => event.data as { itemId: string; delta: string });
/** What the screens that were there all the time have of the answer. */
const sent = (t: Rig) => ({ itemId: deltas(t).at(-1)!.itemId, text: deltas(t).map(({ delta }) => delta).join("") });
const write = async (t: Rig, type: "text_delta" | "thinking_delta", delta: string): Promise<void> => {
	const count = t.events.length;
	t.engine.event("message_update", { assistantMessageEvent: { type, delta } });
	await t.until(`the piece ${delta}`, () => t.events.length > count);
};
const start = (t: Rig, message: Params) => t.engine.event("message_start", { message });

export const GUARDS: readonly Guard<Modules>[] = [
	guard("the newest page and the missed events bring all that was sent of the answer, an older page and another conversation do not", async (t) => {
		t.store.createConversation("other", "other");
		await t.ask("question");
		strictEqual("live" in t.hub.history("main"), false);
		start(t, { role: "assistant", content: [] });
		await write(t, "thinking_delta", "hm");
		strictEqual("live" in t.hub.history("main"), false, "thinking is no text of the answer");
		await write(t, "text_delta", "first ");
		deepStrictEqual(t.hub.history("main").live, sent(t));
		await write(t, "text_delta", "second ");
		const last = t.store.newestSeq();
		const all = { ...sent(t), text: "first second " };
		const pages = [t.hub.history("main"), t.hub.history("main", { after: last })].map(({ mode, reset, live }) => [mode, reset, live]);
		deepStrictEqual(pages, [["latest", undefined, all], ["after", undefined, all]]);
		strictEqual("live" in t.hub.history("main", { before: last + 1 }), false);
		strictEqual("live" in t.hub.history("other"), false);
	}),
	guard("the page after too many missed events brings it too", async (t) => {
		await t.ask("question");
		t.engine.write("first ");
		await t.until("the first piece", () => deltas(t).length > 0);
		for (let i = 0; i <= 1000; i++) t.store.appendEvent("main", "notice", { message: "n" });
		const page = t.hub.history("main", { after: 0 });
		deepStrictEqual([page.mode, page.reset, page.live], ["latest", true, sent(t)]);
	}),
	guard("an answer that ended is only in the stored events, and the next one begins empty", async (t) => {
		await t.ask("question");
		t.engine.write("first ");
		t.engine.event("message_end", { message: { role: "assistant", content: [{ type: "text", text: "first." }], stopReason: "toolUse" } });
		await t.until("the whole answer", () => t.finals().length > 0);
		strictEqual("live" in t.hub.history("main"), false);
		start(t, { role: "assistant", content: [] });
		strictEqual("live" in t.hub.history("main"), false);
	}),
	guard("a hidden keep-alive turn is on no page", async (t) => {
		await t.ask("question");
		t.engine.end("answer");
		await t.ended(1);
		await t.settled();
		t.engine.event("agent_start");
		start(t, { role: "custom", customType: CACHE_WARM_INPUT });
		t.engine.write("hidden");
		await t.settled();
		deepStrictEqual([deltas(t), "live" in t.hub.history("main")], [[], false]);
	}),
	guard("the text outlives a lost connection to the engine, whose run goes on", async (t) => {
		await t.ask("question");
		t.engine.write("first ");
		await t.until("the first piece", () => deltas(t).length > 0);
		t.away();
		deepStrictEqual(t.hub.history("main").live, sent(t));
		t.engine.kept = true;
		await t.ready();
		await write(t, "text_delta", "second");
		deepStrictEqual(t.hub.history("main").live, { ...sent(t), text: "first second" });
	}),
];

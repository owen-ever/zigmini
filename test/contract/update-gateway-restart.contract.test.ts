import { expect, test } from "bun:test";
import type { RuntimeSlot } from "../../src/runtime/paths.ts";
import { scenario } from "./update-background.harness.ts";

// Bug 1017: the gateway ends and starts again while an update moves main. Until it is linked to both engines it cannot say anything about
// main. It used to answer all the same: "failed" took the update back, and "unsupported" ended the old engine without the check of main.
// The test holds the links, so the update always asks at that moment.

const ASKED_WITHOUT_LINKS = 3;

for (const [moment, linked] of [["with no engine linked yet", []], ["with only the old engine linked", ["a"]]] as const satisfies readonly [string, readonly RuntimeSlot[]][]) {
	test(`a gateway that starts again while main moves is asked ${moment}, and the update still moves main`, () => scenario({ instructions: () => "hello" }, async (s) => {
		let link: (slot: RuntimeSlot) => Promise<void>;
		const update = s.update({ beforeAsk: async (question) => {
			if (question === 1) {
				link = await s.restartWithoutLinks();
				for (const slot of linked) await link(slot);
			}
			if (question === ASKED_WITHOUT_LINKS + 1) for (const slot of ["a", "b"] as const) if (!linked.some((one) => one === slot)) await link(slot);
		} });
		const result = await update.done;
		expect({ result, unlinked: update.answers.slice(0, ASKED_WITHOUT_LINKS), last: update.answers.at(-1) }).toEqual({
			result: "promoted", unlinked: Array(ASKED_WITHOUT_LINKS).fill({ state: "moving", connecting: true }), last: { state: "moved" },
		});
		await s.say("are you there?");
		expect(s.events().filter((event) => event.type === "error")).toEqual([]);
	}), 300_000);
}

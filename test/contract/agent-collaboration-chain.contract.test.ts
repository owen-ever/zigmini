import { test } from "bun:test";
import { chainNative } from "../fixtures/agent-collaboration-chain.ts";

test("Q-09 registered five-hop peer chain rejects ancestry but admits a same-kind separate question", async () => {
	// Given: actual registered A-G sessions and directed policies, including F->A.
	// When: one owner input starts five peer calls, then a cycle attempt and a normal question.
	// Then: exact native ancestry proves admission, not question text or a fabricated result.
	await chainNative();
}, 180000);

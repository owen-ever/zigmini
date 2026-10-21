import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as live from "../fixtures/compaction-live.ts";
import { assistantMetadata, LiveObserver } from "../fixtures/compaction-live-boundaries.ts";
import { GUARDS, options } from "./compaction-live.guards.ts";

for (const guard of GUARDS) test(`compaction live guard: ${guard.name}`, () => guard.run({ live }));

test("failed assistant diagnostics expose only finite metadata", () => {
	for (const [errorMessage, errorCategory] of [
		["401 unauthorized PRIVATE_FIXTURE", "authentication"],
		["429 quota PRIVATE_FIXTURE", "quota"],
		["403 forbidden PRIVATE_FIXTURE", "permission"],
		["404 model unavailable PRIVATE_FIXTURE", "model_unavailable"],
		["request timed out PRIVATE_FIXTURE", "timeout"],
		["PRIVATE_FIXTURE", "other"],
	] as const) {
		const diagnostic = assistantMetadata({ stopReason: "error", errorMessage, content: [{ text: "PRIVATE_FIXTURE" }] });
		expect(diagnostic).toEqual({ present: true, stopReason: "error", errorCategory, refused: false, contentBlocks: 1 });
		expect(JSON.stringify(diagnostic)).not.toContain("PRIVATE_FIXTURE");
	}
	expect(assistantMetadata(undefined)).toEqual({ present: false, stopReason: null, errorCategory: null, refused: false, contentBlocks: 0 });
});

test("real GPT fetch boundary rejects exhaustion before an underlying HTTP start and restores fetch", async () => {
	// Given an HTTP boundary observer and a synthetic transport, not a real provider.
	const original = globalThis.fetch;
	let calls = 0;
	globalThis.fetch = Object.assign(async () => { calls++; return Response.json({}); }, { preconnect: original.preconnect });
	const transport = globalThis.fetch;
	const budget = new live.LiveBudget({ ...options(live), maxQueries: 2 }, () => 0);
	const observer = new LiveObserver(budget);
	observer.installGpt();
	try {
		// When compact and its next response use the same synthetic account, then a third start is refused.
		const request = (suffix = "") => fetch(`https://chatgpt.com/backend-api/codex/responses${suffix}`, {
			method: "POST", headers: { "chatgpt-account-id": "public-fixture-account" },
			body: JSON.stringify({ model: "gpt-public", input: [] }),
		});
		await request("/compact");
		observer.phase = "continuation";
		await request();
		await expect(request()).rejects.toThrow("query_budget");
		expect(calls).toBe(2);
		expect(budget.queries).toBe(2);
		expect(observer.gptAccountBinding).toBe(true);
	} finally {
		await observer.close();
		expect(globalThis.fetch).toBe(transport);
		globalThis.fetch = original;
	}
});

test("import and invalid CLI cannot initialize credentials or make a network request", async () => {
	// Given a throwing offline transport installed before importing the real CLI module.
	const original = globalThis.fetch;
	let calls = 0;
	globalThis.fetch = Object.assign(async () => { calls++; throw new Error("offline_network_forbidden"); }, { preconnect: original.preconnect });
	const temp = mkdtempSync(join(tmpdir(), "zgw-mutant-live-cli-"));
	try {
		// When the actual CLI receives missing budgets, then it rejects before candidate/auth loading.
		const { main } = await import("../runtime/compaction-provider.live.ts");
		await expect(main(["--provider", "chatgpt-subscription", "--evidence-dir", temp])).rejects.toThrow("missing_arguments_or_candidate");
		expect(calls).toBe(0);
	} finally { globalThis.fetch = original; rmSync(temp, { recursive: true, force: true }); }
});

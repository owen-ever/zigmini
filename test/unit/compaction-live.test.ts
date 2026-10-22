import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync, zstdCompressSync } from "node:zlib";
import * as live from "../fixtures/compaction-live.ts";
import { assistantMetadata, LiveObserver } from "../fixtures/compaction-live-boundaries.ts";
import { ARGS, GUARDS, options } from "./compaction-live.guards.ts";

for (const guard of GUARDS) test(`compaction live guard: ${guard.name}`, () => guard.run({ live }));

test("explicit account label is optional and validated before credentials are loaded", () => {
	expect(options(live).accountLabel).toBeUndefined();
	expect(live.parseLiveArgs([...ARGS, "--account-label", "public-selected"], "candidate").accountLabel).toBe("public-selected");
	expect(live.parseLiveArgs(ARGS, "candidate", "public-environment").accountLabel).toBe("public-environment");
	expect(live.parseLiveArgs([...ARGS, "--account-label", "public-selected"], "candidate", "public-environment").accountLabel).toBe("public-selected");
	expect(() => live.parseLiveArgs(ARGS, "candidate", "../invalid")).toThrow("invalid_account_label");
	expect(() => live.parseLiveArgs([...ARGS, "--account-label", "../invalid"], "candidate")).toThrow("invalid_account_label");
	expect(() => live.parseLiveArgs([...ARGS, "--account-label", "one", "--account-label", "two"], "candidate")).toThrow("invalid_arguments");
});

test("live selection uses the newest supported family alias within the chosen provider", () => {
	const models = [
		{ provider: "anthropic-subscription", id: "claude-sonnet-4-5" },
		{ provider: "anthropic-subscription", id: "claude-sonnet-5-5" },
		{ provider: "anthropic-subscription", id: "claude-sonnet-4-5-20250929" },
		{ provider: "chatgpt-subscription", id: "gpt-5.6-luna" },
		{ provider: "chatgpt-subscription", id: "gpt-6-luna" },
		{ provider: "chatgpt-subscription", id: "gpt-6-luna-fast" },
	];
	expect(live.selectLiveModel(models, "anthropic-subscription")?.id).toBe("claude-sonnet-5-5");
	expect(live.selectLiveModel(models, "chatgpt-subscription")?.id).toBe("gpt-6-luna");
	expect(live.selectLiveModel([], "chatgpt-subscription")).toBeUndefined();
});

test("first-answer proof keeps strict JSON equality without emitting answer values", () => {
	expect(live.firstAnswerProof(JSON.stringify(live.FACTS)).exact).toBe(true);
	expect(live.firstAnswerProof("```json\n{}\n```").json).toBe(false);
	const proof = live.firstAnswerProof(JSON.stringify({ ...live.FACTS, schemaRevision: "7", extra: "PRIVATE_FIXTURE" }));
	expect(proof.exact).toBe(false);
	expect(proof.fields.find((field) => field.key === "schemaRevision")?.exact).toBe(false);
	expect(JSON.stringify(proof)).not.toContain("PRIVATE_FIXTURE");
});

test("routing-prefix diagnostics cannot promote an exact embedded object to a passing answer", () => {
	const answer = `I read this as a public fixture.\n${JSON.stringify(live.FACTS)}`;
	const proof = live.firstAnswerProof(answer);
	expect(proof.json).toBe(false);
	expect(proof.exact).toBe(false);
	expect(proof.diagnostics.routingPrefix).toBe(true);
	expect(proof.diagnostics.embeddedObject.exactKeys).toBe(true);
	expect(proof.diagnostics.embeddedObject.exact).toBe(true);
	expect(proof.diagnostics.embeddedObject.fields.every((field) => field.exact && field.typeMatches)).toBe(true);
	expect(() => live.assertFirstAnswer(answer)).toThrow("first_answer_not_json");
});

test("embedded diagnostics reject extra keys and wrong types without exposing their values", () => {
	const answer = `prefix\n${JSON.stringify({ ...live.FACTS, schemaRevision: "7", privateField: "PRIVATE_FIXTURE" })}`;
	const proof = live.firstAnswerProof(answer);
	expect(proof.diagnostics.embeddedObject.exactKeys).toBe(false);
	expect(proof.diagnostics.embeddedObject.exact).toBe(false);
	expect(proof.diagnostics.embeddedObject.fields.find((field) => field.key === "schemaRevision")?.typeMatches).toBe(false);
	expect(JSON.stringify(proof)).not.toContain("PRIVATE_FIXTURE");
	expect(() => live.assertFirstAnswer(answer)).toThrow("first_answer_not_json");
	expect(live.firstAnswerProof("prefix {broken}").diagnostics.embeddedObject.present).toBe(false);
});

test("payload receipt distinguishes current followup from only retained project facts", () => {
	const observer = new LiveObserver(new live.LiveBudget(options(live), () => 0));
	observer.payload({ messages: [{ role: "user", content: live.ORIGINAL }] }, "offline");
	observer.payload({ messages: [{ role: "user", content: live.FOLLOWUP }] }, "offline");
	expect(observer.payloads.map((payload) => payload.containsCurrentFollowup)).toEqual([false, true]);
});

test("nested native source records preserve integer observation without accepting a string or another value", () => {
	const observer = new LiveObserver(new live.LiveBudget(options(live), () => 0));
	for (const schemaRevision of [7, "7", 70, undefined]) {
		const source = JSON.stringify({ ...live.FACTS, schemaRevision });
		const payload = { input: [{ role: "user", content: [{ type: "input_text",
			text: `<source-user-text>\n${JSON.stringify([{ id: "public-source", text: source }])}\n</source-user-text>` }] }] };
		const before = JSON.stringify(payload);
		observer.payload(payload, "offline-native");
		expect(JSON.stringify(payload)).toBe(before);
	}
	expect(observer.payloads.map((payload) => payload.facts)).toEqual([
		[true, true, true, true], [true, true, false, true], [true, true, false, true], [true, true, false, true],
	]);
});

test("failed assistant diagnostics expose only finite metadata", () => {
	for (const [errorMessage, errorCategory] of [
		["401 unauthorized PRIVATE_FIXTURE", "authentication"],
		["429 quota PRIVATE_FIXTURE", "quota"],
		["403 forbidden PRIVATE_FIXTURE", "permission"],
		["404 model unavailable PRIVATE_FIXTURE", "model_unavailable"],
		["request timed out PRIVATE_FIXTURE", "timeout"],
		["prompt too long PRIVATE_FIXTURE", "context_budget"],
		["SDK error_max_turns PRIVATE_FIXTURE", "turn_limit"],
		["ZlibError PRIVATE_FIXTURE", "transport_decode"],
		["SDK subprocess exited PRIVATE_FIXTURE", "sdk_process"],
		["400 bad request PRIVATE_FIXTURE", "request_validation"],
		["PRIVATE_FIXTURE", "other"],
	] as const) {
		const diagnostic = assistantMetadata({ stopReason: "error", errorMessage, content: [{ text: "PRIVATE_FIXTURE" }] });
		expect(diagnostic).toEqual({ present: true, stopReason: "error", errorCategory, refused: false, contentBlocks: 1 });
		expect(JSON.stringify(diagnostic)).not.toContain("PRIVATE_FIXTURE");
	}
	expect(assistantMetadata(undefined)).toEqual({ present: false, stopReason: null, errorCategory: null, refused: false, contentBlocks: 0 });
});

for (const compactSuffix of ["/compact", ""]) test(`real GPT ${compactSuffix || "v2"} fetch boundary rejects exhaustion and restores fetch`, async () => {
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
		observer.phase = "compact";
		await request(compactSuffix);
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

test("GPT compressed observation decodes a copy and forwards unchanged bytes and encoding", async () => {
	const original = globalThis.fetch;
	const compressed = zstdCompressSync(JSON.stringify({ model: "gpt-public", input: live.ORIGINAL }));
	let calls = 0;
	globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
		const request = new Request(input, init);
		expect(request.headers.get("content-encoding")).toBe("zstd");
		expect(Buffer.from(await request.arrayBuffer())).toEqual(compressed);
		calls++;
		return Response.json({}, { status: 429, headers: { "retry-after": "12" } });
	}, { preconnect: original.preconnect });
	const observer = new LiveObserver(new live.LiveBudget(options(live), () => 0));
	observer.installGpt();
	try {
		await fetch("https://chatgpt.com/backend-api/codex/responses", {
			method: "POST", headers: { "content-encoding": "zstd" }, body: compressed,
		});
		expect(calls).toBe(1);
		expect(observer.payloads[0]?.facts).toEqual([true, true, true, true]);
		expect(observer.budget.queries).toBe(1);
		expect(observer.httpResponses[0]?.retryAfterSeconds).toBe(12);
	} finally {
		await observer.close();
		globalThis.fetch = original;
	}
});

test("Claude relay preserves gzip-decoded streaming bytes without double decompression", async () => {
	const original = globalThis.fetch;
	const text = "data: {\"type\":\"message_stop\"}\n\n";
	const compressed = gzipSync(text);
	const upstream = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () =>
		new Response(compressed, { headers: { "content-type": "text/event-stream",
			"content-encoding": "gzip", "content-length": String(compressed.length) } }) });
	globalThis.fetch = Object.assign((_input: RequestInfo | URL, init?: RequestInit) => original(upstream.url, init),
		{ preconnect: original.preconnect });
	const observer = new LiveObserver(new live.LiveBudget(options(live), () => 0));
	const relay = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => observer.forwardClaude(request) });
	try {
		const response = await original(new URL("/v1/messages", relay.url), {
			method: "POST", body: JSON.stringify({ model: "claude-public", messages: [] }),
		});
		expect(await response.text()).toBe(text);
		expect(response.headers.get("content-encoding")).toBeNull();
		expect(observer.httpResponses).toEqual([{ phase: "setup", boundary: "claude-sdk-http", status: 200, encoded: true, retryAfterSeconds: null }]);
	} finally {
		await relay.stop(true);
		await observer.close();
		await upstream.stop(true);
		globalThis.fetch = original;
	}
});

test("import and invalid CLI cannot initialize credentials or make a network request", async () => {
	// Given a throwing offline transport installed before importing the real CLI module.
	const original = globalThis.fetch;
	let calls = 0;
	globalThis.fetch = Object.assign(async () => { calls++; throw new Error("offline_network_forbidden"); }, { preconnect: original.preconnect });
	const temp = mkdtempSync(join(tmpdir(), "zgw-mutant-live-cli-"));
	const savedEnvironment = Object.fromEntries(["ZGW_OMO_BIN", "COMPACTION_LIVE_ACCOUNT_LABEL", "COMPACTION_LIVE_ACCOUNT_RECEIPT"]
		.map((key) => [key, process.env[key]]));
	try {
		// When the actual CLI receives missing budgets, then it rejects before candidate/auth loading.
		const { main } = await import("../runtime/compaction-provider.live.ts");
		await expect(main(["--provider", "chatgpt-subscription", "--evidence-dir", temp])).rejects.toThrow("missing_arguments_or_candidate");
		process.env.ZGW_OMO_BIN = join(temp, "missing-candidate");
		delete process.env.COMPACTION_LIVE_ACCOUNT_LABEL;
		process.env.COMPACTION_LIVE_ACCOUNT_RECEIPT = join(temp, "public-selection.json");
		writeFileSync(process.env.COMPACTION_LIVE_ACCOUNT_RECEIPT, JSON.stringify({
			provider: "chatgpt-subscription", authSelection: { label: "../invalid" },
		}));
		await expect(main(ARGS)).rejects.toThrow("invalid_account_label");
		writeFileSync(process.env.COMPACTION_LIVE_ACCOUNT_RECEIPT, JSON.stringify({
			provider: "anthropic-subscription", authSelection: { label: "public-selected" },
		}));
		await expect(main(ARGS)).rejects.toThrow("account_receipt_invalid");
		expect(calls).toBe(0);
	} finally {
		for (const [key, value] of Object.entries(savedEnvironment)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
		globalThis.fetch = original;
		rmSync(temp, { recursive: true, force: true });
	}
});

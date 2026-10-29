import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PACKAGE_RULES_FILE, PACKAGE_RULES_HEADING, readRulesFile } from "../../src/agent-rules.ts";
import { loadRequestRules, PACKAGE_REQUEST_RULES_FILE, REQUEST_RULES_TAG } from "../../src/agent-request-rules.ts";
import { type Harness, startHarness, within } from "./harness.ts";
import { appendContinuityHistory, candidatePolicy, type Message } from "../fixtures/compaction-policy.ts";

// This is the actual openai-completions adapter, not GPT Codex or Claude SDK.
// The parent supplies the patched candidate through ZGW_OMO_BIN.
type Capture = {
	readonly system: string;
	readonly roles: readonly string[];
	readonly outsideRuleBlocks: number;
	readonly ruleBlocks: number;
	readonly action: string;
	readonly path: string;
	readonly model: string;
	readonly steeringPresent: boolean;
	readonly probeRead: boolean;
	readonly streamKind: "main" | "auxiliary" | null;
};
let h: Harness;
const rules = loadRequestRules(PACKAGE_REQUEST_RULES_FILE);
const block = `<${REQUEST_RULES_TAG}>\n${rules}\n</${REQUEST_RULES_TAG}>`;
const baseRules = readRulesFile(PACKAGE_RULES_FILE).text;

beforeEach(async () => {
	if (!process.env.ZGW_OMO_BIN) throw new Error("request-rules contract requires an explicit patched ZGW_OMO_BIN candidate");
	h = await startHarness({
		modelFixture: new URL("../fixtures/request-rules-model.ts", import.meta.url).pathname,
		extensions: [new URL("../fixtures/compaction-runtime-probe.ts", import.meta.url).pathname],
	});
	// This transport contract does not exercise the separate post-compaction memory collector.
	mkdirSync(join(h.workDir, ".omo"), { recursive: true });
	writeFileSync(join(h.workDir, ".omo", "omo.json"), JSON.stringify({ memory: { enabled: false } }));
	writeFileSync(join(h.workDir, "request-rules-probe.txt"), "synthetic probe\n");
}, 120_000);
afterEach(async () => h?.stop(), 180_000);

async function control(path: string, body?: Record<string, string>): Promise<Response> {
	const response = await fetch(`${h.fakeModelUrl}/__control/${path}`, {
		...(body ? { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}),
		signal: AbortSignal.timeout(60_000),
	});
	if (!response.ok) throw new Error(`request-rules fixture control failed: ${response.status}`);
	return response;
}

async function captures(): Promise<Capture[]> {
	return (await control("captures")).json();
}

function assertRequest(request: Capture): void {
	expect(request.streamKind).toBe("main");
	expect(request.path).toBe("/v1/chat/completions");
	expect(request.model).toBe("fake-1");
	expect(request.ruleBlocks).toBe(1);
	expect(request.outsideRuleBlocks).toBe(0);
	expect(request.system.split(`<${REQUEST_RULES_TAG}>`).length).toBe(2);
	expect(request.system.split(`</${REQUEST_RULES_TAG}>`).length).toBe(2);
	expect(request.system.includes(block)).toBe(true);
	expect(request.system.includes(`${PACKAGE_RULES_HEADING}\n\n${baseRules}`)).toBe(true);
}

function idleAfter(mark: number, sessionId: string): Promise<unknown> {
	return h.waitForEvent("request-rules idle", (event) =>
		h.events.indexOf(event) >= mark && event.sessionId === sessionId && event.type === "agent_idle", 60_000);
}

async function prompt(sessionId: string, message: string): Promise<Capture[]> {
	const before = (await captures()).length;
	const idle = idleAfter(h.events.length, sessionId);
	await within(Promise.all([h.omo.command("prompt", { sessionId, message }), idle]), "request-rules prompt", 60_000);
	return (await captures()).slice(before);
}

async function assertNoStoredRules(sessionId: string, sessionPath: string): Promise<void> {
	const stored = readFileSync(sessionPath, "utf8");
	expect(stored.includes(`<${REQUEST_RULES_TAG}>`)).toBe(false);
	const entries: unknown[] = stored.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
	for (const entry of entries) {
		if (typeof entry !== "object" || entry === null || !("message" in entry)) continue;
		const message = entry.message;
		if (typeof message === "object" && message !== null && "role" in message) {
			expect(message.role === "system" || message.role === "developer").toBe(false);
		}
	}
	const live = await h.omo.command<{ messages: { role: string }[] }>("get_messages", { sessionId });
	expect(JSON.stringify(live).includes(`<${REQUEST_RULES_TAG}>`)).toBe(false);
	expect(live.messages.some((message) => message.role === "system" || message.role === "developer")).toBe(false);
}

for (const role of ["main", "work"] as const) {
	test(`openai-completions ${role}: request-only rules survive tools, next turn, steering, retry and normal compaction`, async () => {
		expect(rules.length).toBeGreaterThan(0);
		expect(baseRules.length).toBeGreaterThan(0);
		const sessionPath = join(h.sessionDir, `request-rules-${role}.jsonl`);
		const opened = await h.omo.command<{ sessionId: string; state: { model: { api: string } } }>("open_session", {
			sessionPath, cwd: h.workDir, retain_on_disconnect: true, auto_title: false,
			kind: role === "main" ? "interactive" : "worker",
			context: role === "main"
				? { zgw_role: "main", zgw_conv: "rules-main" }
				: { zgw_role: "work", zgw_work: "rules-work", zgw_conv: "rules-main" },
		});
		const { sessionId } = opened;
		const roleStart = (await captures()).length;
		expect(opened.state.model.api).toBe("openai-completions");
		await h.omo.command("set_auto_compaction", { sessionId, enabled: false });

		await control("arm", { id: `${role}-initial`, mode: "tool" });
		const initial = await prompt(sessionId, "REQUEST_RULES_INITIAL");
		expect(initial.length).toBe(2);
		expect(initial[0]?.action).toBe("tool");
		expect(initial[1]?.roles.includes("tool")).toBe(true);
		expect(initial[1]?.probeRead).toBe(true);
		for (const request of initial) assertRequest(request);
		await assertNoStoredRules(sessionId, sessionPath);

		const next = await prompt(sessionId, "REQUEST_RULES_NEXT_TURN");
		expect(next.length).toBe(1);
		for (const request of next) assertRequest(request);

		const heldId = `${role}-steering`;
		await control("arm", { id: heldId, mode: "hold-tool" });
		const beforeSteer = (await captures()).length;
		// Subscribe before prompt. The server resolves this only after capturing the exact held request.
		const entered = control(`entered/${heldId}`);
		const steeredIdle = idleAfter(h.events.length, sessionId);
		await h.omo.command("prompt", { sessionId, message: "REQUEST_RULES_HOLD" });
		await entered;
		try {
			await h.omo.command("prompt", { sessionId, message: "REQUEST_RULES_STEER", streamingBehavior: "steer" });
			const queued = await h.omo.command<{ messages: unknown[] }>("get_steering_messages", { sessionId });
			expect(queued.messages.length).toBe(1);
		} finally {
			await control(`release/${heldId}`, {});
		}
		await steeredIdle;
		const steered = (await captures()).slice(beforeSteer);
		expect(steered.length).toBeGreaterThanOrEqual(2);
		expect(steered.slice(1).some((request) => request.steeringPresent)).toBe(true);
		for (const request of steered) assertRequest(request);
		const consumed = await h.omo.command<{ messages: unknown[] }>("get_steering_messages", { sessionId });
		expect(consumed.messages.length).toBe(0);
		await assertNoStoredRules(sessionId, sessionPath);

		await control("arm", { id: `${role}-retry`, mode: "retry" });
		const retried = await prompt(sessionId, "REQUEST_RULES_RETRY");
		expect(retried.length).toBe(2);
		expect(retried[0]?.action).toBe("retry");
		expect(retried[1]?.action).toBe("text");
		for (const request of retried) assertRequest(request);
		expect(retried[0]?.system === retried[1]?.system).toBe(true);

		// Exceed the native 20,000-token retention window without triggering overflow recovery.
		for (let index = 0; index < 8; index++) {
			await h.omo.command("append_user_message", { sessionId, content: `synthetic-history-${index}` });
		}
		await appendContinuityHistory(h, sessionId);
		const policy = await candidatePolicy();
		const geometry = await h.omo.command<{ settings: { reserveTokens: number; keepRecentTokens: number } }>(
			"extension_request", { sessionId, name: "zgw.compaction.geometry" });
		const state = await h.omo.command<{ model: { contextWindow: number; maxTokens: number } }>("get_state", { sessionId });
		const active = await h.omo.command<{ messages: Message[] }>("get_messages", { sessionId });
		const inputTokens = policy.tokens.estimateContextTokens(active.messages).tokens;
		const protectedUserTokens = policy.tokens.estimateContextTokens(active.messages.filter((message) => message.role === "user")).tokens;
		expect(geometry.settings.keepRecentTokens).toBe(20_000);
		expect(inputTokens).toBeGreaterThan(geometry.settings.keepRecentTokens);
		expect(protectedUserTokens + geometry.settings.reserveTokens).toBeLessThan(state.model.contextWindow);
		const original = await h.omo.command<{ entries: { id: string; type: string; message?: Message }[] }>("get_entries", { sessionId });
		const markerEntries = original.entries.filter((entry) => entry.message?.role === "user" &&
			JSON.stringify(entry.message.content).includes("synthetic-history-"));
		expect(markerEntries).toHaveLength(8);
		await control("arm", { id: `${role}-compact`, mode: "compact" });
		const beforeCompact = (await captures()).length;
		await within(h.omo.command("compact", { sessionId }), "normal request-rules compaction", 60_000);
		const compacted = (await captures()).slice(beforeCompact);
		expect(compacted.length).toBeGreaterThanOrEqual(1);
		expect(compacted[0]?.action).toBe("compact");
		for (const request of compacted) {
			expect(request.ruleBlocks).toBe(0);
			expect(request.outsideRuleBlocks).toBe(0);
		}
		const entries = await h.omo.command<{ entries: { id: string; type: string }[] }>("get_entries", { sessionId });
		expect(entries.entries.some((entry) => entry.type === "compaction")).toBe(true);
		for (const entry of original.entries) expect(entries.entries.find((after) => after.id === entry.id)).toEqual(entry);
		const resumed = await prompt(sessionId, "REQUEST_RULES_AFTER_COMPACTION");
		expect(resumed.length).toBe(1);
		for (const request of resumed) assertRequest(request);
		await assertNoStoredRules(sessionId, sessionPath);
		const evidenceDir = process.env.ZGW_REQUEST_RULES_EVIDENCE_DIR;
		if (evidenceDir) {
			mkdirSync(evidenceDir, { recursive: true });
			const requests = (await captures()).slice(roleStart).map(({ system, ...capture }) => ({
				...capture,
				baseRulesPresent: system.includes(`${PACKAGE_RULES_HEADING}\n\n${baseRules}`),
				requestInstruction: system.includes(block) ? block : null,
			}));
			writeFileSync(join(evidenceDir, `bridge-${role}.json`), `${JSON.stringify({
				role, adapter: "openai-completions", requests,
				isolation: { memoryFactsEnabled: false, onlyOwnedProjectConfig: true },
				geometry: { inputTokens, protectedUserTokens, contextWindow: state.model.contextWindow,
					maxTokens: state.model.maxTokens, reserveTokens: geometry.settings.reserveTokens,
					keepRecentTokens: geometry.settings.keepRecentTokens, userMarkers: 8,
					userMarkerIds: markerEntries.map((entry) => entry.id), userMarkerRecordsPreserved: true,
					bulkAssistantRecords: 13, originalRecordsPreserved: original.entries.length },
				persistence: { sessionJsonlRequestBlocks: 0, getMessagesRequestBlocks: 0 },
				coverage: ["initial", "tool-continuation", "next-turn", "steering", "retry", "compaction", "post-compaction"],
			}, null, 2)}\n`);
		}
	}, 240_000);
}

test("oversized original-user provenance rejects before summary dispatch and preserves records", async () => {
	const opened = await h.omo.command<{ sessionId: string }>("open_session", {
		sessionPath: join(h.sessionDir, "request-rules-overbudget.jsonl"), cwd: h.workDir,
		kind: "interactive", auto_title: false, context: { zgw_role: "main", zgw_conv: "rules-budget" },
	});
	const { sessionId } = opened;
	await h.omo.command("set_auto_compaction", { sessionId, enabled: false });
	await prompt(sessionId, "REQUEST_RULES_BUDGET_BASE");
	for (let index = 0; index < 8; index++) {
		await h.omo.command("append_user_message", { sessionId, content: `synthetic-history-${index}\n${"x".repeat(30_000)}` });
	}
	const before = await h.omo.command<{ entries: { type: string }[] }>("get_entries", { sessionId });
	const activeBefore = await h.omo.command<{ messages: Message[] }>("get_messages", { sessionId });
	const requestCount = (await captures()).length;
	const eventMark = h.events.length;
	await expect(h.omo.command("compact", { sessionId })).rejects.toThrow();
	const end = h.events.slice(eventMark).find((event) => event.sessionId === sessionId && event.type === "compaction_end");
	expect(end).toMatchObject({ accepted: false, aborted: false, failure: { kind: "context_budget" } });
	expect((await captures()).length).toBe(requestCount);
	const after = await h.omo.command<{ entries: { type: string; customType?: string }[] }>("get_entries", { sessionId });
	expect(after.entries.slice(0, before.entries.length)).toEqual(before.entries);
	// The native lifecycle ledger records control activity, not conversation mutation.
	expect(after.entries.slice(before.entries.length).every((entry) =>
		entry.type === "custom" && entry.customType === "session-lifecycle")).toBe(true);
	expect(after.entries.some((entry) => entry.type === "compaction")).toBe(false);
	expect(await h.omo.command<{ messages: Message[] }>("get_messages", { sessionId })).toEqual(activeBefore);
	const evidenceDir = process.env.ZGW_REQUEST_RULES_EVIDENCE_DIR;
	if (evidenceDir) {
		mkdirSync(evidenceDir, { recursive: true });
		writeFileSync(join(evidenceDir, "overbudget.json"), `${JSON.stringify({
			userRecords: 8, paddingCharactersPerUser: 30000, accepted: false, failureKind: "context_budget",
			summaryDispatches: 0, compactionRecords: 0, originalRecordsUnchanged: true, activeContextUnchanged: true,
		}, null, 2)}\n`);
	}
}, 120_000);

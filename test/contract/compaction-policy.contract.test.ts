import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { messageReceiptId, originalInput } from "../../src/engine/original-input.ts";
import { candidatePolicy, evidence, FACTS, seedCompaction, snapshot, workingProjection } from "../fixtures/compaction-policy.ts";
import { startHarness } from "./harness.ts";

for (const boundary of ["below", "above", "overflow"] as const) {
	test(`production registry geometry dispatches correctly at ${boundary}`, async () => {
		// Given: the real candidate's complete current Sonnet window, not a lowered test limit.
		const policy = await candidatePolicy();
		const h = await startHarness({ modelGeometry: policy.model,
			extensions: [new URL("../fixtures/compaction-runtime-probe.ts", import.meta.url).pathname],
			inheritedEnv: { ...process.env, SENPI_COMPACTION_DEBUG: "1" },
			modelFixture: new URL("../fixtures/compaction-runtime-model.ts", import.meta.url).pathname });
		try {
			const target = boundary === "overflow" ? policy.model.contextWindow - policy.geometry.reserveTokens + 1 :
				policy.geometry.thresholdTokens + (boundary === "below" ? -1 : 1);
			const seeded = await seedCompaction(h, `production-${boundary}.jsonl`, target);
			// 357 keeps only gateway-receipted originals (a model-written <task-intent> is dropped). The seeded owner message
			// that states the facts therefore carries the receipt the gateway sends beside clientInputId and the engine stores
			// on that user entry. Message content and so the measured -1/+1 geometry stay unchanged.
			const factText = `Build the public ledger. ${FACTS.join("\n")}`;
			const receipt = originalInput({ inputId: crypto.randomUUID(), origin: "human", receiptId: messageReceiptId(1), text: factText });
			const lines = readFileSync(seeded.path, "utf8").trim().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
			const factEntry = lines.find((entry) => entry.type === "message" &&
				(entry.message as { role?: string; content?: unknown }).role === "user" &&
				(entry.message as { content?: unknown }).content === factText);
			if (!factEntry) throw new TypeError("seeded_fact_entry_missing");
			factEntry.originalInput = receipt;
			writeFileSync(seeded.path, `${lines.map((entry) => JSON.stringify(entry)).join("\n")}\n`);
			const { sessionId } = await h.omo.command<{ sessionId: string }>("open_session", {
				sessionPath: seeded.path, cwd: h.workDir, kind: "interactive", auto_title: false,
			});
			const before = await snapshot(h, sessionId);
			const geometryBefore = await h.omo.command("extension_request", { sessionId, name: "zgw.compaction.geometry" });
			const state = await h.omo.command<{ model: { contextWindow: number; maxTokens: number }; contextUsage: { tokens: number } }>("get_state", { sessionId });
			expect(state.model.contextWindow).toBe(policy.model.contextWindow);
			expect(state.model.maxTokens).toBe(policy.model.maxTokens);
			const mark = h.events.length;
			const idle = h.waitForEvent("production geometry settled", (event) => event.sessionId === sessionId &&
				h.events.indexOf(event) >= mark && event.type === "agent_settled", 90_000);
			const trigger = boundary === "overflow"
				? h.waitForEvent("production overflow admission compaction", (event) =>
					event.sessionId === sessionId && h.events.indexOf(event) >= mark &&
					event.type === "compaction_start" && event.reason === "pre_prompt", 90_000)
				: h.waitForOutput(new RegExp(boundary === "below" ? "speculative_started|threshold_trigger" :
					"threshold_trigger"), "production trigger", 90_000);
			// When: the real RPC prompt crosses the candidate extension's actual threshold.
			// Empty input keeps the measured -1/+1 boundary exact.
			await h.omo.command("prompt", { sessionId, message: "" });
			await idle;
			await trigger;
			const after = await snapshot(h, sessionId);
			const terminal = h.events.slice(mark).filter((event) => event.sessionId === sessionId && event.type === "compaction_end");
			const records = after.records.filter((entry) => entry.type === "compaction");
			const requests: { summary: boolean; messages: unknown[]; streamKind?: string }[] = await (await fetch(`${h.fakeModelUrl}/__requests`)).json();
			// Then: record ownership and actual next HTTP payload are separate observations.
			evidence("task-7-continuity", `geometry-observed-${boundary}-${crypto.randomUUID()}`, {
				geometryBefore, seededTokens: seeded.measuredTokens,
				order: h.events.slice(mark).filter((event) => event.sessionId === sessionId && /^(?:agent|turn|compaction|message)_(?:start|end|settled)$/.test(event.type)).map((event) => event.type),
				terminal: terminal.map((event) => ({ accepted: event.accepted, reason: event.reason, fallback: event.fallback,
					failure: event.failure, aborted: event.aborted, rejectionCause: event.rejectionCause })),
				requestKinds: requests.map((request) => request.streamKind ?? "absent"),
				summaryCount: requests.filter((request) => request.summary).length,
				summaryFactPresence: FACTS.map((fact) => records[0]?.summary?.includes(fact) ?? false),
				triggers: h.processLog().split("\n").filter((line) => line.includes("[senpi-compaction]"))
					.map((line) => line.slice(line.indexOf("[senpi-compaction]") + "[senpi-compaction]".length).trim())
					.map((line) => JSON.parse(line.replaceAll("[bridge] ", ""))),
			});
			for (const entry of before.records) expect(after.records.find((current) => current.id === entry.id)).toEqual(entry);
			if (boundary === "below") {
				expect(h.processLog()).not.toContain('"event":"threshold_trigger"');
				expect(h.processLog()).not.toContain('"event":"hard_limit_trigger"');
				expect(h.processLog()).toContain('"event":"speculative_started"');
			} else {
				expect(terminal.some((event) => event.accepted === true)).toBe(true);
				// A checkpoint made without the model after a failed summary is accepted too, and says so in `fallback`.
				expect(terminal.map((event) => event.fallback).filter((fallback) => fallback !== undefined)).toEqual([]);
				if (boundary === "overflow") {
					expect(requests[0]?.summary).toBe(true);
					expect(terminal.find((event) => event.accepted === true)?.reason).toBe("pre_prompt");
				}
				expect(records).toHaveLength(1);
				// The facts come from the code-owned protected region, byte for byte, not from model output.
				const summary = records[0]?.summary ?? "";
				const region = summary.slice(0, summary.indexOf("</protected-original>"));
				expect(summary.startsWith('<protected-original version="1"')).toBe(true);
				expect(region.split("\n").filter((line) => line.startsWith("{")).map((line) => (JSON.parse(line) as { textBlocks: string[] }).textBlocks))
					.toContainEqual([factText]);
				for (const fact of FACTS) {
					expect(region).toContain(fact);
					expect(records[0]?.summary).toContain(fact);
					expect(JSON.stringify([...requests].reverse().find((request) => !request.summary)?.messages)).toContain(fact);
				}
				expect(after.active.length).toBeLessThan(before.active.length);
			}
			evidence("task-7-continuity", `geometry-${boundary}`, {
				productionModel: `${policy.model.provider}/${policy.model.id}`, transportModel: "fake/fake-1",
				window: policy.model.contextWindow, maxTokens: policy.model.maxTokens, settings: policy.settings,
				geometry: policy.geometry, measuredTokens: seeded.measuredTokens,
				terminal: terminal.map((event) => ({ accepted: event.accepted, reason: event.reason, failure: event.failure })),
				sourceRecords: before.records.length, preservedRecords: before.records.length,
				firstKeptEntryId: records[0]?.firstKeptEntryId, activeBefore: before.active.length, activeAfter: after.active.length,
				summaryRequests: requests.filter((request) => request.summary).length,
			});
		} finally { await h.stop(); }
	}, 180_000);
}

for (const mode of ["normal", "refusal"] as const) {
	test(`real Claude adapter ${mode} invalidates the resident only after accepted compaction`, async () => {
		// Given: synthetic credentials and only the existing SDK boundary replaced.
		const h = await startHarness({
			extensions: [
				new URL("../fixtures/compaction-runtime-sdk.ts", import.meta.url).pathname,
				new URL("../../host/omo-bridge/task-control.ts", import.meta.url).pathname,
			],
			inheritedEnv: { ...process.env, CLAUDE_CODE_OAUTH_TOKEN: "public-synthetic-sdk-fixture" },
		});
		type State = { starts: number; closes: number; requests: { resident: boolean; resumed: string; content: unknown; ruleCount: number; snapshot: unknown }[];
			resident: { generation: number; sdkSessionId: string; pendingForkReason: string | null; taintedReason: string | null } | null };
		try {
			const seeded = await seedCompaction(h, `sdk-${mode}.jsonl`, 150_000);
			const { sessionId } = await h.omo.command<{ sessionId: string }>("open_session", {
				sessionPath: seeded.path, cwd: h.workDir, kind: "interactive", auto_title: false,
				context: { zgw_role: "main", zgw_conv: "main" },
			});
			await h.omo.command("set_model", { sessionId, provider: "anthropic-subscription", modelId: "claude-sonnet-5-5" });
			const probe = <T>(data: object) => h.omo.command<T>("extension_request", { sessionId, name: "zgw.compaction.sdk", data });
			const mark = h.events.length;
			const idle = h.waitForEvent("resident bootstrap settled", (event) =>
				event.sessionId === sessionId && h.events.indexOf(event) >= mark && event.type === "agent_settled", 90_000);
			await h.omo.command("prompt", { sessionId, message: "PUBLIC_SDK_BOOTSTRAP" });
			await idle;
			const residentBefore = await probe<State>({ op: "state" });
			console.log("SDK_DIAGNOSTIC", JSON.stringify({ starts: residentBefore.starts,
				errors: h.events.filter((event) => event.type === "message_end").map((event) =>
					(event.message as { errorMessage?: string } | undefined)?.errorMessage).filter(Boolean) }));
			expect(residentBefore.resident).not.toBeNull();
			expect(residentBefore.requests[0]?.ruleCount).toBe(1);
			expect(residentBefore.requests[0]?.snapshot).toBe(false);
			const before = await snapshot(h, sessionId);
			await probe({ op: "arm", mode, held: true });
			const entered = probe({ op: "entered" });
			const terminalMark = h.events.length;
			const terminal = h.waitForEvent("SDK summary terminal", (event) =>
				event.sessionId === sessionId && h.events.indexOf(event) >= terminalMark && event.type === "compaction_end", 90_000);
			// When: actual manual compaction uses that adapter's auxiliary path.
			const compact = h.omo.command("compact", { sessionId }).then(
				() => true, (error: unknown) => { if (!(error instanceof Error)) throw error; return false; },
			);
			const auxiliary = await Promise.race([
				entered.then(() => ({ kind: "entered" })),
				Promise.all([compact, terminal]).then(([accepted, end]) => ({ kind: "early-end", accepted, end })),
			]);
			expect(auxiliary).toEqual({ kind: "entered" });
			if (mode === "refusal") await h.omo.command("append_user_message", { sessionId, content: "PUBLIC_SDK_PENDING_REFUSAL" });
			await probe({ op: "release" });
			const [accepted, end] = await Promise.all([compact, terminal]);
			const after = await snapshot(h, sessionId);
			const residentAfter = await probe<State>({ op: "state" });
			expect(residentAfter.requests.filter((request) => !request.resident).map((request) => request.ruleCount)).toEqual([0]);
			expect(JSON.stringify(after.records)).not.toContain("<zigmini-request-rules>");
			// Then: structured refusal stays refusal; failure never invalidates native residency.
			for (const record of before.records) expect(after.records.find((entry) => entry.id === record.id)).toEqual(record);
			if (mode === "normal") {
				expect(accepted).toBe(true);
				expect(end.accepted).toBe(true);
				expect(residentAfter.resident?.pendingForkReason).toBe("compaction");
				const nextMark = h.events.length;
				const nextSettled = h.waitForEvent("post-compaction request settled", (event) =>
					event.sessionId === sessionId && h.events.indexOf(event) >= nextMark && event.type === "agent_settled", 90_000);
				await h.omo.command("prompt", { sessionId, message: "PUBLIC_SDK_AFTER_COMPACTION" });
				await nextSettled;
				const nextState = await probe<State>({ op: "state" });
				// The model gets the owner's message exactly once: in the resumed conversation or in the request itself.
				const next = nextState.requests.at(-1)!;
				expect(`${next.resumed}\n${JSON.stringify(next.content)}`.split("PUBLIC_SDK_AFTER_COMPACTION").length - 1).toBe(1);
				expect(nextState.requests.at(-1)?.ruleCount).toBe(1);
				expect(nextState.requests.at(-1)?.snapshot).toBe(false);
			} else {
				expect(accepted).toBe(false);
				expect(end.accepted).toBe(false);
				expect(end.failure).toMatchObject({ kind: "refused" });
				expect(end.aborted).toBe(false);
				expect(residentAfter.resident).toEqual(residentBefore.resident);
				expect(workingProjection(after.active.slice(0, before.active.length))).toEqual(workingProjection(before.active));
			}
			evidence(mode === "normal" ? "task-7-continuity" : "task-7-failure", `sdk-${mode}`, {
				accepted, failure: end.failure, residentBefore: residentBefore.resident, residentAfter: residentAfter.resident,
				startsBefore: residentBefore.starts, startsAfter: residentAfter.starts,
				auxiliaryQueries: residentAfter.requests.filter((request) => !request.resident).length,
				structuredRefusal: mode === "refusal", actualAdapter: true, fakeSdkBoundary: true,
				mainRuleCount: residentBefore.requests[0]?.ruleCount, mainSnapshot: residentBefore.requests[0]?.snapshot,
				auxiliaryRuleCounts: residentAfter.requests.filter((request) => !request.resident).map((request) => request.ruleCount),
			});
		} finally { await h.stop(); }
	}, 180_000);
}

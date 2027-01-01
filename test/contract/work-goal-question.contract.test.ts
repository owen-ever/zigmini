import { expect, test } from "bun:test";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { DecisionService } from "../../src/decisions.ts";
import { Hub } from "../../src/hub.ts";
import type { OmoEvent } from "../../src/omo/client.ts";
import { Store } from "../../src/store.ts";
import { WorkRouter } from "../../src/work.ts";
import { startHarness } from "./harness.ts";

// Bug 1024: measure the goal itself, not a quiet model or the absence of a work report.
test("a work handles instructions but its goal rests until the released question is answered", async () => {
	let router: WorkRouter | undefined;
	let hub: Hub | undefined;
	let decisions: DecisionService | undefined;
	let db: Store | undefined;
	const errors: unknown[] = [];
	const h = await startHarness({
		modelFixture: join(import.meta.dir, "../fixtures/agent-collaboration-gaps-model.ts"),
		compactionSettings: { enabled: false, speculativeEnabled: false, idleCompactionEnabled: false },
		onEvent(event) {
			if (!router?.onEvent(event)) void hub?.onEvent(event).catch(error => errors.push(error));
		},
	});
	try {
		const store = new Store(join(h.home, "question-db"));
		db = store;
		const gateway = async () => {
			const local = new Hub(store, new DialogGate(60_000), { name: "fake", transcribe: async () => "" },
				{ cwd: h.workDir, sessionDir: h.sessionDir, permissionPreset: "full-access", sttLanguage: "ko" }, () => {});
			hub = local;
			const work = new WorkRouter(store, h.omo, {
				sessionDir: h.sessionDir, permissionPreset: "full-access",
				onPublished: event => local.publishStored(event), onUpdate() {}, onError: error => errors.push(error),
				onBound: owner => { local.bindScopedUiOwner(owner); },
				onUnbound: owner => local.releaseScopedUiOwner(owner),
				onInstructionQueued: owner => local.releaseScopedQuestions(owner),
				onDecisionsChanged: () => decisions?.refresh(),
				onUiEvent(owner, event) {
					if (event.type === "question_resolved") local.handleScopedQuestionResolution(owner, event);
					else local.handleScopedUiRequest(owner, event);
				},
			});
			router = work;
			decisions = new DecisionService(store, {
				liveBinding: decision => local.decisionLiveBinding(decision),
				sendLive: decision => local.sendDecisionLive(decision),
				dispatchMain: async () => { throw new Error("unexpected_main_dispatch"); },
				dispatchWork: id => work.dispatch(id), reconcile: decision => work.reconcile(String(decision.workId)),
			}, () => {}, { onHistory: event => local.publishStored(event) });
			local.attachOmo(h.omo);
			local.attachDecisions(decisions);
			await local.onOmoStatus("ready");
			await work.onStatus("ready");
			return { local, work, decisions };
		};
		let on = await gateway();
		const script = {
			"main:Q1START": [{ text: "Ready" }],
			"*:WAITCASE": [
				{ name: "create_goal", arguments: { objective: "Finish the selection" } },
				{ name: "ask_user_question", arguments: { waitForAnswer: true, required: true,
					questions: [{ header: "DB", question: "Which database?", multiSelect: false, options: [{ label: "SQLite" }, { label: "Postgres" }] }] } },
				...Array.from({ length: 200 }, (_, i) => ({ text: `Handled ${i}` })),
			],
		};
		expect((await fetch(`${h.fakeModelUrl}/__script`, { method: "POST", body: JSON.stringify(script), signal: AbortSignal.timeout(5000) })).ok).toBe(true);
		await on.local.sendText("main", "Q1START", { channel: "web", adapter: "goal" }, "owner");
		await h.waitForEvent("main ready", event => event.type === "agent_end");
		const sourceSessionPath = store.getConversation("main")?.threadId;
		if (!sourceSessionPath) throw new Error("main_missing");
		const request = (operation: "start" | "send", payload: Record<string, unknown>) => on.work.request({
			operation, sourceSessionPath, requestKey: JSON.stringify([sourceSessionPath, crypto.randomUUID()]), payload,
		});
		await request("start", { title: "WAITCASE", goal: "WAITCASE", cwd: h.workDir, instructions: "WAITCASE" });
		const asked = await h.waitForEvent("required question", e => e.type === "extension_ui_request" && e.method === "question");
		expect(asked.waitForAnswer).toBe(true);
		const { sessionId } = asked;
		const [card] = store.openDecisions();
		if (!card?.workId) throw new Error("card_missing");
		const after = (from: number, predicate: (event: OmoEvent) => boolean) => (event: OmoEvent) =>
			event.sessionId === sessionId && h.events.indexOf(event) >= from && predicate(event);
		const instruct = async (instructions: string) => {
			const from = h.events.length;
			await request("send", { work_id: card.workId, instructions, no_report: instructions === "FIRSTSTEER" });
			const input = await h.waitForEvent("instruction", after(from, e => e.type === "message_start" && JSON.stringify(e.message).includes(instructions)));
			return h.waitForEvent("handled", after(h.events.indexOf(input), e => e.type === "agent_end"));
		};
		const end = await instruct("FIRSTSTEER");
		expect(store.getDecision(card.id)?.reason).toBe("instruction_released");
		const entries = async () => (await h.omo.command<{ entries: { customType?: string; message?: { toolName?: string; isError?: boolean } }[] }>("get_entries", { sessionId })).entries;
		expect((await entries()).find(e => e.message?.toolName === "create_goal")?.message?.isError).toBe(false);
		// Time is under test. The goal's user grace is 10 seconds.
		await Bun.sleep(45_000);
		const wakes = () => {
			const events = h.events.slice(h.events.indexOf(end) + 1).filter(e => e.sessionId === sessionId);
			return events.filter((e, i) => {
				if (e.type !== "agent_start") return false;
				const first = events.slice(i + 1).find(next => next.type === "message_start" || next.type === "agent_end");
				return (first?.message as { customType?: string } | undefined)?.customType === "goal-continuation";
			}).length;
		};
		console.log(`WORK_GOAL window_s=45 goal_wakes=${wakes()}`);
		expect(wakes()).toBe(0);
		// The gateway restarts while the work rests. The new one knows the wait from the stored card only.
		on.work.stop();
		on.decisions.stop();
		on = await gateway();
		await instruct("SECONDSTEER");
		await Bun.sleep(15_000);
		expect(wakes()).toBe(0);
		const pending = store.getDecision(card.id);
		const id = (pending?.payload as { questions: { id: string }[] }).questions[0]?.id;
		if (!id) throw new Error("question_missing");
		const from = h.events.length;
		const start = Date.now();
		const answer = await on.decisions.handleHttp(new Request(`http://127.0.0.1/api/decisions/${card.id}/answer`, {
			method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ mode: "resume", expectedRevision: pending?.revision, submissionId: crypto.randomUUID(),
				response: { answers: { [id]: { selected: ["SQLite"] } } } }),
		}));
		expect(answer.status).toBe(200);
		await h.waitForEvent("answer reaches work", after(from, e => e.type === "message_start" && JSON.stringify(e.message).includes(card.id)), 5000);
		console.log(`WORK_GOAL second_s=15 goal_wakes=${wakes()} answer_ms=${Date.now() - start}`);
		await h.waitForEvent("answer handled", after(from, e => e.type === "agent_end"));
		expect(errors).toEqual([]);
	} finally {
		decisions?.stop();
		router?.stop();
		try { await h.stop(); } finally { db?.close(); }
	}
}, 180_000);

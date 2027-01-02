import { expect, test } from "bun:test";
import { EventEmitter, once } from "node:events";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { DecisionService } from "../../src/decisions.ts";
import { Hub } from "../../src/hub.ts";
import type { DecisionInfo } from "../../src/protocol.ts";
import { Store } from "../../src/store.ts";
import { type Harness, startHarness, within } from "./harness.ts";

// User rule 2026-10-19: a main question never pauses main, required or optional. The bridge, OMO and the gateway
// Hub, Store and decision service are real; only the model is the fake fixture.

interface Main {
	readonly runtime: Harness;
	readonly store: Store;
	send(text: string): Promise<void>;
	/** Runs `action` and resolves when the main turn it starts completes. */
	turn(label: string, action: () => Promise<unknown>): Promise<void>;
	question(): DecisionInfo;
	request(path: string, init?: RequestInit): Promise<Response>;
	modelSaw(text: string | RegExp): boolean;
}

async function withMain(name: string, body: (m: Main) => Promise<void>): Promise<void> {
	let runtime: Harness | undefined;
	let hub: Hub | undefined;
	let store: Store | undefined;
	let decisions: DecisionService | undefined;
	let http: ReturnType<typeof Bun.serve> | undefined;
	const turns = new EventEmitter();
	try {
		runtime = await startHarness({
			onEvent(event) {
				hub?.onEvent(event);
				if (event.type === "extension_ui_request" && event.method === "select"
					&& Array.isArray(event.options) && event.options.includes("Allow once")) {
					runtime?.omo.send({ type: "extension_ui_response", sessionId: event.sessionId, id: event.id, value: "Allow once" });
				}
			},
		});
		const active = runtime;
		const db = new Store(join(active.home, `${name}-db`));
		store = db;
		const mainHub = new Hub(db, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, {
			cwd: active.workDir, sessionDir: active.sessionDir, permissionPreset: "read-only", sttLanguage: "ko",
		}, (event) => {
			if (event.type === "turn.completed" && event.conv === "main") turns.emit("completed");
		});
		hub = mainHub;
		const service = new DecisionService(db, {
			liveBinding: (decision) => mainHub.decisionLiveBinding(decision),
			sendLive: (decision) => mainHub.sendDecisionLive(decision),
			dispatchMain: (input) => mainHub.dispatchDecisionMain(input),
			dispatchWork: async () => { throw new Error("unexpected_work_dispatch"); },
			reconcile: (decision) => mainHub.reconcileDecisionMain(decision.ownerConv),
		}, () => {}, { onHistory: (event) => mainHub.publishStored(event) });
		decisions = service;
		mainHub.attachOmo(active.omo);
		mainHub.attachDecisions(service);
		await mainHub.onOmoStatus("ready");
		const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => service.handleHttp(req) });
		http = server;
		await body({
			runtime: active, store: db,
			async send(text) {
				const completed = once(turns, "completed");
				await mainHub.sendText("main", text, { channel: "web", adapter: "nonblocking-contract" }, "owner");
				await within(completed, `main turn for ${text}`, 60_000);
			},
			async turn(label, action) {
				const completed = once(turns, "completed");
				await action();
				await within(completed, `main turn for ${label}`, 60_000);
			},
			question() {
				const found = db["allDecisions"]("conv:main").filter((decision) => decision.method === "question");
				expect(found).toHaveLength(1);
				return service.get(found[0]!.id);
			},
			request: (path, init) => fetch(`http://127.0.0.1:${server.port}${path}`, { ...init, signal: AbortSignal.timeout(10_000) }),
			modelSaw: (text) => active.fakeModelRequests().some((request) => request.userMessages.some((message) => typeof text === "string" ? message.includes(text) : text.test(message))),
		});
	} finally {
		const errors: unknown[] = [];
		for (const close of [
			() => decisions?.stop(),
			() => http?.stop(true),
			() => hub?.onOmoStatus("disconnected"),
			() => runtime?.stop(),
			() => store?.close(),
		]) {
			try { await close(); } catch (error) { errors.push(error); }
		}
		if (errors.length) throw new AggregateError(errors, `${name} fixture cleanup failed`);
	}
}

function answerBody(decision: DecisionInfo, mode: "answer" | "resume", label: string): RequestInit {
	const questionId = (decision.payload as { questions: { id: string }[] }).questions[0]!.id;
	return {
		method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode,
			response: { answers: { [questionId]: { selected: [label] } } } }),
	};
}

test("a required main question ends main's turn at once; the next chat runs a turn and the late answer reaches main", async () => {
	await withMain("required-main", async (m) => {
		const toolEnded = m.runtime.waitForEvent("ask tool result", (event) =>
			event.type === "tool_execution_end" && event.toolName === "ask_user_question", 60_000);
		await m.send("please ask me something");
		expect((await toolEnded).isError).not.toBe(true);
		const open = m.question();
		expect(open).toMatchObject({ status: "pending", bindingState: "closed", reason: "main_released", deadlineAt: null,
			allowedActions: ["resume", "recheck"] });
		// Bug 987: the engine has read the words that started the turn before it asks, so the card quotes them and nothing else.
		expect(open.payload).toHaveProperty("sourceReferences", [{ seq: expect.any(Number), role: "user", text: "please ask me something" }]);

		await m.send("an unrelated chat line");
		expect(m.modelSaw("an unrelated chat line")).toBe(true);
		const still = m.question();
		expect(still).toMatchObject({ status: "pending", reason: "main_released", allowedActions: ["resume", "recheck"] });

		let status = 0;
		await m.turn("late answer", async () => {
			status = (await m.request(`/api/decisions/${still.id}/answer`, answerBody(still, "resume", "Postgres"))).status;
		});
		expect(status).toBe(200);
		expect(m.modelSaw("ZGW_DECISION_COMMAND")).toBe(true);
		expect(m.modelSaw(/ZGW_DECISION_COMMAND.*selected\W+Postgres/s)).toBe(true);
		expect(m.store.getDecision(still.id)).toMatchObject({ answerRoute: "follow_up_command", answer: JSON.parse(String(answerBody(still, "resume", "Postgres").body)).response });
	});
}, 180_000);

test("an optional main question keeps main free too; after a chat its answer is accepted and reaches main", async () => {
	await withMain("optional-main", async (m) => {
		await m.send("please ask me later");
		const open = m.question();
		expect(open).toMatchObject({ status: "pending", bindingState: "live", allowedActions: ["answer"] });
		expect(typeof open.deadlineAt).toBe("number");

		await m.send("an unrelated chat line");
		expect(m.modelSaw("an unrelated chat line")).toBe(true);
		const still = m.question();
		expect(still).toMatchObject({ status: "pending", reason: null, allowedActions: ["answer"] });

		// OMO itself starts the turn that delivers an optional answer, so the signal is its native settle event.
		const seen = new Set(m.runtime.events);
		const settled = m.runtime.waitForEvent("turn after the optional answer", (event) => !seen.has(event) && event.type === "agent_settled", 60_000);
		expect((await m.request(`/api/decisions/${still.id}/answer`, answerBody(still, "answer", "SQLite"))).status).toBe(200);
		await settled;
		expect(m.modelSaw(/Answer to question[^]*DB: SQLite/)).toBe(true);
		expect(m.store.getDecision(still.id)).toMatchObject({ status: "delivered", answerRoute: "live_response" });
	});
}, 180_000);

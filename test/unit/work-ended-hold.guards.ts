import { deepStrictEqual, equal } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmoClient } from "../../src/omo/client.ts";
import type { WorkRouter } from "../../src/work.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 768: a work that reported cancelled, failed or that the whole work is completed and ended that turn leaves its engine session held, so the engine's own goal, watch and
// background wakes start no further turn. Only the engine's far side is fake: it holds on any of its Stop commands, and keeps a prompt
// that meets the hold as a notice (senpi modes/rpc/automatic-input-gate.ts holdAutomaticInput).
type Kind = "cancelled" | "failed" | "completed" | "waiting";
const SESSION = "work-session", MAIN = "main-session";
export interface Modules {
	readonly hub: typeof import("../../src/hub.ts");
	readonly approvals: typeof import("../../src/approvals.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly work: typeof import("../../src/work.ts");
	readonly client: typeof import("../../src/omo/client.ts");
	readonly owned: typeof import("../../src/engine/owned-execution.ts");
}
export const load = async (src: string): Promise<Modules> => ({
	hub: await import(join(src, "hub.ts")), approvals: await import(join(src, "approvals.ts")), store: await import(join(src, "store.ts")),
	work: await import(join(src, "work.ts")), client: await import(join(src, "omo/client.ts")),
	owned: await import(join(src, "engine/owned-execution.ts")),
});

function fixture(m: Modules, kind: Kind) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-768-unit-"));
	const store = new m.store.Store(dir);
	const mainPath = join(dir, "main.jsonl");
	const workPath = join(dir, "work.jsonl");
	const hub = new m.hub.Hub(store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" }, {
		cwd: dir, sessionDir: dir, permissionPreset: "full-access", sttLanguage: "ko",
	}, () => {});
	store.setThread("main", mainPath);
	const engine = { held: false, isStreaming: true, open: true, listError: null as Error | null, prompts: [] as { id: unknown; held: boolean }[], calls: [] as string[],
		/** A prompt that comes while the engine still stops a turn waits in the queue, and nothing starts it there. */
		stopping: false, queue: [] as { text: string; mode: string; clientInputId: string }[], texts: new Map<string, string>(),
		/** What the engine does with a hold or a prompt before its answer. */
		onHold: async () => {}, onPrompt: async () => {}, onState: async () => {}, onRelease: async () => {} };
	const errors: unknown[] = [];
	const entries: { id: string; type: string; customType: string; data: unknown }[] = [];
	const { work, command: start } = store.createWork({
		ownerConv: "main", title: "Hold fixture", goal: "Hold fixture", cwd: dir, sessionPath: workPath, sourceSessionPath: mainPath,
		requestKey: "start", payload: { instructions: "fixture start" },
	});
	const omo = {
		currentStatus: "ready",
		async command(type: string, params: Record<string, unknown> = {}) {
			if (["open_session", "interrupt", "abort", "resume_session", "resume_queued_input", "prompt"].includes(type)) engine.calls.push([type, params.background ?? params.mode].filter(Boolean).join(":"));
			switch (type) {
				case "open_session": return { sessionId: SESSION };
				case "list_sessions":
					if (engine.listError) throw engine.listError;
					// A work's session is a worker: the engine leaves it out unless it is asked for.
					return { sessions: [...params.include_workers === true ? [{ sessionId: SESSION, sessionPath: workPath, status: engine.open ? "open" : "parked", attached: true }] : [], { sessionId: MAIN, sessionPath: mainPath, status: "open", attached: true }] };
				case "extension_request":
					if (params.name === "zgw.work_identity") return params.sessionId === MAIN ? { role: "main", conv: "main", sessionPath: mainPath } : { role: "work", workId: work.id, sessionPath: workPath };
					if (params.name === "omo.task.list") return [];
					break;
				case "get_entries": return { entries, leafId: entries.at(-1)?.id ?? null };
				case "prompt":
					engine.prompts.push({ id: params.clientInputId, held: engine.held });
					engine.texts.set(String(params.clientInputId), String(params.message));
					await engine.onPrompt();
					if (engine.stopping) {
						engine.queue.push({ text: String(params.message), mode: "steer", clientInputId: String(params.clientInputId) });
						return { disposition: "queued" };
					}
					return engine.held ? { disposition: "handled", heldAsNotice: true } : { disposition: "started" };
				case "get_state": {
					const state = { isStreaming: engine.isStreaming, atomicQueuedResume: true, queueEpoch: "epoch", ordered: [...engine.queue], lifecycle: { state: engine.isStreaming ? "running" : engine.held ? "paused" : "idle" } };
					await engine.onState();
					return state;
				}
				case "interrupt":
				case "abort":
					if (params.background === "hold") await engine.onHold();
					if (params.background === "hold" || params.background === "session" || params.intent === "stop") engine.held = true;
					return { interrupted: false, background: { stopped: [], failed: [] } };
				case "resume_queued_input":
					engine.queue = engine.queue.filter((input) => input.clientInputId !== params.clientInputId);
					return { disposition: "started" };
				case "resume_session":
					await engine.onRelease();
					engine.held = false;
					return { resumed: true };
			}
			throw new Error(`Unexpected engine call: ${type}`);
		},
		send() {},
	} as unknown as OmoClient;
	const settled = Promise.withResolvers<void>();
	const connect = async (ackTimeoutMs?: number) => {
		const router = new m.work.WorkRouter(store, omo, {
			sessionDir: dir, permissionPreset: "full-access", onPublished: (event) => hub.publishStored(event),
			onSettled: () => settled.resolve(), onError: (error) => { errors.push(error); }, ackTimeoutMs,
		});
		await router.onStatus("ready");
		return router;
	};
	const sourceKey = JSON.stringify([workPath, "report-call"]);
	/** The work's report on its latest command is in its session file; `send` also delivers the report call itself. */
	const report = async (router: WorkRouter, send: boolean) => {
		const command = store.latestWorkCommand(work.id)!;
		const data = { work_id: work.id, command_seq: command.seq, command_id: command.id, kind, report_id: sourceKey, summary: "fixture report", details: {},
			// Bug 767: the end of the whole work.
			...(kind === "completed" ? { scope: "work" } : {}) };
		entries.push({ id: "report-entry", type: "custom", customType: "zgw.work_report", data });
		if (!send) return;
		await router.request({ operation: "report", requestKey: sourceKey, sourceSessionPath: workPath, payload: { work_id: work.id, entry_id: "report-entry", report: data } });
		equal(store.getWork(work.id)?.status, kind);
		equal(engine.held, false, "the report alone must not cut off the turn that sent it");
	};
	return {
		store, engine, errors, work, connect, report,
		async begin(ackTimeoutMs?: number) {
			const router = await connect(ackTimeoutMs);
			await router.dispatch(work.id);
			equal(store.getWorkCommand(start.id)?.delivery, "accepted");
			router.onEvent({ type: "agent_start", sessionId: SESSION });
			if (kind === "cancelled") {
				store.addWorkCommand(work.id, { kind: "cancel", sourceSessionPath: mainPath, requestKey: "cancel", payload: { reason: "fixture cancel", mode: "cooperative" } });
				await router.dispatch(work.id);
			}
			return router;
		},
		async endTurn(router: WorkRouter) {
			engine.isStreaming = false;
			router.onEvent({ type: "agent_end", sessionId: SESSION });
			router.onEvent({ type: "agent_settled", sessionId: SESSION });
			await settled.promise;
		},
		/** The end of a turn that the engine follows with the next one: no agent_settled comes. Resolves once the work's line of sending is empty. */
		async turnGoesOn(router: WorkRouter, event: { willRetry?: boolean } = {}) {
			router.onEvent({ type: "agent_end", sessionId: SESSION, ...event });
			await router.dispatch(work.id);
		},
		instruction: (payload: object = {}) => store.addWorkCommand(work.id, { kind: "instruct", sourceSessionPath: mainPath, requestKey: "next", payload: { instructions: "fixture next", ...payload } }),
		/** Another command of main. */
		command: (kind: "instruct" | "cancel", requestKey: string) => store.addWorkCommand(work.id, { kind, sourceSessionPath: mainPath, requestKey,
			payload: kind === "instruct" ? { instructions: `fixture ${requestKey}` } : { reason: "fixture", mode: "cooperative" } }),
		async instruct(router: WorkRouter, payload: object = {}) {
			const command = this.instruction(payload);
			await router.dispatch(work.id);
			return command;
		},
		/** main asks the ended work to clean up and stop, or presses Stop on it (`interrupt`). */
		async cancel(router: WorkRouter, mode: "cooperative" | "interrupt" = "cooperative") {
			const command = store.addWorkCommand(work.id, { kind: "cancel", sourceSessionPath: mainPath, requestKey: `late-${mode}`, payload: { reason: "fixture", mode } });
			await router.dispatch(work.id);
			return command;
		},
		/** The turn of a command begins: the engine puts its text into the conversation. */
		reads(router: WorkRouter, command: { readonly id: string }) {
			router.onEvent({ type: "message_end", sessionId: SESSION, message: { role: "user", content: [], clientInputId: command.id } });
		},
		/** The engine commands since the work's first instruction was sent, without the prompts. */
		control: () => engine.calls.filter((call) => call !== "open_session" && call !== "prompt"),
		close(...routers: WorkRouter[]) {
			for (const router of routers) router.stop();
			store.close();
			rmSync(dir, { recursive: true, force: true });
		},
	};
}

const endedTurn = (kind: Kind, send: boolean) => async (m: Modules) => {
	const f = fixture(m, kind);
	const router = await f.begin();
	try {
		await f.report(router, send);
		await f.endTurn(router);
		equal(f.store.getWork(f.work.id)?.status, kind);
		equal(f.engine.held, true, `the ${kind} report and the end of its turn left the work session un-held`);
		deepStrictEqual([f.control(), f.errors], [["interrupt:hold"], []]);
	} finally { f.close(router); }
};
/** A work whose report was taken while its turn still runs. */
const reported = (kind: Kind, check: (f: ReturnType<typeof fixture>, router: WorkRouter, m: Modules) => Promise<void>, ackTimeoutMs?: number) => async (m: Modules) => {
	const f = fixture(m, kind);
	const router = await f.begin(ackTimeoutMs);
	try {
		await f.report(router, true);
		await check(f, router, m);
	} finally { f.close(router); }
};

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "holds the work session after a cancelled report and the end of its turn", run: endedTurn("cancelled", true) },
	{ name: "holds the work session after a failed report and the end of its turn", run: endedTurn("failed", true) },
	{ name: "holds the work session after the whole work is reported completed and the end of its turn", run: endedTurn("completed", true) },
	{ name: "holds the work session when the report is first read after its turn ended", run: endedTurn("cancelled", false) },
	{
		name: "holds the work session when the gateway restarts between the report and the end of the turn",
		async run(m) {
			const f = fixture(m, "cancelled");
			const before = await f.begin();
			let after: WorkRouter | undefined;
			try {
				await f.report(before, true);
				before.stop();
				f.engine.isStreaming = false;
				after = await f.connect();
				equal(f.engine.held, true, "the restarted gateway left the ended work's session un-held");
			} finally { f.close(before, ...(after ? [after] : [])); }
		},
	},
	{
		// A held session keeps a prompt as a notice and starts no turn, so an instruction sent without the release is never carried out.
		name: "releases the hold right before the next instruction of a failed work",
		async run(m) {
			const f = fixture(m, "failed");
			const router = await f.begin();
			try {
				await f.report(router, true);
				await f.endTurn(router);
				equal(f.engine.held, true, "the failed work's session was never held");
				const next = await f.instruct(router);
				deepStrictEqual(f.engine.prompts.at(-1), { id: next.id, held: false });
			} finally { f.close(router); }
		},
	},
	{
		name: "does not hold a work that took a new instruction before the reporting turn ended",
		async run(m) {
			const f = fixture(m, "cancelled");
			const router = await f.begin();
			try {
				await f.report(router, true);
				const next = await f.instruct(router);
				await f.endTurn(router);
				deepStrictEqual(f.engine.prompts.at(-1), { id: next.id, held: false });
				equal(f.engine.held, false, "the hold met an instruction that was already sent");
			} finally { f.close(router); }
		},
	},
	{
		name: "holds at the first end of a turn after the report, once, though the engine goes on and never settles",
		run: reported("failed", async (f, router) => {
			await f.turnGoesOn(router, { willRetry: true });
			deepStrictEqual(f.control(), [], "the reporting turn is tried again");
			await f.turnGoesOn(router, { willRetry: false });
			await f.turnGoesOn(router);
			deepStrictEqual(f.control(), ["interrupt:hold"]);
		}),
	},
	{
		name: "holds no work that still waits or runs",
		async run(m) {
			await reported("waiting", async (f, router) => {
				await f.turnGoesOn(router);
				await f.endTurn(router);
				deepStrictEqual(f.control(), []);
				await f.instruct(router);
				deepStrictEqual(f.control(), []);
			})(m);
			const f = fixture(m, "failed");
			const router = await f.begin();
			try {
				await f.turnGoesOn(router);
				await f.endTurn(router);
				deepStrictEqual(f.control(), []);
			} finally { f.close(router); }
		},
	},
	{
		name: "a work that main closes without an end report is held at once, and main's next instruction releases it",
		run: reported("waiting", async (f, router) => {
			await f.endTurn(router);
			deepStrictEqual(f.control(), [], "a work that waits is not held");
			const main = f.store.getConversation("main")!.threadId!;
			await router.request({ operation: "close", requestKey: JSON.stringify([main, "close"]), sourceSessionPath: main, payload: { work_id: f.work.id, summary: "fixture close" } });
			await router.dispatch(f.work.id);
			deepStrictEqual([f.store.getWork(f.work.id)?.status, f.control()], ["completed", ["interrupt:hold"]], "nobody holds the closed work, so its goal can start it again");
			await f.turnGoesOn(router);
			const next = await f.instruct(router);
			deepStrictEqual(f.engine.prompts.at(-1), { id: next.id, held: false }, "the instruction was lost in the held session");
			deepStrictEqual([f.control(), f.errors], [["interrupt:hold", "resume_session:release"], []]);
		}),
	},
	{
		name: "a status request does not release the hold; main's next instruction after it does",
		run: reported("failed", async (f, router) => {
			await f.turnGoesOn(router);
			await f.instruct(router, { watcher: "status_request" });
			await f.turnGoesOn(router);
			deepStrictEqual([f.engine.held, f.control()], [true, ["interrupt:hold"]]);
			const next = f.store.addWorkCommand(f.work.id, { kind: "instruct", sourceSessionPath: "main", requestKey: "after", payload: { instructions: "fixture after" } });
			await router.dispatch(f.work.id);
			deepStrictEqual([f.engine.prompts.at(-1), f.control()], [{ id: next.id, held: false }, ["interrupt:hold", "resume_session:release"]]);
		}),
	},
	{
		name: "an instruction the work took is followed by another without a second release, and a new end report holds again",
		run: reported("failed", async (f, router) => {
			await f.turnGoesOn(router);
			await f.instruct(router);
			const more = f.store.addWorkCommand(f.work.id, { kind: "instruct", sourceSessionPath: "main", requestKey: "more", payload: { instructions: "fixture more" } });
			await router.dispatch(f.work.id);
			deepStrictEqual(f.control(), ["interrupt:hold", "resume_session:release"]);
			f.store.recordWorkUpdate(f.work.id, { sourceKey: "second-report", kind: "completed", commandSeq: more.seq, summary: "fixture second end", details: {} });
			await f.turnGoesOn(router);
			deepStrictEqual(f.control(), ["interrupt:hold", "resume_session:release", "interrupt:hold"]);
		}),
	},
	{
		name: "a second end report on a later cancel is held after its own turn, too",
		run: reported("failed", async (f, router) => {
			await f.turnGoesOn(router);
			const cancel = await f.cancel(router);
			f.reads(router, cancel);
			f.store.recordWorkUpdate(f.work.id, { sourceKey: "second-report", kind: "cancelled", commandSeq: cancel.seq, summary: "fixture second end", details: {} });
			await f.turnGoesOn(router);
			await f.turnGoesOn(router);
			deepStrictEqual(f.control(), ["interrupt:hold", "resume_session:release", "interrupt:hold"]);
		}),
	},
	{
		name: "a cancel reaches a work that ended, and the session is held again after its turn without a new report",
		run: reported("failed", async (f, router) => {
			await f.turnGoesOn(router);
			const cancel = await f.cancel(router);
			deepStrictEqual(f.engine.prompts.at(-1), { id: cancel.id, held: false }, "the cancel was lost in the held session");
			f.reads(router, cancel);
			await f.turnGoesOn(router);
			await f.turnGoesOn(router);
			deepStrictEqual([f.control(), f.errors], [["interrupt:hold", "resume_session:release", "interrupt:hold"], []]);
		}),
	},
	{
		name: "the end of an earlier turn, or an idle state, does not hold the session before it read the cancel",
		run: reported("failed", async (f, router) => {
			await f.turnGoesOn(router);
			const cancel = await f.cancel(router);
			// The answer of the earlier turn is a message, too.
			router.onEvent({ type: "message_end", sessionId: SESSION, message: { role: "assistant", content: [] } });
			await f.turnGoesOn(router);
			f.engine.isStreaming = false;
			await router.reconcile(f.work.id);
			await router.dispatch(f.work.id);
			deepStrictEqual(f.control(), ["interrupt:hold", "resume_session:release"], "the hold cut off the turn of the cancel");
			f.reads(router, cancel);
			await f.turnGoesOn(router);
			deepStrictEqual(f.control(), ["interrupt:hold", "resume_session:release", "interrupt:hold"]);
		}),
	},
	{
		name: "a cancel that came while the hold still stopped a turn starts from the queue, also after a restart of the gateway, and nothing else does",
		run: reported("failed", async (f, router) => {
			await f.turnGoesOn(router);
			const [start] = f.engine.texts;
			f.engine.queue = [{ text: start![1], mode: "steer", clientInputId: start![0] }];
			f.engine.isStreaming = false;
			await router.reconcile(f.work.id);
			deepStrictEqual(f.control(), ["interrupt:hold"], "an old command of the ended work started again");
			Object.assign(f.engine, { queue: [], isStreaming: true, stopping: true });
			const cancel = await f.cancel(router);
			await f.turnGoesOn(router);
			const waiting = f.engine.queue;
			Object.assign(f.engine, { isStreaming: false, stopping: false });
			const sent = ["interrupt:hold", "resume_session:release", "resume_queued_input"];
			await router.reconcile(f.work.id);
			deepStrictEqual(f.control(), sent, "the cancel stayed in the queue");
			router.stop();
			f.engine.queue = waiting;
			const next = await f.connect();
			await next.reconcile(f.work.id);
			await next.dispatch(f.work.id);
			deepStrictEqual([f.engine.queue, f.control().includes("interrupt:hold", 1)], [[], false], "the next gateway held the session instead");
			f.reads(next, cancel);
			await f.turnGoesOn(next);
			equal(f.control().at(-1), "interrupt:hold");
			next.stop();
		}),
	},
	{
		name: "an instruction that was lost before it lifted the hold does not count as its end: the next command lifts it, after a restart of the gateway",
		run: reported("completed", async (f, router) => {
			await f.turnGoesOn(router);
			// The gateway went away after it had marked the instruction as being sent and before the engine lifted the hold.
			const lost = f.instruction();
			f.store.setWorkCommandDelivery(lost.id, "sending");
			f.store.setWorkCommandDelivery(lost.id, "unknown", { error: "ack_timeout" });
			router.stop();
			const next = await f.connect();
			const cancel = await f.cancel(next);
			deepStrictEqual([f.engine.prompts.at(-1), f.control()], [{ id: cancel.id, held: false }, ["interrupt:hold", "resume_session:release"]]);
			next.stop();
		}),
	},
	{
		name: "a release that fails leaves the session held, so the next command releases it again; an answered release is not sent twice",
		async run(m) {
			// After an answer that was lost only a cancel goes past the instruction; after a refusal the next instruction goes, too.
			for (const [error, delivery, kind] of [[new Error("fixture: the connection was lost"), "unknown", "cancel"], [new m.client.OmoCommandError("resume_session", "not_now"), "rejected", "instruct"]] as const) {
				await reported("failed", async (f, router) => {
					await f.turnGoesOn(router);
					f.engine.onRelease = async () => { throw error; };
					const first = await f.instruct(router);
					deepStrictEqual([f.store.getWorkCommand(first.id)?.delivery, f.engine.held], [delivery, true]);
					f.engine.onRelease = async () => {};
					for (const key of ["second", "third"]) {
						const command = f.command(kind, key);
						await router.dispatch(f.work.id);
						deepStrictEqual([f.engine.prompts.at(-1), f.control()], [{ id: command.id, held: false }, ["interrupt:hold", "resume_session:release", "resume_session:release"]], `${delivery}, ${key}`);
					}
				})(m);
			}
		},
	},
	{
		name: "a cancel of an ended work that the engine refuses or never answers leaves its session held after the next turn",
		run: async (m) => {
			for (const onPrompt of [async () => { throw new m.client.OmoCommandError("prompt", "not_now"); }, () => new Promise<void>(() => {})]) {
				await reported("failed", async (f, router) => {
					await f.turnGoesOn(router);
					f.engine.onPrompt = onPrompt;
					await f.cancel(router);
					await f.turnGoesOn(router);
					deepStrictEqual(f.control(), ["interrupt:hold", "resume_session:release", "interrupt:hold"]);
				}, 10)(m);
			}
		},
	},
	{
		name: "a cancel after a person's Stop of an ended work does not lift the Stop",
		run: reported("failed", async (f, router) => {
			await f.turnGoesOn(router);
			await f.cancel(router, "interrupt");
			await f.turnGoesOn(router);
			deepStrictEqual(f.control(), ["interrupt:hold", "interrupt:session"], "a Stop lifts nothing, so there is nothing to hold again");
			const cancel = await f.cancel(router);
			deepStrictEqual(f.engine.prompts.at(-1), { id: cancel.id, held: true });
			deepStrictEqual(f.control(), ["interrupt:hold", "interrupt:session"]);
		}),
	},
	{
		name: "an engine state read before a cancel went out does not hold the turn of that cancel",
		run: reported("failed", async (f, router) => {
			await f.turnGoesOn(router);
			f.engine.isStreaming = false;
			const asked = Promise.withResolvers<void>(), answer = Promise.withResolvers<void>();
			f.engine.onState = async () => { asked.resolve(); await answer.promise; };
			const read = router.reconcile(f.work.id);
			await asked.promise;
			await f.cancel(router);
			answer.resolve();
			await read;
			await router.dispatch(f.work.id);
			deepStrictEqual(f.control(), ["interrupt:hold", "resume_session:release"]);
		}),
	},
	{
		name: "an instruction waits until the engine answered the hold, then the release and the instruction follow",
		run: reported("failed", async (f, router) => {
			const asked = Promise.withResolvers<void>(), answer = Promise.withResolvers<void>();
			f.engine.onHold = async () => { asked.resolve(); await answer.promise; };
			const over = f.turnGoesOn(router);
			await asked.promise;
			f.engine.calls.length = 0;
			const sent = f.instruct(router);
			deepStrictEqual(f.engine.calls, []);
			answer.resolve();
			await Promise.all([over, sent]);
			deepStrictEqual([f.engine.calls, f.engine.prompts.at(-1)?.held], [["resume_session:release", "prompt"], false]);
		}),
	},
	{
		name: "a hold that is due behind a waiting command is dropped when a newer instruction goes first",
		async run(m) {
			const f = fixture(m, "failed");
			const router = await f.begin();
			try {
				const asked = Promise.withResolvers<void>(), answer = Promise.withResolvers<void>();
				f.engine.onPrompt = async () => { asked.resolve(); await answer.promise; };
				f.store.addWorkCommand(f.work.id, { kind: "cancel", sourceSessionPath: "main", requestKey: "slow", payload: { reason: "fixture", mode: "cooperative" } });
				const line = router.dispatch(f.work.id);
				await asked.promise;
				await f.report(router, true);
				router.onEvent({ type: "agent_end", sessionId: SESSION });
				const next = f.instruction();
				answer.resolve();
				await line;
				// No hold went out, so there is nothing to release either.
				deepStrictEqual([f.engine.prompts.at(-1), f.control()], [{ id: next.id, held: false }, []]);
			} finally { f.close(router); }
		},
	},
	{
		name: "a work whose newer instruction has no receipt yet is not held: the session may have taken it",
		run: reported("failed", async (f, router) => {
			f.engine.onPrompt = () => new Promise<void>(() => {});
			const next = await f.instruct(router);
			equal(f.store.getWorkCommand(next.id)?.delivery, "unknown");
			await f.turnGoesOn(router);
			deepStrictEqual(f.control(), []);
		}, 10),
	},
	{
		name: "an engine without the hold is asked once per connection, one line says so, and it never gets a Stop instead",
		run: reported("failed", async (f, router, m) => {
			const refusal = new m.client.OmoCommandError("interrupt", 'background must be "stop" or "session".');
			equal(await m.owned.holdSession({ command: async () => { throw refusal; } }, SESSION), false);
			f.engine.onHold = async () => { throw refusal; };
			const lines: unknown[] = [], log = console.error;
			console.error = (...args: unknown[]) => { lines.push(args); };
			try {
				await f.turnGoesOn(router);
				await f.turnGoesOn(router);
			} finally { console.error = log; }
			deepStrictEqual([f.control(), lines.length, f.errors, f.store.getWork(f.work.id)?.status], [["interrupt:hold"], 1, [], "failed"]);
			const next = await f.instruct(router);
			deepStrictEqual([f.engine.prompts.at(-1)?.id, f.store.getWorkCommand(next.id)?.delivery], [next.id, "accepted"]);
		}),
	},
	{
		name: "a hold that failed is reported and sent again at the next end of a turn",
		run: reported("failed", async (f, router, m) => {
			const failure = new m.client.OmoCommandError("interrupt", "host_draining");
			f.engine.onHold = async () => { throw failure; };
			await f.turnGoesOn(router);
			deepStrictEqual([f.engine.held, f.errors], [false, [failure]]);
			f.engine.onHold = async () => {};
			await f.turnGoesOn(router);
			deepStrictEqual([f.engine.held, f.control()], [true, ["interrupt:hold", "interrupt:hold"]]);
		}),
	},
	{
		name: "a hold refused because the session closed on its way is no error and not noted as held; every other refusal is reported",
		async run(m) {
			const refusals = (["session_not_attached", "host_draining"] as const).map((code) => new m.client.OmoCommandError("interrupt", code));
			for (const [refusal, open, listError, reported768] of [
				[refusals[0]!, false, null, false], [refusals[0]!, true, null, true], [refusals[0]!, false, new Error("fixture list"), true], [refusals[1]!, false, null, true],
			] as const) {
				await reported("failed", async (f, router) => {
					f.engine.onHold = async () => { throw refusal; };
					Object.assign(f.engine, { open, listError });
					await f.turnGoesOn(router);
					const noted = f.store["listWorkUpdates"](f.work.id).some((update) => update.sourceKey.startsWith("ended-hold:"));
					deepStrictEqual([f.errors, noted], [reported768 ? [refusal] : [], false], `${refusal.code}, open ${open}, list ${listError}`);
					// Open again at the next connection, it can go on by itself: it is held then.
					Object.assign(f.engine, { open: true, listError: null, isStreaming: false, onHold: async () => {} });
					router.stop();
					const next = await f.connect();
					deepStrictEqual([f.engine.held, f.control()], [true, ["interrupt:hold", "interrupt:hold"]]);
					next.stop();
				})(m);
			}
		},
	},
	{
		// The engine took the hold but its answer never came: without the release the instruction would be kept as a notice.
		name: "a hold without an answer blocks no instruction, and the next one still releases it",
		run: reported("failed", async (f, router) => {
			f.engine.onHold = () => { f.engine.held = true; return new Promise<void>(() => {}); };
			await f.turnGoesOn(router);
			equal(f.errors.length, 1);
			const next = await f.instruct(router);
			deepStrictEqual(f.engine.prompts.at(-1), { id: next.id, held: false });
		}, 10),
	},
	{
		name: "a reconnect waits for the end of a turn that still runs, and opens no ended work that is held or whose session is closed",
		async run(m) {
			const f = fixture(m, "cancelled");
			const routers = [await f.begin()];
			const reconnect = async () => { routers.at(-1)!.stop(); f.engine.calls.length = 0; const router = await f.connect(); routers.push(router); return router; };
			try {
				await f.report(routers[0]!, true);
				f.engine.open = false;
				await reconnect();
				deepStrictEqual(f.engine.calls, [], "a closed session cannot go on by itself");
				f.engine.open = true;
				f.engine.listError = new Error("fixture list");
				await reconnect();
				deepStrictEqual([f.engine.calls, f.errors.splice(0)], [[], [f.engine.listError]]);
				f.engine.listError = null;
				const router = await reconnect();
				deepStrictEqual(f.engine.calls, ["open_session"], "the reporting turn still runs");
				await f.turnGoesOn(router);
				deepStrictEqual(f.engine.calls, ["open_session", "interrupt:hold"]);
				f.engine.isStreaming = false;
				await reconnect();
				deepStrictEqual([f.engine.calls, f.errors], [[], []]);
			} finally { f.close(...routers); }
		},
	},
];

const WORK = "src/work.ts", ENGINE = "src/engine/owned-execution.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: ENGINE, anchor: "function modeRefused(" },
	{ file: ENGINE, anchor: "export async function holdSession(" },
	{ file: WORK, anchor: "function lastLift(" },
	{ file: WORK, anchor: "this.endTurnOver(work.id);", lines: 1 },
	{ file: WORK, anchor: "if (await this.holdEnded(workId)) continue;", lines: 1 },
	{ file: WORK, anchor: "function sentHold(" },
	{ file: WORK, anchor: "const stopped = stoppedSince(this.store, command), hold = sentHold", lines: 5 },
	{ file: WORK, anchor: "if (hold !== null) this.noteHold(", lines: 1 },
	{ file: WORK, anchor: "private noteHold(" },
	{ file: WORK, anchor: "if (TERMINAL_WORK.has(work.status) && this.unheldEnd(work) !== command.seq)", lines: 2 },
	{ file: WORK, anchor: "event.message.clientInputId === binding.unread", lines: 1 },
	{ file: WORK, anchor: "private unheldEnd(" },
	{ file: WORK, anchor: "private endTurnOver(" },
	{ file: WORK, anchor: "private async holdEnded(" },
	{ file: WORK, anchor: "if (state.isStreaming === false) this.endTurnOver(workId);", lines: 1 },
	{ file: WORK, anchor: 'if (event.type === "agent_end" && event.willRetry !== true) this.endTurnOver(workId);', lines: 1 },
	{ file: WORK, anchor: "function openSessions(" },
	{ file: WORK, anchor: "const open = openSessions(listed);", lines: 5 },
	{ file: WORK, anchor: "private async closedOnTheWay(" },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "hold-becomes-stop", pattern: /background: "hold"/g, replace: () => 'background: "session"' },
	{ name: "due-dropped", pattern: /this\.holdsDue\.set\(workId, lift\);/g, replace: () => "" },
	{ name: "due-kept", pattern: /this\.holdsDue\.delete\(workId\);/g, replace: () => "" },
	{ name: "hold-not-sent-now", pattern: /void this\.dispatch\(workId\)\.catch\(\(error\) => this\.fail\(error\)\);/g, replace: () => "" },
	{ name: "call-dropped", pattern: /this\.endTurnOver\(work(?:Id|\.id)\);/g, replace: () => ";" },
	{ name: "continue-dropped", pattern: /\)\) continue;/g, replace: () => ")) return;" },
	{ name: "bound-dropped", pattern: /await answered\(held, .*?ACK_TIMEOUT_MS\)/g, replace: () => "await held" },
	{ name: "recover-dropped", pattern: /await this\.recover\(work\.id, generation\);/g, replace: () => ";" },
	{ name: "every-refusal-closed", pattern: / \|\| error\.code !== "session_not_attached"/g, replace: () => "" },
	{ name: "open-session-closed", pattern: / && !open\.has\(this\.work\(workId\)\.sessionPath\)/g, replace: () => "" },
	{ name: "any-session-open", pattern: /\.filter\(\(session\) => session\.status === "open"\)/g, replace: () => "" },
];

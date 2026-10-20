import { expect, test } from "bun:test";
import { EventEmitter, once } from "node:events";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { DecisionService } from "../../src/decisions.ts";
import { Hub } from "../../src/hub.ts";
import { OmoClient } from "../../src/omo/client.ts";
import { Store } from "../../src/store.ts";
import { type Harness, startHarness, within } from "./harness.ts";

// Bugs 86 and 72: a main session that used a tool outside the old readiness list (here `write`) and owns an open work
// is rotated by age. The bridge, OMO and the gateway Hub, Store and decision service are real; only the model is the
// fake fixture. Age and quiet limits are zero so the first sweep after a finished turn may rotate.

test("an age rotation retires a main session that used write while a work is open; the next chat runs in the new session", async () => {
	let runtime: Harness | undefined;
	let hub: Hub | undefined;
	let store: Store | undefined;
	let decisions: DecisionService | undefined;
	const turns = new EventEmitter();
	const events: { type: string; conv: string; data: unknown }[] = [];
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
		const db = new Store(join(active.home, "rotation-db"));
		store = db;
		const mainHub = new Hub(db, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, {
			cwd: active.workDir, sessionDir: active.sessionDir, permissionPreset: "read-only", sttLanguage: "ko",
			rotation: { maxAgeMs: 0, idleMs: 0 },
		}, (event) => {
			events.push({ type: event.type, conv: event.conv, data: event.data });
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
		const send = async (text: string) => {
			const completed = once(turns, "completed");
			await mainHub.sendText("main", text, { channel: "web", adapter: "rotation-contract" }, "owner");
			await within(completed, `main turn for ${text}`, 60_000);
		};

		const wrote = active.waitForEvent("write tool result", (event) => event.type === "tool_execution_end" && event.toolName === "write", 60_000);
		await send("please write a note");
		expect((await wrote).isError).not.toBe(true);
		const oldPath = db.getConversation("main")?.threadId;
		expect(oldPath?.startsWith(active.sessionDir)).toBe(true);
		const work = db.createWork({
			ownerConv: "main", title: "open contract work", goal: "stays open", cwd: active.workDir, sessionPath: join(active.sessionDir, "zgw-work-contract.jsonl"),
			requestKey: "rotation-contract-work", sourceSessionPath: oldPath!, payload: { instructions: "hold" },
		}).work;
		expect(mainHub.rotationStatus().main).toEqual({ blocked: false, blockedSince: null, blockers: [] });

		await mainHub.sweepSessions();
		const rotated = events.filter((event) => event.type === "session.rotated" && event.conv === "main");
		expect(rotated.map((event) => (event.data as { reason: string }).reason)).toEqual(["age"]);
		const newPath = db.getConversation("main")?.threadId;
		expect(newPath).not.toBe(oldPath);
		expect(rotated[0]!.data).toMatchObject({ from: oldPath!, to: newPath! });
		expect(db.getWork(work.id)?.status).toBe(work.status);

		const before = active.fakeModelRequests().length;
		await send("hello after the rotation");
		const seen = active.fakeModelRequests().slice(before).flatMap((request) => request.userMessages).join("\n");
		expect(seen).toContain("hello after the rotation");
		expect(seen).toContain("[게이트웨이 알림]");
		expect(seen).toContain(work.id);
		const listed = await active.omo.command<{ sessions?: { sessionPath?: string }[] }>("list_sessions", { include_all: true, include_workers: true });
		expect(listed.sessions?.some((entry) => entry.sessionPath === oldPath)).toBe(false);
		expect(listed.sessions?.some((entry) => entry.sessionPath === newPath)).toBe(true);
	} finally {
		const errors: unknown[] = [];
		for (const close of [
			() => decisions?.stop(),
			() => hub?.onOmoStatus("disconnected"),
			() => runtime?.stop(),
			() => store?.close(),
		]) {
			try { await close(); } catch (error) { errors.push(error); }
		}
		if (errors.length) throw new AggregateError(errors, "rotation contract cleanup failed");
	}
}, 180_000);

for (const scenario of ["verification-recovery", "persistent-monitor", "retained-attachment"] as const) {
	test(`bug 152/153 real rotation: ${scenario}`, async () => {
		let runtime: Harness | undefined;
		let hub: Hub | undefined;
		let store: Store | undefined;
		let observer: OmoClient | undefined;
		let observedSession: string | undefined;
		const signals = new EventEmitter();
		try {
			runtime = await startHarness({
				...(scenario === "persistent-monitor" ? { modelFixture: new URL("../fixtures/rotation-monitor-model.ts", import.meta.url).pathname } : {}),
				onEvent(event) { hub?.onEvent(event); },
			});
			const active = runtime;
			store = new Store(join(active.home, "rotation-recovery-db"));
			const db = store;
			const mainHub = new Hub(db, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, {
				cwd: active.workDir, sessionDir: active.sessionDir, permissionPreset: "full-access", sttLanguage: "en",
				// Short real schedule; tests await the precise completion event, never a sleep or polling loop.
				...{ closeRecovery: { intervalMs: 10, maxAttempts: 3, timeoutMs: 10_000 } },
			}, (event) => {
				if (event.conv === "main" && ["turn.completed", "session.rotated", "session.close.resolved"].includes(event.type)) signals.emit(event.type, event.data);
			});
			hub = mainHub;
			mainHub.attachOmo(active.omo);
			await mainHub.onOmoStatus("ready");
			let reopened = 0;
			let requireReattach = false;
			const send = async (text: string) => {
				const done = once(signals, "turn.completed");
				await mainHub.sendText("main", text, { channel: "web", adapter: "rotation-recovery-contract" }, "owner");
				if (requireReattach) expect(reopened).toBe(1);
				await within(done, "rotation fixture main turn", 60_000);
			};
			if (scenario === "persistent-monitor") {
				const path = join(active.workDir, "watch.txt");
				writeFileSync(path, "initial");
				const tool = active.waitForEvent("monitor eval result", (event) => event.type === "tool_execution_end" && event.toolName === "eval", 30_000);
				await send(`ROTATION_MONITOR ${path}`);
				const result = await tool;
				expect(result.isError, JSON.stringify(result)).not.toBe(true);
				expect(active.events.some((event) => event.type === "extension_event" && event.name === "terminal_monitor_state"
					&& Number((event.data as { activeCount?: number })?.activeCount) > 0)).toBe(true);
			} else await send("hello before forced verification failure");
			const oldPath = db.getConversation("main")?.threadId;
			if (scenario === "retained-attachment") {
				const ready = Promise.withResolvers<void>();
				const extra = new OmoClient(active.url, active.token, {
					onEvent() {},
					onStatus(status) { if (status === "ready") ready.resolve(); },
				});
				observer = extra;
				extra.start();
				await within(ready.promise, "retained attachment connection", 10_000);
				const attached = await extra.command<{ sessionId: string }>("open_session", {
					cwd: active.workDir, sessionPath: oldPath, kind: "interactive", context: { zgw_conv: "main", zgw_role: "main" },
				});
				observedSession = attached.sessionId;
			}
			const command = active.omo.command.bind(active.omo);
			let failList = scenario === "verification-recovery";
			active.omo.command = async <T>(type: string, params?: Record<string, unknown>): Promise<T> => {
				if (type === "open_session") reopened += 1;
				if (type === "list_sessions" && failList) {
					failList = false;
					throw new Error("forced_list_sessions_verification_failure");
				}
				return command<T>(type, params);
			};
			const rotated = once(signals, scenario === "retained-attachment" ? "session.close.resolved" : "session.rotated");
			// Attach a rejection handler now even if the rotation itself fails its assertion.
			const finished = within(rotated, "automatic retirement recovery", 10_000);
			void finished.catch(() => {});
			if (scenario === "verification-recovery") {
				await expect(mainHub.rotateSession("main", "manual")).rejects.toThrow("forced_list_sessions_verification_failure");
			} else if (scenario === "retained-attachment") {
				await expect(mainHub.rotateSession("main", "manual")).rejects.toThrow("session_retirement_unconfirmed");
			} else await mainHub.rotateSession("main", "manual");
			await finished;
			const newPath = db.getConversation("main")?.threadId;
			if (scenario === "retained-attachment") expect(newPath).toBe(oldPath);
			else expect(newPath).not.toBe(oldPath);
			const listed = await command<{ sessions: { sessionPath: string }[] }>("list_sessions", { include_all: true, include_workers: true });
			expect(listed.sessions.some((session) => session.sessionPath === oldPath)).toBe(scenario === "retained-attachment");
			requireReattach = scenario === "retained-attachment";
			await send("hello after recovered rotation");
			expect(db.getConversation("main")?.threadId).toBe(newPath);
		} finally {
			const errors: unknown[] = [];
			for (const close of [
				() => hub?.onOmoStatus("disconnected"),
				() => observedSession && observer?.currentStatus === "ready" ? observer.command("close_session", { sessionId: observedSession }) : undefined,
				() => observer?.stop(), () => runtime?.stop(), () => store?.close(),
			]) {
				try { await close(); } catch (error) { errors.push(error); }
			}
			signals.removeAllListeners();
			if (errors.length) throw new AggregateError(errors, "rotation recovery contract cleanup failed");
		}
	}, 120_000);
}

import { expect, test } from "bun:test";
import { EventEmitter, once } from "node:events";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { DecisionService } from "../../src/decisions.ts";
import { Hub } from "../../src/hub.ts";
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

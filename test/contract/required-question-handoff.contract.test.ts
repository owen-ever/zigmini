import { expect, test } from "bun:test";
import { join } from "node:path";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { bridgeLiveness, GenerationRouter } from "../../src/omo/generations.ts";
import { writeRegistry } from "../../src/runtime/slots.ts";
import { freePort, startHarness, within } from "./harness.ts";

const parked = (id: string) => (e: OmoEvent) => e.sessionId === id &&
	(e.type === "session_parked" || (e.type === "session_closed" && e.reason === "handoff_parked"));
const question = (id: string) => (e: OmoEvent) =>
	e.sessionId === id && e.type === "extension_ui_request" && e.method === "question";

test("native handoff parks a required wait and restores that call exactly once", async () => {
	const h = await startHarness();
	const aPort = Number(new URL(h.url).port);
	const bPort = freePort();
	const now = new Date().toISOString();
	const slot = { version: "contract", snapshot: null, engine: null, since: now };
	const events: OmoEvent[] = [];
	const listeners = new Set<(event: OmoEvent) => void>();
	async function wait(label: string, pred: (e: OmoEvent) => boolean, from = 0) {
		const seen = events.slice(from).find(pred);
		if (seen) return seen;
		const ready = Promise.withResolvers<OmoEvent>();
		const listener = (event: OmoEvent) => { if (pred(event)) ready.resolve(event); };
		listeners.add(listener);
		try { return await within(ready.promise, label, 20_000); }
		finally { listeners.delete(listener); }
	}
	let router: GenerationRouter | undefined;
	let failed = false;
	try {
		writeRegistry(join(h.home, "run/runtime-slots.json"), {
			schema: 1, slots: [{ ...slot, slot: "a", state: "active", port: aPort }, { ...slot, slot: "b", state: "starting", port: bPort }],
		});
		const b = await h.spawnBridge({ ZGW_RUNTIME_SLOT: "b", ZGW_OMO_PORT: String(bPort) }, "bridge-b");
		const ready = Promise.withResolvers<void>();
		const r = router = new GenerationRouter([{ slot: "a", url: h.url }, { slot: "b", url: b.url }], "a", {
			connect: (endpoint, handlers) => new OmoClient(endpoint.url, h.token, handlers, crypto.randomUUID()),
			liveness: (endpoint) => bridgeLiveness(endpoint.url, h.token), log: () => {},
		}, {
			onEvent(e) {
				events.push(e);
				for (const listener of listeners) listener(e);
				if (e.type === "extension_ui_request" && e.method === "select" && typeof e.id === "string")
					r.send({ type: "extension_ui_response", id: e.id, sessionId: e.sessionId, value: "Allow once" });
			},
			onStatus(status) { if (status === "ready") ready.resolve(); },
		});
		r.start();
		await within(ready.promise, "router ready", 30_000);
		await r.command("zgw_transport_resume", {});
		type Open = { sessionId: string; state: { pendingQuestions?: { toolCallId: string; waitForAnswer: boolean }[] } };
		const open = (name: string) => r.command<Open>("open_session", {
			sessionPath: join(h.sessionDir, `${name}.jsonl`), cwd: h.workDir, kind: "interactive",
			retain_on_disconnect: true, auto_title: false, permissionPreset: "full-access",
			context: { zgw_role: "main", zgw_conv: name },
		});
		const { sessionId: original } = await open("question");
		await r.command("prompt", { sessionId: original, message: "please ask me something" });
		const asked = await wait("required question on A", question(original));
		expect(asked.waitForAnswer).toBe(true);
		const callId = asked.toolCallId;
		expect(typeof callId).toBe("string");

		const { sessionId: busy } = await open("busy");
		const control = (action: string) => fetch(`${h.fakeModelUrl}/__control/${action}/question-handoff`, {
			method: action === "entered" ? "GET" : "POST", signal: AbortSignal.timeout(30_000),
		});
		expect((await control("hold")).ok).toBe(true);
		await r.command("prompt", { sessionId: busy, message: "ZGW_TEST_WRITE_HOLD question-handoff" });
		expect((await control("entered")).ok).toBe(true);
		await r.promote("b");
		await r.command("zgw_transport_resume", {});
		const exited = h.waitForOutput(/after a generation drain; not restarting/, "drained OMO exit", 60_000);
		void exited.catch(() => {});
		const drain = await fetch(new URL("/internal/generation", h.url.replace(/^ws/, "http")), {
			method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" },
			body: JSON.stringify({ action: "drain" }), signal: AbortSignal.timeout(30_000),
		});
		expect(drain.ok).toBe(true);
		expect(await drain.json()).toMatchObject({ draining: true });
		console.log("handoff reached native drain with required wait and busy control");
		try {
			await wait("required question parked on A", parked(original));
			expect(events.some(parked(busy))).toBe(false);
			expect(await r.command("get_state", { sessionId: busy })).toMatchObject({ isStreaming: true });
		} finally {
			expect((await control("release")).ok).toBe(true);
		}
		await wait("busy control parked after release", parked(busy));
		await exited;

		const beforeReopen = events.length;
		const restored = await open("question");
		expect(r.ownerOf(restored.sessionId)).toBe("b");
		expect(restored.state.pendingQuestions).toMatchObject([{ toolCallId: callId, waitForAnswer: true }]);
		const live = await wait("same question on B", question(restored.sessionId), beforeReopen);
		expect(live.toolCallId).toBe(callId);
		const questionId = (live.questions as { id: string }[])[0]?.id;
		if (typeof live.id !== "string" || questionId === undefined) throw new Error("missing restored question identity");
		const beforeReply = events.length;
		r.send({ type: "extension_ui_response", id: live.id, sessionId: restored.sessionId, answers: { [questionId]: { selected: ["SQLite"] } } });
		const resolved = (e: OmoEvent) => e.type === "question_resolved" && e.sessionId === restored.sessionId && e.id === live.id;
		expect(await wait("question resolved on B", resolved, beforeReply)).toMatchObject({ outcome: "answered" });
		await wait("answer turn idle on B", (e) => e.type === "agent_idle" && e.sessionId === restored.sessionId, beforeReply);
		expect(events.slice(beforeReopen).filter(question(restored.sessionId))).toHaveLength(1);
		expect(events.slice(beforeReply).filter(resolved)).toHaveLength(1);
		expect(await r.command("get_state", { sessionId: restored.sessionId })).toMatchObject({ pendingQuestions: [] });
	} catch (error) {
		failed = true;
		console.log(`HANDOFF_EVENTS ${JSON.stringify(events.map(({ type, method, reason }) => ({ type, method, reason })).slice(-40))}`);
		throw error;
	} finally {
		router?.stop();
		await h.stop().catch((error) => { if (!failed) throw error; });
	}
}, 180_000);

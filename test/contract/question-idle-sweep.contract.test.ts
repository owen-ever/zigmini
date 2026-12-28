import { expect, test } from "bun:test";
import { join } from "node:path";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { bridgeLiveness, GenerationRouter } from "../../src/omo/generations.ts";
import { writeRegistry } from "../../src/runtime/slots.ts";
import { freePort, startHarness, within } from "./harness.ts";

// Bug 811: a required question that the next engine generation asks again waits without a turn. The idle sweep of the engine took
// its session for idle and cancelled the question. Here the window is short, and a second session that became idle after the
// question was asked shows that it has passed: the sweep parks that one. The question must still take its answer.

const IDLE_WINDOW_MS = 5_000;
const ended = (id: string) => (e: OmoEvent) => e.sessionId === id && (e.type === "session_parked" || e.type === "session_closed");
const question = (id: string) => (e: OmoEvent) => e.sessionId === id && e.type === "extension_ui_request" && e.method === "question";
const resolved = (id: string) => (e: OmoEvent) => e.sessionId === id && e.type === "question_resolved";

test("a required question asked again after a handoff outlives the idle window and still takes its answer", async () => {
	const h = await startHarness();
	const aPort = Number(new URL(h.url).port);
	const bPort = freePort();
	const slot = { version: "contract", snapshot: null, engine: null, since: new Date().toISOString() };
	const events: OmoEvent[] = [];
	const listeners = new Set<(event: OmoEvent) => void>();
	async function wait(label: string, pred: (e: OmoEvent) => boolean, from = 0) {
		const seen = events.slice(from).find(pred);
		if (seen) return seen;
		const ready = Promise.withResolvers<OmoEvent>();
		const listener = (event: OmoEvent) => { if (pred(event)) ready.resolve(event); };
		listeners.add(listener);
		try { return await within(ready.promise, label, 30_000); }
		finally { listeners.delete(listener); }
	}
	let router: GenerationRouter | undefined;
	let failed = false;
	try {
		writeRegistry(join(h.home, "run/runtime-slots.json"), {
			schema: 1, slots: [{ ...slot, slot: "a", state: "active", port: aPort }, { ...slot, slot: "b", state: "starting", port: bPort }],
		});
		const b = await h.spawnBridge({ ZGW_RUNTIME_SLOT: "b", ZGW_OMO_PORT: String(bPort), SENPI_RPC_SESSION_IDLE_EVICTION_MS: String(IDLE_WINDOW_MS) }, "bridge-b");
		const ready = Promise.withResolvers<void>();
		const r = router = new GenerationRouter([{ slot: "a", url: h.url }, { slot: "b", url: b.url }], "a", {
			connect: (endpoint, handlers) => new OmoClient(endpoint.url, h.token, handlers, crypto.randomUUID()),
			liveness: (endpoint) => bridgeLiveness(endpoint.url, h.token), log: () => {},
		}, {
			onEvent(e) {
				events.push(e);
				for (const listener of listeners) listener(e);
			},
			onStatus(status) { if (status === "ready") ready.resolve(); },
		});
		r.start();
		await within(ready.promise, "router ready", 30_000);
		await r.command("zgw_transport_resume", {});
		type Open = { sessionId: string; state: { pendingQuestions?: { toolCallId: string; waitForAnswer: boolean }[] } };
		const open = (name: string) => r.command<Open>("open_session", {
			sessionPath: join(h.sessionDir, `${name}.jsonl`), cwd: h.workDir, kind: "worker",
			retain_on_disconnect: true, auto_title: false, permissionPreset: "full-access",
		});
		const { sessionId: original } = await open("question");
		await r.command("prompt", { sessionId: original, message: "please ask me something" });
		const asked = await wait("required question on A", question(original));
		expect(asked.waitForAnswer).toBe(true);

		await r.promote("b");
		await r.command("zgw_transport_resume", {});
		const exited = h.waitForOutput(/after a generation drain; not restarting/, "drained OMO exit", 60_000);
		void exited.catch(() => {});
		const drain = await fetch(new URL("/internal/generation", h.url.replace(/^ws/, "http")), {
			method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" },
			body: JSON.stringify({ action: "drain" }), signal: AbortSignal.timeout(30_000),
		});
		expect(drain.ok).toBe(true);
		await wait("required question parked on A", ended(original));
		await exited;

		const beforeReopen = events.length;
		const restored = await open("question");
		const { sessionId } = restored;
		expect(r.ownerOf(sessionId)).toBe("b");
		expect(restored.state.pendingQuestions).toMatchObject([{ toolCallId: asked.toolCallId, waitForAnswer: true }]);
		const live = await wait("same question on B", question(sessionId), beforeReopen);
		console.log("required question asked again on the second generation");

		// This session's last turn ends after the question was asked, so its window ends later than the question's would.
		const { sessionId: later } = await open("later");
		await r.command("prompt", { sessionId: later, message: "hello" });
		await wait("turn of the later session", (e) => e.type === "agent_idle" && e.sessionId === later, beforeReopen);
		expect(await wait("later session parked by the idle sweep", ended(later), beforeReopen)).toMatchObject({ type: "session_parked", reason: "idle" });
		console.log("idle window passed: the sweep parked the later session");
		const lost = events.slice(beforeReopen).filter((e) => ended(sessionId)(e) || resolved(sessionId)(e));
		expect(lost.map(({ type, outcome, reason }) => ({ type, outcome, reason }))).toEqual([]);

		const questionId = (live.questions as { id: string }[])[0]?.id;
		if (typeof live.id !== "string" || questionId === undefined) throw new Error("missing restored question identity");
		const beforeReply = events.length;
		r.send({ type: "extension_ui_response", id: live.id, sessionId, answers: { [questionId]: { selected: ["SQLite"] } } });
		expect(await wait("question resolved on B", resolved(sessionId), beforeReply)).toMatchObject({ id: live.id, outcome: "answered" });
		await wait("answer turn idle on B", (e) => e.type === "agent_idle" && e.sessionId === sessionId, beforeReply);
		expect(h.fakeModelRequests().at(-1)?.userMessages.at(-1)).toContain("SQLite");
	} catch (error) {
		failed = true;
		console.log(`IDLE_SWEEP_EVENTS ${JSON.stringify(events.map(({ type, method, reason, outcome }) => ({ type, method, reason, outcome })).slice(-40))}`);
		throw error;
	} finally {
		router?.stop();
		await h.stop().catch((error) => { if (!failed) throw error; });
	}
}, 240_000);

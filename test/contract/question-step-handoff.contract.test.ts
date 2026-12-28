import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { bridgeLiveness, GenerationRouter } from "../../src/omo/generations.ts";
import { writeRegistry } from "../../src/runtime/slots.ts";
import { freePort, startHarness, within } from "./harness.ts";
import { readEntries, until } from "./update-background.harness.ts";

// Bug 810: a required question waits beside another running tool when an update drains the engine. The step is cut at its limit
// (SENPI_STEP_HANDOFF_WAIT_MS), and the next engine must ask the same call again, tell the model so, and not run the tool again.

const QUESTION = "call_beside_question", TOOL = "call_beside_tool";
const ANSWER = `[Answer to question ${QUESTION}]`;

test("a required question beside a running tool outlives the cut of its step and is asked again by the next engine", async () => {
	const own = realpathSync(mkdtempSync(join(tmpdir(), "zgw-beside-")));
	const runs = join(own, "runs"), extension = join(own, "hold-beside.ts");
	writeFileSync(extension, `import { appendFileSync } from "node:fs";
export default (pi) => pi.registerTool({ name: "hold_beside", label: "Hold", description: "Runs until its turn ends.", parameters: { type: "object", properties: {} },
	execute: () => { appendFileSync(${JSON.stringify(runs)}, "run\\n"); return new Promise(() => {}); } });
`);
	const h = await startHarness({ extensions: [extension], inheritedEnv: { ...process.env, SENPI_STEP_HANDOFF_WAIT_MS: "1000" } });
	const aPort = Number(new URL(h.url).port), bPort = freePort();
	const slot = { version: "contract", snapshot: null, engine: null, since: new Date().toISOString() };
	const events: OmoEvent[] = [];
	const listeners = new Set<(event: OmoEvent) => void>();
	const wait = async (label: string, matches: (event: OmoEvent) => boolean, from = 0) => {
		const seen = events.slice(from).find(matches);
		if (seen) return seen;
		const hit = Promise.withResolvers<OmoEvent>();
		const listener = (event: OmoEvent) => { if (matches(event)) hit.resolve(event); };
		listeners.add(listener);
		try { return await within(hit.promise, label, 60_000); } finally { listeners.delete(listener); }
	};
	const question = (id: string) => (event: OmoEvent) => event.sessionId === id && event.type === "extension_ui_request" && event.method === "question";
	const entries = () => readdirSync(h.sessionDir).filter((name) => name === "beside.jsonl").flatMap((name) => readEntries(join(h.sessionDir, name)));
	const text = (value: unknown) => JSON.stringify(value);
	let router: GenerationRouter | undefined;
	let failed = false;
	try {
		const registry = join(h.home, "run/runtime-slots.json");
		writeRegistry(registry, { schema: 1, slots: [{ ...slot, slot: "a", state: "active", port: aPort }, { ...slot, slot: "b", state: "starting", port: bPort }] });
		const b = await h.spawnBridge({ ZGW_RUNTIME_SLOT: "b", ZGW_OMO_PORT: String(bPort) }, "bridge-b");
		const ready = Promise.withResolvers<void>();
		const r = router = new GenerationRouter([{ slot: "a", url: h.url }, { slot: "b", url: b.url }], "a", {
			connect: (endpoint, handlers) => new OmoClient(endpoint.url, h.token, handlers, crypto.randomUUID()),
			liveness: (endpoint) => bridgeLiveness(endpoint.url, h.token), log: () => {},
		}, {
			onEvent(event) {
				events.push(event);
				for (const listener of listeners) listener(event);
			},
			onStatus(status) { if (status === "ready") ready.resolve(); },
		});
		r.start();
		await within(ready.promise, "router ready", 30_000);
		await r.command("zgw_transport_resume", {});
		type Open = { sessionId: string; state: { pendingQuestions?: { toolCallId: string; waitForAnswer: boolean }[] } };
		const open = () => r.command<Open>("open_session", {
			sessionPath: join(h.sessionDir, "beside.jsonl"), cwd: h.workDir, kind: "interactive", retain_on_disconnect: true, auto_title: false,
			permissionPreset: "full-access", context: { zgw_role: "main", zgw_conv: "beside" },
		});
		const { sessionId: original } = await open();
		await r.command("prompt", { sessionId: original, message: "ZGW_TEST_ASK_BESIDE hold_beside" });
		expect(await wait("the question on A", question(original))).toMatchObject({ toolCallId: QUESTION, waitForAnswer: true });
		await wait("the tool beside it runs", (event) => event.sessionId === original && event.type === "tool_execution_start" && event.toolCallId === TOOL);

		await r.promote("b");
		await r.command("zgw_transport_resume", {});
		const exited = h.waitForOutput(/after a generation drain; not restarting/, "drained engine exit", 90_000);
		void exited.catch(() => {});
		const drain = await fetch(new URL("/internal/generation", h.url.replace(/^ws/, "http")), {
			method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" },
			body: JSON.stringify({ action: "drain" }), signal: AbortSignal.timeout(30_000),
		});
		expect(await drain.json()).toMatchObject({ draining: true });
		await exited;
		// The step was cut, not finished: neither call has a result of its own.
		const results = entries().filter((entry) => entry.message?.role === "toolResult");
		expect(results.map((entry) => entry.message!.toolCallId).sort()).toEqual([QUESTION, TOOL]);
		expect(results.every((entry) => entry.message!.isError === true)).toBe(true);

		const reopened = events.length;
		const restored = await open();
		expect(r.ownerOf(restored.sessionId)).toBe("b");
		expect(restored.state.pendingQuestions, "the next engine asks the cut question again").toMatchObject([{ toolCallId: QUESTION, waitForAnswer: true }]);
		const again = await wait("the same question on B", question(restored.sessionId), reopened);
		expect(again.toolCallId).toBe(QUESTION);
		// The model is told before the answer comes: the tool was cut and the question is open.
		const told = await until("the model went on after the move", [h.sessionDir], () => entries().some((entry) => text(entry).includes("ZGW_BESIDE_WENT_ON")) || undefined, 60_000);
		expect(told).toBe(true);
		const notices = entries().filter((entry) => entry.type === "custom_message" && entry.customType === "zgw:engine-handoff").map(text);
		expect(notices).toHaveLength(1);
		expect(notices[0]).toContain("the running tool call (hold_beside) was cut");
		expect(notices[0]).toContain("Your required question is open again");

		r.send({ type: "extension_ui_response", id: String(again.id), sessionId: restored.sessionId, answers: { [(again.questions as { id: string }[])[0]!.id]: { selected: ["SQLite"] } } });
		const answers = () => entries().filter((entry) => entry.message?.role === "user" && text(entry.message.content).includes(ANSWER));
		await until("the model answered the operator's choice", [h.sessionDir], () => {
			const all = entries(), at = all.findIndex((entry) => entry.message?.role === "user" && text(entry.message.content).includes(ANSWER));
			return (at >= 0 && all.slice(at).some((entry) => entry.message?.role === "assistant")) || undefined;
		}, 60_000);
		expect(answers()).toHaveLength(1);
		expect(text(answers()[0])).toContain("SQLite");
		expect(events.slice(reopened).filter(question(restored.sessionId))).toHaveLength(1);
		expect(readFileSync(runs, "utf8")).toBe("run\n");
		expect(await r.command("get_state", { sessionId: restored.sessionId })).toMatchObject({ pendingQuestions: [] });
	} catch (error) {
		failed = true;
		console.log(`BESIDE_EVENTS ${JSON.stringify(events.map(({ type, method, reason, toolCallId }) => ({ type, method, reason, toolCallId })).slice(-40))}`);
		throw error;
	} finally {
		router?.stop();
		await h.stop().catch((error) => { if (!failed) throw error; });
		rmSync(own, { recursive: true, force: true });
	}
}, 300_000);

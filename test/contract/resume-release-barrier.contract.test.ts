import { expect, test } from "bun:test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { omoUnderTest } from "../fixtures/contract-engine.ts";
import { FrameSocket } from "../../src/omo/frame-socket.ts";
import { writeRegistry } from "../../src/runtime/slots.ts";
import { freePort, startHarness, within, type Harness } from "./harness.ts";

// Bug 459, end to end on the native engine (reproduction taken from the bug 448 work 05933237). A parent Stop pauses its
// running host-session child; the parent's Resume releases it, and the child's resume turn waits behind a compaction. A
// second Stop then comes before the parent's first resume turn has settled, and a second Resume follows at once. Before the
// fix that Resume released nothing (EngineTurnHold.releaseAll returns early while the first release's barrier is up) but
// answered resumed: true, so the child stayed paused and task_send answered held until a third Resume.
// The gateway's own connection never declares interactive_user, so the Stops and Resumes use a second connection that does.
const WINDOW = 64_000;
const MODEL = new URL("../fixtures/resume-barrier-model.ts", import.meta.url).pathname;
type Event = Record<string, unknown> & { readonly type: string };
type Task = { readonly task_id: string; readonly status: string; readonly final_response?: string };
type Entry = { readonly type: string; readonly customType?: string; readonly data?: Record<string, unknown> };

async function threshold(): Promise<number> {
	const candidate = dirname(dirname(dirname(process.env.ZGW_OMO_BIN || omoUnderTest())));
	const policy = await import(join(candidate, "node_modules/@code-yeongyu/senpi/dist/core/extensions/builtin/compaction/policy.js"));
	return Math.ceil(WINDOW * policy.computeEffectiveThreshold(WINDOW));
}

/** A connection that declares interactive_user in its first set_client_info (roles cannot change later). */
async function interactive(h: Harness, url = h.url) {
	const socket = new FrameSocket(url, { Authorization: `Bearer ${h.token}` });
	const pending = new Map<string, { resolve: (data: unknown) => void; reject: (error: Error) => void }>();
	const events: Event[] = [];
	const waiters: { pred: (event: Event) => boolean; resolve: (event: Event) => void }[] = [];
	let next = 1;
	socket.onmessage = ({ data }) => {
		const message = JSON.parse(data) as Event & { id?: string; success?: boolean; data?: unknown; error?: string };
		if (message.type === "response" && message.id !== undefined && pending.has(message.id)) {
			const waiter = pending.get(message.id)!;
			pending.delete(message.id);
			if (message.success) waiter.resolve(message.data);
			else waiter.reject(new Error(`${String(message.command)}: ${message.error}`));
			return;
		}
		events.push(message);
		if (message.type === "extension_ui_request" && message.method === "select" && Array.isArray(message.options) && message.options.includes("Allow once")) {
			socket.send(JSON.stringify({ type: "extension_ui_response", sessionId: message.sessionId, id: message.id, value: "Allow once" }));
		}
		for (const w of [...waiters]) if (w.pred(message)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(message); }
	};
	const opened = Promise.withResolvers<void>();
	socket.onopen = () => opened.resolve();
	await within(opened.promise, "interactive connection open", 30_000);
	const command = <T = any>(type: string, params: Record<string, unknown> = {}) => new Promise<T>((resolve, reject) => {
		const id = `resume459:${next++}`;
		pending.set(id, { resolve: resolve as (data: unknown) => void, reject });
		socket.send(JSON.stringify({ id, type, ...params }));
	});
	const waitFor = (label: string, pred: (event: Event) => boolean, timeoutMs = 60_000, from = 0) => {
		const hit = events.slice(from).find(pred);
		return hit ? Promise.resolve(hit) : within(new Promise<Event>((resolve) => waiters.push({ pred, resolve })), label, timeoutMs);
	};
	await command("set_client_info", { width: 100, capabilities: ["question", "extension_events", "interactive_user"] });
	return { command, waitFor, events, close: () => socket.close() };
}

const tasks = (event: Event): readonly Task[] => {
	const text = JSON.stringify(event);
	if (!text.includes("omo.task.updated")) return [];
	const found: Task[] = [];
	JSON.parse(text, (_key, value) => {
		if (value && typeof value === "object" && typeof value.task_id === "string" && typeof value.status === "string") found.push(value);
		return value;
	});
	return found;
};

/**
 * plain: one Stop and Resume. compaction: the child's resume turn waits behind a compaction. repause: the bug 459 order,
 * the second Resume before the parent's first resume turn settled. repause-late: the second Resume after it settled.
 */
type Mode = "plain" | "compaction" | "repause" | "repause-late";

async function run(mode: Mode) {
	const compacts = mode !== "plain";
	const repause = mode === "repause" || mode === "repause-late";
	let h: Harness | undefined;
	let parent: string | undefined;
	const evidence: Record<string, unknown> = { mode };
	const connections: Awaited<ReturnType<typeof interactive>>[] = [];
	try {
		h = await startHarness({ modelFixture: MODEL, modelGeometry: { contextWindow: WINDOW, maxTokens: 4_096 }, compactionSettings: { keepRecentTokens: 500 },
			// Built-in subagents are pinned in-process; a category child runs on the task host.
			omoConfig: { categories: { quick: { model: "fake/fake-1" } } } });
		const active = h;
		const control = async (path: string, method = "POST") => (await fetch(`${active.fakeModelUrl}${path}`, { method, signal: AbortSignal.timeout(90_000) })).json();
		writeFileSync(join(active.workDir, "resume459.txt"), `bug 459 fixture file\n${"fixture line for the compaction summary\n".repeat(200)}`);
		await control(`/__control/usage/${compacts ? (await threshold()) + 500 : 10}`);
		await control("/__control/hold/child");
		// A second runtime generation (as in generation-handoff.contract.test.ts): its host advertises generation_handoff,
		// so task children run as host-session children, not in-process.
		const bPort = freePort();
		const slot = (name: "a" | "b", state: "active" | "starting", port: number) => ({ slot: name, state, port, version: "contract", snapshot: null, engine: null, since: new Date().toISOString() });
		writeRegistry(join(active.home, "run", "runtime-slots.json"), { schema: 1, slots: [slot("a", "active", Number(new URL(active.url).port)), slot("b", "starting", bPort)] });
		const bridgeB = await active.spawnBridge({ ZGW_RUNTIME_SLOT: "b", ZGW_OMO_PORT: String(bPort) }, "bridge-b");
		const r = await interactive(active, bridgeB.url);
		connections.push(r);
		const { sessionId } = await r.command<{ sessionId: string }>("open_session", {
			sessionPath: join(active.sessionDir, "resume459.jsonl"), cwd: active.workDir, kind: "interactive",
			retain_on_disconnect: true, auto_title: false, context: { zgw_role: "main", zgw_conv: "main" }, permissionPreset: "read-only",
		});
		parent = sessionId;
		const update = (label: string, status: string) => r.waitFor(label, (event) => tasks(event).some((task) => task.status === status), 60_000, r.events.length);
		const running = update("child running", "running");
		await Promise.all([r.command("prompt", { sessionId, message: "RESUME459_SETUP" }), control("/__control/entered/child", "GET"), running]);
		const child = tasks(await running).find((task) => task.status === "running")! as Task & { execution_mode?: string };
		const childId = child.task_id;
		const status = () => r.events.flatMap(tasks).filter((task) => task.task_id === childId).at(-1)?.status;
		const entries = async () => (await r.command<{ entries: Entry[] }>("get_entries", { sessionId })).entries
			.filter((entry) => entry.type === "custom" && entry.customType === "session-hold").map((entry) => entry.data ?? {});

		await Promise.all([r.command("abort", { sessionId, intent: "stop" }), update("child paused", "paused")]);
		expect(child.execution_mode).toBe("process");

		evidence.executionMode = child.execution_mode;
		const steps: string[] = [];
		evidence.steps = steps;
		const step = async <T>(label: string, work: Promise<T>, timeoutMs = 30_000) => { const value = await within(work, label, timeoutMs); steps.push(label); return value; };
		if (compacts) await control("/__control/hold/summary");
		evidence.firstResume = await step("run Resume", r.command("resume_session", { sessionId }));
		if (compacts) await step("child summary request held", control("/__control/entered/summary", "GET"));
		if (repause) {
			// The second Stop reaches the child while its resume turn waits behind the compaction, and aborts the held summary request.
			const beforeSecondStop = r.events.length;
			await step("second Stop", r.command("abort", { sessionId, intent: "stop" }));
			await step("held summary request aborted by the second Stop", control("/__control/aborted/summary", "GET"));
			if (mode === "repause-late") await step("parent's first resume turn settled", r.waitFor("parent settled", (event) => event.type === "agent_settled", 30_000, beforeSecondStop));
			evidence.secondStopHolds = (await entries()).filter((data) => data.op === "add").map((data) => data.key).slice(-2);
			evidence.secondResume = await step("second run Resume", r.command("resume_session", { sessionId }));
			// The second Resume must release the second Stop's holds itself; no third Resume is sent.
			evidence.releasedBySecondResume = (await entries()).filter((data) => data.op === "release").map((data) => data.keys);
		}
		if (mode === "compaction") await control("/__control/release/summary");
		await r.waitFor("child completed after the run Resume", (event) => tasks(event).some((task) => task.task_id === childId && task.status === "completed"), 60_000);
		evidence.statuses = r.events.flatMap(tasks).filter((task) => task.task_id === childId).map((task) => task.status);
		evidence.send = await r.command("extension_request", { sessionId, name: "omo.task.send", data: { to: childId, message: "RESUME459 check after the run Resume" } })
			.catch((error: Error) => ({ error: error.message }));
		console.log(`RESUME459_EVIDENCE ${JSON.stringify(evidence)}`);

		const done = r.events.flatMap(tasks).find((task) => task.task_id === childId && task.status === "completed");
		expect(done?.final_response).toContain("RESUME459_CHILD_DONE");
		expect(JSON.stringify(evidence.send)).not.toContain("can no longer be continued");
		expect((evidence.send as { kind?: string }).kind).not.toBe("held");
		if (repause) {
			expect(evidence.secondResume).toMatchObject({ resumed: true });
			expect((evidence.releasedBySecondResume as string[][]).flat()).toEqual(expect.arrayContaining(evidence.secondStopHolds as string[]));
		}
	} catch (error) {
		const requests = h ? await fetch(`${h.fakeModelUrl}/__control/requests`).then((response) => response.json()).catch(() => []) : [];
		const holds = connections[0] && parent ? await connections[0].command<{ entries: Entry[] }>("get_entries", { sessionId: parent })
			.then((found) => found.entries.filter((entry) => entry.customType === "session-hold").map((entry) => entry.data)).catch((caught: Error) => caught.message) : [];
		const logDir = h ? join(h.agentDir, "logs") : "";
		const logs = h ? (() => { try { return readdirSync(logDir); } catch { return []; } })().flatMap((name) => {
			try { return readFileSync(join(logDir, name), "utf8").split("\n").filter((line) => /pause|resume|hold|fence|run_/i.test(line)).slice(-60).map((line) => `${name}: ${line.slice(0, 400)}`); } catch { return [`${name}: unreadable`]; }
		}) : [];
		console.log(`RESUME459_FAILURE ${JSON.stringify({ evidence, requests, holds, logs })}`);
		throw error;
	} finally {
		for (const connection of connections) connection.close();
		await h?.stop();
	}
}

test("459 a second Resume right after a second Stop releases the new holds and the child returns its result", () => run("repause"), 240_000);
test("459 a second Resume after the parent's first resume turn settled still returns the child's result", () => run("repause-late"), 240_000);
test("459 a run Resume whose child turn waits behind a compaction still returns the child's result", () => run("compaction"), 240_000);
test("459 a plain run Resume still unpauses the child and returns its result", () => run("plain"), 240_000);

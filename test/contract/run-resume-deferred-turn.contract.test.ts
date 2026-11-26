import { expect, test } from "bun:test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { omoUnderTest } from "../fixtures/contract-engine.ts";
import { FrameSocket } from "../../src/omo/frame-socket.ts";
import { writeRegistry } from "../../src/runtime/slots.ts";
import { freePort, startHarness, within, type Harness } from "./harness.ts";

// Bug 448, end to end on the native engine: a parent Stop pauses its running child, and the parent's Resume releases
// the child. When the child's context is over the compaction threshold, its resume turn waits behind a compaction.
// Before the fix the parent's task record stayed paused, task_send was refused and the child's result never came back.
// The gateway's own connection never declares interactive_user, so the Stop and Resume use a second connection that does.
const WINDOW = 64_000;
const MODEL = new URL("../fixtures/run-resume-model.ts", import.meta.url).pathname;
type Event = Record<string, unknown> & { readonly type: string };
type Task = { readonly task_id: string; readonly status: string; readonly final_response?: string };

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
		const id = `resume448:${next++}`;
		pending.set(id, { resolve: resolve as (data: unknown) => void, reject });
		socket.send(JSON.stringify({ id, type, ...params }));
	});
	const waitFor = (label: string, pred: (event: Event) => boolean, timeoutMs = 60_000, from = 0) => {
		const hit = events.slice(from).find(pred);
		return hit ? Promise.resolve(hit) : within(new Promise<Event>((resolve) => waiters.push({ pred, resolve })), label, timeoutMs);
	};
	console.log(`RESUME448_PROTOCOL ${JSON.stringify(await command("get_protocol_info"))}`);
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

type Mode = "plain" | "compaction" | "reopen" | "repause" | "repause-late";

async function run(mode: Mode) {
	const compacts = mode !== "plain";
	let h: Harness | undefined;
	const connections: Awaited<ReturnType<typeof interactive>>[] = [];
	try {
		h = await startHarness({ modelFixture: MODEL, modelGeometry: { contextWindow: WINDOW, maxTokens: 4_096 }, compactionSettings: { keepRecentTokens: 500 },
			// Built-in subagents are pinned in-process; the incident's children were category children, which run on the task host.
			omoConfig: { categories: { quick: { model: "fake/fake-1" } } } });
		const active = h;
		const control = async (path: string, method = "POST") => (await fetch(`${active.fakeModelUrl}${path}`, { method, signal: AbortSignal.timeout(90_000) })).json();
		writeFileSync(join(active.workDir, "resume448.txt"), `bug 448 fixture file\n${"fixture line for the compaction summary\n".repeat(200)}`);
		await control(`/__control/usage/${compacts ? (await threshold()) + 500 : 10}`);
		await control("/__control/hold/child");
		// A second runtime generation (as in generation-handoff.contract.test.ts): its host advertises generation_handoff,
		// so task children run as host-session children like the incident's, not in-process.
		const bPort = freePort();
		const slot = (name: "a" | "b", state: "active" | "starting", port: number) => ({ slot: name, state, port, version: "contract", snapshot: null, engine: null, since: new Date().toISOString() });
		writeRegistry(join(active.home, "run", "runtime-slots.json"), { schema: 1, slots: [slot("a", "active", Number(new URL(active.url).port)), slot("b", "starting", bPort)] });
		const bridgeB = await active.spawnBridge({ ZGW_RUNTIME_SLOT: "b", ZGW_OMO_PORT: String(bPort) }, "bridge-b");
		const sessionPath = join(active.sessionDir, "resume448.jsonl");
		const open = async () => {
			const connection = await interactive(active, bridgeB.url);
			connections.push(connection);
			const { sessionId } = await connection.command<{ sessionId: string }>("open_session", {
				sessionPath, cwd: active.workDir, kind: "interactive",
				retain_on_disconnect: true, auto_title: false, context: { zgw_role: "main", zgw_conv: "main" }, permissionPreset: "read-only",
			});
			return { r: connection, sessionId };
		};
		let { r, sessionId } = await open();
		const update = (label: string, status: string, timeoutMs = 60_000) => r.waitFor(label, (event) => tasks(event).some((task) => task.status === status), timeoutMs, r.events.length);
		const running = update("child running", "running");
		await Promise.all([r.command("prompt", { sessionId, message: "RESUME448_SETUP" }), control("/__control/entered/child", "GET"), running]);
		const child = tasks(await running).find((task) => task.status === "running")!;
		const childId = child.task_id;
		if (process.env.RESUME448_DIAG) {
			for (const mode of ["status", "tail"]) {
				const output = await r.command("extension_request", { sessionId, name: "omo.task.output", data: { task_id: childId, mode } }).catch((error: Error) => ({ error: error.message }));
				console.log(`RESUME448_OUTPUT ${mode} ${JSON.stringify(output ?? null).slice(0, 3000)}`);
			}
			throw new Error("diagnostic dump");
		}
		const status = () => connections.flatMap((connection) => connection.events.flatMap(tasks)).filter((task) => task.task_id === childId).at(-1)?.status;

		await Promise.all([r.command("abort", { sessionId, intent: "stop" }), update("child paused", "paused")]);
		expect(status()).toBe("paused");
		expect((child as { execution_mode?: string }).execution_mode).toBe("process");

		const evidence: Record<string, unknown> = { mode, executionMode: (child as { execution_mode?: string }).execution_mode };
		const steps: string[] = [];
		evidence.steps = steps;
		const step = async <T>(label: string, work: Promise<T>, timeoutMs = 30_000) => { const value = await within(work, label, timeoutMs); steps.push(label); console.log(`RESUME448_STEP ${mode} ${label} status=${status()}`); return value; };
		if (compacts) await control("/__control/hold/summary");
		let since = r.events.length;
		evidence.firstResume = await step("run Resume", r.command("resume_session", { sessionId }));
		if (compacts) {
			await step("child summary request held", control("/__control/entered/summary", "GET"));
			evidence.statusDuringCompaction = status();
		}
		if (mode === "repause" || mode === "repause-late") {
			// As at 07:39:30 in the incident: a second Stop reaches the child while its resume turn waits behind the compaction.
			// The record is already paused, so no new task update comes; the second Stop aborts the held summary request.
			const beforeSecondStop = r.events.length;
			await step("second Stop", r.command("abort", { sessionId, intent: "stop" }));
			await step("held summary request aborted by the second Stop", control("/__control/aborted/summary", "GET"));
			evidence.statusAfterSecondStop = status();
			if (mode === "repause-late") {
				// As in the incident, the second Resume comes after the parent's first resume turn ended, so it releases the holds
				// and reaches the child a second time; the child's compaction is held again as at 07:39:30.
				await step("parent's first resume turn settled", r.waitFor("parent settled", (event) => event.type === "agent_settled", 30_000, beforeSecondStop));
				await control("/__control/hold/summary");
			}
			evidence.secondResume = await step("second run Resume", r.command("resume_session", { sessionId }));
			if (mode === "repause-late") {
				evidence.secondSummary = await within(control("/__control/entered/summary", "GET"), "child summary held again", 20_000).then(() => "held", (error: Error) => error.message);
				evidence.statusDuringSecondCompaction = status();
			}
		}
		if (mode === "reopen") {
			// As at 07:39:28 in the incident: the gateway reopens the parent on a new connection while the child compacts.
			r.close();
			({ r, sessionId } = await open());
			since = 0;
		}
		if (compacts && mode !== "repause") await control("/__control/release/summary");
		const completed = r.waitFor("child completed after the run Resume", (event) => tasks(event).some((task) => task.task_id === childId && task.status === "completed"), 90_000, since);
		try {
			await completed;
		} finally {
			evidence.statuses = connections.flatMap((connection) => connection.events.flatMap(tasks)).filter((task) => task.task_id === childId).map((task) => task.status);
			evidence.statusAtEnd = status();
			evidence.send = await r.command("extension_request", { sessionId, name: "omo.task.send",
				data: { to: childId, message: "RESUME448 check after the run Resume" } }).catch((error: Error) => ({ error: error.message }));
			if (mode === "repause" || mode === "repause-late") {
				const custom = async (id: string) => {
					const found = await r.command<{ entries: { type: string; customType?: string; data?: unknown; timestamp?: string }[] }>("get_entries", { sessionId: id }).catch((error: Error) => ({ entries: [], error: error.message }));
					return [("error" in found ? `error: ${(found as { error: string }).error}` : ""), ...found.entries.filter((entry) => entry.type === "custom" && !/work-custody|session-lifecycle/.test(entry.customType ?? ""))
						.map((entry) => `${entry.timestamp?.slice(11, 23)} ${entry.customType} ${JSON.stringify(entry.data).slice(0, 400)}`)].filter(Boolean);
				};
				const snapshot = await r.command<{ snapshot?: { child_session_id?: string } }>("extension_request", { sessionId, name: "omo.task.output", data: { task_id: childId, mode: "status" } }).catch(() => ({}));
				evidence.thirdResume = await r.command("resume_session", { sessionId }).catch((error: Error) => ({ error: error.message }));
				evidence.parentEntries = await custom(sessionId);
				const childSession = (snapshot as { snapshot?: { child_session_id?: string } }).snapshot?.child_session_id;
				evidence.childSession = childSession;
				if (childSession) evidence.childEntries = await custom(childSession);
			}
			if (mode === "repause" || mode === "repause-late") evidence.tail = JSON.stringify(await r.command("extension_request", { sessionId, name: "omo.task.output", data: { task_id: childId, mode: "tail" } }).catch((error: Error) => ({ error: error.message }))).slice(-6000);
			console.log(`RESUME448_EVIDENCE ${JSON.stringify(evidence)}`);
		}
		const done = connections.flatMap((connection) => connection.events.flatMap(tasks)).find((task) => task.task_id === childId && task.status === "completed");
		expect(done?.final_response).toContain("RESUME448_CHILD_DONE");
		expect(JSON.stringify(evidence.send)).not.toContain("can no longer be continued");
	} catch (error) {
		const requests = h ? await fetch(`${h.fakeModelUrl}/__control/requests`).then((response) => response.json()).catch(() => []) : [];
		const logDir = h ? join(h.agentDir, "logs") : "";
		const logs = h ? (() => { try { return readdirSync(logDir); } catch { return []; } })().flatMap((name) => {
			try { return readFileSync(join(logDir, name), "utf8").split("\n").filter((line) => /compaction_start|compaction_decision|pause|resume|hold|fence|lost|unpause|not_held|run_/i.test(line)).slice(-80).map((line) => `${name}: ${line.slice(0, 500)}`); } catch { return [`${name}: unreadable`]; }
		}) : [];
		console.log(`RESUME448_FAILURE ${JSON.stringify({ mode, requests, logs })}`);
		throw error;
	} finally {
		for (const connection of connections) connection.close();
		await h?.stop();
	}
}

test("448 a run Resume whose child turn waits behind a compaction unpauses the child and returns its result", () => run("compaction"), 240_000);
test("448 a parent reopened while its resumed child compacts still gets the child's result", () => run("reopen"), 240_000);
test("448 a second Stop while the resumed child compacts still lets the next Resume return the child's result", () => run("repause"), 240_000);
test("448 a second Resume after the parent's first resume turn ended still returns the child's result", () => run("repause-late"), 240_000);
test("448 a plain run Resume still unpauses the child and returns its result", () => run("plain"), 240_000);

import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import type { Envelope } from "../../src/protocol.ts";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";
import { freePort, type Harness, isolatedBridgeEnvironment, startHarness, waitForLine, within } from "./harness.ts";
import { connectSocket, type SocketClient } from "./question-notifications.harness.ts";

// Improvement 477 todo 11: scheduled runs on the real gateway (bun src/main.ts), bridge and test engine with the fake model.
// "Run now" turns script output into one work; empty output, a failing script and a non-trusted request make none; a script
// that blocks never blocks main, and a user input during main's work_update turn is taken as a steer; a gateway restart
// keeps schedules, records and works; after a main rotation the next work belongs to main and reports to the new session;
// main's proposal is applied only by the app's ordinary confirm answer with device auth. Every wait is an exact signal: a web
// socket frame, a fake-model gate, a pipe write or an HTTP answer read again on the next frame; no fixed sleep.

const ROOT = new URL("../..", import.meta.url).pathname;
const MAIN_SYSTEM = "You are the gateway main assistant.";
const PREFACES = ["This work is a scheduled run.", "이 작업은 예약 실행입니다."];
const STEER_GATE = "sched477steer";
const APP_AGENT = "zigmini-android/scheduled-runs-contract";
const FAR = { kind: "once", date: "2099-12-31", time: "09:00" } as const;

type Proc = Subprocess<"ignore", "pipe", "pipe">;
type Json = Record<string, unknown>;
type Occurrence = { state: string; workId: string | null; reason: string | null; source: string };
type Schedule = Json & { id: string; name: string; revision: number; createdBy: string; recent: Occurrence[] };
type Card = { kind: string; id: string; title: string; state: string; conv: string };

let h: Harness;
let root = "";
let gatewayHome = "";
let scriptTmp = "";
let port = 0;
let lanPort = 0;
let base = "";
let lanBase = "";
let gateway: { proc: Proc; drained: Promise<void> } | null = null;
let web: SocketClient | null = null;
let owner: Record<string, string> = {};
let device = "";
const logs: string[] = [];

function socket(): SocketClient {
	if (!web) throw new Error("no gateway socket");
	return web;
}

function evidence(scenario: string, value: unknown): void {
	console.log(`SCHEDULED_RUNS_EVIDENCE ${JSON.stringify({ scenario, ...(value as Json) })}`);
}

/** Resolves once the socket has received a frame after `mark`. */
function frameAfter(mark: number, label: string, timeoutMs: number): Promise<void> {
	const client = socket();
	if (client.events.length > mark) return Promise.resolve();
	const seen = Promise.withResolvers<void>();
	const listener = () => seen.resolve();
	client.socket.addEventListener("message", listener);
	return within(seen.promise, label, timeoutMs).finally(() => client.socket.removeEventListener("message", listener));
}

/** Re-reads `check` on every gateway frame until it answers; the gateway publishes a frame for every state change read here. */
async function waitFor<T>(label: string, check: () => T | undefined | Promise<T | undefined>, timeoutMs = 120_000): Promise<T> {
	const deadline = performance.now() + timeoutMs;
	for (;;) {
		const mark = socket().events.length;
		const value = await check();
		if (value !== undefined) return value;
		const left = deadline - performance.now();
		if (left <= 0) throw new Error(`${label}: not reached`);
		await frameAfter(mark, label, left);
	}
}

function until(label: string, predicate: (event: Envelope) => boolean, from = 0, timeoutMs = 120_000): Promise<Envelope> {
	return waitFor(label, () => socket().events.slice(from).find(predicate), timeoutMs);
}

async function http(url: string, init: RequestInit = {}): Promise<{ status: number; body: Json }> {
	const response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
	const text = await response.text();
	return { status: response.status, body: text === "" ? {} : JSON.parse(text) as Json };
}

const asOwner = (method: string, path: string, body?: unknown) => http(`${base}${path}`, {
	method, headers: { ...owner, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const asDevice = (method: string, path: string, body?: unknown) => http(`${lanBase}${path}`, {
	method, headers: { authorization: `Bearer ${device}`, "user-agent": APP_AGENT, "content-type": "application/json" },
	...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

async function schedules(): Promise<Schedule[]> {
	const listed = await http(`${base}/api/settings/scheduled-runs`);
	expect(listed.status).toBe(200);
	return listed.body.schedules as Schedule[];
}

async function latest(id: string): Promise<Occurrence | undefined> {
	return (await schedules()).find((schedule) => schedule.id === id)?.recent[0];
}

async function works(): Promise<Card[]> {
	const status = await http(`${base}/api/work-status`);
	return ((status.body.items ?? []) as Card[]).filter((item) => item.kind === "work");
}

async function create(name: string, content: string): Promise<Schedule> {
	const created = await asOwner("POST", "/api/settings/scheduled-runs", { name, rule: FAR, contentKind: "script", content, cwd: h.workDir });
	expect(created.status).toBe(201);
	return created.body.schedule as Schedule;
}

async function runNow(id: string): Promise<void> {
	expect(await asOwner("POST", `/api/settings/scheduled-runs/${id}/run`)).toEqual({ status: 200, body: { claim: "claimed" } });
}

const settled = (id: string, state: string) => waitFor(`occurrence ${state}`, async () => {
	const occurrence = await latest(id);
	return occurrence?.state === state ? occurrence : undefined;
});

const mainRequests = () => h.fakeModelRequests().filter((request) => request.system.includes(MAIN_SYSTEM));
const workRequests = (workId: string) => h.fakeModelRequests().filter((request) => request.system.includes(`You own gateway work ${workId}.`));
const notices = () => new Set(mainRequests().flatMap((request) => request.workUpdateNotificationIds));

async function mainTurn(text: string): Promise<Envelope[]> {
	const client = socket();
	const mark = client.events.length;
	client.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
	await until(`main turn: ${text.slice(0, 60)}`, (event) => event.type === "turn.completed" && event.conv === "main", mark);
	return client.events.slice(mark);
}

async function mainTool(name: string, args: Json): Promise<Json> {
	const events = await mainTurn(`ZGW_TEST_TOOL ${JSON.stringify({ name, args })}`);
	const final = events.find((event) => event.type === "message.final" && event.conv === "main" &&
		String((event.data as { text?: unknown }).text).startsWith("ZGW_TOOL_RESULT "));
	if (!final) throw new Error(`no tool result for ${name}`);
	return JSON.parse(String((final.data as { text: string }).text).slice("ZGW_TOOL_RESULT ".length)) as Json;
}

/** Waits until main got the work_update notice of a finished work (a new notification id) and the gateway is idle again. */
async function mainSettled(before: ReadonlySet<string>): Promise<string[]> {
	return await waitFor("main took the work report and went idle", async () => {
		const fresh = [...notices()].filter((id) => !before.has(id));
		if (fresh.length === 0) return undefined;
		const health = await http(`${base}/api/health`);
		return health.body.busy === false ? fresh : undefined;
	});
}

async function startGateway(): Promise<void> {
	const env = {
		...Object.fromEntries(Object.entries(isolatedBridgeEnvironment(process.env)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key))),
		HOME: join(root, "home"), TMPDIR: scriptTmp, ZIGMINI_HOME: gatewayHome, ZGW_HOME: gatewayHome,
		ZGW_HOST: "127.0.0.1", ZGW_PORT: String(port), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(lanPort),
		ZGW_WEB_DIR: join(ROOT, "web"), ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
		ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_AGENT_DIR: h.agentDir, ZGW_OMO_PERMISSION_PRESET: "full-access",
		ZGW_SESSION_SWEEP_MS: "600000", ZGW_REMINDER_TICK_MS: "600000",
		ZGW_NOTION_TOKEN_FILE: join(root, "missing-notion-token"), ZGW_SCHEDULE_FILE: join(root, "missing-schedule.json"),
		ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9", ...testTrashEnv(join(root, "test-trash")),
	};
	const proc = Bun.spawn(["bun", "src/main.ts"], { cwd: ROOT, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const watched = waitForLine(proc, /zigmini-gateway listening on/, "gateway", 120_000, (text) => { logs.push(`[gateway] ${text}`); });
	gateway = { proc, drained: watched.drained };
	await watched.ready;
	const client = await connectSocket(`ws://127.0.0.1:${port}/ws`);
	web = client;
	client.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
	await until("gateway OMO ready", (event) => (event.type === "state.snapshot" && (event.data as { omo?: string }).omo === "ready") ||
		(event.type === "omo.status" && (event.data as { status?: string }).status === "ready"));
	// The owner's web identity (cookie and page nonce) lives in gateway memory; every start issues a new one.
	const issued = await fetch(`${base}/api/agent-tool-client`, { method: "POST", headers: { origin: base, "x-zigmini-agent-tool-client": "1" },
		signal: AbortSignal.timeout(10_000) });
	expect(issued.status).toBe(200);
	owner = { origin: base, cookie: (issued.headers.get("set-cookie") ?? "").split(";")[0] ?? "", "x-zigmini-agent-tool-client": "1",
		"x-zigmini-page-nonce": String(((await issued.json()) as { pageNonce?: string }).pageNonce) };
}

async function stopGateway(): Promise<void> {
	await web?.close().catch(() => {});
	web = null;
	if (gateway === null) return;
	const { proc, drained } = gateway;
	gateway = null;
	if (proc.exitCode === null) proc.kill("SIGTERM");
	await within(proc.exited, "gateway exit", 30_000);
	await within(drained, "gateway output drained", 30_000);
}

async function shell(command: string): Promise<{ code: number; out: string }> {
	const proc = Bun.spawn(["/bin/sh", "-c", command], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [code, out] = await within(Promise.all([proc.exited, new Response(proc.stdout).text()]), `shell: ${command}`, 30_000);
	return { code, out: out.trim() };
}

/** Script processes run from <TMPDIR>/zgw-sched-*; the gateway's TMPDIR is this test's own folder. */
async function scriptProcesses(): Promise<string> {
	return (await shell(`pgrep -f '${scriptTmp}/zgw-sched-' || true`)).out;
}

/**
 * Bug 644: this run's scheduler scripts wherever they run (a TMPDIR the gateway ignored too): processes of this test's root
 * (owned-processes.py: working folder in the root, or their children) whose command names a zgw-sched- folder. A search
 * for the text alone matched another test run's scripts and shells on the same Mac.
 */
async function ownSchedulerScripts(): Promise<string> {
	const owned = JSON.parse((await shell(`python3 '${join(ROOT, "test/fixtures/owned-processes.py")}' '${root}'`)).out) as { remaining: number[] };
	if (owned.remaining.length === 0) return "";
	return (await shell(`ps -o pid=,command= -p ${owned.remaining.join(",")} | grep -F zgw-sched- || true`)).out;
}

function failWith(error: unknown): never {
	throw new Error(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n--- logs ---\n${logs.join("").slice(-6000)}\n${h.processLog().slice(-6000)}`);
}

beforeAll(async () => {
	port = freePort();
	lanPort = freePort();
	base = `http://127.0.0.1:${port}`;
	lanBase = `http://127.0.0.1:${lanPort}`;
	h = await startHarness({ workUrl: base });
	root = dirname(h.home);
	gatewayHome = join(root, "gateway-home");
	scriptTmp = join(root, "script-tmp");
	for (const dir of ["data", "transcripts", "media"]) mkdirSync(join(gatewayHome, dir), { recursive: true });
	mkdirSync(scriptTmp, { recursive: true });
	try { await startGateway(); } catch (error) { failWith(error); }
}, 240_000);

afterAll(async () => {
	const fakePort = new URL(h.fakeModelUrl).port;
	const bridgePort = new URL(h.url).port;
	const ports = [port, lanPort, Number(bridgePort), Number(fakePort)];
	const listeners = (await shell(`lsof -t ${ports.map((p) => `-iTCP:${p}`).join(" ")} -sTCP:LISTEN || true`)).out.split("\n").filter(Boolean);
	const owned = JSON.parse((await shell(`python3 '${join(ROOT, "test/fixtures/owned-processes.py")}' '${root}'`)).out) as { remaining: number[] };
	const pids = [...new Set([...listeners, ...owned.remaining.map(String)])];
	const errors: unknown[] = [];
	await stopGateway().catch((error: unknown) => { errors.push(error); });
	await fetch(`${h.fakeModelUrl}/__control/release/${STEER_GATE}`, { method: "POST", signal: AbortSignal.timeout(5_000) }).catch(() => {});
	const scripts = await scriptProcesses();
	const anySchedulerScript = await ownSchedulerScripts();
	await h.stop().catch((error: unknown) => { errors.push(error); });
	const alive = [];
	for (const pid of pids) if ((await shell(`kill -0 ${pid} 2>/dev/null && echo alive || echo gone`)).out === "alive") alive.push(pid);
	const listening = (await shell(`lsof -t ${ports.map((p) => `-iTCP:${p}`).join(" ")} -sTCP:LISTEN || true`)).out;
	const receipt = { pids: pids.length, listeners: listeners.length, alive, listening, scriptProcesses: scripts, rootRemoved: !existsSync(root),
		anySchedulerScript };
	console.log(`SCHEDULED_RUNS_CLEANUP ${JSON.stringify(receipt)}`);
	expect(receipt).toEqual({ pids: receipt.pids, listeners: 3, alive: [], listening: "", scriptProcesses: "", rootRemoved: true, anySchedulerScript: "" });
	expect(pids.length).toBeGreaterThan(listeners.length);
	if (errors.length > 0) throw new AggregateError(errors, "scheduled runs contract cleanup failed");
}, 180_000);

let firstWork = "";

test("(1) run now: script output becomes one scheduled work whose first model request carries the preface and the output", async () => {
	try {
		const before = notices();
		const run = await create("contract one", "printf 'scheduled output 477 one\\n'\n");
		await runNow(run.id);
		const occurrence = await settled(run.id, "started");
		const workId = occurrence.workId;
		if (workId === null) throw new Error("started occurrence without a work");
		firstWork = workId;
		const scheduled = (await works()).filter((card) => card.title.endsWith(": contract one"));
		expect(scheduled.map((card) => [card.id, card.conv])).toEqual([[workId, "main"]]);
		const english = scheduled[0]!.title.startsWith("Scheduled: ");
		expect(scheduled[0]!.title).toBe(english ? "Scheduled: contract one" : "예약: contract one");
		const first = await waitFor("the work's first model request", () => workRequests(workId)[0]);
		const text = first.userMessages.join("\n");
		expect(text).toContain(PREFACES[english ? 0 : 1]!);
		expect(text).toContain("scheduled output 477 one");
		await mainSettled(before);
		const got = await mainTool("zgw_work_get", { work_id: workId }) as { work: { sessionPath: string; ownerConv: string; title: string } };
		expect(got.work.sessionPath.split("/").at(-1)?.startsWith("zgw-work-")).toBe(true);
		expect(got.work.ownerConv).toBe("main");
		evidence("1", { schedule: run.id, occurrence: occurrence.state, workId, title: scheduled[0]!.title, session: got.work.sessionPath.split("/").at(-1),
			firstRequestHasPreface: true, firstRequestHasOutput: true });
	} catch (error) { failWith(error); }
}, 300_000);

test("(2) empty output and the failure checks: no work, skipped_empty and failed records; a non-trusted request gets 403", async () => {
	try {
		const before = (await works()).length;
		const empty = await create("contract empty", "exit 0\n");
		await runNow(empty.id);
		const skipped = await settled(empty.id, "skipped_empty");
		expect(skipped.workId).toBeNull();
		const failing = await create("contract exit two", "exit 2\n");
		await runNow(failing.id);
		const failed = await settled(failing.id, "failed");
		expect(failed.workId).toBeNull();
		expect((await works()).length).toBe(before);
		const outsider = await http(`${lanBase}/api/settings/scheduled-runs`);
		expect(outsider.status).toBe(401);
		const headerless = await http(`${base}/api/settings/scheduled-runs`, { method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ name: "contract headerless", rule: FAR, contentKind: "script", content: "exit 0\n", cwd: h.workDir }) });
		expect(headerless.status).toBe(403);
		expect((await schedules()).some((schedule) => schedule.name === "contract headerless")).toBe(false);
		evidence("2", { skipped: skipped.state, failed: [failed.state, failed.reason], worksBefore: before, worksAfter: before,
			lanWithoutDevice: outsider.status, headerlessCreate: [headerless.status, headerless.body.error] });
	} catch (error) { failWith(error); }
}, 300_000);

test("(3) a blocked script never blocks main, and an input during main's work_update turn is taken as a steer", async () => {
	try {
		const fifo = join(root, "sched-pipe");
		expect((await shell(`mkfifo '${fifo}'`)).code).toBe(0);
		const worksBefore = (await works()).length;
		const run = await create("contract pipe", `cat '${fifo}'\n`);
		expect((await fetch(`${h.fakeModelUrl}/__control/hold/${STEER_GATE}`, { method: "POST", signal: AbortSignal.timeout(10_000) })).ok).toBe(true);
		await runNow(run.id);
		expect((await latest(run.id))?.state).toBe("running");

		const during = "ZGW_TEST_MAIN_PING during-script-477";
		const turn = await mainTurn(during);
		expect(turn.some((event) => event.type === "message.final" && String((event.data as { text?: unknown }).text).includes("during-script-477"))).toBe(true);
		expect(mainRequests().some((request) => request.userMessages.some((message) => message.includes(during)))).toBe(true);
		const stillRunning = await latest(run.id);
		expect(stillRunning?.state).toBe("running");
		expect((await works()).length).toBe(worksBefore);
		expect((await scriptProcesses()).length).toBeGreaterThan(0);

		const before = notices();
		expect((await shell(`printf 'fixture:report:${STEER_GATE}\\n' > '${fifo}'`)).code).toBe(0);
		const occurrence = await settled(run.id, "started");
		const workId = occurrence.workId;
		if (workId === null) throw new Error("started occurrence without a work");
		expect((await works()).length).toBe(worksBefore + 1);
		const entered = await fetch(`${h.fakeModelUrl}/__control/entered/${STEER_GATE}`, { signal: AbortSignal.timeout(120_000) });
		expect(entered.ok).toBe(true);

		const steer = "ZGW_TEST_MAIN_PING steer-477";
		socket().socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: steer } }));
		// The gateway acknowledges a main input once the engine has accepted its prompt; history.get reads the stored record.
		const history = async (): Promise<Envelope[]> => {
			const mark = socket().events.length;
			socket().socket.send(JSON.stringify({ type: "history.get", conv: "main", limit: 100 }));
			const page = await until("main history page", (event) => event.type === "history", mark, 30_000);
			return (page.data as { events: Envelope[] }).events;
		};
		const ack = await waitFor("the engine accepted the input during the held turn", async () => {
			const events = await history();
			const input = events.find((event) => event.type === "main.input" && String((event.data as { wire_message?: unknown }).wire_message).includes("steer-477"));
			if (input?.seq === undefined) return undefined;
			return events.find((event) => event.type === "main.input.ack" && (event.data as { input_seq?: number }).input_seq === input.seq);
		});
		expect(ack.type).toBe("main.input.ack");
		const held = mainRequests().filter((request) => request.userMessages.some((message) => message.includes("steer-477")));
		expect(held).toHaveLength(0);

		expect((await fetch(`${h.fakeModelUrl}/__control/release/${STEER_GATE}`, { method: "POST", signal: AbortSignal.timeout(10_000) })).ok).toBe(true);
		const steered = await waitFor("main request carrying the steer", () =>
			mainRequests().find((request) => request.userMessages.some((message) => message.includes("steer-477"))));
		expect(steered.workUpdateNotificationIds.length).toBeGreaterThan(0);
		expect(steered.roles.slice(-2)).toEqual(["tool", "user"]);
		expect(steered.userMessages.at(-1)).toContain("steer-477");
		await mainSettled(before);
		await waitFor("the piped work completed", async () => (await works()).find((card) => card.id === workId && card.state === "completed"));
		const prefaced = mainRequests().filter((request) => request.userMessages.some((message) => PREFACES.some((preface) => message.includes(preface))));
		expect(prefaced).toHaveLength(0);
		expect(await scriptProcesses()).toBe("");
		evidence("3", { runningWhileMainAnswered: stillRunning?.state, mainRequestBeforeRelease: true, workId, steerAck: ack.seq,
			steerRequestRoles: steered.roles.slice(-3), mainRequestsWithPreface: prefaced.length });
	} catch (error) { failWith(error); }
}, 300_000);

test("(6) main's proposal: a headerless local approve keeps the card open; the app's confirm answer with device auth applies it", async () => {
	try {
		const before = (await schedules()).length;
		const proposed = await mainTool("zgw_schedule_propose", { action: "create", fields: {
			name: "contract phone", rule: FAR, contentKind: "script", content: "printf 'phone approved 477\\n'\n", cwd: h.workDir,
		} }) as { decision_id: string; state: string };
		expect(proposed.state).toBe("open");
		const card = async () => (await http(`${base}/api/decisions/${encodeURIComponent(proposed.decision_id)}`)).body as Json & { revision: number; allowedActions: string[]; status: string };
		const open = await card();
		expect(open).toMatchObject({ method: "confirm", allowedActions: ["answer"] });
		const answer = (revision: number) => ({ expectedRevision: revision, submissionId: crypto.randomUUID(), mode: "answer", response: { confirmed: true } });

		const local = await http(`${base}/api/decisions/${encodeURIComponent(proposed.decision_id)}/answer`, {
			method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(answer(open.revision)) });
		expect([local.status, local.body.error]).toEqual([403, "schedule_principal_required"]);
		expect((await card()).allowedActions).toEqual(["answer"]);
		expect((await schedules()).length).toBe(before);

		device = (await enrollDevice(base, lanBase, gatewayHome, APP_AGENT)).credential;
		const outsider = await asDevice("GET", "/api/settings/scheduled-runs");
		expect([outsider.status, outsider.body.error]).toEqual([403, "forbidden"]);
		const approved = await asDevice("POST", `/api/decisions/${encodeURIComponent(proposed.decision_id)}/answer`, answer((await card()).revision));
		expect(approved.status).toBe(200);
		expect(approved.body).toMatchObject({ status: "closed", allowedActions: [] });
		const after = await schedules();
		expect(after.length).toBe(before + 1);
		expect(after.filter((schedule) => schedule.name === "contract phone").map((schedule) => [schedule.createdBy, schedule.contentKind])).toEqual([["main", "script"]]);
		expect((await card()).allowedActions).toEqual([]);
		evidence("6", { decision: proposed.decision_id, localApprove: [local.status, local.body.error], schedulesAfterLocal: before,
			nonTrustedDevice: [outsider.status, outsider.body.error], appApprove: [approved.status, approved.body.status], schedulesAfterApp: after.length });
	} catch (error) { failWith(error); }
}, 300_000);

test("(5) after a main rotation the next scheduled work belongs to main and reports to the new main session", async () => {
	try {
		let holds: unknown = null;
		await waitFor("main rotation free", async () => {
			holds = ((await http(`${base}/api/health`)).body.rotation as Record<string, { blocked: boolean; blockers: unknown[] }> | undefined)?.main ?? null;
			return (holds as { blocked?: boolean } | null)?.blocked === false ? true : undefined;
		}).catch((error: unknown) => { throw new Error(`${String(error)}; last main rotation status ${JSON.stringify(holds)}`); });
		const mark = socket().events.length;
		socket().socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main" }));
		const answer = await until("main rotated or refused", (event) => event.conv === "main" && (event.type === "session.rotated" || event.type === "error"), mark);
		if (answer.type === "error") throw new Error(`main rotation refused: ${JSON.stringify(answer.data)}; status ${JSON.stringify(holds)}`);
		const rotated = answer;
		const { from, to } = rotated.data as { from: string; to: string };
		expect(from).not.toBe(to);
		const before = notices();
		const run = await create("contract rotated", "printf 'rotated output 477\\n'\n");
		await runNow(run.id);
		const occurrence = await settled(run.id, "started");
		const workId = occurrence.workId;
		if (workId === null || workId === firstWork) throw new Error("no new work after the rotation");
		const card = await waitFor("rotated work card", async () => (await works()).find((item) => item.id === workId));
		expect(card.conv).toBe("main");
		const fresh = await mainSettled(before);
		const delivered = await waitFor("the report reached the new main session file", () => {
			const text = existsSync(to) ? readFileSync(to, "utf8") : "";
			return fresh.find((id) => text.includes(id));
		});
		expect(existsSync(from) && readFileSync(from, "utf8").includes(delivered)).toBe(false);
		const got = await mainTool("zgw_work_get", { work_id: workId }) as { work: { ownerConv: string } };
		expect(got.work.ownerConv).toBe("main");
		evidence("5", { from: from.split("/").at(-1), to: to.split("/").at(-1), workId, ownerConv: got.work.ownerConv, notification: delivered,
			inNewSession: true, inOldSession: false });
	} catch (error) { failWith(error); }
}, 300_000);

test("(4) restart: schedules, records and works stay the same and no script process is left", async () => {
	try {
		const view = async () => ({
			schedules: (await schedules()).map(({ nextAt: _next, ...schedule }) => schedule),
			works: (await works()).map(({ id, title, state, conv }) => ({ id, title, state, conv })).sort((a, b) => a.id.localeCompare(b.id)),
		});
		const before = await view();
		expect(before.works.every((card) => card.state === "completed")).toBe(true);
		await stopGateway();
		const leftover = { processes: await scriptProcesses(), folders: readdirSync(scriptTmp).filter((name) => name.startsWith("zgw-sched-")) };
		expect(leftover).toEqual({ processes: "", folders: [] });
		await startGateway();
		const after = await view();
		expect(after).toEqual(before);
		evidence("4", { schedules: after.schedules.length, records: after.schedules.reduce((sum, schedule) => sum + schedule.recent.length, 0),
			works: after.works.length, leftover });
	} catch (error) { failWith(error); }
}, 300_000);

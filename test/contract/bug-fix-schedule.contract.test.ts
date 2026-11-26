import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import type { Envelope } from "../../src/protocol.ts";
import { freePort, isolatedBridgeEnvironment, startHarness, waitForLine, within } from "./harness.ts";
import { connectSocket, type SocketClient } from "./question-notifications.harness.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";

// Improvement 443 (scheduled bug fixes) on the real bridge, OMO and gateway with the fake model. The gateway runs from
// test/fixtures/bug-fix-schedule-gateway.ts: the schedule's clock and the Claude usage API answer come from a control
// file, and each check is one `tick <n>` line on the gateway's stdin. It shows (b) an unfinished work holds the
// instruction back and the next hour checks again, (d) a failed lookup sends nothing, (a) the day after the reset with no
// work the instruction reaches main once and main's model, (c) a restarted gateway does not send it again in that cycle.
// Every wait is on a gateway event, a process line or a fake-model gate; there is no fixed sleep.

const ROOT = new URL("../..", import.meta.url).pathname;
const ENTRY = "test/fixtures/bug-fix-schedule-gateway.ts";
const MARKER = "ZGW_SCHEDULED_BUG_FIX ";
const RESET = "2026-12-02T05:00:00.000000+00:00";
const NEXT = "2026-12-09T05:00:00.000000+00:00";

type Proc = Subprocess<"pipe", "pipe", "pipe">;
type Tick = { trigger: string | null; now: string; result: { action: string; reason?: string; cycle?: string } };

function inherited(): Record<string, string | undefined> {
	return Object.fromEntries(Object.entries(isolatedBridgeEnvironment(process.env)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key)));
}

function gatewayEnv(root: string, h: { home: string; url: string; agentDir: string; sessionDir: string; workDir: string }, port: number, lanPort: number, controlFile: string) {
	const home = join(root, "gateway-home");
	for (const dir of ["data", "transcripts", "media"]) mkdirSync(join(home, dir), { recursive: true });
	return {
		...inherited(),
		HOME: join(root, "home"),
		ZIGMINI_HOME: home,
		ZGW_HOME: home,
		ZGW_HOST: "127.0.0.1",
		ZGW_PORT: String(port),
		ZGW_LAN_HOST: "127.0.0.1",
		ZGW_LAN_PORT: String(lanPort),
		ZGW_DATA_DIR: join(home, "data"),
		ZGW_TRANSCRIPT_DIR: join(home, "transcripts"),
		ZGW_MEDIA_DIR: join(home, "media"),
		ZGW_WEB_DIR: join(ROOT, "web"),
		ZGW_OMO_URL: h.url,
		ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
		ZGW_OMO_CWD: h.workDir,
		ZGW_OMO_SESSION_DIR: h.sessionDir,
		ZGW_OMO_AGENT_DIR: h.agentDir,
		ZGW_OMO_PERMISSION_PRESET: "full-access",
		ZGW_SESSION_SWEEP_MS: "600000",
		ZGW_REMINDER_TICK_MS: "600000",
		ZGW_TIMEZONE: "Asia/Seoul",
		ZGW_NOTION_TOKEN_FILE: join(root, "missing-notion-token"),
		ZGW_SCHEDULE_FILE: join(root, "missing-schedule.json"),
		ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9",
		BUG_FIX_TEST_CONTROL: controlFile,
		...testTrashEnv(join(root, "test-trash")),
	};
}

function omoReady(event: Envelope): boolean {
	return (event.type === "state.snapshot" && (event.data as { omo?: string }).omo === "ready")
		|| (event.type === "omo.status" && (event.data as { status?: string }).status === "ready");
}

function until(web: SocketClient, label: string, predicate: (event: Envelope) => boolean, from = 0, timeoutMs = 120_000): Promise<Envelope> {
	const seen = web.events.slice(from).find(predicate);
	if (seen) return Promise.resolve(seen);
	const hit = Promise.withResolvers<Envelope>();
	const listener = () => {
		const event = web.events.at(-1);
		if (event !== undefined && predicate(event)) hit.resolve(event);
	};
	web.socket.addEventListener("message", listener);
	return within(hit.promise, label, timeoutMs).finally(() => web.socket.removeEventListener("message", listener));
}

async function connectWeb(port: number): Promise<SocketClient> {
	const web = await connectSocket(`ws://127.0.0.1:${port}/ws`);
	web.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
	await until(web, "gateway OMO ready", omoReady);
	return web;
}

async function mainTurn(web: SocketClient, text: string): Promise<void> {
	const mark = web.events.length;
	web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
	await until(web, `turn for ${text}`, (event) => event.type === "turn.completed" && event.conv === "main", mark);
}

/** The main conversation's stored user messages that carry the schedule's marker, read from a fresh history. */
async function scheduledInputs(web: SocketClient): Promise<Envelope[]> {
	const mark = web.events.length;
	web.socket.send(JSON.stringify({ type: "history.get", conv: "main" }));
	const history = await until(web, "main history", (event) => event.type === "history", mark);
	return ((history.data as { events?: Envelope[] }).events ?? []).filter((event) =>
		event.type === "message.user" && String((event.data as { text?: unknown }).text ?? "").startsWith(MARKER));
}

/** The first line of `file` that `accept` takes, following it with `tail -F` (an append by another process); the tail always stops. */
async function followFile(file: string, label: string, accept: (line: string) => boolean, timeoutMs: number): Promise<string> {
	if (!existsSync(file)) writeFileSync(file, "", { flag: "a" });
	const tail = Bun.spawn(["tail", "-n", "+1", "-F", file], { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
	const hit = Promise.withResolvers<string>();
	const read = (async () => {
		const decoder = new TextDecoder();
		let pending = "";
		for await (const chunk of tail.stdout) {
			pending += decoder.decode(chunk, { stream: true });
			const lines = pending.split("\n");
			pending = lines.pop() ?? "";
			for (const line of lines) if (line !== "" && accept(line)) hit.resolve(line);
		}
	})();
	try {
		return await within(hit.promise, label, timeoutMs);
	} finally {
		tail.kill("SIGTERM");
		await within(tail.exited, `tail of ${file} exit`, 10_000);
		await read.catch(() => {});
	}
}

/** Bug 311: main's own model calls offer zgw_work_start; OMO's memory extractor also sends conversation text to the fake model. */
function mainCallWith(line: string, text: string): boolean {
	const request = JSON.parse(line) as { tools?: string[]; userMessages?: string[] };
	return (request.tools ?? []).includes("zgw_work_start") && (request.userMessages ?? []).some((message) => message.includes(text));
}

type WorkRow = { id: string; state: string };

async function workRows(base: string): Promise<WorkRow[]> {
	const data = await (await fetch(`${base}/api/work-status`, { signal: AbortSignal.timeout(20_000) })).json() as { items?: { kind?: string; id?: string; state?: string }[] };
	return (data.items ?? []).flatMap((item) => item.kind === "work" && typeof item.id === "string" ? [{ id: item.id, state: String(item.state) }] : []);
}

async function stopProc(proc: Proc | null, drained: Promise<void> | null): Promise<void> {
	if (proc === null) return;
	if (proc.exitCode === null && proc.signalCode === null) proc.kill("SIGTERM");
	await within(proc.exited, `process ${proc.pid} exit`, 30_000);
	if (drained !== null) await within(drained, `process ${proc.pid} drain`, 30_000);
}

test("scheduled bug fixes: work holds it back, a failed lookup sends nothing, then main gets it once across a restart", async () => {
	const port = freePort();
	const lanPort = freePort();
	const base = `http://127.0.0.1:${port}`;
	const h = await startHarness({ workUrl: base });
	const root = dirname(h.home);
	const controlFile = join(root, "bug-fix-control.json");
	const setControl = (now: string, status: number, resets: string) => {
		const tmp = `${controlFile}.tmp`;
		writeFileSync(tmp, JSON.stringify({ now, usage: { status, body: { five_hour: { utilization: 1, resets_at: now }, seven_day: { utilization: 50, resets_at: resets } } } }));
		renameSync(tmp, controlFile);
	};
	// The default Claude slot the schedule asks; a plain token, so no Keychain read. The fake model stays the main model.
	const auth = JSON.parse(readFileSync(join(h.agentDir, "auth.json"), "utf8")) as Record<string, unknown>;
	writeFileSync(join(h.agentDir, "auth.json"), JSON.stringify({ ...auth, "anthropic-subscription": { type: "oauth", access: "fixture-access", refresh: "fixture-refresh", expires: Date.parse("2030-01-01T00:00:00Z") } }));
	setControl("2026-11-30T12:00:00+09:00", 200, RESET);

	const gate = `bugfix_${crypto.randomUUID().replaceAll("-", "")}`;
	const control = (operation: string, method: string) => fetch(`${h.fakeModelUrl}/__control/${operation}/${gate}`, { method, signal: AbortSignal.timeout(120_000) });
	const logs: string[] = [];
	const ticks: Tick[] = [];
	const tickWaiters = new Map<string, (tick: Tick) => void>();
	const owned: { proc: Proc; drained: Promise<void> }[] = [];
	const onOutput = (label: string) => (text: string) => {
		logs.push(`[${label}] ${text}`);
		for (const line of text.split("\n")) {
			if (!line.startsWith("BUG_FIX_TICK ")) continue;
			const tick = JSON.parse(line.slice("BUG_FIX_TICK ".length)) as Tick;
			ticks.push(tick);
			tickWaiters.get(tick.trigger ?? `startup-${label}`)?.(tick);
		}
	};
	const launch = async (label: string) => {
		const startup = Promise.withResolvers<Tick>();
		tickWaiters.set(`startup-${label}`, startup.resolve);
		const proc = Bun.spawn(["bun", ENTRY], { cwd: ROOT, env: gatewayEnv(root, h, port, lanPort, controlFile), stdin: "pipe", stdout: "pipe", stderr: "pipe" }) as Proc;
		const watched = waitForLine(proc as unknown as Subprocess<"ignore", "pipe", "pipe">, /zigmini-gateway listening on/, label, 120_000, onOutput(label));
		owned.push({ proc, drained: watched.drained });
		await watched.ready;
		return { proc, startup: await within(startup.promise, `${label} startup tick`, 60_000) };
	};
	let tickCount = 0;
	const tickAt = async (gateway: Proc, now: string, status: number, resets: string): Promise<Tick> => {
		setControl(now, status, resets);
		const trigger = String(++tickCount);
		const seen = Promise.withResolvers<Tick>();
		tickWaiters.set(trigger, seen.resolve);
		gateway.stdin.write(`tick ${trigger}\n`);
		gateway.stdin.flush();
		return await within(seen.promise, `tick ${trigger} at ${now}`, 60_000);
	};
	const usageAsked = () => logs.join("").split("BUG_FIX_USAGE_ASKED").length - 1;
	const clients: SocketClient[] = [];
	let step = "gateway-1 start";
	try {
		const first = await launch("gateway-1");
		let gateway = first.proc;
		const web = await connectWeb(port);
		clients.push(web);
		expect(first.startup.result).toEqual({ action: "refreshed", nextResetAt: Date.parse(RESET) } as never);
		const status = await (await fetch(`${base}/api/settings/bug-fix-schedule`)).json() as { enabled: boolean; nextResetAt: string };
		expect(status).toMatchObject({ enabled: true, nextResetAt: new Date(Date.parse(RESET)).toISOString() });

		step = "(b) an unfinished work holds the instruction back";
		expect((await control("hold", "POST")).status).toBe(200);
		const entered = control("entered", "GET");
		entered.catch(() => {});
		await mainTurn(web, `ZGW_TEST_WORK_START ${JSON.stringify({ count: 1, cwd: h.workDir, gate })}`);
		await within(entered, "work model call held", 120_000);
		const [work] = await workRows(base);
		expect(work?.state).toBe("running");
		expect((await tickAt(gateway, "2026-12-03T10:00:00+09:00", 200, NEXT)).result).toEqual({ action: "waiting", cycle: "2026-12-02", reason: "works" });
		expect((await tickAt(gateway, "2026-12-03T10:40:00+09:00", 200, NEXT)).result).toEqual({ action: "idle" });
		expect(await scheduledInputs(web)).toEqual([]);
		expect((await control("release", "POST")).status).toBe(200);
		const completed = web.events.length;
		if (!(await workRows(base)).some((row) => row.id === work!.id && row.state === "completed")) {
			await until(web, "work completed", (event) => event.type === "work.status"
				&& ((event.data as { items?: { id?: string; state?: string }[] }).items ?? []).some((item) => item.id === work!.id && item.state === "completed"), completed, 180_000);
		}

		step = "(d) a failed lookup sends nothing";
		const askedBefore = usageAsked();
		expect((await tickAt(gateway, "2026-12-03T11:00:00+09:00", 401, NEXT)).result).toEqual({ action: "waiting", cycle: "2026-12-02", reason: "lookup" });
		expect(usageAsked()).toBe(askedBefore + 1);
		expect(await scheduledInputs(web)).toEqual([]);

		step = "(a) no work: the instruction reaches main once";
		expect((await tickAt(gateway, "2026-12-03T12:00:00+09:00", 200, NEXT)).result).toMatchObject({ action: "sent", cycle: "2026-12-02" });
		await followFile(h.fakeModelLog, "main's model call with the instruction", (line) => mainCallWith(line, MARKER), 120_000);
		const sent = await scheduledInputs(web);
		expect(sent.length).toBe(1);
		expect(sent[0]!.data).toMatchObject({ src: { channel: "gateway", adapter: "bug-fix-schedule" }, trust: "owner" });
		// Main turns run one after another, so this ping ends after the instruction's turn.
		await mainTurn(web, "ZGW_TEST_MAIN_PING before-restart");
		const instructionCalls = () => readFileSync(h.fakeModelLog, "utf8").split("\n")
			.filter((line) => line !== "" && mainCallWith(line, MARKER) && ((JSON.parse(line) as { userMessages: string[] }).userMessages.at(-1) ?? "").includes(MARKER)).length;
		const callsBefore = instructionCalls();
		expect(callsBefore).toBeGreaterThan(0);

		step = "(c) a restart in the same cycle sends nothing more";
		for (const client of clients.splice(0)) await client.close();
		await stopProc(gateway, owned.find((o) => o.proc === gateway)?.drained ?? null);
		const second = await launch("gateway-2");
		gateway = second.proc;
		const after = await connectWeb(port);
		clients.push(after);
		expect(second.startup.result).toEqual({ action: "idle" });
		expect((await tickAt(gateway, "2026-12-03T13:00:00+09:00", 200, NEXT)).result).toEqual({ action: "idle" });
		expect((await tickAt(gateway, "2026-12-03T23:00:00+09:00", 200, NEXT)).result).toEqual({ action: "idle" });
		expect((await scheduledInputs(after)).map((event) => event.seq)).toEqual([sent[0]!.seq]);
		await mainTurn(after, "ZGW_TEST_MAIN_PING after-restart");
		expect(instructionCalls()).toBe(callsBefore);
		const later = await (await fetch(`${base}/api/settings/bug-fix-schedule`)).json() as { dueCycle: unknown; nextResetAt: string };
		expect(later).toMatchObject({ dueCycle: null, nextResetAt: new Date(Date.parse(NEXT)).toISOString() });
	} catch (error) {
		throw new Error(`${step}: ${String(error)}\n${logs.join("").slice(-6000)}`);
	} finally {
		await control("release", "POST").catch(() => {});
		for (const client of clients) await client.close().catch(() => {});
		for (const { proc, drained } of owned.reverse()) await stopProc(proc, drained).catch(() => {});
		await h.stop();
	}
}, 600_000);

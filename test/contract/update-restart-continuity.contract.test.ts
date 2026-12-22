import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, watch, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import type { Envelope } from "../../src/protocol.ts";
import { freePort, isolatedBridgeEnvironment, omoUnderTest, startHarness, waitForLine, within } from "./harness.ts";
import { connectSocket, type SocketClient } from "./question-notifications.harness.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";
import { freezeTree } from "../fixtures/freeze-tree.ts";

// Improvement 107 / bug 108 (the 설정 update button): an update restarts the bridge and then the gateway (strategy
// `restartAll`, src/update/strategy.ts). This test does the same restarts with the real bridge, the real OMO and the real
// gateway (src/main.ts) on a fake model, while one main turn has finished and one work is in the middle of its model
// call. After the restarts a new web connection must see the earlier conversation, the next main turn must reach the
// model with the earlier messages (the same OMO session), and the interrupted work must still finish: the restart cuts
// its model call, and the work watcher's status request (src/work-watch.ts) makes it go on right after the reconnection, with the
// production report window (bug 108: it used to wait the 10-minute window). Every wait is on a gateway event, a fake-model gate or a process line;
// there is no fixed sleep.

const ROOT = new URL("../..", import.meta.url).pathname;

type Proc = Subprocess<"ignore", "pipe", "pipe">;

/** Improvement 686: an old install's Notion token and schedule file stay in config.env; the gateway no longer reads them. */
const leftoverNotion = (root: string) => ({ token: join(root, "notion-token"), schedule: join(root, "schedule.json") });

/** The caller's environment without gateway settings: a test run inside a running gateway must not reach its files. */
function inherited(): Record<string, string | undefined> {
	return Object.fromEntries(Object.entries(isolatedBridgeEnvironment(process.env)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key)));
}

function gatewayEnv(root: string, h: { home: string; url: string; agentDir: string; sessionDir: string; workDir: string }, port: number, lanPort: number, extra: Record<string, string> = {}) {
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
		ZGW_NOTION_TOKEN_FILE: leftoverNotion(root).token,
		ZGW_SCHEDULE_FILE: leftoverNotion(root).schedule,
		// The update check must not reach the public registry from a test.
		ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9",
		...testTrashEnv(join(root, "test-trash")),
		...extra,
	};
}

/** The bridge env startHarness used (test/contract/harness.ts), rebuilt from the harness paths for the restarted bridge. */
function bridgeEnv(root: string, h: { home: string; url: string; agentDir: string }, workUrl: string) {
	return {
		...inherited(),
		HOME: join(root, "home"),
		ZGW_HOME: h.home,
		ZIGMINI_HOME: h.home,
		ZGW_OMO_PORT: new URL(h.url).port,
		OMO_MEMORY_HOME: join(root, "omo-memory"),
		ZGW_OMO_BIN: omoUnderTest(),
		ZGW_WORK_URL: workUrl,
		ZGW_OMO_AGENT_DIR: h.agentDir,
	};
}

/**
 * Bug 311: the main session's own model calls (main offers zgw_work_start). OMO's background memory extractor also
 * reaches the fake model with the conversation text in its payload, so matching the text alone could pick its call.
 */
function mainRequests(h: { fakeModelRequests: () => { userMessages: string[]; tools: string[] }[] }) {
	return h.fakeModelRequests().filter((r) => r.tools.includes("zgw_work_start"));
}

async function stopProc(proc: Proc | null, drained: Promise<void> | null): Promise<void> {
	if (proc === null) return;
	if (proc.exitCode === null && proc.signalCode === null) proc.kill("SIGTERM");
	await within(proc.exited, `process ${proc.pid} exit`, 30_000);
	if (drained !== null) await within(drained, `process ${proc.pid} drain`, 30_000);
}

function omoReady(event: Envelope): boolean {
	return (event.type === "state.snapshot" && (event.data as { omo?: string }).omo === "ready")
		|| (event.type === "omo.status" && (event.data as { status?: string }).status === "ready");
}

/** SocketClient.wait gives up after 10 s; a restarted gateway reopens its sessions first, so these waits are longer. */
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

type WorkRow = { id: string; state: string };

function works(data: unknown): WorkRow[] {
	const items = (data as { items?: { kind?: string; id?: string; state?: string }[] } | null)?.items ?? [];
	return items.flatMap((item) => item.kind === "work" && typeof item.id === "string" ? [{ id: item.id, state: String(item.state) }] : []);
}

async function workStatus(base: string): Promise<WorkRow[]> {
	return works(await (await fetch(`${base}/api/work-status`, { signal: AbortSignal.timeout(20_000) })).json());
}

/** The bridge's own record of itself and its OMO host (POST /internal/generation, action status). */
async function bridgeGeneration(h: { url: string; token: string }): Promise<{ pid: number; omoPid: number; omo: string }> {
	const response = await fetch(new URL("/internal/generation", h.url.replace(/^ws/, "http")), {
		method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" }, body: JSON.stringify({ action: "status" }),
		signal: AbortSignal.timeout(20_000),
	});
	expect(response.status).toBe(200);
	return await response.json() as { pid: number; omoPid: number; omo: string };
}

// Bug 118: the bridge's SIGTERM handler kills its OMO host and exits without waiting, so the restarted bridge starts
// a new host while the old one still holds its claim on the main session file. The new host then answers the restarted
// gateway's open_session with `session_path_in_use` (retry_after_ms) until the old host is gone. Stopping the old host
// with SIGSTOP holds that window open for as long as the test needs, so the race is reproduced without timing luck.
// Bug 344: the old host and its daemons keep starting short-lived helpers (ps). One `ps` read of the running tree listed a
// helper that was reaped before its SIGSTOP (ESRCH), so the test now stops the host the bridge names, then each child
// after its parent (freezeTree).
test("bug 118: a restarted gateway waits out the previous OMO host's session claim instead of failing the turn", async () => {
	const port = freePort();
	const lanPort = freePort();
	const h = await startHarness({ workUrl: `http://127.0.0.1:${port}` });
	const root = dirname(h.home);
	const logs: string[] = [];
	const lineWaiters: { pattern: RegExp; resolve: () => void }[] = [];
	const onOutput = (label: string) => (text: string) => {
		logs.push(`[${label}] ${text}`);
		for (const waiter of lineWaiters) if (waiter.pattern.test(text)) waiter.resolve();
	};
	const nextLine = (pattern: RegExp, label: string) => {
		const seen = Promise.withResolvers<void>();
		lineWaiters.push({ pattern, resolve: seen.resolve });
		return within(seen.promise, label, 60_000);
	};
	const owned: { proc: Proc; drained: Promise<void> }[] = [];
	const launch = async (command: string[], env: Record<string, string | undefined>, ready: RegExp, label: string) => {
		const proc = Bun.spawn(command, { cwd: ROOT, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const watched = waitForLine(proc, ready, label, 120_000, onOutput(label));
		owned.push({ proc, drained: watched.drained });
		await watched.ready;
		return proc;
	};
	const clients: SocketClient[] = [];
	let stopped: number[] = [];
	const resume = () => { for (const pid of stopped) try { process.kill(pid, "SIGCONT"); } catch {} stopped = []; };
	try {
		const gateway = await launch(["bun", "src/main.ts"], gatewayEnv(root, h, port, lanPort), /zigmini-gateway listening on/, "gateway-1");
		const before = await connectWeb(port);
		clients.push(before);
		await mainTurn(before, "ZGW_TEST_MAIN_PING before-restart");

		const pidFile = join(h.home, "run/omo-bridge.pid");
		const bridgePid = Number(readFileSync(pidFile, "utf8"));
		const generation = await bridgeGeneration(h);
		expect(generation.pid).toBe(bridgePid);
		expect(generation.omo).toBe("running");
		stopped = freezeTree(generation.omoPid);
		const bridgeGone = Promise.withResolvers<void>();
		const watcher = watch(dirname(pidFile), () => { if (!existsSync(pidFile)) bridgeGone.resolve(); });
		process.kill(bridgePid, "SIGTERM");
		try {
			await within(bridgeGone.promise, "old bridge exit", 30_000);
		} finally {
			watcher.close();
		}
		await launch(["bun", join(ROOT, "host/omo-bridge/bridge.ts")], bridgeEnv(root, h, `http://127.0.0.1:${port}`), /omo bridge: ws:\/\//, "bridge-2");
		await before.close();
		await stopProc(gateway, owned.find((o) => o.proc === gateway)?.drained ?? null);
		await launch(["bun", "src/main.ts"], gatewayEnv(root, h, port, lanPort), /zigmini-gateway listening on/, "gateway-2");
		const after = await connectWeb(port);
		clients.push(after);

		// The old host is stopped, so its claim on the main session stands: the first open must be refused.
		const refused = nextLine(/"event":"open_session","outcome":"failed"/, "open_session refused while the old host holds the path");
		const mark = after.events.length;
		after.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "ZGW_TEST_MAIN_PING after-restart" } }));
		await refused;
		// Let the old host take its pending SIGTERM and exit; its claim goes with it.
		resume();
		const outcome = await until(after, "main turn after the old host let the session go",
			(event) => event.conv === "main" && (event.type === "turn.completed" || event.type === "error"), mark);
		expect(outcome.type).toBe("turn.completed");
		const lastMain = mainRequests(h).filter((r) => r.userMessages.some((m) => m.includes("after-restart"))).at(-1);
		expect(lastMain?.userMessages.some((m) => m.includes("before-restart"))).toBe(true);
	} catch (error) {
		throw new Error(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n--- logs ---\n${logs.join("").slice(-6000)}\n${h.processLog().slice(-4000)}`);
	} finally {
		resume();
		for (const client of clients.reverse()) await client.close().catch(() => {});
		for (const { proc, drained } of owned.reverse()) await stopProc(proc, drained).catch(() => {});
		await h.stop();
	}
}, 600_000);

test("an update's bridge and gateway restart keeps the conversation and finishes the interrupted work", async () => {
	const port = freePort();
	const lanPort = freePort();
	const base = `http://127.0.0.1:${port}`;
	const h = await startHarness({ workUrl: base });
	const root = dirname(h.home);
	const gate = `update_${crypto.randomUUID().replaceAll("-", "")}`;
	const control = (operation: string, method: string) =>
		fetch(`${h.fakeModelUrl}/__control/${operation}/${gate}`, { method, signal: AbortSignal.timeout(120_000) });
	const logs: string[] = [];
	const owned: { proc: Proc; drained: Promise<void> }[] = [];
	const launch = async (command: string[], env: Record<string, string | undefined>, ready: RegExp, label: string) => {
		const proc = Bun.spawn(command, { cwd: ROOT, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const watched = waitForLine(proc, ready, label, 120_000, (text) => logs.push(`[${label}] ${text}`));
		owned.push({ proc, drained: watched.drained });
		await watched.ready;
		return proc;
	};
	const clients: SocketClient[] = [];
	const leftover = leftoverNotion(root);
	const leftoverText = { token: "leftover-token-stand-in", schedule: `${JSON.stringify({ databaseId: "old-db", dataSourceId: "old-ds" })}\n` };
	writeFileSync(leftover.token, leftoverText.token);
	writeFileSync(leftover.schedule, leftoverText.schedule);
	try {
		let gateway = await launch(["bun", "src/main.ts"], gatewayEnv(root, h, port, lanPort), /zigmini-gateway listening on/, "gateway-1");
		const before = await connectWeb(port);
		clients.push(before);
		await mainTurn(before, "ZGW_TEST_MAIN_PING before-update");

		expect((await control("hold", "POST")).status).toBe(200);
		const entered = control("entered", "GET");
		entered.catch(() => {});
		await mainTurn(before, `ZGW_TEST_WORK_START ${JSON.stringify({ count: 1, cwd: h.workDir, gate })}`);
		await within(entered, "work model call held", 120_000);
		const started = (await workStatus(base))[0];
		if (started === undefined) throw new Error("no work on the board after zgw_work_start");
		expect(started.state).toBe("running");

		// restartAll: the bridge first, then the gateway (launchctl kickstart -k sends SIGTERM). The bridge's SIGTERM
		// handler stops its server and removes its pid file just before it exits, so the removal frees the port.
		const pidFile = join(h.home, "run/omo-bridge.pid");
		const bridgePid = Number(readFileSync(pidFile, "utf8"));
		const bridgeGone = Promise.withResolvers<void>();
		const watcher = watch(dirname(pidFile), () => { if (!existsSync(pidFile)) bridgeGone.resolve(); });
		const closed = control("closed", "GET");
		closed.catch(() => {});
		process.kill(bridgePid, "SIGTERM");
		try {
			await within(bridgeGone.promise, "old bridge exit", 30_000);
		} finally {
			watcher.close();
		}
		// Bug 311: the bridge exits without waiting for its OMO host (bug 118). Releasing the gate while the old host still
		// holds the work's model call let that host finish the work itself, so no status request was needed. Wait until the
		// held call's connection is closed: the update really cut the call.
		expect((await within(closed, "old OMO host closed the held work call", 60_000)).status).toBe(200);
		await launch(["bun", join(ROOT, "host/omo-bridge/bridge.ts")], bridgeEnv(root, h, base), /omo bridge: ws:\/\//, "bridge-2");
		await before.close();
		await stopProc(gateway, owned.find((o) => o.proc === gateway)?.drained ?? null);
		gateway = await launch(["bun", "src/main.ts"], gatewayEnv(root, h, port, lanPort), /zigmini-gateway listening on/, "gateway-2");
		expect((await control("release", "POST")).status).toBe(200);

		const after = await connectWeb(port);
		clients.push(after);
		const historyMark = after.events.length;
		after.socket.send(JSON.stringify({ type: "history.get", conv: "main" }));
		const history = await until(after, "main history", (event) => event.type === "history", historyMark);
		expect(JSON.stringify(history.data)).toContain("ZGW_TEST_MAIN_PING before-update");

		await mainTurn(after, "ZGW_TEST_MAIN_PING after-update");
		const lastMain = mainRequests(h).filter((r) => r.userMessages.some((m) => m.includes("after-update"))).at(-1);
		expect(lastMain?.userMessages.some((m) => m.includes("before-update"))).toBe(true);

		const done = (rows: WorkRow[]) => rows.some((w) => w.id === started.id && w.state === "completed");
		if (!done(await workStatus(base))) {
			await until(after, "interrupted work completed after the restarts", (event) => event.type === "work.status" && done(works(event.data)), 0, 180_000)
				.catch(async (error) => {
					const commands = h.fakeModelRequests().filter((r) => r.userMessages.some((m) => m.includes("ZGW_WORK_COMMAND "))).length;
					throw new Error(`${String(error)}; board ${JSON.stringify(await workStatus(base))}; work model requests ${commands}`);
				});
		}
		const statusRequest = h.fakeModelRequests().some((r) => r.userMessages.some((m) => m.includes("ZGW_WORK_COMMAND ") && m.includes('"watcher":"status_request"')));
		expect(statusRequest).toBe(true);
		expect([readFileSync(leftover.token, "utf8"), readFileSync(leftover.schedule, "utf8")]).toEqual([leftoverText.token, leftoverText.schedule]);
	} catch (error) {
		throw new Error(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n--- logs ---\n${logs.join("").slice(-6000)}\n${h.processLog().slice(-4000)}`);
	} finally {
		for (const client of clients.reverse()) await client.close().catch(() => {});
		for (const { proc, drained } of owned.reverse()) await stopProc(proc, drained).catch(() => {});
		await h.stop();
	}
}, 600_000);

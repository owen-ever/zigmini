import { expect, test } from "bun:test";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { Subprocess } from "bun";
import { loadNotice, newRecord, writeConsent } from "../../src/consent/consent.ts";
import type { Envelope } from "../../src/protocol.ts";
import { Store, type WorkUpdate } from "../../src/store.ts";
import { FakeRig } from "../fixtures/rpc-host-gc-fakes.ts";
import { freePort, installedVersions, isolatedBridgeEnvironment, startHarness, waitForLine, within } from "./harness.ts";
import { connectSocket, type SocketClient } from "./question-notifications.harness.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Housekeeping todo 14 (.omo/plans/housekeeping.md) = bug 282 todo 6 (.omo/plans/submitted-work-gc.md) plus scenario D.
// A-C: the real bridge, OMO and gateway (src/main.ts) on the fake model. The isolated database is seeded while the
// gateway is stopped (never while it runs), then the gateway restarts:
//   A (bug 282): an idle work whose latest instruct is `unknown` and was never in its session -> exactly one
//     requiresUserAction reconcile alert, the work stays open; main's cancel closes it; after a dismiss the card stays
//     gone and nothing is re-sent across two more restarts.
//   B: same seed with a `pending` instruct -> the restart delivers it, the work completes, no alert.
//   C: a work streaming across the restart is untouched (no alert, no closure) and completes by its own report.
// E (F3 F-1): a gateway-only restart. An idle work whose last instruct ended without a report learns its child tasks from
//   OMO (`omo.task.list`) when gateway-2 binds it, so the no-report confirm goes out. Its latest command is the watcher's
//   one status request (asked at once with ZGW_WATCH_REPORT_REQUEST_MS=1, also unanswered), so no gateway sends it more.
//   When OMO then ends its session for a loss reason (`release_session` -> session_closed released), the work is closed
//   as failed/reconcile_session_closed.
// D (macOS): an npm-kind gateway (run from <home>/generations/<id>/) stops an old-version RPC host daemon and an orphaned
// test process with SIGTERM at start and audits both; the old DB backup stays until the operator picks it, then goes to
// the fake Trash (ZGW_TRASH_BIN) with an audit line.
// Every wait is on a gateway event, a file change, a process line or a pipe close; there is no fixed sleep.

const ROOT = new URL("../..", import.meta.url).pathname;

type Proc = Subprocess<"ignore", "pipe", "pipe">;
type AuditRow = { trigger: string | null; actor: string; collector: string; id: string | null; target: string | null; verdict: string; method: string | null; ok: boolean; error?: string; evidence?: Record<string, unknown> };

function inherited(): Record<string, string | undefined> {
	return Object.fromEntries(Object.entries(isolatedBridgeEnvironment(process.env)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key)));
}

/** Bug 324: a fake docker CLI first on PATH, so the host's real Docker state never changes the result. */
function fakeDockerPath(root: string, path: string | undefined): string {
	const dir = join(root, "fake-docker-bin");
	mkdirSync(dir, { recursive: true });
	const bin = join(dir, "docker");
	writeFileSync(bin, `#!/bin/sh\necho "$*" >> '${join(root, "docker-calls.log")}'\necho 'Cannot connect to the Docker daemon' >&2\nexit 1\n`);
	chmodSync(bin, 0o755);
	return path ? `${dir}:${path}` : dir;
}

function fakeTrash(root: string): string {
	const bin = join(root, "fake-trash.sh");
	writeFileSync(bin, `#!/bin/sh\nset -e\nmkdir -p '${join(root, "Trash")}'\nmv "$1" '${join(root, "Trash")}/'\n`);
	chmodSync(bin, 0o755);
	return bin;
}

function gatewayEnv(root: string, h: { home: string; url: string; agentDir: string; sessionDir: string; workDir: string }, port: number, lanPort: number) {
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
		ZGW_TRASH_BIN: fakeTrash(root),
		ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9",
	};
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

/** Ids of the works on the board's cards (slots); a dismiss empties a card, the finished work stays in `items`. */
async function cards(base: string): Promise<string[]> {
	const data = await (await fetch(`${base}/api/work-status`, { signal: AbortSignal.timeout(20_000) })).json() as { slots?: ({ id?: string } | null)[] };
	return (data.slots ?? []).flatMap((slot) => typeof slot?.id === "string" ? [slot.id] : []);
}

/** Waits until `ids` all show `state` on the board (the current board first, then work.status frames). */
async function boardState(web: SocketClient, base: string, ids: readonly string[], state: string, label: string): Promise<void> {
	const done = (rows: WorkRow[]) => ids.every((id) => rows.some((w) => w.id === id && w.state === state));
	const mark = web.events.length;
	if (done(await workStatus(base))) return;
	await until(web, label, (event) => event.type === "work.status" && done(works(event.data)), mark, 180_000)
		.catch(async (error) => { throw new Error(`${String(error)}; board ${JSON.stringify(await workStatus(base))}`); });
}

function auditRows(file: string): AuditRow[] {
	if (!existsSync(file)) return [];
	return readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as AuditRow);
}

/**
 * Resolves with the first line of `file` that `accept` takes, following the file with `tail -F` (no polling here, and
 * reliable for appends by another process, which a macOS fs.watch can miss). The tail process is always stopped.
 */
async function followFile<T>(file: string, label: string, accept: (line: string) => T | undefined, timeoutMs: number, describe: () => string): Promise<T> {
	mkdirSync(dirname(file), { recursive: true });
	if (!existsSync(file)) writeFileSync(file, "", { flag: "a" });
	const tail = Bun.spawn(["tail", "-n", "+1", "-F", file], { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
	const hit = Promise.withResolvers<T>();
	const read = (async () => {
		const decoder = new TextDecoder();
		let pending = "";
		for await (const chunk of tail.stdout) {
			pending += decoder.decode(chunk, { stream: true });
			const lines = pending.split("\n");
			pending = lines.pop() ?? "";
			for (const line of lines) {
				const value = line === "" ? undefined : accept(line);
				if (value !== undefined) hit.resolve(value);
			}
		}
	})();
	try {
		return await within(hit.promise, label, timeoutMs).catch((error) => { throw new Error(`${String(error)}; ${describe()}`); });
	} finally {
		tail.kill("SIGTERM");
		await within(tail.exited, `tail of ${file} exit`, 10_000);
		await read.catch(() => {});
	}
}

function auditLine(file: string, label: string, predicate: (row: AuditRow) => boolean, timeoutMs = 120_000): Promise<AuditRow> {
	return followFile(file, label, (line) => {
		const row = JSON.parse(line) as AuditRow;
		return predicate(row) ? row : undefined;
	}, timeoutMs, () => `audit ${JSON.stringify(auditRows(file))}`);
}

function reconcileAlerts(updates: readonly WorkUpdate[]): WorkUpdate[] {
	return updates.filter((u) => (u.details as Record<string, unknown> | null)?.reconcile === true);
}

function withStore<T>(dataDir: string, body: (store: Store) => T): T {
	const store = new Store(dataDir);
	try {
		return body(store);
	} finally {
		store.close();
	}
}

test("restart housekeeping of works: an undelivered command asks main once (A), a pending one is delivered (B), a streaming work is untouched (C)", async () => {
	const port = freePort();
	const lanPort = freePort();
	const base = `http://127.0.0.1:${port}`;
	const h = await startHarness({ workUrl: base });
	const root = dirname(h.home);
	const dataDir = join(root, "gateway-home", "data");
	const auditFile = join(root, "gateway-home", "logs", "housekeeping.jsonl");
	const idle = `idle_${crypto.randomUUID().replaceAll("-", "")}`;
	const stream = `stream_${crypto.randomUUID().replaceAll("-", "")}`;
	const control = (operation: string, gate: string, method: string) =>
		fetch(`${h.fakeModelUrl}/__control/${operation}/${gate}`, { method, signal: AbortSignal.timeout(120_000) });
	const logs: string[] = [];
	const owned: { proc: Proc; drained: Promise<void> }[] = [];
	const launch = async (label: string) => {
		const proc = Bun.spawn(["bun", "src/main.ts"], { cwd: ROOT, env: gatewayEnv(root, h, port, lanPort), stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const watched = waitForLine(proc, /zigmini-gateway listening on/, label, 120_000, (text) => logs.push(`[${label}] ${text}`));
		owned.push({ proc, drained: watched.drained });
		await watched.ready;
		return proc;
	};
	const stopGateway = async (proc: Proc) => stopProc(proc, owned.find((o) => o.proc === proc)?.drained ?? null);
	const clients: SocketClient[] = [];
	let step = "harness";
	const envelope = (commandId: string) => (m: string) => m.includes("ZGW_WORK_COMMAND ") && m.includes(`"command_id":"${commandId}"`);
	// How many times a command was sent: the most user messages carrying its envelope in any one model request.
	const sends = (commandId: string) => Math.max(0, ...h.fakeModelRequests().map((r) => r.userMessages.filter(envelope(commandId)).length));
	const mainPath = join(h.sessionDir, "zgw-main.jsonl");
	const workApi = (operation: "send" | "cancel", payload: Record<string, unknown>) => fetch(`${base}/internal/work`, {
		method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" },
		body: JSON.stringify({ operation, requestKey: JSON.stringify([mainPath, crypto.randomUUID()]), sourceSessionPath: mainPath, payload }),
		signal: AbortSignal.timeout(60_000),
	});
	try {
		step = "gateway-1 start";
		let gateway = await launch("gateway-1");
		const first = await connectWeb(port);
		clients.push(first);
		await mainTurn(first, "ZGW_TEST_MAIN_PING before-housekeeping");

		// Works A, B and C finish their start command; their sessions are idle. (The fake model's zgw_work_start call ids
		// repeat per main session, so all three start in one main turn.)
		step = "idle works start";
		expect((await control("hold", idle, "POST")).status).toBe(200);
		const idleEntered = control("entered", idle, "GET");
		idleEntered.catch(() => {});
		await mainTurn(first, `ZGW_TEST_WORK_START ${JSON.stringify({ count: 3, cwd: h.workDir, gate: idle })}`);
		await within(idleEntered, "idle works' model call held", 120_000);
		const started = (await workStatus(base)).map((w) => w.id);
		expect(started).toHaveLength(3);
		const [workA, workB, workC] = started as [string, string, string];
		step = "idle works complete";
		expect((await control("release", idle, "POST")).status).toBe(200);
		await boardState(first, base, started, "completed", "works A, B and C completed");

		// Work C gets main's next instruction and is in the middle of its model call across the restart.
		step = "work C streaming";
		expect((await control("hold", stream, "POST")).status).toBe(200);
		const streamEntered = control("entered", stream, "GET");
		streamEntered.catch(() => {});
		const sent = await workApi("send", { work_id: workC, instructions: `fixture:hold:${stream}` });
		expect(sent.status).toBe(200);
		await within(streamEntered, "work C model call held", 120_000);

		await first.close();
		await stopGateway(gateway);

		// Seed while no gateway runs: A's newest instruct was lost in transmission (unknown, never in the session);
		// B's newest instruct is still pending (no error).
		step = "seed";
		const seeded = withStore(dataDir, (store) => {
			expect(store.getConversation("main")?.threadId).toBe(mainPath);
			const add = (workId: string, text: string) => store.addWorkCommand(workId, {
				kind: "instruct", requestKey: JSON.stringify([mainPath, crypto.randomUUID()]), sourceSessionPath: mainPath, payload: { instructions: text },
			});
			const lost = add(workA, "housekeeping scenario A lost instruct");
			store.setWorkCommandDelivery(lost.id, "sending");
			store.setWorkCommandDelivery(lost.id, "unknown", { error: "ack_timeout" });
			const pending = add(workB, "housekeeping scenario B pending instruct");
			expect(store.getWork(workA)?.status).toBe("submitted");
			expect(store.getWork(workB)?.status).toBe("submitted");
			return { lost: lost.id, pending: pending.id };
		});

		step = "gateway-2 start";
		gateway = await launch("gateway-2");
		const second = await connectWeb(port);
		clients.push(second);

		// A: the restart reconcile raises one confirm alert (fails on base: no housekeeping, no alert).
		step = "A alert";
		const confirm = await auditLine(auditFile, "scenario A reconcile confirm alert",
			(row) => row.actor === "reconcile" && row.verdict === "confirm" && row.target === workA);
		expect(confirm).toMatchObject({ collector: "reconcile-work", ok: true });
		expect(confirm.id).toBe(`reconcile:reconcile_confirm_undelivered:${seeded.lost}`);
		// B: the pending instruct is delivered by the restart and answered.
		step = "B delivered";
		await boardState(second, base, [workB], "completed", "scenario B pending instruct delivered and completed");
		expect(sends(seeded.pending)).toBe(1);
		// C: released after the restart, it finishes by its own report.
		step = "C completes";
		expect((await control("release", stream, "POST")).status).toBe(200);
		await boardState(second, base, [workC], "completed", "scenario C completed by its own report");

		// A: main's cancel through the real work API; the real OMO accepts it and the work reports cancelled.
		step = "A cancel";
		await mainTurn(second, "ZGW_TEST_MAIN_PING after-housekeeping-restart");
		const cancel = await workApi("cancel", { work_id: workA, reason: "operator confirmed: the instruct never arrived" });
		const cancelBody = await cancel.json() as { command?: { id: string } };
		const cancelId = cancelBody.command?.id;
		expect({ status: cancel.status, cancelId: typeof cancelId }).toEqual({ status: 200, cancelId: "string" });
		if (cancelId === undefined) throw new Error("cancel command missing");
		await boardState(second, base, [workA], "cancelled", "scenario A cancelled after main's cancel");
		expect(await cards(base)).toContain(workA);
		const dismissed = await fetch(`${base}/api/work-status/dismiss`, {
			method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: workA }), signal: AbortSignal.timeout(20_000),
		});
		expect(dismissed.status).toBe(200);
		expect((await cards(base)).includes(workA)).toBe(false);
		await followFile(h.fakeModelLog, "scenario A cancel reached the work's model", (line) => line.includes(cancelId) || undefined, 120_000, () => "fake model log");
		expect(sends(cancelId)).toBe(1);

		// Two more restarts: A stays cancelled, its card does not return, nothing is sent again.
		step = "restarts";
		for (const label of ["gateway-3", "gateway-4"]) {
			await second.close().catch(() => {});
			await stopGateway(gateway);
			gateway = await launch(label);
			const web = await connectWeb(port);
			clients.push(web);
			await mainTurn(web, `ZGW_TEST_MAIN_PING ${label}`);
			expect((await cards(base)).includes(workA)).toBe(false);
			await web.close();
		}
		await stopGateway(gateway);

		step = "final checks";
		expect(sends(seeded.lost)).toBe(0);
		expect(sends(cancelId)).toBe(1);
		expect(sends(seeded.pending)).toBe(1);
		withStore(dataDir, (store) => {
			const a = store.getWork(workA)!;
			expect(a.status).toBe("cancelled");
			const alertsA = reconcileAlerts(store["listWorkUpdates"](workA));
			expect(alertsA).toHaveLength(1);
			expect(alertsA[0]!.sourceKey).toBe(`reconcile:reconcile_confirm_undelivered:${seeded.lost}`);
			expect(alertsA[0]!.details).toMatchObject({ source: "watcher", reconcile: true, requiresUserAction: true });
			expect(store["listWorkCommands"](workA).map((c) => c.id)).toEqual(expect.arrayContaining([seeded.lost, cancelId]));
			expect(store["listWorkCommands"](workA).at(-1)!.id).toBe(cancelId);
			for (const id of [workB, workC]) {
				expect(store.getWork(id)!.status).toBe("completed");
				expect(reconcileAlerts(store["listWorkUpdates"](id))).toEqual([]);
				expect(store["listWorkUpdates"](id).filter((u) => u.sourceKey.startsWith("reconcile:"))).toEqual([]);
			}
		});
		const reconcileLines = auditRows(auditFile).filter((row) => row.actor === "reconcile");
		expect(reconcileLines.map((row) => [row.target, row.verdict])).toEqual([[workA, "confirm"]]);
	} catch (error) {
		throw new Error(`step ${step}: ${error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error)}\n--- logs ---\n${logs.join("").slice(-6000)}\n${h.processLog().slice(-4000)}`);
	} finally {
		await control("release", idle, "POST").catch(() => {});
		await control("release", stream, "POST").catch(() => {});
		for (const client of clients.reverse()) await client.close().catch(() => {});
		for (const { proc, drained } of owned.reverse()) await stopProc(proc, drained).catch(() => {});
		await h.stop();
	}
}, 900_000);

/** `omo.task.list` arrived in OMO 5.1.38; an older OMO cannot tell a work's child tasks, so scenario E cannot pass. */
function hasTaskList(version: string): boolean {
	const [major = 0, minor = 0, patch = 0] = version.split(/[.-]/).map(Number);
	return major > 5 || (major === 5 && (minor > 1 || (minor === 1 && patch >= 38)));
}

test("gateway-only restart: an idle work learns its child tasks at bind, then its session loss closes it failed (E)", async () => {
	const omoVersion = installedVersions().omo;
	expect(hasTaskList(omoVersion), `OMO ${omoVersion} has no omo.task.list; run with ZGW_OMO_BIN at OMO 5.1.38 or later (src/engine/compat.json)`).toBe(true);
	const port = freePort();
	const lanPort = freePort();
	const base = `http://127.0.0.1:${port}`;
	const h = await startHarness({ workUrl: base });
	const root = dirname(h.home);
	const dataDir = join(root, "gateway-home", "data");
	const auditFile = join(root, "gateway-home", "logs", "housekeeping.jsonl");
	const gate = `e_${crypto.randomUUID().replaceAll("-", "")}`;
	const control = (operation: string, method: string) =>
		fetch(`${h.fakeModelUrl}/__control/${operation}/${gate}`, { method, signal: AbortSignal.timeout(120_000) });
	const logs: string[] = [];
	const owned: { proc: Proc; drained: Promise<void> }[] = [];
	const launch = async (label: string) => {
		const env = { ...gatewayEnv(root, h, port, lanPort), ZGW_WATCH_REPORT_REQUEST_MS: "1" };
		const proc = Bun.spawn(["bun", "src/main.ts"], { cwd: ROOT, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const watched = waitForLine(proc, /zigmini-gateway listening on/, label, 120_000, (text) => logs.push(`[${label}] ${text}`));
		owned.push({ proc, drained: watched.drained });
		await watched.ready;
		return proc;
	};
	const clients: SocketClient[] = [];
	let step = "harness";
	const mainPath = join(h.sessionDir, "zgw-main.jsonl");
	try {
		step = "gateway-1 start";
		const gateway = await launch("gateway-1");
		const first = await connectWeb(port);
		clients.push(first);
		await mainTurn(first, "ZGW_TEST_MAIN_PING before-scenario-e");

		step = "work starts and completes";
		expect((await control("hold", "POST")).status).toBe(200);
		const entered = control("entered", "GET");
		entered.catch(() => {});
		await mainTurn(first, `ZGW_TEST_WORK_START ${JSON.stringify({ count: 1, cwd: h.workDir, gate })}`);
		await within(entered, "work model call held", 120_000);
		const [workId] = (await workStatus(base)).map((w) => w.id) as [string];
		expect((await control("release", "POST")).status).toBe(200);
		await boardState(first, base, [workId], "completed", "work completed its start command");

		// Its next instruct (and every later status request) ends the turn without zgw_work_report.
		step = "muted instruct";
		const sent = await fetch(`${base}/internal/work`, {
			method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" },
			body: JSON.stringify({ operation: "send", requestKey: JSON.stringify([mainPath, crypto.randomUUID()]), sourceSessionPath: mainPath,
				payload: { work_id: workId, instructions: "fixture:mute" } }),
			signal: AbortSignal.timeout(60_000),
		});
		const sentBody = await sent.json() as { command?: { id: string } };
		const commandId = sentBody.command?.id;
		expect({ status: sent.status, commandId: typeof commandId }).toEqual({ status: 200, commandId: "string" });
		if (commandId === undefined) throw new Error("muted command missing");
		await followFile(h.fakeModelLog, "muted instruct reached the work's model", (line) => line.includes(commandId) || undefined, 120_000, () => "fake model log");
		// The watcher asks once (seq 3); the muted work ends that turn without a report as well. The board shows `unknown`
		// only when that request is accepted and the work stopped (while it is sent or runs, it shows `running`).
		await followFile(h.fakeModelLog, "the watcher's status request reached the work's model",
			(line) => (line.includes("\\\"watcher\\\":\\\"status_request\\\"") && line.includes("\\\"command_seq\\\":3")) || undefined, 120_000, () => "fake model log");
		await boardState(first, base, [workId], "unknown", "the status request accepted and the work stopped without a report");
		await first.close();
		await stopProc(gateway, owned.find((o) => o.proc === gateway)?.drained ?? null);

		// Gateway-only restart: OMO keeps the retained work session. Gateway-2 binds it and asks for its child tasks; with
		// 0 known children the idle no-report confirm (A2) goes out. Before F-1 the count stayed unknown after the restart:
		// no confirm line at all.
		step = "gateway-2 start";
		const second = await launch("gateway-2");
		clients.push(await connectWeb(port));
		step = "E confirm after restart";
		const confirm = await auditLine(auditFile, "scenario E no-report confirm after the restart",
			(row) => row.actor === "reconcile" && row.verdict === "confirm" && row.target === workId);
		const requestId = String(confirm.evidence?.commandId);
		expect(confirm).toMatchObject({ id: `reconcile:reconcile_confirm_no_report:${requestId}`, evidence: { row: "A2", commandSeq: 3 } });

		// OMO ends the session for a loss reason: another client takes it over (release_session, force past the gateway's
		// attachment), and the gateway receives session_closed { reason: "released" }.
		step = "E session loss";
		const listed = await h.omo.command<{ sessions: { sessionId: string; sessionPath?: string; status: string }[] }>("list_sessions", { include_workers: true });
		const session = listed.sessions.find((s) => s.status === "open" && basename(s.sessionPath ?? "").startsWith("zgw-work-"));
		if (!session?.sessionPath) throw new Error(`work session not open: ${JSON.stringify(listed.sessions)}`);
		const attached = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath: session.sessionPath, cwd: h.workDir });
		const released = await h.omo.command<{ released?: boolean }>("release_session", { sessionId: attached.sessionId, reason: "takeover", force: true });
		expect(released.released).toBe(true);
		const close = await auditLine(auditFile, "scenario E closure after the session loss",
			(row) => row.actor === "reconcile" && row.verdict === "act" && row.target === workId);
		expect(close).toMatchObject({ id: `reconcile:reconcile_session_closed:${requestId}`, collector: "reconcile-work", method: "state", ok: true, evidence: { row: "D2" } });
		await stopProc(second, owned.find((o) => o.proc === second)?.drained ?? null);

		step = "E final checks";
		withStore(dataDir, (store) => {
			expect(store.getWork(workId)).toMatchObject({ status: "failed", statusReason: "reconcile_session_closed" });
			const commands = store["listWorkCommands"](workId);
			expect(commands.map((c) => [c.seq, c.delivery])).toEqual([[1, "accepted"], [2, "accepted"], [3, "accepted"]]);
			expect([commands[1]!.id, commands[2]!.id, (commands[2]!.payload as { watcher?: string }).watcher]).toEqual([commandId, requestId, "status_request"]);
		});
		const reconcileLines = auditRows(auditFile).filter((row) => row.actor === "reconcile");
		expect(reconcileLines.map((row) => [row.verdict, row.id])).toEqual([
			["confirm", `reconcile:reconcile_confirm_no_report:${requestId}`],
			["act", `reconcile:reconcile_session_closed:${requestId}`],
		]);
	} catch (error) {
		throw new Error(`step ${step}: ${error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error)}\n--- logs ---\n${logs.join("").slice(-6000)}\n${h.processLog().slice(-4000)}`);
	} finally {
		await control("release", "POST").catch(() => {});
		for (const client of clients.reverse()) await client.close().catch(() => {});
		for (const { proc, drained } of owned.reverse()) await stopProc(proc, drained).catch(() => {});
		await h.stop();
	}
}, 900_000);

function fileMatch(file: string, pattern: RegExp, label: string, timeoutMs = 60_000): Promise<true> {
	return followFile(file, label, (line) => pattern.test(line) || undefined, timeoutMs, () => readFileSync(file, "utf8"));
}

// kqueue NOTE_EXIT: resolves exactly when a process that is not our child exits.
const EXIT_WATCH = `import select, sys
pid = int(sys.argv[1])
kq = select.kqueue()
try:
    kq.control([select.kevent(pid, select.KQ_FILTER_PROC, select.KQ_EV_ADD | select.KQ_EV_ONESHOT, select.KQ_NOTE_EXIT)], 0)
except OSError:
    print("exited", flush=True)
    sys.exit(0)
print("watching", flush=True)
kq.control(None, 1, None)
print("exited", flush=True)
`;

/** `gone` resolves when the process `pid` ended, whoever its parent is. */
async function exitWatch(pid: number, label: string) {
	const watcher = Bun.spawn(["python3", "-c", EXIT_WATCH, String(pid)], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const watching = Promise.withResolvers<void>();
	const exited = waitForLine(watcher, /^exited$/m, `${label} exit`, 280_000, () => watching.resolve());
	await within(watching.promise, `${label} exit watch`, 30_000);
	return { gone: exited.ready, watcher };
}

/**
 * A detached fixture: `sh` starts it in the background and exits, so its parent becomes launchd (ppid 1). Its output goes
 * to a log file, never to a pipe of this test: on macOS Bun pipes are unix socketpairs, which rpc-host-gc.ts rightly
 * counts as a connected client.
 */
async function detached(script: string, args: readonly string[], log: string, label: string) {
	const sh = Bun.spawn(["/bin/sh", "-c", "\"$0\" \"$@\" >\"$ZGW_FIXTURE_LOG\" 2>&1 </dev/null & echo $!", process.execPath, script, ...args], {
		env: { ...process.env, ZGW_FIXTURE_LOG: log }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
	});
	const [pidText] = await within(Promise.all([new Response(sh.stdout).text(), sh.exited]), `${label} launcher`, 30_000);
	const pid = Number(pidText.trim());
	const watch = await exitWatch(pid, label);
	await fileMatch(log, /^ready \d+$/m, `${label} ready`);
	return {
		pid,
		...watch,
		line: (pattern: RegExp, what: string) => fileMatch(log, pattern, `${label} ${what}`),
	};
}

function ppidOf(pid: number): number | null {
	const out = new TextDecoder().decode(Bun.spawnSync(["ps", "-o", "ppid=", "-p", String(pid)]).stdout).trim();
	return out === "" ? null : Number(out);
}

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

const FIXTURE = `import { writeSync } from "node:fs";
process.on("SIGTERM", () => { writeSync(1, "sigterm\\n"); process.exit(0); });
writeSync(1, "ready " + process.pid + "\\n");
setInterval(() => {}, 1 << 30);
`;

test.if(process.platform === "darwin")("restart housekeeping of resources: start stops an idle old RPC daemon and an orphaned test process, a hung one is stopped later and a working one stays, an operator pick moves the old backup to the Trash (D)", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-housekeeping-")));
	const home = join(root, "gateway-home");
	const generation = join(home, "generations", "g1");
	const backups = join(home, "data", "backups");
	const tmp = join(root, "tmp");
	const auditFile = join(home, "logs", "housekeeping.jsonl");
	const port = freePort();
	const lanPort = freePort();
	const base = `http://127.0.0.1:${port}`;
	const logs: string[] = [];
	const fixtures: { pid: number; gone: Promise<void>; watcher: Subprocess }[] = [];
	const rig = new FakeRig("unused");
	let gateway: { proc: Proc; drained: Promise<void> } | null = null;
	try {
		for (const dir of [join(root, "home"), join(root, "bun"), tmp, join(home, "secrets"), join(home, "transcripts"), join(home, "media"), backups, join(root, "work"), join(root, "sessions")]) {
			mkdirSync(dir, { recursive: true });
		}
		// The npm layout: the gateway code runs from a generation snapshot, so installKind() is "npm".
		const skip = (path: string) => !/(?:^|\/)(?:node_modules|__pycache__|\.venv)(?:\/|$)/.test(path);
		for (const part of ["src", "host", "scripts", "assets"]) cpSync(join(ROOT, part), join(generation, part), { recursive: true, filter: skip });
		cpSync(join(ROOT, "package.json"), join(generation, "package.json"));
		symlinkSync(join(ROOT, "node_modules"), join(generation, "node_modules"));
		const version = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string }).version;
		writeConsent(home, newRecord(loadNotice(join(ROOT, "assets/permission-notice.json")), version, new Date()));
		writeFileSync(join(home, "secrets", "omo-ws-token"), "housekeeping-contract-token\n");
		// Eleven backups aged 40-50 days: only the oldest is outside the newest ten (db-backup, operator collector).
		const day = 24 * 60 * 60 * 1000;
		for (let i = 0; i < 11; i++) {
			const file = join(backups, `predeploy-${String(i).padStart(2, "0")}.sqlite`);
			writeFileSync(file, "fixture backup\n");
			const at = new Date(Date.now() - (40 + i) * day);
			utimesSync(file, at, at);
		}
		const oldest = join(backups, "predeploy-10.sqlite");
		// omo/current is another version than the folders of the daemons (rule of bug 62, host/omo-bridge/rpc-host-gc.ts).
		mkdirSync(join(home, "omo", "5.1.0-new"), { recursive: true });
		symlinkSync("5.1.0-new", join(home, "omo", "current"));
		const orphanScript = join(root, "fixtures", "orphan.js");
		mkdirSync(dirname(orphanScript), { recursive: true });
		writeFileSync(orphanScript, FIXTURE);
		const gonePath = join(tmp, `zgw-gone-${crypto.randomUUID()}`, "marker");

		// Three daemons of earlier engines: one is idle, the child task of one works, and one gives no answer while its engine does nothing.
		const daemon = async (version: string, work: "idle" | "turn" | "silent") => {
			const pair = await rig.startPair(join(home, "omo"), version, false, work);
			const watched = { pid: pair.host, ...await exitWatch(pair.host, `${work} daemon`) };
			fixtures.push(watched);
			return { ...pair, id: `rpc-daemon:${version}:${pair.host}`, gone: watched.gone };
		};
		const idle = await daemon("5.0.0-old", "idle"), working = await daemon("5.0.1-old", "turn"), silent = await daemon("5.0.2-old", "silent");
		const orphan = await detached(orphanScript, [gonePath], join(root, "fixtures", "orphan.log"), "orphan test process");
		fixtures.push(orphan);
		expect([idle.host, working.host, silent.host, orphan.pid].map(ppidOf)).toEqual([1, 1, 1, 1]);

		const baseEnv = inherited();
		const env = {
			...baseEnv,
			PATH: fakeDockerPath(root, baseEnv.PATH),
			HOME: join(root, "home"),
			BUN_INSTALL: join(root, "bun"),
			TMPDIR: `${tmp}/`,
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
			// No OMO in this scenario: a closed port.
			ZGW_OMO_URL: `ws://127.0.0.1:${freePort()}`,
			ZGW_OMO_TOKEN_FILE: join(home, "secrets", "omo-ws-token"),
			ZGW_OMO_CWD: join(root, "work"),
			ZGW_OMO_SESSION_DIR: join(root, "sessions"),
			ZGW_OMO_AGENT_DIR: join(root, "agent"),
			ZGW_SESSION_SWEEP_MS: "600000",
			ZGW_REMINDER_TICK_MS: "600000",
			ZGW_DAEMON_LOOK_MS: "5000",
			ZGW_TRASH_BIN: fakeTrash(root),
			ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9",
		};
		const proc = Bun.spawn(["bun", join(generation, "src", "main.ts")], { cwd: generation, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const watched = waitForLine(proc, /zigmini-gateway listening on/, "npm gateway", 120_000, (text) => logs.push(text));
		gateway = { proc, drained: watched.drained };
		await watched.ready;

		// The start scan stops both automatically (SIGTERM) and audits it (fails on base: no housekeeping).
		const startStop = (collector: string) => auditLine(auditFile, `${collector} stopped at start`,
			(row) => row.trigger === "start" && row.actor === "auto" && row.collector === collector && row.verdict === "act");
		const [daemonLine, orphanLine] = await Promise.all([startStop("rpc-daemon"), startStop("orphan-test-process")]);
		expect(daemonLine).toMatchObject({ method: "sigterm", ok: true, id: idle.id });
		expect(daemonLine.target).toContain(String(idle.child));
		expect(orphanLine).toMatchObject({ method: "sigterm", ok: true, id: `orphan-test-process:${orphan.pid}` });
		await orphan.line(/^sigterm$/m, "SIGTERM");
		await within(Promise.all([idle.gone, orphan.gone]), "fixtures exited after SIGTERM", 30_000);
		expect([idle.host, idle.child, orphan.pid].map(alive)).toEqual([false, false, false]);

		// Bugs 62 and 704: the silent daemon was kept at the start. It is stopped later, because its engine did nothing at every look since then;
		// the one that says it works stays.
		const stops = () => auditRows(auditFile).filter((row) => row.collector === "rpc-daemon" && row.verdict === "act").map(({ trigger, id }) => [trigger, id]);
		expect(await auditLine(auditFile, "silent rpc-daemon stopped", (row) => row.trigger === "daemon_look" && row.collector === "rpc-daemon")).toMatchObject({ verdict: "act", actor: "auto", method: "sigterm", ok: true });
		expect(stops()).toEqual([["start", idle.id], ["daemon_look", silent.id]]);
		await within(silent.gone, "the silent daemon exited after SIGTERM", 30_000);
		expect([silent.child, working.host, working.child].map(alive)).toEqual([false, true, true]);

		// The backup is an operator item: listed, still on disk.
		expect(existsSync(oldest)).toBe(true);
		const report = await (await fetch(`${base}/api/housekeeping`, { signal: AbortSignal.timeout(60_000) })).json() as {
			kind: string; roles: { gc: { candidates: { id: string; collector: string; target: string }[] } };
		};
		expect(report.kind).toBe("npm");
		// The fake docker answered (not the host's Docker), and an unusable docker lists no image.
		expect(readFileSync(join(root, "docker-calls.log"), "utf8")).toContain("info");
		expect(report.roles.gc.candidates.filter((c) => c.collector.startsWith("docker-"))).toEqual([]);
		const backup = report.roles.gc.candidates.find((c) => c.collector === "db-backup");
		expect(backup).toMatchObject({ id: `db-backup:${oldest}`, target: oldest });
		expect(existsSync(oldest)).toBe(true);

		const cleaned = await fetch(`${base}/api/housekeeping/clean`, {
			method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: [backup!.id] }), signal: AbortSignal.timeout(60_000),
		});
		expect(cleaned.status).toBe(200);
		expect(existsSync(oldest)).toBe(false);
		expect(readdirSync(join(root, "Trash"))).toEqual([basename(oldest)]);
		expect(readdirSync(backups)).toHaveLength(10);
		const trashLine = auditRows(auditFile).find((row) => row.actor === "operator" && row.collector === "db-backup");
		expect(trashLine).toMatchObject({ id: backup!.id, target: oldest, verdict: "act", method: "trash", ok: true });
	} catch (error) {
		throw new Error(`${error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error)}\n--- gateway ---\n${logs.join("").slice(-6000)}`);
	} finally {
		if (gateway !== null) await stopProc(gateway.proc, gateway.drained).catch(() => {});
		for (const fixture of fixtures) {
			if (alive(fixture.pid)) try { process.kill(fixture.pid, "SIGTERM"); } catch {}
			await within(fixture.gone, `fixture ${fixture.pid} exit`, 30_000).catch(() => {});
			if (fixture.watcher.exitCode === null) fixture.watcher.kill("SIGTERM");
			await within(fixture.watcher.exited, `exit watcher ${fixture.watcher.pid}`, 30_000).catch(() => {});
		}
		const left = fixtures.filter((fixture) => alive(fixture.pid)).map((fixture) => fixture.pid);
		console.log(`HOUSEKEEPING_CLEANUP ${JSON.stringify({ fixtures: fixtures.map((f) => f.pid), alive: left, watchers: fixtures.map((f) => [f.watcher.pid, f.watcher.exitCode]), gateway: gateway?.proc.pid ?? null, gatewayExit: gateway?.proc.exitCode ?? null })}`);
		rig.cleanup();
		if (left.length === 0) rmSync(root, { recursive: true, force: true });
		expect(left).toEqual([]);
	}
}, 300_000);

// G (todo 24, QA-T24-H/F/A): the real gateway (src/main.ts, no OMO) lists collaboration leftovers in its agents folder with why each
// stays, moves only the operator's selection to the product trash (.collaboration/trash, never the macOS Trash), keeps a pending
// file whose writer is alive (a separate process holds its kernel lock) and unknown leftovers, and refuses a selection whose path
// was replaced after the scan.
test("collaboration leftovers: candidates and kept items with why, only the selection moves to the product trash, a replaced path never (G)", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-collab-cleanup-")));
	const home = join(root, "gateway-home");
	const collaboration = join(home, "agents", ".collaboration");
	const port = freePort();
	const base = `http://127.0.0.1:${port}`;
	const logs: string[] = [];
	let gateway: { proc: Proc; drained: Promise<void> } | null = null;
	let writer: Subprocess<"pipe", "pipe", "inherit"> | null = null;
	try {
		for (const dir of [join(root, "home"), join(home, "secrets"), join(home, "data"), join(home, "transcripts"), join(home, "media"), join(root, "work"), join(root, "sessions"),
			join(collaboration, "artifacts"), join(collaboration, "snapshots", "k-older"), join(collaboration, "work", "agent", "1", "no-such-request")]) mkdirSync(dir, { recursive: true });
		const version = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string }).version;
		writeConsent(home, newRecord(loadNotice(join(ROOT, "assets/permission-notice.json")), version, new Date()));
		writeFileSync(join(home, "secrets", "omo-ws-token"), "housekeeping-contract-token\n");
		// A sealed file no DB row names (a result whose DB commit failed), a publish that crashed, a publish still writing (held by a
		// separate process), a receipt from an older bridge (no request ID) and the workspace of a request with no row.
		const orphan = crypto.randomUUID();
		writeFileSync(join(collaboration, "artifacts", orphan), "ORPHAN", { mode: 0o400 });
		writeFileSync(join(collaboration, "artifacts", ".pending-crashed"), "PARTIAL");
		writeFileSync(join(collaboration, "artifacts", ".pending-live"), "WRITING");
		writeFileSync(join(collaboration, "snapshots", "k-older", "claim.json"), JSON.stringify({ payload: "p" }));
		writeFileSync(join(collaboration, "work", "agent", "1", "no-such-request", "draft.txt"), "DRAFT");
		writer = Bun.spawn(["bun", join(ROOT, "test/fixtures/file-lock-holder.ts"), join(ROOT, "src/agent/file-core.ts"), join(collaboration, "artifacts", ".pending-live")],
			{ stdin: "pipe", stdout: "pipe", stderr: "inherit" });
		const locked = (async () => { for await (const chunk of writer.stdout) if (new TextDecoder().decode(chunk).includes("LOCKED")) return; throw new Error("writer_not_locked"); })();
		await within(locked, "pending writer holds its lock", 30_000);

		const env = {
			...inherited(), HOME: join(root, "home"), ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(port),
			ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(freePort()), ZGW_DATA_DIR: join(home, "data"), ZGW_TRANSCRIPT_DIR: join(home, "transcripts"),
			ZGW_MEDIA_DIR: join(home, "media"), ZGW_WEB_DIR: join(ROOT, "web"), ZGW_OMO_URL: `ws://127.0.0.1:${freePort()}`,
			ZGW_OMO_TOKEN_FILE: join(home, "secrets", "omo-ws-token"), ZGW_OMO_CWD: join(root, "work"), ZGW_OMO_SESSION_DIR: join(root, "sessions"),
			ZGW_OMO_AGENT_DIR: join(root, "agent"), ZGW_SESSION_SWEEP_MS: "600000", ZGW_REMINDER_TICK_MS: "600000", ZGW_TRASH_BIN: fakeTrash(root),
			ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9",
		};
		const proc = Bun.spawn(["bun", join(ROOT, "src", "main.ts")], { cwd: ROOT, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const watched = waitForLine(proc, /zigmini-gateway listening on/, "gateway", 120_000, (text) => logs.push(text));
		gateway = { proc, drained: watched.drained };
		await watched.ready;

		type Report = { roles: { gc: { candidates: { id: string; collector: string; target: string }[]; kept: { id: string; collector: string; target: string; why: string }[] } } };
		const scan = async () => (await (await fetch(`${base}/api/housekeeping`, { signal: AbortSignal.timeout(60_000) })).json() as Report).roles.gc;
		const clean = async (ids: string[]) => (await fetch(`${base}/api/housekeeping/clean`, { method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ ids }), signal: AbortSignal.timeout(60_000) })).json() as Promise<{ cleaned: { id: string }[]; failed: { id: string; error: string }[]; kept: { id: string; why: string }[]; missing: string[] }>;
		const gc = await scan();
		const ours = (list: readonly { collector: string; target: string }[]) => list.filter((c) => c.collector === "agent-collaboration").map((c) => c.target.slice(collaboration.length + 1)).sort();
		// The scan lists every leftover, the deletable ones as candidates and the rest as kept with why, and moves nothing.
		expect(ours(gc.candidates)).toEqual(["artifacts/.pending-crashed", `artifacts/${orphan}`]);
		expect(gc.kept.filter((c) => c.collector === "agent-collaboration").map((c) => [c.target.slice(collaboration.length + 1), c.why]).sort())
			.toEqual([["artifacts/.pending-live", "publish_active"], ["snapshots/k-older", "receipt_unknown"], ["work/agent/1/no-such-request", "request_unknown"]]);
		const id = (target: string) => [...gc.candidates, ...gc.kept].find((c) => c.target === join(collaboration, target))!.id;
		// The operator selects the sealed file and the kept items: only the sealed file moves, into the product trash.
		const picked = await clean([id(`artifacts/${orphan}`), id("artifacts/.pending-live"), id("snapshots/k-older")]);
		expect(picked.cleaned.map((c) => c.id)).toEqual([id(`artifacts/${orphan}`)]);
		expect(picked.kept.map((k) => k.why).sort()).toEqual(["publish_active", "receipt_unknown"]);
		expect(readFileSync(join(collaboration, "trash", orphan), "utf8")).toBe("ORPHAN");
		expect(existsSync(join(collaboration, "artifacts", orphan))).toBe(false);
		for (const kept of ["artifacts/.pending-live", "artifacts/.pending-crashed", "snapshots/k-older/claim.json", "work/agent/1/no-such-request/draft.txt"]) expect(existsSync(join(collaboration, kept))).toBe(true);
		expect(existsSync(join(root, "Trash"))).toBe(false);
		// A crashed publish's file replaced after the scan: the selection names the scanned file, so nothing moves.
		const crashed = id("artifacts/.pending-crashed");
		writeFileSync(join(root, "replacement"), "REPLACEMENT");
		renameSync(join(root, "replacement"), join(collaboration, "artifacts", ".pending-crashed"));
		const replaced = await clean([crashed]);
		expect(replaced).toMatchObject({ cleaned: [], missing: [crashed] });
		expect(readFileSync(join(collaboration, "artifacts", ".pending-crashed"), "utf8")).toBe("REPLACEMENT");
		// When the writer ends (its process exits), its pending file becomes a deletable candidate.
		writer.stdin.end();
		await within(writer.exited, "pending writer exit", 30_000);
		expect(ours((await scan()).candidates)).toContain("artifacts/.pending-live");
		const audit = auditRows(join(home, "logs", "housekeeping.jsonl")).filter((row) => row.collector === "agent-collaboration" && row.verdict === "act");
		expect(audit.map((row) => [row.id, row.method, row.ok])).toEqual([[id(`artifacts/${orphan}`), "trash", true]]);
	} catch (error) {
		throw new Error(`${error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error)}\n--- gateway ---\n${logs.join("").slice(-6000)}`);
	} finally {
		if (writer !== null && writer.exitCode === null) { writer.kill("SIGKILL"); await within(writer.exited, "pending writer exit", 30_000).catch(() => {}); }
		if (gateway !== null) await stopProc(gateway.proc, gateway.drained).catch(() => {});
		console.log(`COLLAB_CLEANUP ${JSON.stringify({ gateway: gateway?.proc.pid ?? null, gatewayExit: gateway?.proc.exitCode ?? null, writer: writer?.pid ?? null, writerExit: writer?.exitCode ?? null })}`);
		removeOwnedTemp(root);
	}
}, 300_000);

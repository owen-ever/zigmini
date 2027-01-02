import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { basename, dirname, join } from "node:path";
import type { ServerWebSocket, Subprocess } from "bun";
import type { Socket } from "node:net";
import { bounded, maintenanceAuth, MaintenanceError } from "../../src/maintenance.ts";
import { runtimePaths } from "../../src/runtime/paths.ts";
import { installKind } from "../../src/runtime/install-kind.ts";
import { loadNotice, startRefusal } from "../../src/consent/consent.ts";
import { engine, engineExecutable, engineSearchPath } from "../../src/engine/index.ts";
import { DRAIN_REQUEST_VARIABLE, drainRequestFile, requestDrain } from "../../src/engine/drain-request.ts";
import { dropLeftParks } from "../../src/engine/left-parks.ts";
import { EngineProcess } from "../../src/engine/engine-process.ts";
import { connectEngine, connectEngineSocket } from "../../src/engine/rpc-socket.ts";
import { askEngine, bridgeAgentDir, engineCwd, engineProbe, waitForEngine } from "../../src/engine/ready.ts";
import { gitBashEnv } from "../../src/engine/git-bash.ts";
import { useOwnGit } from "../../src/engine/own-git.ts";
import { clearDrainFolders, createDrainFolder, type DrainFolder, removeDrainFolder, WindowsEngineStop } from "../../src/engine/windows-stop.ts";
import { isWindows } from "../../src/runtime/platform.ts";
import { addNewFolders } from "../../src/runtime/search-path.ts";
import { shutdownAnswer } from "../../src/runtime/shutdown-request.ts";
import { processReader } from "../../src/runtime/tree-use.ts";
import { childEnv, endTree } from "../../src/runtime/windows-process.ts";
import { bunInstallDir, guardMode, guardStart } from "../../src/engine/schema-guard.ts";
import { bridgeMayRun, readRegistry } from "../../src/runtime/slots.ts";
import { BridgeMaintenance } from "./maintenance.ts";
import { asciiJson } from "./ascii-json.ts";
import { THINKING_SCOPE_ENV } from "../../src/thinking-scope.ts";
import { COMPILE_CACHE_PRUNE_EVERY_MS, compileCacheDir, pruneCompileCache } from "../../src/runtime/compile-cache.ts";
import { engineMemoryRoot, guardDirs, guardEnv, writeGuardHooks } from "../../src/security/git-guard.ts";
import { keeperDir } from "../../src/keeper/protocol.ts";
import { heavySlotsDir } from "../../src/heavy-slots.ts";

const paths = runtimePaths();
const home = paths.home;
// Before any folder, pid file or socket: exit 0 so launchd (KeepAlive SuccessfulExit=false) does not restart it.
const consentRefusal = startRefusal(home, installKind(), () => loadNotice());
if (consentRefusal !== null) {
	console.error(`${new Date().toISOString()} ${consentRefusal}`);
	process.exit(0);
}
// Improvement 77: a slot bridge (ZGW_RUNTIME_SLOT set by the update handoff) runs only while run/runtime-slots.json lists
// its slot as starting or active, and pins its engine folder at start so an omo/current switch never reaches it.
const slotMode = (process.env.ZGW_RUNTIME_SLOT ?? "") !== "";
let engineRoot: string | undefined;
/** An update is starting this slot's generation: no session is on it yet. */
let starting = false;
if (slotMode) {
	let allowed = false;
	try {
		const registry = readRegistry(paths.slotsFile);
		allowed = bridgeMayRun(registry, paths.slot);
		starting = registry?.slots.some((record) => record.slot === paths.slot && record.state === "starting") === true;
	} catch (error) {
		console.error(`${new Date().toISOString()} omo bridge slot ${paths.slot}: ${String(error)}`);
	}
	if (!allowed) {
		console.error(`${new Date().toISOString()} omo bridge slot ${paths.slot} is not starting or active in ${paths.slotsFile}; not starting`);
		process.exit(0);
	}
	if (!process.env.ZGW_OMO_BIN) engineRoot = join(paths.omo, process.env.ZGW_RUNTIME_ENGINE || basename(realpathSync(paths.omoCurrent)));
}
const agentDir = bridgeAgentDir(process.env);
// Bug 73: a shared store newer than the pinned engine keeps the bridge down (exit 0: launchd does not restart it). Bug 724: so
// does a pinned engine whose support cannot be read; with ZGW_OMO_BIN the pin is not the engine that runs, so that is only logged.
const schemaGuard = guardStart({ agentDir, run: paths.run, mode: guardMode(process.env),
	origin: { slot: slotMode ? paths.slot : null, engine: engineRoot ? basename(engineRoot) : null },
	supported: () => engine.supportedThreadSchema(home, engineRoot), override: Boolean(process.env.ZGW_OMO_BIN), bunInstall: bunInstallDir(process.env), now: () => new Date() });
if (schemaGuard.log !== null) console.error(`${new Date().toISOString()} ${schemaGuard.log}`);
if (schemaGuard.refuse) process.exit(0);
const sessionDir = paths.sessions;
const socketPath = paths.bridgeSocket;
const drainRequest = drainRequestFile(socketPath);
const tokenFile = paths.omoTokenFile;
const port = paths.ports.bridge;
// stop.sh / doctor.sh 가 이 파일의 PID만 골라 끕니다 (이름 매칭 pkill 은 bridge.ts 를 연 편집기까지 죽임).
const pidFile = paths.bridgePidFile;

for (const dir of [sessionDir, dirname(socketPath), dirname(tokenFile), dirname(pidFile)]) {
	mkdirSync(dir, { recursive: true, mode: 0o700 });
}
writeFileSync(pidFile, `${process.pid}\n`);
if (starting) {
	const dropped = dropLeftParks(agentDir, socketPath);
	if (dropped > 0) console.log(`omo bridge: dropped ${dropped} parks an earlier generation of slot ${paths.slot} left`);
}
// Work 4e1eada5: every git the engine runs goes through the git security guard hooks (src/security/git-guard.ts).
const gitGuard = guardDirs(home);
writeGuardHooks(gitGuard.hooks, process.execPath, join(import.meta.dir, "..", "git-guard", "hook.ts"));
mkdirSync(gitGuard.state, { recursive: true, mode: 0o700 });
if (!existsSync(tokenFile)) writeFileSync(tokenFile, randomBytes(32).toString("hex"), { mode: 0o600 });
const token = readFileSync(tokenFile, "utf8").trim();
// Bug 451: the engine and everything it starts write Bun's compile cache here (src/runtime/compile-cache.ts).
const compileCache = compileCacheDir(home);
useOwnGit(home);
await addNewFolders();
// Improvement 700: on Windows the engine gets the Git Bash this bridge found (src/engine/git-bash.ts); a Mac gets nothing here.
const gitBash = gitBashEnv(process.env, existsSync, logBridgeError);

// The gateway runs its own pinned omo (installed by ./check-omo.sh --accept into <home>/omo/<version>, with
// <home>/omo/current pointing at the verified one), so a global `omo update` cannot change it underneath.
// ZGW_OMO_BIN overrides (contract tests point it at a candidate). With no pin the bridge stops instead of running
// an omo from PATH, so a personal omo install never becomes the gateway's OMO.
let shuttingDown = false;
let restartDelayMs = 1000;
let nativeGeneration = randomUUID();
let nativeBinary = "";
let omoStartedAt = 0;
let engineProcess: EngineProcess;
let maintenance: BridgeMaintenance | undefined;
// Set by /internal/generation drain or terminate: the OMO child is not restarted after it exits.
let draining = false;
// Improvement 700: drains and ends the running engine on Windows; a Mac signals it (src/engine/ready.ts askEngine).
let windowsStop: WindowsEngineStop | null = null;

function logBridgeError(message: string): void {
	console.error(`${new Date().toISOString()} ${message}`);
}

/**
 * The engine's environment. The guard entries carry the memory root this engine computes from this same environment
 * (improvement 398: the engine's memory store is not checked) and this gateway's web port (bug 499: a scan from a task
 * host, which gets the guard entries but not ZGW_PORT, asks this gateway for the baseline revision).
 */
function engineEnv(omoPath: string | undefined, drainEnv: Readonly<Record<string, string>>): Record<string, string | undefined> {
	// childEnv: on Windows the inherited Path must not reach the engine beside this PATH. `gitBash` is empty on a Mac; `drainEnv` tells
	// this one engine where its drain request will be.
	const env = childEnv(process.env, { PATH: omoPath, NODE_COMPILE_CACHE: compileCache, ZGW_KEEPER_DIR: keeperDir(paths.run),
		// The engine's reminder about slow commands names `zigmini heavy` while the slots are on.
		ZGW_HEAVY_SLOTS_DIR: heavySlotsDir(process.env), ...gitBash, ...drainEnv, ...engine.env(agentDir), ...THINKING_SCOPE_ENV,
		// The engine gives up an extension's tool_result handler after two minutes (omo#14354), also one that waits for a person: the
		// answer to the card of a refused commit (git-guard.ts) came to nothing after that. 0 waits as before; a Stop ends the wait.
		SENPI_TOOL_RESULT_HANDLER_TIMEOUT_MS: "0" });
	return childEnv(env, guardEnv(env, gitGuard.hooks, gitGuard.state, join(import.meta.dir, "..", ".."), engineMemoryRoot(env), paths.ports.web));
}

function spawnOmo(): Subprocess {
	const omoBin = engineRoot ? engineExecutable(engineRoot) : engine.binPath(home);
	const omoPath = engineSearchPath(omoBin, process.env.PATH, join(import.meta.dir, "..", "..", "bin"));
	nativeGeneration = randomUUID();
	nativeBinary = omoBin === "omo" ? omoBin : realpathSync(omoBin);
	console.log(`omo bridge: using ${omoBin}`);
	if (existsSync(socketPath)) rmSync(socketPath);
	rmSync(drainRequest, { force: true });
	const drainFolder = isWindows() ? createDrainFolder(paths.run, paths.slot, nativeGeneration) : null;
	const child = Bun.spawn(engine.launchCommand({
		home, socket: socketPath, sessionDir,
		// Improvement 474: the agent authority guard comes first, so a call it refuses reaches no other extension's tool_call hook.
		extensions: [join(import.meta.dir, "agent-authority-guard.ts"), join(import.meta.dir, "model-control.ts"), join(import.meta.dir, "task-control.ts"),
			join(import.meta.dir, "agent-control.ts"), join(import.meta.dir, "git-guard.ts"), join(import.meta.dir, "turn-stats.ts"),
			join(import.meta.dir, "provider-retry.ts"), join(import.meta.dir, "command-keeper-client.ts")],
		...(engineRoot ? { engineRoot } : {}),
	}), {
		cwd: engineCwd(process.env, home),
		env: engineEnv(omoPath, drainFolder?.env ?? { [DRAIN_REQUEST_VARIABLE]: drainRequest }),
		stdout: "inherit",
		stderr: "inherit",
		windowsHide: true,
	});
	const binary = nativeBinary;
	windowsStop = drainFolder === null ? null : new WindowsEngineStop(child, {
		connect: () => connectEngineSocket({ socketPath, binary, agentDir }),
		request: async () => requestDrain(drainFolder.request),
		endTree, sleep: Bun.sleep, log: logBridgeError,
	});
	omoStartedAt = Date.now();
	engineProcess = new EngineProcess(agentDir, processReader, logBridgeError);
	void child.exited.then(async (code) => {
		if (drainFolder !== null) removeDrainFolder(drainFolder.dir, logBridgeError);
		if (draining) logBridgeError(`omo rpc host exited with ${code} after a generation drain; not restarting`);
		if (shuttingDown || maintenance?.held || draining) return;
		if (Date.now() - omoStartedAt > 60_000) restartDelayMs = 1000;
		logBridgeError(`omo rpc host exited with ${code}; restarting in ${restartDelayMs}ms`);
		await Bun.sleep(restartDelayMs);
		restartDelayMs = Math.min(restartDelayMs * 2, 60_000);
		if (!shuttingDown && !maintenance?.held) omo = spawnOmo();
	});
	return child;
}

// A Mac waits for the socket file; Windows has none and waits for a connection that succeeds (src/engine/ready.ts).
const socketProbe = engineProbe(socketPath, () => connectEngineSocket({ socketPath, binary: nativeBinary, agentDir }));

async function waitForSocket(child: Subprocess): Promise<void> {
	await waitForEngine(child, socketProbe);
}

async function pruneCompileCacheLogged(): Promise<void> {
	try {
		const result = await pruneCompileCache(compileCache, Date.now());
		if (result.removed > 0) console.log(`omo bridge: compile cache pruned removed=${result.removed} removedBytes=${result.removedBytes} entries=${result.entries} bytes=${result.bytes}`);
	} catch (error) {
		logBridgeError(`omo bridge: compile cache prune failed: ${String(error)}`);
	}
}

let omo = spawnOmo();
await waitForSocket(omo);
if (isWindows()) clearDrainFolders(paths.run, paths.slot, nativeGeneration, logBridgeError);
void pruneCompileCacheLogged();
setInterval(() => void pruneCompileCacheLogged(), COMPILE_CACHE_PRUNE_EVERY_MS).unref();

type UiFrame = { readonly frame: Record<string, unknown>; readonly line: string; readonly deadline: number | null };
type FrontendFrame = { readonly line: string; readonly bytes: number };
type Link = {
	readonly nativeGeneration: string;
	readonly pending: Map<string, number>;
	readonly pendingUiWrites: Map<string, UiFrame | undefined>;
	/** Bug 453: session state reads in flight on this link: request id to the session handle (null: open_session names it). */
	readonly stateReads: Map<string, string | null>;
	/** Bug 453: the session handles the gateway opened on this link; the dialog feed reaches the gateway only for these. */
	readonly sessions: Set<string>;
	untrackedWrite: boolean;
	readonly identity: string | null;
	readonly epoch: string;
	readonly previousFailure: string | null;
	upstream: Socket | null;
	upstreamBlocked: boolean;
	frontend: ServerWebSocket<Link> | null;
	connecting: boolean;
	ready: boolean;
	failure: string | null;
	activeOut: Uint8Array | null;
	out: Uint8Array[];
	outBytes: number;
	frontendPending: FrontendFrame | null;
	frontendOut: FrontendFrame[];
	frontendOutBytes: number;
	frontendBlocked: boolean;
	buffer: string[];
	readonly decoder: TextDecoder;
	readonly ui: Map<string, UiFrame>;
	uiBytes: number;
};

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_UI = 1024;
const MAX_TRANSPORTS = 32;
const retained = new Map<string, Link>();
const links = new Set<Link>();
maintenance = new BridgeMaintenance(paths.maintenanceFile,
	() => ({ generation: nativeGeneration, binary: nativeBinary }),
	() => omo.exitCode === null && [...links].filter((link) => link.nativeGeneration === nativeGeneration).every((link) =>
		!link.connecting && !link.upstreamBlocked && !link.activeOut && link.out.length === 0 && link.pending.size === 0 &&
		!link.frontendBlocked && !link.frontendPending && link.frontendOut.length === 0 &&
		link.pendingUiWrites.size === 0 && !link.untrackedWrite && link.ui.size === 0),
	async () => {
		const old = omo;
		if (old.exitCode === null) old.kill();
		await bounded(old.exited, AbortSignal.timeout(15_000));
		if (shuttingDown) throw new MaintenanceError("maintenance_bridge_stopping");
		omo = spawnOmo();
		await waitForSocket(omo);
	});
const dialogMethods = new Set(["select", "confirm", "input", "editor", "question"]);
/** Bug 453: the dialogs the engine sends only to the connection whose command raised them (docs/rpc.md: requester-only). */
const targetedDialogMethods = new Set(["select", "confirm", "input", "editor"]);
/**
 * Bug 453: the bridge's own subscription on each identified link's engine connection. With `dialogs` (capability
 * `dialog_observer`) it gets `ui_request_pending` and `ui_request_settled` for every dialog of a loaded session, also
 * after the connection that raised it is gone. Its records and reply are the bridge's own and never reach the gateway.
 */
const DIALOG_FEED_ID = "zgw-bridge-dialog-feed";
const DIALOG_FEED = JSON.stringify({ id: DIALOG_FEED_ID, type: "subscribe_sessions", sessions: "all", include_workers: true,
	mirror: ["ui_request_pending"], dialogs: true });
const DIALOG_FEED_RECORDS = new Set(["session_status", "ui_request_pending", "ui_request_settled"]);

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function uiKey(frame: Record<string, unknown>): string {
	return JSON.stringify([frame.sessionId, frame.id]);
}

/**
 * Bug 426: an answer in the long form names the request it answers in `uiRequestId` and carries its own command `id`, so
 * the engine's reply (the dialog's receipt) comes back to that command. The short form's `id` names both.
 */
function answeredUiKey(request: Record<string, unknown>): string {
	return uiKey({ sessionId: request.sessionId, id: typeof request.uiRequestId === "string" ? request.uiRequestId : request.id });
}

function forget(link: Link, key: string): void {
	const prior = link.ui.get(key);
	if (prior) link.uiBytes -= Buffer.byteLength(prior.line);
	link.ui.delete(key);
}

function expire(link: Link): void {
	for (const [key, ui] of link.ui) if (ui.deadline !== null && ui.deadline <= Date.now()) forget(link, key);
}

function markFrontendBlocked(link: Link, ws: ServerWebSocket<Link>): void {
	link.frontendBlocked = true;
	logBridgeError(`omo bridge: requester ${link.epoch} frontend backpressure applied: buffered=${ws.getBufferedAmount()}`);
}

function fail(link: Link, reason: string): void {
	if (link.failure) return;
	link.failure = reason;
	logBridgeError(`omo bridge: requester ${link.epoch} lost: ${reason}`);
	link.frontend?.close(1011, reason);
	link.upstream?.destroy();
	link.upstream = null;
	link.upstreamBlocked = false;
	link.activeOut = null;
	link.out = [];
	link.outBytes = 0;
	link.frontendPending = null;
	link.frontendOut = [];
	link.frontendOutBytes = 0;
	link.frontendBlocked = false;
	link.ui.clear();
	link.uiBytes = 0;
	link.stateReads.clear();
	link.sessions.clear();
	link.buffer = [];
	if (!link.identity) links.delete(link);
}

function retain(link: Link, frame: Record<string, unknown>, line: string): boolean {
	if (link.ui.size >= MAX_UI || link.uiBytes + Buffer.byteLength(line) > MAX_BYTES) {
		fail(link, "gateway_pending_ui_overflow");
		return false;
	}
	const deadline = typeof frame.deadlineAtMs === "number" ? frame.deadlineAtMs
		: typeof frame.timeout === "number" && frame.timeout > 0 ? Date.now() + frame.timeout : null;
	link.ui.set(uiKey(frame), { frame, line, deadline });
	link.uiBytes += Buffer.byteLength(line);
	return true;
}

/**
 * Bug 453: a session state read (`open_session`, `get_state`) lists the session's open dialogs (`pendingDialogs`). A dialog
 * raised while no link was attached to the session (the engine replays no frame) reaches this link only there. The link
 * keeps it like a frame it forwarded: the gateway gets it as that frame (at resume, or now on a resumed link), and its
 * answer is accepted. A dialog whose answer this link already wrote is not learned again from a read the engine answered
 * before it took that answer. Returns the lines of the dialogs it learned.
 */
function learnDialogs(link: Link, sessionId: unknown, dialogs: unknown): string[] {
	if (typeof sessionId !== "string" || !Array.isArray(dialogs)) return [];
	const learned: string[] = [];
	for (const dialog of dialogs) {
		if (!record(dialog) || typeof dialog.id !== "string" || !targetedDialogMethods.has(String(dialog.method))) continue;
		const frame = { ...dialog, type: "extension_ui_request", sessionId };
		if (link.ui.has(uiKey(frame)) || link.pendingUiWrites.has(uiKey(frame))) continue;
		const line = JSON.stringify(frame);
		if (!retain(link, frame, line)) return [];
		learned.push(line);
	}
	return learned;
}

function flushFrontend(link: Link): void {
	const ws = link.frontend;
	if (!ws || ws.readyState !== WebSocket.OPEN) return;
	if (ws.getBufferedAmount() >= MAX_BYTES) {
		link.frontendBlocked = true;
		return;
	}
	link.frontendBlocked = false;
	while (link.frontendPending || link.frontendOut.length > 0) {
		const wasPending = link.frontendPending !== null;
		const pending = link.frontendPending ?? link.frontendOut.shift();
		if (!pending) return;
		if (wasPending) link.frontendPending = null;
		else link.frontendOutBytes -= pending.bytes;
		const status = ws.send(pending.line);
		if (status === 0) {
			logBridgeError(`omo bridge: requester ${link.epoch} frontend send dropped: buffered=${ws.getBufferedAmount()}`);
			fail(link, "gateway_frontend_backpressure");
			return;
		}
		if (status < 0) {
			markFrontendBlocked(link, ws);
			return;
		}
	}
}

function deliver(link: Link, line: string): void {
	line = asciiJson(line);
	const ws = link.frontend;
	if (!ws || ws.readyState !== WebSocket.OPEN) return;
	if (link.frontendBlocked || link.frontendPending || link.frontendOut.length > 0) {
		const bytes = Buffer.byteLength(line);
		if (!link.frontendPending) {
			link.frontendPending = { line, bytes };
			return;
		}
		if (link.frontendOutBytes + bytes > MAX_BYTES) {
			fail(link, "gateway_frontend_backpressure");
			return;
		}
		link.frontendOut.push({ line, bytes });
		link.frontendOutBytes += bytes;
		return;
	}
	const status = ws.send(line);
	if (status === 0) {
		logBridgeError(`omo bridge: requester ${link.epoch} frontend send dropped: buffered=${ws.getBufferedAmount()}`);
		fail(link, "gateway_frontend_backpressure");
	}
	else if (status < 0) markFrontendBlocked(link, ws);
}

function receive(link: Link, line: string): void {
	const frame: unknown = JSON.parse(line);
	if (!record(frame)) return;
	if (frame.type === "response" && typeof frame.id === "string") {
		const count = link.pending.get(frame.id) ?? 0;
		if (count > 1) link.pending.set(frame.id, count - 1);
		else link.pending.delete(frame.id);
	}
	if (frame.type === "question_resolved") link.pendingUiWrites.delete(uiKey(frame));
	if (frame.type === "session_closed") {
		for (const key of link.pendingUiWrites.keys()) if (JSON.parse(key)[0] === frame.sessionId) link.pendingUiWrites.delete(key);
	}
	if (frame.type === "extension_event" && frame.name === "zgw.native_permission_replied" && record(frame.data)) {
		for (const [key, ui] of link.pendingUiWrites) {
			const native = ui?.frame.nativePermission;
			if (record(native) && ui?.frame.sessionId === frame.sessionId && native.requestID === frame.data.requestID &&
				native.sessionID === frame.data.sessionID && native.correlationId === frame.data.correlationId) link.pendingUiWrites.delete(key);
		}
	}
	if (!link.identity) {
		deliver(link, line);
		return;
	}
	expire(link);
	if (frame.type === "response" && frame.id === DIALOG_FEED_ID) {
		if (frame.success !== true) logBridgeError(`omo bridge: requester ${link.epoch} dialog feed refused: ${String(frame.error ?? "unknown")}`);
		return;
	}
	if (DIALOG_FEED_RECORDS.has(String(frame.type))) {
		if (typeof frame.sessionId !== "string" || !link.sessions.has(frame.sessionId) || typeof frame.uiRequestId !== "string") return;
		if (frame.type === "ui_request_settled") forget(link, uiKey({ sessionId: frame.sessionId, id: frame.uiRequestId }));
		else if (frame.type === "ui_request_pending") {
			const learned = learnDialogs(link, frame.sessionId, [frame.request]);
			if (link.ready) for (const dialog of learned) deliver(link, dialog);
		}
		return;
	}
	if (frame.type === "response" && frame.command === "open_session" && frame.success === true && record(frame.data) &&
		typeof frame.data.sessionId === "string") link.sessions.add(frame.data.sessionId);
	let learned: string[] = [];
	if (frame.type === "response" && typeof frame.id === "string" && link.stateReads.has(frame.id)) {
		const handle = link.stateReads.get(frame.id);
		link.stateReads.delete(frame.id);
		if (frame.success === true && record(frame.data)) {
			learned = frame.command === "open_session"
				? learnDialogs(link, frame.data.sessionId, record(frame.data.state) ? frame.data.state.pendingDialogs : undefined)
				: learnDialogs(link, handle, frame.data.pendingDialogs);
			if (link.failure) return;
		}
	}
	if (frame.type === "question_resolved") forget(link, uiKey(frame));
	if (frame.type === "session_closed" || frame.type === "session_parked") {
		for (const [key, ui] of link.ui) if (ui.frame.sessionId === frame.sessionId) forget(link, key);
		if (typeof frame.sessionId === "string") link.sessions.delete(frame.sessionId);
	}
	if (frame.type === "extension_event" && frame.name === "zgw.native_permission_replied" && record(frame.data)) {
		for (const [key, ui] of link.ui) {
			const native = ui.frame.nativePermission;
			if (ui.frame.sessionId === frame.sessionId && record(native) &&
				native.requestID === frame.data.requestID && native.sessionID === frame.data.sessionID &&
				native.correlationId === frame.data.correlationId) forget(link, key);
		}
	}
	if (frame.type === "extension_ui_request") {
		if (typeof frame.id === "string" && typeof frame.sessionId === "string" && dialogMethods.has(String(frame.method))) {
			if (link.ui.has(uiKey(frame))) return;
			if (!retain(link, frame, line)) return;
		}
		if (!link.ready) return;
	}
	deliver(link, line);
	// After the reply that listed them, so the gateway knows the session before the dialog arrives.
	if (link.ready) for (const dialog of learned) deliver(link, dialog);
}

const encoder = new TextEncoder();

// net.Socket accepts the complete chunk; false means wait for drain before writing the next one.
// Keep later commands in the bounded bridge queue instead of the socket's unbounded writable queue.
function flush(link: Link): void {
	const upstream = link.upstream;
	if (!upstream || link.upstreamBlocked) return;
	if (!link.activeOut) {
		link.activeOut = link.out.shift() ?? null;
		if (link.activeOut) link.outBytes -= link.activeOut.length;
	}
	while (link.activeOut) {
		const writable = upstream.write(link.activeOut);
		link.activeOut = null;
		if (!writable) {
			link.upstreamBlocked = true;
			return;
		}
		link.activeOut = link.out.shift() ?? null;
		if (link.activeOut) link.outBytes -= link.activeOut.length;
	}
}

function forward(link: Link, line: string): void {
	const chunk = encoder.encode(`${line}\n`);
	if (!link.activeOut && !link.upstreamBlocked) {
		link.activeOut = chunk;
		flush(link);
		return;
	}
	if (link.outBytes + chunk.length > MAX_BYTES) {
		fail(link, "gateway_upstream_backpressure");
		return;
	}
	link.out.push(chunk);
	link.outBytes += chunk.length;
}

const server = Bun.serve<Link>({
	port,
	hostname: "127.0.0.1",
	async fetch(req, srv) {
		if (new URL(req.url).pathname === "/internal/generation") {
			const denied = maintenanceAuth(req, true, token);
			if (denied) return denied;
			if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
			const body: unknown = await req.json().catch(() => null);
			const ending = shutdownAnswer(body, () => shutdown(0));
			if (ending !== null) return ending;
			const action = record(body) ? body.action : undefined;
			if (action === "drain" || action === "terminate") {
				// A Mac engine drains on the signal only when this request backs it.
				if (action === "drain" && !isWindows()) requestDrain(drainRequest);
				// src/engine/ready.ts askEngine: the signal (Mac) or the engine's drain request (Windows); a failed Windows drain leaves the bridge as it was.
				// Marked before the engine is asked, so its exit never looks like a crash, not even when the signal finds it gone.
				const marked = draining;
				draining = true;
				const refusal = await askEngine(action, omo, windowsStop);
				if (refusal !== null) {
					draining = marked;
					return Response.json({ error: "generation_drain_failed", message: refusal }, { status: 500 });
				}
			} else if (action !== "status") return Response.json({ error: "unknown_action" }, { status: 400 });
			return Response.json(generationStatus());
		}
		if (new URL(req.url).pathname === "/internal/maintenance") {
			const denied = maintenanceAuth(req, true, token);
			if (denied) return denied;
			if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
			try {
				if (!maintenance) throw new MaintenanceError("maintenance_unavailable", 503);
				return Response.json(await maintenance.handle(await req.json()));
			} catch (error) {
				return Response.json(
					{ error: error instanceof MaintenanceError ? error.code : "maintenance_unavailable" },
					{ status: error instanceof MaintenanceError ? error.status : 503 },
				);
			}
		}
		if (req.headers.get("authorization") !== `Bearer ${token}`) return new Response("unauthorized", { status: 401 });
		if (req.headers.get("origin")) return new Response("forbidden", { status: 403 });
		const identity = req.headers.get("x-zgw-connection-id");
		if (identity !== null && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(identity)) {
			return new Response("invalid connection identity", { status: 400 });
		}
		const existing = identity === null ? undefined : retained.get(identity);
		if (existing?.frontend && existing.frontend.readyState !== WebSocket.CLOSED) {
			return new Response("requester already connected", { status: 409 });
		}
		if (identity !== null && !existing && retained.size >= MAX_TRANSPORTS) {
			return new Response("requester capacity exceeded", { status: 503 });
		}
		const link: Link = existing && !existing.failure ? existing : {
			nativeGeneration,
			pending: new Map(),
			pendingUiWrites: new Map(),
			stateReads: new Map(),
			sessions: new Set(),
			untrackedWrite: false,
			identity,
			epoch: randomUUID(),
			previousFailure: existing?.failure ?? null,
			upstream: null,
			upstreamBlocked: false,
			frontend: null,
			connecting: false,
			ready: false,
			failure: null,
			activeOut: null,
			out: [],
			outBytes: 0,
			frontendPending: null,
			frontendOut: [],
			frontendOutBytes: 0,
			frontendBlocked: false,
			buffer: [],
			decoder: new TextDecoder(),
			ui: new Map(),
			uiBytes: 0,
		};
		if (!srv.upgrade(req, { data: link })) return new Response("upgrade required", { status: 426 });
		if (existing && existing !== link) links.delete(existing);
		links.add(link);
		if (identity !== null) retained.set(identity, link);
	},
	websocket: {
		backpressureLimit: MAX_BYTES,
		closeOnBackpressureLimit: false,
		async open(ws: ServerWebSocket<Link>) {
			const link = ws.data;
			if (link.frontend && link.frontend !== ws) {
				ws.close(1008, "requester already connected");
				return;
			}
			link.frontend = ws;
			link.ready = link.identity === null;
			if (link.failure) {
				ws.close(1011, link.failure);
				return;
			}
			if (link.upstream || link.connecting) return;
			link.connecting = true;
			try {
				const asked = engineProcess;
				const { socket: upstream, launchId } = await connectEngine({ socketPath, binary: nativeBinary, agentDir });
				if (link.failure || shuttingDown) {
					upstream.destroy();
					return;
				}
				asked.answered(launchId);
				upstream.on("data", (chunk: Buffer) => {
					if (link.failure) return;
					const text = link.decoder.decode(chunk, { stream: true });
					let start = 0;
					let at = text.indexOf("\n");
					while (at >= 0) {
						const line = `${link.buffer.join("")}${text.slice(start, at)}`.replace(/\r$/, "");
						link.buffer = [];
						if (line) receive(link, line);
						start = at + 1;
						at = text.indexOf("\n", start);
					}
					if (start < text.length) link.buffer.push(text.slice(start));
				});
				upstream.on("drain", () => {
					link.upstreamBlocked = false;
					flush(link);
				});
				upstream.on("close", () => fail(link, "omo_requester_disconnected"));
				upstream.on("error", () => fail(link, "omo_requester_error"));
				link.upstream = upstream;
				if (link.identity) forward(link, DIALOG_FEED);
				flush(link);
			} catch (error) {
				const code = error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : null;
				fail(link, code === "auth_failed" || code === "auth_required" || code === "unsafe_key_record" ||
					code === "host_identity_unproven" ? code : "omo_requester_unavailable");
			} finally {
				link.connecting = false;
			}
		},
		drain(ws: ServerWebSocket<Link>) {
			const link = ws.data;
			if (link.frontend === ws && !link.failure) flushFrontend(link);
		},
		message(ws: ServerWebSocket<Link>, message) {
			const link = ws.data;
			if (link.frontend !== ws || link.failure) return;
			let line = String(message).replace(/\n/g, "");
			try {
				const request: unknown = JSON.parse(line);
				if (maintenance && !maintenance.allows(request)) {
					deliver(link, JSON.stringify({
						type: "response",
						id: record(request) ? request.id : undefined,
						command: record(request) ? request.type : undefined,
						success: false,
						error: "maintenance_held",
					}));
					return;
				}
				if (record(request) && link.identity) {
					if (request.type === "zgw_transport_info" || request.type === "zgw_transport_resume") {
						if (request.type === "zgw_transport_resume" && !link.ready) {
							link.ready = true;
							expire(link);
							for (const ui of link.ui.values()) {
								deliver(link, typeof ui.frame.timeout === "number" && ui.deadline !== null
									? JSON.stringify({ ...ui.frame, timeout: Math.max(1, ui.deadline - Date.now()) })
									: ui.line);
							}
						}
						deliver(link, JSON.stringify({
							type: "response",
							id: request.id,
							command: request.type,
							success: true,
							data: { epoch: link.epoch, previousFailure: link.previousFailure },
						}));
						return;
					}
					if (request.type === "extension_ui_response") {
						const key = answeredUiKey(request);
						const ui = link.ui.get(key);
						if (!link.ready || !ui) {
							deliver(link, JSON.stringify({
								type: "response",
								...(typeof request.uiRequestId === "string" ? { id: request.id } : {}),
								command: request.type,
								success: false,
								error: "unknown_extension_ui_request",
							}));
							return;
						}
						link.pendingUiWrites.set(key, ui);
						if (ui.frame.method !== "question") forget(link, key);
					}
				}
				// Multi-session RPC ignores --session-dir when open_session omits a path.
				// Supply one here so implicit opens cannot write into the shared CLI sessions.
				if (typeof request === "object" && request !== null && "type" in request && request.type === "open_session") {
					const context = "context" in request ? request.context : undefined;
					const mainContext =
						typeof context === "object" &&
						context !== null &&
						"zgw_conv" in context &&
						!("zgw_role" in context)
							? { ...context, zgw_role: "main" }
							: context;
					line = JSON.stringify({
						...request,
						...("sessionPath" in request ? {} : { sessionPath: join(sessionDir, `zgw-${randomUUID()}.jsonl`) }),
						...(mainContext === undefined ? {} : { context: mainContext }),
					});
				}
				if (record(request)) {
					if (request.type === "extension_ui_response") {
						if (!link.identity) link.pendingUiWrites.set(answeredUiKey(request), undefined);
						if (typeof request.uiRequestId === "string" && typeof request.id === "string") link.pending.set(request.id, (link.pending.get(request.id) ?? 0) + 1);
					} else if (typeof request.id === "string") {
						link.pending.set(request.id, (link.pending.get(request.id) ?? 0) + 1);
						if (link.identity && (request.type === "open_session" || request.type === "get_state")) {
							link.stateReads.set(request.id, request.type === "get_state" && typeof request.sessionId === "string" ? request.sessionId : null);
						}
					} else {
						link.untrackedWrite = true;
					}
				}
			} catch (error) {
				// Let omo return its normal protocol error for malformed JSON.
				if (!(error instanceof SyntaxError)) throw error;
				if (maintenance?.held) {
					deliver(link, JSON.stringify({ type: "response", success: false, error: "maintenance_held" }));
					return;
				}
				link.untrackedWrite = true;
			}
			forward(link, line);
		},
		close(ws: ServerWebSocket<Link>) {
			const link = ws.data;
			if (link.frontend !== ws) return;
			link.frontend = null;
			link.ready = false;
			link.frontendPending = null;
			link.frontendOut = [];
			link.frontendOutBytes = 0;
			link.frontendBlocked = false;
			if (!link.identity) fail(link, "frontend_closed");
		},
	},
});

/** `omoPid` is the process this bridge started, `enginePid` the engine itself: two processes on Windows (src/engine/engine-process.ts). */
function generationStatus(): Record<string, unknown> {
	return { slot: paths.slot, slotMode, pid: process.pid, omoPid: omo.pid, enginePid: engineProcess.pid(), omoStartedAt, omo: omo.exitCode === null ? "running" : "exited",
		exitCode: omo.exitCode, draining, binary: nativeBinary, engineRoot: engineRoot ?? null, links: links.size };
}

console.log(`omo bridge: ws://127.0.0.1:${port} -> ${socketPath} (slot ${paths.slot}, agent dir ${agentDir})`);

const ENGINE_END_MS = 10_000;

function shutdown(code: number): void {
	if (isWindows() && shuttingDown) return;
	shuttingDown = true;
	for (const link of links) {
		link.upstream?.end();
		link.upstream = null;
	}
	server.stop(true);
	if (isWindows()) {
		// A kill ends only the engine itself there. taskkill ends its whole tree, as a process of its own, so this one waits for it.
		if (omo.exitCode === null) endTree(omo.pid);
		void Promise.race([omo.exited, Bun.sleep(ENGINE_END_MS)]).then(() => finishShutdown(code));
		return;
	}
	omo.kill();
	finishShutdown(code);
}

function finishShutdown(code: number): void {
	if (existsSync(pidFile) && readFileSync(pidFile, "utf8").trim() === String(process.pid)) rmSync(pidFile);
	process.exit(code);
}
// Not 0, for the same reason as the gateway (src/main.ts): launchd starts a bridge again that some program killed.
process.on("SIGINT", () => shutdown(130));
process.on("SIGTERM", () => shutdown(143));

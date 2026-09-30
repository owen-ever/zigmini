import { createHash } from "node:crypto";
import {
	appendFileSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	statSync,
	watch,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import { OmoClient, type OmoEvent } from "../../../../../../src/omo/client.ts";
import type { Envelope } from "../../../../../../src/protocol.ts";

const repo = new URL("../../../../../..", import.meta.url).pathname.replace(/\/$/, "");
const evidence = dirname(new URL(import.meta.url).pathname);
const omoBin = "redacted/.zigmini-gateway/omo/5.0.1/node_modules/.bin/omo";
const legacyBridge = "redacted/Developer/zigmini-gateway/host/omo-bridge/bridge.ts";
const legacyModelControl = "redacted/Developer/zigmini-gateway/host/omo-bridge/model-control.ts";
const finalModelControl = join(repo, "host/omo-bridge/model-control.ts");
const finalContinuityControl = join(repo, "host/omo-bridge/continuity-control.ts");
const fakeModel = join(evidence, "gateway-hot-reload-model.ts");
const ownedProcesses = join(repo, "test/fixtures/owned-processes.py");
const transcriptPath = join(evidence, "gateway-hot-reload-transcript.jsonl");
const processLogPath = join(evidence, "gateway-hot-reload-process.log");
const httpPath = join(evidence, "gateway-http-api-model.txt");
const resultPath = join(evidence, "gateway-hot-reload-result.json");

for (const path of [transcriptPath, processLogPath, httpPath, resultPath]) rmSync(path, { force: true });

function record(kind: string, data: unknown): void {
	appendFileSync(transcriptPath, `${JSON.stringify({ at: new Date().toISOString(), kind, data })}\n`);
}

function sha(path: string): string {
	return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function freePort(): number {
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const port = server.port as number;
	server.stop(true);
	return port;
}

type Process = {
	readonly label: string;
	readonly proc: Subprocess<"ignore", "pipe", "pipe">;
	readonly ready: Promise<void>;
	readonly drained: Promise<void>;
	readonly output: () => string;
};

function spawnProcess(
	argv: readonly string[],
	env: Readonly<Record<string, string | undefined>>,
	cwd: string,
	pattern: RegExp,
	label: string,
): Process {
	const proc = Bun.spawn([...argv], { cwd, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const ready = Promise.withResolvers<void>();
	let output = "";
	const drain = async (stream: ReadableStream<Uint8Array>, channel: string): Promise<void> => {
		const reader = stream.getReader();
		const decoder = new TextDecoder();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return;
			const text = decoder.decode(value);
			output = (output + text).slice(-50_000);
			appendFileSync(processLogPath, `[${label}:${channel}] ${text}`);
			if (pattern.test(output)) ready.resolve();
		}
	};
	const drained = Promise.all([drain(proc.stdout, "stdout"), drain(proc.stderr, "stderr")]).then(() => undefined);
	void proc.exited.then((code) => ready.reject(new Error(`${label} exited ${code} before ready: ${output.slice(-4000)}`)));
	const timer = setTimeout(() => ready.reject(new Error(`${label} startup timeout: ${output.slice(-4000)}`)), 90_000);
	return {
		label,
		proc,
		ready: ready.promise.finally(() => clearTimeout(timer)),
		drained,
		output: () => output,
	};
}

async function stopProcess(process: Process): Promise<void> {
	if (process.proc.exitCode === null) process.proc.kill("SIGTERM");
	await process.proc.exited;
	await process.drained;
	record("process.stop", { label: process.label, pid: process.proc.pid, exitCode: process.proc.exitCode });
}

type GatewaySocket = {
	readonly socket: WebSocket;
	readonly events: Envelope[];
	wait(label: string, predicate: (event: Envelope) => boolean, from?: number): Promise<Envelope>;
	setAutoApprovePermissions(enabled: boolean): void;
};

async function connectGateway(port: number): Promise<GatewaySocket> {
	const invocation = `WebSocket ws://127.0.0.1:${port}/ws`;
	record("surface.invocation", { surface: "gateway browser WebSocket", invocation });
	const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
	const events: Envelope[] = [];
	let autoApprovePermissions = true;
	const waiters: {
		readonly from: number;
		readonly predicate: (event: Envelope) => boolean;
		readonly resolve: (event: Envelope) => void;
		readonly reject: (error: Error) => void;
		readonly timer: Timer;
	}[] = [];
	const opened = Promise.withResolvers<void>();
	socket.addEventListener("open", () => opened.resolve());
	socket.addEventListener("error", () => opened.reject(new Error("gateway websocket failed to open")));
	socket.addEventListener("message", (message) => {
		const event = JSON.parse(String(message.data)) as Envelope;
		events.push(event);
		record("gateway.ws.receive", event);
		if (autoApprovePermissions && event.type === "action.request" && (event.data as { permission?: boolean }).permission === true) {
			const actionId = String((event.data as { actionId?: string }).actionId);
			const frame = { type: "input.action", conv: event.conv, data: { actionId, value: "Allow once" } };
			record("gateway.ws.send", frame);
			socket.send(JSON.stringify(frame));
		}
		for (const waiter of [...waiters]) {
			if (events.length <= waiter.from || !waiter.predicate(event)) continue;
			clearTimeout(waiter.timer);
			waiters.splice(waiters.indexOf(waiter), 1);
			waiter.resolve(event);
		}
	});
	const openTimer = setTimeout(() => opened.reject(new Error("gateway websocket open timeout")), 30_000);
	await opened.promise.finally(() => clearTimeout(openTimer));
	const wait = (label: string, predicate: (event: Envelope) => boolean, from = 0): Promise<Envelope> => {
		const prior = events.slice(from).find(predicate);
		if (prior) return Promise.resolve(prior);
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				const index = waiters.findIndex((waiter) => waiter.resolve === resolve);
				if (index >= 0) waiters.splice(index, 1);
				reject(new Error(`${label} timeout; saw ${JSON.stringify(events.slice(from).map((event) => event.type))}`));
			}, 90_000);
			waiters.push({ from, predicate, resolve, reject, timer });
		});
	};
	return { socket, events, wait, setAutoApprovePermissions: (enabled) => { autoApprovePermissions = enabled; } };
}

function gatewaySend(client: GatewaySocket, frame: unknown): void {
	record("gateway.ws.send", frame);
	client.socket.send(JSON.stringify(frame));
}


function waitTraceEvent(path: string, label: string, predicate: (event: OmoEvent) => boolean): Promise<OmoEvent> {
	const start = existsSync(path) ? statSync(path).size : 0;
	return new Promise((resolve, reject) => {
		let settled = false;
		const finish = (event?: OmoEvent, error?: Error): void => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			watcher.close();
			if (event) resolve(event);
			else reject(error ?? new Error(`${label} failed`));
		};
		const inspect = (): void => {
			const text = readFileSync(path, "utf8").slice(start);
			for (const line of text.split("\n").filter(Boolean)) {
				let event: OmoEvent;
				try { event = JSON.parse(line) as OmoEvent; } catch { continue; }
				if (predicate(event)) return finish(event);
			}
		};
		const watcher = watch(path, { persistent: false }, inspect);
		const timer = setTimeout(() => finish(undefined, new Error(`${label} timeout`)), 90_000);
	});
}

const observerWaiters = new WeakMap<OmoEvent[], {
	readonly after: number;
	readonly predicate: (event: OmoEvent) => boolean;
	readonly resolve: (event: OmoEvent) => void;
}[]>();

function waitObserverEvent(events: OmoEvent[], label: string, after: number, predicate: (event: OmoEvent) => boolean): Promise<OmoEvent> {
	const prior = events.slice(after).find(predicate);
	if (prior) return Promise.resolve(prior);
	return new Promise((resolve, reject) => {
		const waiters = observerWaiters.get(events) ?? [];
		const waiter = {
			after,
			predicate,
			resolve: (event: OmoEvent) => {
				clearTimeout(timer);
				waiters.splice(waiters.indexOf(waiter), 1);
				resolve(event);
			},
		};
		const timer = setTimeout(() => {
			waiters.splice(waiters.indexOf(waiter), 1);
			reject(new Error(`${label} timeout; saw ${JSON.stringify(events.slice(after).map((event) => event.type))}`));
		}, 90_000);
		waiters.push(waiter);
		observerWaiters.set(events, waiters);
	});
}

async function connectObserver(url: string, token: string, events: OmoEvent[]): Promise<OmoClient> {
	record("surface.invocation", {
		surface: "private bridge WebSocket observer (no open_session)",
		invocation: `OmoClient(${url}) then sessionId-scoped read/control RPC only`,
	});
	const ready = Promise.withResolvers<void>();
	const client = new OmoClient(url, token, {
		onEvent(event) {
			events.push(event);
			record("observer.event", event);
			for (const waiter of [...(observerWaiters.get(events) ?? [])]) {
				if (events.length <= waiter.after || !waiter.predicate(event)) continue;
				const waiters = observerWaiters.get(events) ?? [];
				waiters.splice(waiters.indexOf(waiter), 1);
				waiter.resolve(event);
			}
		},
		onStatus(status, detail) {
			record("observer.status", { status, detail });
			if (status === "ready") ready.resolve();
			else if (detail) ready.reject(new Error(detail));
		},
	});
	client.start();
	const timer = setTimeout(() => ready.reject(new Error("observer connect timeout")), 30_000);
	await ready.promise.finally(() => clearTimeout(timer));
	return client;
}

type NativeEntry = {
	readonly customType?: string;
	readonly data?: { readonly phases?: { readonly tasks?: { readonly content?: string; readonly status?: string }[] }[] };
	readonly message?: {
		readonly role?: string;
		readonly toolName?: string;
		readonly content?: { readonly type?: string; readonly text?: string; readonly name?: string }[];
	};
};

type NativeState = {
	readonly sessionId: string;
	readonly sessionFile: string;
	readonly pendingQuestions: readonly unknown[];
	readonly model?: { readonly provider: string; readonly id: string };
	readonly thinkingLevel?: string;
	readonly autoCompactionEnabled: boolean;
	readonly isStreaming: boolean;
	readonly isCompacting: boolean;
	readonly isBashRunning: boolean;
	readonly pendingMessageCount: number;
	readonly retryAttempt: number;
};

function persistedText(entry: NativeEntry): string {
	return (entry.message?.content ?? []).filter((part) => part.type === "text").map((part) => part.text ?? "").join("\n");
}

function toolCounts(entries: readonly NativeEntry[]): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const entry of entries) {
		if (entry.message?.role !== "assistant") continue;
		for (const part of entry.message.content ?? []) {
			if (part.type !== "toolCall" || !part.name) continue;
			counts[part.name] = (counts[part.name] ?? 0) + 1;
		}
	}
	return counts;
}

function assertQuiescent(state: NativeState): void {
	if (
		state.pendingQuestions.length !== 0 || state.isStreaming || state.isCompacting || state.isBashRunning ||
		state.pendingMessageCount !== 0 || state.retryAttempt !== 0
	) throw new Error(`native state not quiescent: ${JSON.stringify(state)}`);
}

async function browserTurn(client: GatewaySocket, text: string, finalMarker?: string): Promise<void> {
	const mark = client.events.length;
	if (finalMarker) {
		const finalPromise = client.wait(
			`${text} final marker`,
			(event) => event.conv === "main" && event.type === "message.final" && String((event.data as { text?: string }).text).includes(finalMarker),
			mark,
		);
		gatewaySend(client, { type: "input.text", conv: "main", data: { text } });
		const final = await finalPromise;
		await client.wait(
			`${text} completion after final marker`,
			(event) => event.conv === "main" && event.type === "turn.completed" && (event.data as { status?: string }).status === "completed",
			client.events.indexOf(final) + 1,
		);
		return;
	}
	const completed = client.wait(
		`${text} turn completed`,
		(event) => event.conv === "main" && event.type === "turn.completed" && (event.data as { status?: string }).status === "completed",
		mark,
	);
	gatewaySend(client, { type: "input.text", conv: "main", data: { text } });
	await completed;
}

const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-gateway-hot-reload-")));
const userHome = join(root, "home");
const gatewayHome = join(root, "gateway-home");
const agentDir = join(root, "agent");
const sessionDir = join(gatewayHome, "omo-agent", "sessions");
const bridgeDir = join(root, "bridge");
const workDir = join(root, "work");
const dataDir = join(root, "gateway-data");
const bridgeTracePath = join(root, "gateway-owner-native.jsonl");
writeFileSync(bridgeTracePath, "");
for (const dir of [userHome, gatewayHome, agentDir, sessionDir, bridgeDir, workDir, dataDir]) mkdirSync(dir, { recursive: true });
copyFileSync(legacyBridge, join(bridgeDir, "bridge.ts"));
const bridgePath = join(bridgeDir, "bridge.ts");
const legacyOpenBlock = `if (typeof request === "object" && request !== null && "type" in request && request.type === "open_session" && !("sessionPath" in request)) {
					line = JSON.stringify({ ...request, sessionPath: join(sessionDir, \`zgw-\${randomUUID()}.jsonl\`) });
				}`;
const shimmedOpenBlock = `if (typeof request === "object" && request !== null && "type" in request && request.type === "open_session") {
					const context = "context" in request ? request.context : undefined;
					let rewritten = request;
					if (typeof context === "object" && context !== null && "zgw_role" in context) {
						const { zgw_role: _legacyRole, ...legacyContext } = context;
						rewritten = { ...request, context: legacyContext };
					}
					if (!("sessionPath" in request)) rewritten = { ...rewritten, sessionPath: join(sessionDir, \`zgw-\${randomUUID()}.jsonl\`) };
					line = JSON.stringify(rewritten);
				}`;
const legacyBridgeText = readFileSync(bridgePath, "utf8");
if (!legacyBridgeText.includes(legacyOpenBlock)) throw new Error("legacy bridge open_session block changed");
const roleShimmedBridge = legacyBridgeText.replace(legacyOpenBlock, shimmedOpenBlock);
const tracedBridge = roleShimmedBridge
	.replace("import { existsSync,", "import { appendFileSync, existsSync,")
	.replace("if (line) ws.send(line);", `if (line) {
								if (process.env.ZGW_QA_BRIDGE_TRACE) appendFileSync(process.env.ZGW_QA_BRIDGE_TRACE, \`\${line}\n\`);
								ws.send(line);
							}`);
if (tracedBridge === roleShimmedBridge) throw new Error("legacy bridge trace shim point changed");
writeFileSync(bridgePath, tracedBridge);
copyFileSync(legacyModelControl, join(bridgeDir, "model-control.ts"));

const modelPort = freePort();
const bridgePort = freePort();
const gatewayPort = freePort();
writeFileSync(join(agentDir, "models.json"), JSON.stringify({
	providers: { fake: { baseUrl: `http://127.0.0.1:${modelPort}/v1`, api: "openai-completions", apiKey: "fake", models: [{ id: "fake-1", reasoning: true }] } },
}));
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "fake", defaultModel: "fake-1", permissionPreset: "read-only" }));
writeFileSync(join(agentDir, "auth.json"), JSON.stringify({ fake: { type: "api_key", key: "fake" } }));

const commonEnv: Record<string, string | undefined> = {
	...process.env,
	HOME: userHome,
	ZGW_HOME: gatewayHome,
	ZGW_OMO_AGENT_DIR: agentDir,
	ZGW_OMO_SESSION_DIR: sessionDir,
	ZGW_OMO_SOCKET: join(gatewayHome, "run", "omo-rpc.sock"),
	ZGW_OMO_PORT: String(bridgePort),
	ZGW_OMO_BIN: omoBin,
	OMO_MEMORY_HOME: join(root, "memory"),
	FAKE_MODEL_PORT: String(modelPort),
	FAKE_MODEL_LOG: join(root, "fake-model.jsonl"),
	ZGW_QA_BRIDGE_TRACE: bridgeTracePath,
};
for (const key of Object.keys(commonEnv)) {
	if (/^(?:[A-Z][A-Z0-9]*_)?RPC_(?:HOST|SOCKET|SESSION)_/.test(key)) delete commonEnv[key];
}
const gatewayEnv = {
	...commonEnv,
	ZGW_HOST: "127.0.0.1",
	ZGW_PORT: String(gatewayPort),
	ZGW_LAN_PORT: "0",
	ZGW_DATA_DIR: dataDir,
	ZGW_WEB_DIR: join(repo, "web"),
	ZGW_OMO_URL: `ws://127.0.0.1:${bridgePort}`,
	ZGW_OMO_TOKEN_FILE: join(gatewayHome, "secrets", "omo-ws-token"),
	ZGW_OMO_CWD: workDir,
	ZGW_APPROVAL_TIMEOUT_MS: "60000",
	ZGW_REMINDER_TICK_MS: "600000",
	ZGW_SESSION_SWEEP_MS: "600000",
};

let fake: Process | undefined;
let bridge: Process | undefined;
let gateway: Process | undefined;
let browser: GatewaySocket | undefined;
let observer: OmoClient | undefined;
let nativePid = 0;
let verdict = "FAIL";
let failure: string | undefined;
try {
	record("scenario.start", {
		root,
		surfaces: [
			`HTTP: curl -i --max-time 30 http://127.0.0.1:${gatewayPort}/api/model`,
			`browser WebSocket: ws://127.0.0.1:${gatewayPort}/ws`,
		],
	});
	fake = spawnProcess(["bun", fakeModel], commonEnv, repo, /gateway hot reload fake model listening/, "fake-model");
	await fake.ready;
	bridge = spawnProcess(["bun", join(bridgeDir, "bridge.ts")], commonEnv, bridgeDir, /omo bridge: ws:\/\//, "bridge");
	await bridge.ready;
	const socketPath = commonEnv.ZGW_OMO_SOCKET as string;
	const nativeProcessLines = Bun.spawnSync(["ps", "-axo", "pid=,command="]).stdout.toString().split("\n").filter((line) => line.includes(socketPath) && line.includes("--mode rpc"));
	const nativePids = nativeProcessLines.map((line) => Number(line.trim().split(/\s+/)[0])).filter(Number.isInteger);
	if (nativePids.length !== 1) throw new Error(`expected one native RPC process, got ${JSON.stringify({ nativePids, nativeProcessLines })}`);
	nativePid = nativePids[0] as number;
	gateway = spawnProcess(["bun", "src/main.ts"], gatewayEnv, repo, /zigmini-gateway listening on/, "gateway");
	await gateway.ready;
	browser = await connectGateway(gatewayPort);
	const helloMark = browser.events.length;
	const snapshot = browser.wait(
		"gateway ready snapshot",
		(event) =>
			(event.type === "state.snapshot" && (event.data as { omo?: string }).omo === "ready") ||
			(event.type === "omo.status" && (event.data as { status?: string }).status === "ready"),
		helloMark,
	);
	gatewaySend(browser, { type: "hello", data: { client: "manual-qa", version: "1" } });
	await snapshot;

	const curlInvocation = `/usr/bin/curl -i --max-time 30 http://127.0.0.1:${gatewayPort}/api/model`;
	record("surface.invocation", { surface: "gateway HTTP API", invocation: curlInvocation });
	const curl = Bun.spawn(["/usr/bin/curl", "-i", "--max-time", "30", `http://127.0.0.1:${gatewayPort}/api/model`], { stdout: "pipe", stderr: "pipe" });
	const [curlCode, curlOut, curlErr] = await Promise.all([curl.exited, new Response(curl.stdout).text(), new Response(curl.stderr).text()]);
	writeFileSync(httpPath, `$ ${curlInvocation}\nexit=${curlCode}\n${curlOut}${curlErr}`);
	if (curlCode !== 0 || !curlOut.includes("HTTP/1.1 200")) throw new Error(`gateway HTTP open failed: ${curlOut}${curlErr}`);

	const token = readFileSync(join(gatewayHome, "secrets", "omo-ws-token"), "utf8").trim();
	const observerEvents: OmoEvent[] = [];
	observer = await connectObserver(`ws://127.0.0.1:${bridgePort}`, token, observerEvents);
	const sessionPath = join(sessionDir, "zgw-main.jsonl");
	const listed = await observer.command<{
		sessions?: { sessionId?: string; sessionPath?: string; attachments?: number; kind?: string; context?: Record<string, unknown> }[];
	}>("list_sessions", { include_workers: true, include_all: true });
	const parent = listed.sessions?.find((session) => session.sessionPath === sessionPath);
	if (!parent?.sessionId) throw new Error(`gateway-created parent not found: ${JSON.stringify(listed)}`);
	if (parent.attachments !== 1 || parent.context?.zgw_conv !== "main" || "zgw_role" in (parent.context ?? {})) {
		throw new Error(`legacy gateway parent ownership/context wrong: ${JSON.stringify(parent)}`);
	}
	const sessionId = parent.sessionId;
	await observer.command("set_thinking_level", { sessionId, level: "high", scope: "turn" });
	let legacyReadinessMissing = false;
	try {
		await observer.command("extension_request", { sessionId, name: "zgw.continuity_readiness" });
	} catch {
		legacyReadinessMissing = true;
	}
	if (!legacyReadinessMissing) throw new Error("legacy module unexpectedly exposed readiness");

	await browserTurn(browser, "GATEWAY_HOT_RELOAD_SETUP", "GATEWAY_HOT_RELOAD_PARENT_READY");
	const pauseEventMark = browser.events.length;
	const pausedNotice = browser.wait(
		"goal paused native notification",
		(event) => event.conv === "main" && event.type === "notice" && String((event.data as { message?: string }).message).startsWith("Goal paused"),
		pauseEventMark,
	);
	gatewaySend(browser, { type: "input.text", conv: "main", data: { text: "/goal pause" } });
	await pausedNotice;
	const pauseIdle = waitTraceEvent(bridgeTracePath, "post-pause gateway-owner native idle", (event) => event.sessionId === sessionId && event.type === "agent_idle");
	await browserTurn(browser, "GATEWAY_HOT_RELOAD_IDLE_CHECK", "GATEWAY_HOT_RELOAD_IDLE_CHECK_DONE");
	await pauseIdle;

	const beforeState = await observer.command<NativeState>("get_state", { sessionId });
	assertQuiescent(beforeState);
	const beforeInventory = await observer.command<{
		sessions: { sessionId?: string; kind?: string; attachments?: number; context?: Record<string, unknown> }[];
	}>("list_sessions", { include_workers: true, include_all: true });
	const beforeParent = beforeInventory.sessions.find((session) => session.sessionId === sessionId);
	if (beforeInventory.sessions.some((session) => session.kind === "worker") || beforeParent?.attachments !== 1) {
		throw new Error(`native ownership not empty/exclusive: ${JSON.stringify(beforeInventory)}`);
	}
	const beforeEntries = await observer.command<{ entries: NativeEntry[] }>("get_entries", { sessionId });
	const beforeTodo = beforeEntries.entries.filter((entry) => entry.customType === "senpi.todo-state").at(-1)?.data;
	if (beforeTodo?.phases?.[0]?.tasks?.[0]?.status !== "in_progress") throw new Error("todo not in progress before reload");
	const goalPath = join(sessionDir, "extensions", "goal", `${beforeState.sessionId}.json`);
	const beforeGoal = JSON.parse(readFileSync(goalPath, "utf8")) as { goal: { id: string; status: string } };
	if (beforeGoal.goal.status !== "paused") throw new Error(`goal not paused: ${JSON.stringify(beforeGoal)}`);
	const veto = await observer.command<{ cancelled: boolean; reason?: string }>("check_reload_veto", { sessionId });
	if (veto.cancelled) throw new Error(`quiescent reload vetoed: ${veto.reason}`);
	const beforeIdentity = {
		pid: nativePid,
		sessionId: beforeState.sessionId,
		sessionPath: realpathSync(sessionPath),
		goal: beforeGoal,
		todo: beforeTodo,
		model: beforeState.model,
		thinkingLevel: beforeState.thinkingLevel,
		autoCompactionEnabled: beforeState.autoCompactionEnabled,
		history: beforeEntries.entries,
	};
	if (beforeIdentity.thinkingLevel !== "high" || beforeIdentity.autoCompactionEnabled !== true) {
		throw new Error(`model controls not established: ${JSON.stringify(beforeIdentity)}`);
	}
	record("pre_reload.authority", { state: beforeState, inventory: beforeInventory, veto });

	copyFileSync(finalModelControl, join(bridgeDir, "model-control.ts"));
	copyFileSync(finalContinuityControl, join(bridgeDir, "continuity-control.ts"));
	const reload = await observer.command<{ cancelled: boolean; reason?: string }>("reload", { sessionId });
	if (reload.cancelled) throw new Error(`public reload cancelled: ${reload.reason}`);

	const afterState = await observer.command<NativeState>("get_state", { sessionId });
	assertQuiescent(afterState);
	const afterEntries = await observer.command<{ entries: NativeEntry[] }>("get_entries", { sessionId });
	const afterTodo = afterEntries.entries.filter((entry) => entry.customType === "senpi.todo-state").at(-1)?.data;
	const afterGoal = JSON.parse(readFileSync(goalPath, "utf8")) as typeof beforeGoal;
	const afterPid = Number(Bun.spawnSync(["ps", "-o", "pid=", "-p", String(nativePid)]).stdout.toString().trim());
	const afterInventory = await observer.command<{
		sessions: { sessionId?: string; attachments?: number; context?: Record<string, unknown> }[];
	}>("list_sessions", { include_workers: true, include_all: true });
	const afterParent = afterInventory.sessions.find((session) => session.sessionId === sessionId);
	if (
		afterPid !== beforeIdentity.pid || afterState.sessionId !== beforeIdentity.sessionId ||
		realpathSync(afterState.sessionFile) !== beforeIdentity.sessionPath ||
		JSON.stringify(afterGoal) !== JSON.stringify(beforeIdentity.goal) ||
		JSON.stringify(afterTodo) !== JSON.stringify(beforeIdentity.todo) ||
		JSON.stringify(afterState.model) !== JSON.stringify(beforeIdentity.model) ||
		afterState.thinkingLevel !== beforeIdentity.thinkingLevel || afterState.autoCompactionEnabled !== true ||
		JSON.stringify(afterEntries.entries.slice(0, beforeEntries.entries.length)) !== JSON.stringify(beforeIdentity.history) ||
		afterParent?.attachments !== 1 || "zgw_role" in (afterParent?.context ?? {})
	) throw new Error("hot reload changed protected parent state, ownership, or history prefix");
	const readiness = await observer.command<{
		version: number; status: string; reason: string | null; sessionId: string; sessionPath: string;
	}>("extension_request", { sessionId, name: "zgw.continuity_readiness" });
	if (
		readiness.status !== "unknown" || readiness.reason !== "unfinished_goal" ||
		readiness.sessionId !== beforeState.sessionId || readiness.sessionPath !== sessionPath
	) throw new Error(`unexpected post-reload readiness: ${JSON.stringify(readiness)}`);
	record("post_reload.continuity", { reload, afterState, afterInventory, readiness, historyPrefixEntries: beforeEntries.entries.length });

	const resumeEventMark = browser.events.length;
	const resumedNotice = browser.wait(
		"goal resumed native notification",
		(event) => event.conv === "main" && event.type === "notice" && String((event.data as { message?: string }).message).startsWith("Goal active"),
		resumeEventMark,
	);
	gatewaySend(browser, { type: "input.text", conv: "main", data: { text: "/goal resume" } });
	await resumedNotice;
	await browserTurn(browser, "GATEWAY_HOT_RELOAD_CONTINUE", "GATEWAY_HOT_RELOAD_SAME_PARENT_ADVANCED");

	browser.setAutoApprovePermissions(false);
	const privateMark = browser.events.length;
	const actionRequest = browser.wait(
		"post-reload private write permission request",
		(event) => event.conv === "main" && event.type === "action.request" &&
			(event.data as { method?: string; permission?: boolean }).method === "select" &&
			(event.data as { permission?: boolean }).permission === true,
		privateMark,
	);
	const privateFinal = browser.wait(
		"post-reload private write final",
		(event) => event.conv === "main" && event.type === "message.final" &&
			String((event.data as { text?: string }).text).includes("GATEWAY_HOT_RELOAD_PRIVATE_WRITE_DONE"),
		privateMark,
	);
	const privateCompleted = browser.wait(
		"post-reload private write completion",
		(event) => event.conv === "main" && event.type === "turn.completed" && (event.data as { status?: string }).status === "completed",
		privateMark,
	);
	gatewaySend(browser, { type: "input.text", conv: "main", data: { text: "GATEWAY_HOT_RELOAD_PRIVATE_WRITE" } });
	const request = await actionRequest;
	const actionId = String((request.data as { actionId?: string }).actionId);
	const resolved = browser.wait(
		"post-reload private write permission resolved",
		(event) => event.conv === "main" && event.type === "action.resolved" &&
			(event.data as { actionId?: string }).actionId === actionId &&
			(event.data as { answer?: { kind?: string; value?: string } }).answer?.value === "Allow once",
		browser.events.length,
	);
	gatewaySend(browser, { type: "input.action", conv: "main", data: { actionId, value: "Allow once" } });
	await Promise.all([resolved, privateFinal, privateCompleted]);

	const finalEntries = await observer.command<{ entries: NativeEntry[] }>("get_entries", { sessionId });
	const finalGoal = JSON.parse(readFileSync(goalPath, "utf8")) as typeof beforeGoal;
	const finalTodo = finalEntries.entries.filter((entry) => entry.customType === "senpi.todo-state").at(-1)?.data;
	const counts = toolCounts(finalEntries.entries);
	const setupInputs = finalEntries.entries.filter((entry) => entry.message?.role === "user" && persistedText(entry).includes("GATEWAY_HOT_RELOAD_SETUP"));
	const continuationInputs = finalEntries.entries.filter((entry) => entry.message?.role === "user" && persistedText(entry).includes("GATEWAY_HOT_RELOAD_CONTINUE"));
	const privateInputs = finalEntries.entries.filter((entry) => entry.message?.role === "user" && persistedText(entry).includes("GATEWAY_HOT_RELOAD_PRIVATE_WRITE"));
	const effectPath = join(workDir, "gateway-private-effect.txt");
	const effect = readFileSync(effectPath, "utf8");
	if (
		finalGoal.goal.id !== beforeGoal.goal.id || finalGoal.goal.status !== "complete" ||
		finalTodo?.phases?.[0]?.tasks?.[0]?.status !== "completed" ||
		counts.todo !== 2 || counts.create_goal !== 1 || counts.update_goal !== 1 || counts.write !== 1 ||
		setupInputs.length !== 1 || continuationInputs.length !== 1 || privateInputs.length !== 1 ||
		effect !== "gateway-private-ui-effect-once\n"
	) throw new Error(`same-parent/private effect counts wrong: ${JSON.stringify({ finalGoal, finalTodo, counts, setup: setupInputs.length, continuation: continuationInputs.length, private: privateInputs.length, effect })}`);
	const actionRequests = browser.events.slice(privateMark).filter((event) => event.type === "action.request" && (event.data as { permission?: boolean }).permission === true);
	const actionResolved = browser.events.slice(privateMark).filter((event) => event.type === "action.resolved" && (event.data as { actionId?: string }).actionId === actionId);
	if (actionRequests.length !== 1 || actionResolved.length !== 1) throw new Error("private UI request/effect was not exactly once");

	const result = {
		verdict: "PASS",
		surfaces: {
			http: curlInvocation,
			browserWebSocket: `ws://127.0.0.1:${gatewayPort}/ws`,
			maintenanceEntrypoint: `bun src/main.ts`,
		},
		nativePid,
		pidPreserved: true,
		durableSessionId: beforeState.sessionId,
		routingSessionId: sessionId,
		canonicalSessionPath: beforeIdentity.sessionPath,
		gatewayAttachmentCountBeforeAndAfter: [beforeParent?.attachments, afterParent?.attachments],
		legacyContext: beforeParent?.context,
		legacyReadinessMissing,
		goalId: finalGoal.goal.id,
		model: afterState.model,
		thinkingLevel: afterState.thinkingLevel,
		autoCompactionEnabled: afterState.autoCompactionEnabled,
		historyPrefixEntries: beforeEntries.entries.length,
		preReloadQuiescence: beforeState,
		preReloadVeto: veto,
		reload,
		readiness,
		toolCounts: counts,
		inputCounts: { setup: setupInputs.length, continuation: continuationInputs.length, privateWrite: privateInputs.length },
		privateUi: { actionId, requests: actionRequests.length, resolutions: actionResolved.length, answer: "Allow once", effect, effectCount: 1 },
		sourceHashes: {
			legacyBridge: sha(legacyBridge),
			effectiveLegacyBridgeShim: sha(bridgePath),
			legacyModelControl: sha(legacyModelControl),
			finalModelControl: sha(finalModelControl),
			finalContinuityControl: sha(finalContinuityControl),
			maintenanceMain: sha(join(repo, "src/main.ts")),
			fakeModel: sha(fakeModel),
			proof: sha(new URL(import.meta.url).pathname),
		},
	};
	writeFileSync(join(evidence, "gateway-owner-native.jsonl"), readFileSync(bridgeTracePath));
	writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`);
	console.log("GATEWAY_HOT_RELOAD", JSON.stringify(result));
	verdict = "PASS";
} catch (error) {
	failure = error instanceof Error ? error.stack ?? error.message : String(error);
	record("scenario.failure", { failure });
	throw error;
} finally {
	observer?.stop();
	browser?.socket.close();
	if (gateway) await stopProcess(gateway).catch((error) => record("cleanup.error", { process: "gateway", error: String(error) }));
	if (bridge) await stopProcess(bridge).catch((error) => record("cleanup.error", { process: "bridge", error: String(error) }));
	if (fake) await stopProcess(fake).catch((error) => record("cleanup.error", { process: "fake-model", error: String(error) }));
	const cleanup = Bun.spawn(["python3", ownedProcesses, root, "--stop"], { stdout: "pipe", stderr: "pipe" });
	const [cleanupCode, cleanupOut, cleanupErr] = await Promise.all([cleanup.exited, new Response(cleanup.stdout).text(), new Response(cleanup.stderr).text()]);
	const processAudit = [gateway, bridge, fake].filter(Boolean).map((process) => ({ label: process?.label, pid: process?.proc.pid, exitCode: process?.proc.exitCode }));
	if (existsSync(bridgeTracePath)) writeFileSync(join(evidence, "gateway-owner-native.jsonl"), readFileSync(bridgeTracePath));
	if (existsSync(root)) rmSync(root, { recursive: true, force: true });
	const cleanupAudit = { cleanupCode, cleanupOut, cleanupErr, rootRemoved: !existsSync(root), processes: processAudit };
	record("cleanup.audit", cleanupAudit);
	appendFileSync(processLogPath, `\n[scenario] verdict=${verdict}${failure ? ` failure=${failure}` : ""}\n[cleanup] ${JSON.stringify(cleanupAudit)}\n`);
	if (cleanupCode !== 0) throw new Error(`owned cleanup failed: ${cleanupOut}${cleanupErr}`);
}

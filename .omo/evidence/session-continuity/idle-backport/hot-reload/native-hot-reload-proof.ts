import { createHash } from "node:crypto";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Subprocess } from "bun";
import {
	RpcClient,
	type RpcClientEvent,
} from "redacted/.zigmini-gateway/omo/5.0.1/node_modules/@code-yeongyu/senpi/dist/modes/rpc/rpc-client.js";

// allow: SIZE_OK — this is one linear operational proof whose setup, reload,
// identity assertions, continuation, negative controls, and cleanup must remain
// reviewable in execution order.
const repo = new URL("../../../../..", import.meta.url).pathname.replace(/\/$/, "");
const evidence = dirname(new URL(import.meta.url).pathname);
const omoBin =
	process.env.ZGW_OMO_BIN ??
	"redacted/.zigmini-gateway/omo/5.0.1/node_modules/.bin/omo";
const legacyModelControl =
	process.env.ZGW_LEGACY_MODEL_CONTROL ??
	"redacted/Developer/zigmini-gateway/host/omo-bridge/model-control.ts";
const finalModelControl = join(repo, "host/omo-bridge/model-control.ts");
const finalContinuityControl = join(repo, "host/omo-bridge/continuity-control.ts");
const fakeModel = join(dirname(evidence), "bridge-reload-model.ts");
const ownedProcesses = join(repo, "test/fixtures/owned-processes.py");

type Process = {
	readonly proc: Subprocess<"ignore", "pipe", "pipe">;
	readonly ready: Promise<void>;
	readonly drained: Promise<void>;
};

type NativeEntry = {
	readonly id: string;
	readonly type: string;
	readonly customType?: string;
	readonly data?: {
		readonly phases?: {
			readonly tasks?: { readonly content?: string; readonly status?: string }[];
		}[];
	};
	readonly message?: {
		readonly role?: string;
		readonly content?: {
			readonly type?: string;
			readonly text?: string;
			readonly name?: string;
		}[];
	};
};

type SessionState = {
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

type RecordValue = Record<string, unknown>;

function record(value: unknown): value is RecordValue {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function freePort(): number {
	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () => new Response(),
	});
	const port = server.port as number;
	server.stop(true);
	return port;
}

function sha(path: string): string {
	return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function spawn(
	argv: readonly string[],
	env: Readonly<Record<string, string | undefined>>,
	pattern: RegExp,
	label: string,
	cwd: string,
): Process {
	const proc = Bun.spawn([...argv], {
		cwd,
		env,
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
	});
	const ready = Promise.withResolvers<void>();
	let output = "";
	const drain = async (stream: ReadableStream<Uint8Array>) => {
		const reader = stream.getReader();
		const decoder = new TextDecoder();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return;
			output = (output + decoder.decode(value)).slice(-40_000);
			if (pattern.test(output)) ready.resolve();
		}
	};
	const drained = Promise.all([drain(proc.stdout), drain(proc.stderr)]).then(
		() => undefined,
	);
	void proc.exited.then((code) =>
		ready.reject(
			new Error(`${label} exited ${code} before ready: ${output.slice(-4000)}`),
		),
	);
	const timer = setTimeout(
		() =>
			ready.reject(
				new Error(`${label} startup timeout: ${output.slice(-4000)}`),
			),
		90_000,
	);
	return {
		proc,
		ready: ready.promise.finally(() => clearTimeout(timer)),
		drained,
	};
}

async function stop(process: Process): Promise<void> {
	if (process.proc.exitCode === null) process.proc.kill("SIGTERM");
	await process.proc.exited;
	await process.drained;
}

function messageText(event: RpcClientEvent): string {
	if (event.type !== "message_end") return "";
	const message: unknown = event.message;
	if (!record(message)) return "";
	const content = message.content;
	return Array.isArray(content)
		? content
				.filter((part) => record(part) && part.type === "text")
				.map((part) => String(part.text ?? ""))
				.join("\n")
		: "";
}

function persistedText(entry: NativeEntry): string {
	return (entry.message?.content ?? [])
		.filter((part) => part.type === "text")
		.map((part) => part.text ?? "")
		.join("\n");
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

function waitEvent(
	client: RpcClient,
	events: RpcClientEvent[],
	label: string,
	after: number,
	predicate: (event: RpcClientEvent) => boolean,
): Promise<RpcClientEvent> {
	const prior = events.slice(after).find(predicate);
	if (prior) return Promise.resolve(prior);
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			unsubscribe();
			reject(
				new Error(
					`${label} timeout: ${events
						.slice(after)
						.map((event) => event.type)
						.join(",")}`,
				),
			);
		}, 90_000);
		const unsubscribe = client.onEvent((event) => {
			if (!predicate(event)) return;
			clearTimeout(timer);
			unsubscribe();
			resolve(event);
		});
	});
}

function assertQuiescent(state: SessionState): void {
	if (
		state.pendingQuestions.length !== 0 ||
		state.isStreaming ||
		state.isCompacting ||
		state.isBashRunning ||
		state.pendingMessageCount !== 0 ||
		state.retryAttempt !== 0
	) {
		throw new Error(`session not quiescent: ${JSON.stringify(state)}`);
	}
}

const root = realpathSync(
	mkdtempSync(join(tmpdir(), "zgw-contract-hot-reload-continuity-")),
);
const userHome = join(root, "home");
const gatewayHome = join(root, "gateway");
const agentDir = join(root, "agent");
const sessionDir = join(gatewayHome, "omo-agent", "sessions");
const extensionDir = join(root, "extension");
const workDir = join(root, "work");
for (const dir of [
	userHome,
	gatewayHome,
	agentDir,
	sessionDir,
	extensionDir,
	workDir,
]) {
	mkdirSync(dir, { recursive: true });
}
const modulePath = join(extensionDir, "model-control.ts");
const continuityPath = join(extensionDir, "continuity-control.ts");
copyFileSync(legacyModelControl, modulePath);

const modelPort = freePort();
const socketPath = join(root, "rpc.sock");
await Bun.write(
	join(agentDir, "models.json"),
	JSON.stringify({
		providers: {
			fake: {
				baseUrl: `http://127.0.0.1:${modelPort}/v1`,
				api: "openai-completions",
				apiKey: "fake",
				models: [{ id: "fake-1", reasoning: true }],
			},
		},
	}),
);
await Bun.write(
	join(agentDir, "settings.json"),
	JSON.stringify({
		defaultProvider: "fake",
		defaultModel: "fake-1",
		permissionPreset: "read-only",
	}),
);
await Bun.write(
	join(agentDir, "auth.json"),
	JSON.stringify({ fake: { type: "api_key", key: "fake" } }),
);
const env: Record<string, string | undefined> = {
	...process.env,
	HOME: userHome,
	ZGW_HOME: gatewayHome,
	OMO_CODING_AGENT_DIR: agentDir,
	SENPI_CODING_AGENT_DIR: agentDir,
	OMO_MEMORY_HOME: join(root, "memory"),
	FAKE_MODEL_PORT: String(modelPort),
	FAKE_MODEL_LOG: join(root, "fake-model.jsonl"),
};
for (const key of Object.keys(env)) {
	if (/^(?:[A-Z][A-Z0-9]*_)?RPC_(?:HOST|SOCKET|SESSION)_/.test(key)) {
		delete env[key];
	}
}

let fake: Process | undefined;
let host: Process | undefined;
const clients: RpcClient[] = [];
try {
	fake = spawn(
		["bun", fakeModel],
		env,
		/bridge reload fake model listening/,
		"fake model",
		repo,
	);
	await fake.ready;
	host = spawn(
		[
			omoBin,
			"--mode",
			"rpc",
			"--listen",
			`unix://${socketPath}`,
			"--session-dir",
			sessionDir,
			"-e",
			modulePath,
		],
		env,
		/senpi rpc listening on unix:/,
		"native host",
		userHome,
	);
	await host.ready;
	const nativePid = host.proc.pid;

	let requesterDisconnected = false;
	const requester = new RpcClient({
		socketPath,
		onDisconnect: () => {
			requesterDisconnected = true;
		},
	});
	clients.push(requester);
	await requester.start();
	await requester.setClientInfo(100, ["question"]);
	const events: RpcClientEvent[] = [];
	requester.onEvent((event) => {
		events.push(event);
		if (
			event.type === "extension_ui_request" &&
			event.method === "select" &&
			event.options.includes("Allow once")
		) {
			void requester.sendExtensionUIResponse({
				type: "extension_ui_response",
				id: event.id,
				value: "Allow once",
			});
		}
	});
	const sessionPath = join(sessionDir, "hot-reload-parent.jsonl");
	const openOptions = {
		sessionPath,
		cwd: workDir,
		kind: "interactive",
		retain_on_disconnect: true,
		auto_title: false,
		context: { zgw_conv: "hot-reload-proof" },
		permissionPreset: "read-only",
		thinkingLevel: "high" as const,
	};
	const opened = await requester.openSession(openOptions);
	let missingReadiness = false;
	try {
		await requester.requestExtension("zgw.continuity_readiness");
	} catch {
		missingReadiness = true;
	}
	if (!missingReadiness) {
		throw new Error("legacy extension unexpectedly supplied readiness");
	}

	const setupMark = events.length;
	const setupFinal = waitEvent(
		requester,
		events,
		"setup final",
		setupMark,
		(event) =>
			event.type === "message_end" &&
			messageText(event).includes("BRIDGE_RELOAD_PARENT_READY"),
	);
	const setupIdle = waitEvent(
		requester,
		events,
		"setup idle",
		setupMark,
		(event) => event.type === "agent_idle",
	);
	await requester.prompt("BRIDGE_RELOAD_SETUP");
	await Promise.all([setupFinal, setupIdle]);
	const pauseMark = events.length;
	const pauseIdle = waitEvent(
		requester,
		events,
		"goal pause idle",
		pauseMark,
		(event) => event.type === "agent_idle",
	);
	await requester.prompt("/goal pause");
	await pauseIdle;

	const beforeState = (await requester.getState()) as SessionState;
	assertQuiescent(beforeState);
	const beforeEntries = (await requester.getEntries()).entries as NativeEntry[];
	const beforeTodo = beforeEntries
		.filter((entry) => entry.customType === "senpi.todo-state")
		.at(-1)?.data;
	if (beforeTodo?.phases?.[0]?.tasks?.[0]?.status !== "in_progress") {
		throw new Error("todo was not in progress before reload");
	}
	const goalPath = join(
		sessionDir,
		"extensions",
		"goal",
		`${beforeState.sessionId}.json`,
	);
	const beforeGoal = JSON.parse(readFileSync(goalPath, "utf8")) as {
		readonly goal: { readonly id: string; readonly status: string };
	};
	if (beforeGoal.goal.status !== "paused") {
		throw new Error("goal was not paused before reload");
	}
	const beforeVeto = await requester.checkReloadVeto();
	if (beforeVeto.cancelled) {
		throw new Error(`quiescent parent reload vetoed: ${beforeVeto.reason}`);
	}
	const beforeIdentity = {
		pid: nativePid,
		sessionId: beforeState.sessionId,
		sessionPath: realpathSync(sessionPath),
		goal: beforeGoal,
		todo: beforeTodo,
		model: beforeState.model,
		thinkingLevel: beforeState.thinkingLevel,
		autoCompactionEnabled: beforeState.autoCompactionEnabled,
		history: beforeEntries,
	};

	copyFileSync(finalModelControl, modulePath);
	copyFileSync(finalContinuityControl, continuityPath);
	const reload = await requester.reload();
	if (reload.cancelled) {
		throw new Error(`supported reload unexpectedly cancelled: ${reload.reason}`);
	}
	const afterState = (await requester.getState()) as SessionState;
	assertQuiescent(afterState);
	const afterEntries = (await requester.getEntries()).entries as NativeEntry[];
	const afterGoal = JSON.parse(readFileSync(goalPath, "utf8")) as typeof beforeGoal;
	const afterTodo = afterEntries
		.filter((entry) => entry.customType === "senpi.todo-state")
		.at(-1)?.data;
	const readiness = await requester.requestExtension(
		"zgw.continuity_readiness",
	);
	if (
		host.proc.pid !== beforeIdentity.pid ||
		host.proc.exitCode !== null ||
		afterState.sessionId !== beforeIdentity.sessionId ||
		realpathSync(afterState.sessionFile) !== beforeIdentity.sessionPath ||
		JSON.stringify(afterGoal) !== JSON.stringify(beforeIdentity.goal) ||
		JSON.stringify(afterTodo) !== JSON.stringify(beforeIdentity.todo) ||
		JSON.stringify(afterState.model) !== JSON.stringify(beforeIdentity.model) ||
		afterState.thinkingLevel !== beforeIdentity.thinkingLevel ||
		afterState.autoCompactionEnabled !== true ||
		JSON.stringify(afterEntries.slice(0, beforeEntries.length)) !==
			JSON.stringify(beforeIdentity.history) ||
		requesterDisconnected
	) {
		throw new Error("reload changed protected parent state or requester transport");
	}
	if (
		JSON.stringify(readiness) !==
		JSON.stringify({
			version: 1,
			status: "unknown",
			reason: "unfinished_goal",
			sessionPath,
			sessionId: beforeState.sessionId,
		})
	) {
		throw new Error(`unexpected post-reload readiness: ${JSON.stringify(readiness)}`);
	}

	const resumeMark = events.length;
	const resumeIdle = waitEvent(
		requester,
		events,
		"goal resume idle",
		resumeMark,
		(event) => event.type === "agent_idle",
	);
	await requester.prompt("/goal resume");
	await resumeIdle;
	const continueMark = events.length;
	const continued = waitEvent(
		requester,
		events,
		"same-parent continuation",
		continueMark,
		(event) =>
			event.type === "message_end" &&
			messageText(event).includes("BRIDGE_RELOAD_SAME_PARENT_ADVANCED"),
	);
	const continuedIdle = waitEvent(
		requester,
		events,
		"same-parent continuation idle",
		continueMark,
		(event) => event.type === "agent_idle",
	);
	await requester.prompt("BRIDGE_RELOAD_CONTINUE");
	await Promise.all([continued, continuedIdle]);

	const finalEntries = (await requester.getEntries()).entries as NativeEntry[];
	const finalGoal = JSON.parse(readFileSync(goalPath, "utf8")) as typeof beforeGoal;
	const finalTodo = finalEntries
		.filter((entry) => entry.customType === "senpi.todo-state")
		.at(-1)?.data;
	const counts = toolCounts(finalEntries);
	const setupInputs = finalEntries.filter(
		(entry) =>
			entry.message?.role === "user" &&
			persistedText(entry).includes("BRIDGE_RELOAD_SETUP"),
	);
	const continuationInputs = finalEntries.filter(
		(entry) =>
			entry.message?.role === "user" &&
			persistedText(entry).includes("BRIDGE_RELOAD_CONTINUE"),
	);
	if (
		finalGoal.goal.id !== beforeGoal.goal.id ||
		finalGoal.goal.status !== "complete" ||
		finalTodo?.phases?.[0]?.tasks?.[0]?.status !== "completed" ||
		counts.todo !== 2 ||
		counts.create_goal !== 1 ||
		counts.update_goal !== 1 ||
		setupInputs.length !== 1 ||
		continuationInputs.length !== 1
	) {
		throw new Error("same parent did not advance exactly once");
	}

	const idleClient = new RpcClient({ socketPath });
	clients.push(idleClient);
	await idleClient.start();
	const idleOpenOptions = {
		sessionPath: join(sessionDir, "known-idle.jsonl"),
		cwd: workDir,
		kind: "interactive",
		context: { zgw_conv: "known-idle" },
	};
	await idleClient.openSession(idleOpenOptions);
	const idleReadiness = await idleClient.requestExtension(
		"zgw.continuity_readiness",
	);
	if (
		typeof idleReadiness !== "object" ||
		idleReadiness === null ||
		!("status" in idleReadiness) ||
		idleReadiness.status !== "ready"
	) {
		throw new Error(`known idle control did not become ready: ${JSON.stringify(idleReadiness)}`);
	}

	const rejectedContexts = [
		{ label: "work", context: { zgw_conv: "work", zgw_role: "work" } },
		{ label: "unknown-role", context: { zgw_conv: "unknown", zgw_role: "observer" } },
		{ label: "malformed-role", context: { zgw_conv: "malformed", zgw_role: "" } },
		{ label: "non-gateway", context: { zgw_role: "main" } },
	] as const;
	const rejected: string[] = [];
	for (const control of rejectedContexts) {
		const client = new RpcClient({ socketPath });
		clients.push(client);
		await client.start();
		const controlOpenOptions = {
			sessionPath: join(sessionDir, `${control.label}.jsonl`),
			cwd: workDir,
			kind: "interactive",
			context: control.context,
		};
		await client.openSession(controlOpenOptions);
		try {
			await client.requestExtension("zgw.continuity_readiness");
		} catch {
			rejected.push(control.label);
		}
	}
	if (rejected.length !== rejectedContexts.length) {
		throw new Error(`unsafe context admitted: ${JSON.stringify(rejected)}`);
	}

	console.log(
		"HOT_RELOAD_CONTINUITY",
		JSON.stringify({
			verdict: "PASS",
			nativePid,
			requesterTransportPreserved: true,
			durableSessionId: beforeState.sessionId,
			canonicalSessionPath: beforeIdentity.sessionPath,
			goalId: finalGoal.goal.id,
			model: afterState.model,
			thinkingLevel: afterState.thinkingLevel,
			autoCompactionEnabled: afterState.autoCompactionEnabled,
			historyPrefixEntries: beforeEntries.length,
			readiness,
			idleReadiness,
			rejectedContexts: rejected,
			toolCounts: counts,
			inputCounts: {
				setup: setupInputs.length,
				continuation: continuationInputs.length,
			},
			sourceHashes: {
				legacyModelControl: sha(legacyModelControl),
				finalModelControl: sha(finalModelControl),
				finalContinuityControl: sha(finalContinuityControl),
			},
			openSessionId: opened.sessionId,
		}),
	);
} finally {
	for (const client of clients.reverse()) {
		await client.stop().catch(() => {});
	}
	if (host) await stop(host).catch(() => {});
	if (fake) await stop(fake).catch(() => {});
	const cleanup = Bun.spawn(["python3", ownedProcesses, root, "--stop"], {
		stdout: "pipe",
		stderr: "pipe",
	});
	const [code, stdout, stderr] = await Promise.all([
		cleanup.exited,
		new Response(cleanup.stdout).text(),
		new Response(cleanup.stderr).text(),
	]);
	if (code !== 0) {
		throw new Error(`owned cleanup failed: ${stdout}${stderr}`);
	}
	if (existsSync(root)) rmSync(root, { recursive: true, force: true });
}

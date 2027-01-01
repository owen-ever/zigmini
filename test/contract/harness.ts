import { randomBytes } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { Subprocess } from "bun";
import { OmoClient, type OmoEvent, type OmoStatus } from "../../src/omo/client.ts";
import { isolatedQ03Environment } from "../fixtures/attachments/runtime/live-q03-env.ts";
import { q03HostNetworkProfile } from "../fixtures/attachments/runtime/live-q03-host-network.ts";
import { createQ03Spawner } from "../fixtures/attachments/runtime/live-q03-spawn.ts";
import { cleanTestProcess } from "../fixtures/production-env.ts";
import { startRefusingGateway } from "../fixtures/refusing-gateway.ts";
import { omoUnderTest } from "../fixtures/contract-engine.ts";
import { FAKE_AUTH_MODEL, FAKE_KEY_PROVIDER } from "../fixtures/fake-oauth-provider.ts";

const ROOT = new URL("../..", import.meta.url).pathname;
export const FAKE_PROVIDER = "fake";
export const FAKE_MODEL = "fake-1";
export const SECOND_FAKE_MODEL = "fake-2";

export interface Harness {
	home: string;
	agentDir: string;
	legacyAgentDir: string;
	workDir: string;
	sessionDir: string;
	fakeModelLog: string;
	fakeModelUrl: string;
	canonicalAuth: string;
	legacySettings: string;
	legacyAuth: string;
	/** Bridge URL and token, for opening a second connection (a restarted gateway). */
	url: string;
	token: string;
	omo: OmoClient;
	events: OmoEvent[];
	waitForEvent(label: string, pred: (e: OmoEvent) => boolean, timeoutMs?: number): Promise<OmoEvent>;
	fakeModelRequests(): {
		at: number;
		readonly reasoningEffort: string | null;
		count: number;
		roles: string[];
		userMessages: string[];
		system: string;
		customTypes: (string | null)[];
		workUpdateNotificationIds: string[];
		tools: string[];
	}[];
	processLog(): string;
	/** `fakeAuth` only: every request the auth gate saw, with the credential it carried as a label (`key`, `access-<n>`, `rejected`). */
	fakeAuthRequests(): { at: number; method: string; path: string; credential: string }[];
	/** Improvement 77: one more bridge on the same home (a runtime slot); it is stopped with the harness. */
	spawnBridge(env: Readonly<Record<string, string>>, label: string): Promise<{ readonly url: string; readonly exited: Promise<number>; stop(): Promise<void> }>;
	/** Bug 704: ends the first bridge as an update does (SIGTERM), before the harness ends. */
	stopBridge(): Promise<void>;
	/** Resolves when any harness process prints a line matching `pattern` (already printed output counts). */
	waitForOutput(pattern: RegExp, label: string, timeoutMs?: number): Promise<void>;
	stop(): Promise<void>;
}

export interface HarnessOptions {
	/** Browser QA can move its stopped temporary root to Trash instead of deleting it. */
	readonly cleanupRoot?: (root: string) => Promise<void>;
	/** Copy a candidate registry model's full production geometry into the HTTP fake. */
	/** More model ids of the fake provider, for what the engine does by a model's name. */
	readonly moreModels?: readonly string[];
	readonly modelGeometry?: { readonly contextWindow: number; readonly maxTokens: number };
	/** Recovery tests must switch between different real model budgets. */
	readonly secondModelGeometry?: { readonly contextWindow: number; readonly maxTokens: number };
	/** Input kinds the fake models declare (default: the engine's, text only), for media tool contracts. */
	readonly modelInput?: readonly ("text" | "image" | "video")[];
	readonly compactionSettings?: Readonly<Record<string, unknown>>;
	/** OMO config (`<user home>/.omo/omo.json`), written before the engine starts: the engine reads it once at start. */
	readonly omoConfig?: Readonly<Record<string, unknown>>;
	/** Explicit old generation for a package-transition fixture. */
	readonly omoBin?: string;
	/** Independent deterministic provider fixture; does not alter the shared inbox model. */
	readonly modelFixture?: string;
	/** Fake model reasoning capabilities, loaded before the native host starts. */
	readonly thinkingLevelMap?: Readonly<Record<string, string | null>>;
	/** Levels of the second model alone: what a model change does with a level the new model lacks. */
	readonly secondModelThinkingLevelMap?: Readonly<Record<string, string | null>>;
	/** Bug 369: a model's own default level, the configured default level and the shared state.json, before the host starts. */
	readonly modelDefaultThinkingLevel?: string;
	readonly defaultThinkingLevel?: string;
	readonly agentState?: Readonly<Record<string, unknown>>;
	/** Bug 457: files another install already left in the agent folder (relative path to content), written before the host starts. */
	readonly agentFiles?: Readonly<Record<string, string>>;
	/** Durable evidence location outside the disposable fixture root. */
	readonly evidenceDir?: string;
	readonly agentDirMode?: "default" | "override";
	readonly extensions?: readonly string[];
	/**
	 * Opt-in MCP for a contract that tests MCP tools themselves: the engine's MCP extension stays on and these local stdio servers are
	 * its mcp.json (a test shadows the bundled network servers by name). Without it the harness loads no MCP server (Bug 63).
	 */
	readonly mcpServers?: Readonly<Record<string, { readonly command: string; readonly args: readonly string[] }>>;
	/** OMO `askUser.timeoutMinutes` (minimum 1) for question-timeout fixtures. */
	readonly askUserTimeoutMinutes?: number;
	/** The gateway the engine's extension calls. Without it the harness runs one that refuses every request (bug 756). */
	readonly workUrl?: string;
	/** The port the engine's git check asks for the baseline revision: by default the gateway of `workUrl`, and without one a closed port. */
	readonly gatewayPort?: number;
	readonly onEvent?: (event: OmoEvent) => void;
	/** Test-owned environment presented to the isolated bridge; the caller environment is never mutated. */
	readonly inheritedEnv?: Readonly<Record<string, string | undefined>>;
	/** Improvement 517: stop() asks the engine to end (SIGTERM) and fails unless all of its processes end by themselves. Without it stop() kills them. */
	readonly engineEndsItself?: boolean;
	/** Test-only fault injection for the bridge stdout reader. */
	readonly injectedBridgeStdoutReadFailure?: Promise<never>;
	/**
	 * Web onboarding todo 1: no usable provider at start (no `fake` provider, empty auth.json), the fake sign-in providers of
	 * test/fixtures/fake-oauth-provider.ts behind their auth gate, and no provider credential from the inherited environment.
	 */
	readonly fakeAuth?: boolean;
	/** Q03 only: a sandboxed candidate host with in-memory subscription credentials. */
	readonly q03?: {
		readonly candidateRoot: string;
		readonly authPath: string;
		readonly relayOrigin: string;
		readonly protectedHome: string;
		readonly hostNetworkSandbox?: { readonly allowedTcpPort: number; readonly sdkBroker?: boolean };
	};
}

// Bug 606: the QA scripts that start engines through this file run without test/preload.ts.
cleanTestProcess();

const RPC_CONTROL_ENV = /^(?:[A-Z][A-Z0-9]*_)?RPC_(?:HOST|SOCKET|SESSION)_/;
export function isolatedBridgeEnvironment(inherited: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> {
	const env = { ...inherited };
	for (const key of Object.keys(env)) {
		if (RPC_CONTROL_ENV.test(key)) delete env[key];
	}
	return env;
}

/**
 * Web onboarding todo 1: `env` without any provider credential the engine reads from its environment. The names come from the
 * engine itself (pi-ai env-api-keys.js providerCredentialEnvNames), with their numbered slots (`OPENAI_API_KEY_2`) and the Claude
 * CLI tokens (`CLAUDE_CODE_OAUTH_TOKEN`, `_2`, ...; anthropic-subscription/oauth-login.js ENV_TOKEN_NAMES).
 */
export async function withoutProviderCredentials(env: Readonly<Record<string, string | undefined>>, omoBin: string): Promise<Record<string, string | undefined>> {
	const engineRoot = dirname(dirname(dirname(omoBin)));
	const keys = await import(join(engineRoot, "node_modules/@earendil-works/pi-ai/dist/env-api-keys.js")) as { providerCredentialEnvNames(): string[] };
	const names = new Set([...keys.providerCredentialEnvNames(), "CLAUDE_CODE_OAUTH_TOKEN"]);
	const copy = { ...env };
	for (const key of Object.keys(copy)) {
		if (names.has(key) || names.has(key.replace(/_\d+$/, ""))) delete copy[key];
	}
	return copy;
}

export function freePort(): number {
	const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
	const port = probe.port as number;
	probe.stop(true);
	return port;
}

type ProcessMonitor = { readonly ready: Promise<void>; readonly drained: Promise<void> };

export async function within<T>(promise: Promise<T>, label: string, timeoutMs: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Error(`${label} did not complete within ${timeoutMs}ms`)), timeoutMs);
	});
	try {
		return await Promise.race([promise, timeout]);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
}

// Keeps draining both pipes for the life of the process (a full pipe would block omo).
// `drained` resolves only after the process and every descendant inheriting the pipes has exited.
export function waitForLine(
	proc: Subprocess<"ignore", "pipe", "pipe">,
	pattern: RegExp,
	label: string,
	timeoutMs: number,
	onOutput: (text: string, source: "stdout" | "stderr") => void,
	stdoutReadFailure?: Promise<never>,
): ProcessMonitor {
	let seen = "";
	const ready = Promise.withResolvers<void>();
	const drain = async (stream: ReadableStream<Uint8Array>, source: "stdout" | "stderr", readFailure?: Promise<never>): Promise<void> => {
		const decoder = new TextDecoder();
		const reader = stream.getReader();
		for (;;) {
			const { done, value } = await (readFailure === undefined ? reader.read() : Promise.race([reader.read(), readFailure]));
			if (done) return;
			const text = decoder.decode(value, { stream: true });
			onOutput(text, source);
			seen = (seen + text).slice(-20_000);
			if (pattern.test(seen)) ready.resolve();
		}
	};
	const drained = Promise.allSettled([drain(proc.stdout, "stdout", stdoutReadFailure), drain(proc.stderr, "stderr")]).then((results) => {
		const errors = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
		if (errors.length === 1) throw errors[0];
		if (errors.length > 1) throw new AggregateError(errors, `${label} pipe drains failed`);
	});
	void drained.then(
		() => ready.reject(new Error(`${label} exited before ready. output:\n${seen.slice(-2000)}`)),
		(error: unknown) => ready.reject(error),
	);
	const timer = setTimeout(() => ready.reject(new Error(`${label} not ready within ${timeoutMs}ms. output:\n${seen.slice(-2000)}`)), timeoutMs);
	return { ready: ready.promise.finally(() => clearTimeout(timer)), drained };
}

export async function startHarness(options: HarnessOptions = {}): Promise<Harness> {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-")));
	const home = join(root, "gateway");
	const userHome = join(root, "home");
	const agentDir = options.agentDirMode === "default" ? join(userHome, ".omo", "agent") : join(root, "explicit-agent");
	const legacyAgentDir = join(home, "omo-agent");
	const workDir = join(root, "work");
	const sessionDir = join(legacyAgentDir, "sessions");
	const fakeModelLog = join(root, "fake-model.jsonl");
	const fakeAuthLog = join(root, "fake-auth.jsonl");
	// gateway-data/ marks ZGW_HOME as a legacy-layout home (src/runtime/paths.ts), so the bridge keeps omo-agent/sessions.
	for (const dir of [agentDir, legacyAgentDir, workDir, sessionDir, userHome, join(home, "gateway-data")]) mkdirSync(dir, { recursive: true });
	if (options.omoConfig !== undefined) {
		mkdirSync(join(userHome, ".omo"), { recursive: true });
		writeFileSync(join(userHome, ".omo", "omo.json"), JSON.stringify(options.omoConfig));
	}

	const modelPort = freePort();
	const fakeAuthPort = options.fakeAuth ? freePort() : undefined;
	const canonicalModels = JSON.stringify(options.q03 || options.fakeAuth ? { providers: {} } : {
		providers: {
			[FAKE_PROVIDER]: {
				baseUrl: `http://127.0.0.1:${modelPort}/v1`,
				api: "openai-completions",
				apiKey: "fake",
				models: [FAKE_MODEL, SECOND_FAKE_MODEL, ...(options.moreModels ?? [])].map((id) => ({
					id, reasoning: true,
					...(options.modelGeometry === undefined ? {} : {
						contextWindow: options.modelGeometry.contextWindow, maxTokens: options.modelGeometry.maxTokens,
					}),
					...(id === SECOND_FAKE_MODEL ? options.secondModelGeometry ?? {} : {}),
					...(options.modelInput === undefined ? {} : { input: options.modelInput }),
					...(options.thinkingLevelMap === undefined ? {} : { thinkingLevelMap: options.thinkingLevelMap }),
					...(id === SECOND_FAKE_MODEL && options.secondModelThinkingLevelMap ? { thinkingLevelMap: options.secondModelThinkingLevelMap } : {}),
					...(options.modelDefaultThinkingLevel === undefined ? {} : { defaultThinkingLevel: options.modelDefaultThinkingLevel }),
				})),
			},
		},
	});
	const extensions = options.q03
		? [...(options.extensions ?? []), join(ROOT, "test/fixtures/attachments/runtime/live-q03-tool-guard.ts")]
		: options.fakeAuth ? [...(options.extensions ?? []), join(ROOT, "test/fixtures/fake-oauth-provider.ts")] : options.extensions;
	const canonicalSettings = JSON.stringify({
		defaultProvider: options.q03 ? "anthropic-subscription" : options.fakeAuth ? FAKE_KEY_PROVIDER : FAKE_PROVIDER,
		defaultModel: options.q03 ? "claude-opus-5-5" : options.fakeAuth ? FAKE_AUTH_MODEL : FAKE_MODEL,
		permissionPreset: "read-only",
		...(options.q03 ? {
			anthropicSubscriptionProvider: { tokenInjection: "oauth-slots", accountFallback: false, resumeMode: "off", settingSources: [] },
			compaction: { speculativeEnabled: false, idleCompactionEnabled: false },
		} : {}),
		...(options.compactionSettings === undefined ? {} : { compaction: options.compactionSettings }),
		// Bug 63: MCP servers (bundled grep_app/context7 over the network, local ast_grep) register their tools at an
		// uncontrolled time after the session binds, and OMO aborts any in-flight compaction on that tool change
		// (agent-session.js setActiveToolsByName). No contract test uses MCP; senpi docs/mcp.md "Disabling MCP entirely".
		disabledBuiltinExtensions: ["mcp"],
		...(options.mcpServers === undefined ? {} : { disabledBuiltinExtensions: [] }),
		...(extensions === undefined ? {} : { extensions }),
		...(options.askUserTimeoutMinutes === undefined ? {} : { askUser: { timeoutMinutes: options.askUserTimeoutMinutes } }),
		...(options.defaultThinkingLevel === undefined ? {} : { defaultThinkingLevel: options.defaultThinkingLevel }),
	});
	const canonicalAuth = JSON.stringify(options.q03 || options.fakeAuth ? {} : { [FAKE_PROVIDER]: { type: "api_key", key: "canonical-key" } });
	const legacySettings = JSON.stringify({ defaultProvider: "legacy", defaultModel: "legacy-1", permissionPreset: "read-only" });
	const legacyAuth = JSON.stringify({ legacy: { type: "api_key", key: "legacy-key" } });
	const legacyModels = JSON.stringify({
		providers: {
			legacy: { baseUrl: `http://127.0.0.1:${modelPort}/v1`, api: "openai-completions", apiKey: "legacy", models: [{ id: "legacy-1", reasoning: true }] },
		},
	});
	writeFileSync(join(agentDir, "models.json"), canonicalModels);
	writeFileSync(join(agentDir, "settings.json"), canonicalSettings);
	writeFileSync(join(agentDir, "auth.json"), canonicalAuth);
	if (options.agentState !== undefined) writeFileSync(join(agentDir, "state.json"), JSON.stringify(options.agentState));
	if (options.mcpServers !== undefined) writeFileSync(join(agentDir, "mcp.json"), JSON.stringify({ mcpServers: options.mcpServers }));
	for (const [path, content] of Object.entries(options.agentFiles ?? {})) {
		mkdirSync(dirname(join(agentDir, path)), { recursive: true });
		writeFileSync(join(agentDir, path), content);
	}
	writeFileSync(join(legacyAgentDir, "models.json"), legacyModels);
	writeFileSync(join(legacyAgentDir, "settings.json"), legacySettings);
	writeFileSync(join(legacyAgentDir, "auth.json"), legacyAuth);

	const procs: Subprocess<"ignore", "pipe", "pipe">[] = [];
	const drains = new Map<Subprocess<"ignore", "pipe", "pipe">, Promise<void>>();
	const drainedProcesses = new Set<Subprocess<"ignore", "pipe", "pipe">>();
	const processOutput: string[] = [];
	const outputWaiters: { pattern: RegExp; resolve: () => void }[] = [];
	const recordOutput = (text: string) => {
		processOutput.push(text);
		const all = processOutput.join("");
		for (const waiter of [...outputWaiters]) {
			if (waiter.pattern.test(all)) {
				outputWaiters.splice(outputWaiters.indexOf(waiter), 1);
				waiter.resolve();
			}
		}
	};
	let q03Output = "";
	const recordQ03Output = (text: string) => {
		q03Output = (q03Output + text).slice(-16_384);
		let newline = q03Output.indexOf("\n");
		while (newline >= 0) {
			const line = q03Output.slice(0, newline);
			q03Output = q03Output.slice(newline + 1);
			if (line.startsWith("Q03_SDK_SHAPE ")) {
				try {
					const value: unknown = JSON.parse(line.slice("Q03_SDK_SHAPE ".length));
					if (value !== null && typeof value === "object" &&
						typeof Reflect.get(value, "toolCount") === "number" &&
						typeof Reflect.get(value, "customServer") === "boolean") {
						const phase = Reflect.get(value, "phase");
						const status = Reflect.get(value, "customStatus");
						const attachmentTool = Reflect.get(value, "attachmentTool");
						const controlStatus: unknown = Reflect.get(value, "controlStatus");
						const callers: unknown = Reflect.get(value, "callers");
						const observedAt: unknown = Reflect.get(value, "observedAt");
						const safeCallers = Array.isArray(callers) ? callers.filter((name: unknown) =>
							typeof name === "string" && ["session-stream.js", "session-registry.js", "auth-attempt.js", "stream.js"].includes(name)) : undefined;
						recordOutput(`Q03_SDK_SHAPE ${JSON.stringify({ toolCount: Reflect.get(value, "toolCount"),
							customServer: Reflect.get(value, "customServer"),
							...(safeCallers === undefined ? {} : { callers: safeCallers }),
							...(typeof observedAt === "number" && Number.isSafeInteger(observedAt) ? { observedAt } : {}),
							...(phase === "control-init" && (controlStatus === "resolved" || controlStatus === "rejected") ? { phase, controlStatus } : {}),
							...(phase === "init" ? { phase, attachmentTool: attachmentTool === true,
								customStatus: typeof status === "string" && ["connected", "failed", "pending", "needs-auth", "disabled"].includes(status) ? status : "other" } : {}) })}\n`);
					} else recordOutput("Q03_SDK_SHAPE_INVALID\n");
				} catch (error) {
					if (!(error instanceof SyntaxError)) throw error;
					recordOutput("Q03_SDK_SHAPE_INVALID\n");
				}
			}
			newline = q03Output.indexOf("\n");
		}
	};
	let omo: OmoClient | null = null;
	let bridgeEnded = false;
	let stopPromise: Promise<void> | undefined;
	const stop = (): Promise<void> => {
		if (stopPromise !== undefined) return stopPromise;
		stopPromise = (async () => {
			const errors: unknown[] = [];
			// After stopBridge() the client can still say "ready" until its close event arrives.
			if (!bridgeEnded && omo?.currentStatus === "ready") {
				try {
					const client = omo;
					const listed = await within(client.command<{
						sessions: { sessionId: string; sessionPath: string; cwd: string }[];
					}>("list_sessions", { include_workers: true }), "list harness sessions", 10_000);
					await within(Promise.all(listed.sessions.map(async (session) => {
						// The gateway may own the only attachment. list_sessions alone
						// does not authorize close_session on this harness connection.
						const attached = await client.command<{ sessionId: string }>("open_session", {
							sessionPath: session.sessionPath, cwd: session.cwd,
						});
						await client.command("close_session", { sessionId: attached.sessionId });
					})), "attach and close harness sessions", 30_000);
				} catch (error) {
					errors.push(error);
				}
			}
			omo?.stop();
			let ownedStopped = false;
			let cleanupAttempted = false;
			// Improvement 517: the engine takes seconds to shut down in order, and its home is deleted right after, so it is killed once the
			// bridge has ended. A Q03 host talks to a real account and is still asked first.
			const how = options.q03 ? ["--stop"] : options.engineEndsItself ? ["--wait", "30"] : ["--kill"];
			const stopOwned = async () => {
				cleanupAttempted = true;
				// The exact fixture cwd identifies detached children without matching unrelated processes.
				const cleanup = Bun.spawn(["python3", join(ROOT, "test/fixtures/owned-processes.py"), root, ...how], {
					stdout: "pipe", stderr: "pipe",
				});
				const [code, stdout, stderr] = await Promise.all([
					cleanup.exited, new Response(cleanup.stdout).text(), new Response(cleanup.stderr).text(),
				]);
				if (!options.q03) processOutput.push(`[owned-cleanup] ${stdout}${stderr}`);
				if (code !== 0) throw new Error(options.q03 ? `owned fixture cleanup failed (${code})` : `owned fixture cleanup failed (${code}): ${stderr}`);
				ownedStopped = true;
			};
			// A pipe can fail while the processes are still being ended, so its error is taken from the start.
			const drained = procs.map((proc) => within(drains.get(proc) ?? Promise.resolve(), `owned process ${proc.pid} descendant drain`, 60_000)
				.catch((error: unknown) => { errors.push(error); }));
			for (const proc of [...procs].reverse()) {
				try {
					if (proc.exitCode === null) proc.kill("SIGTERM");
					await within(proc.exited, `owned process ${proc.pid} exit`, 30_000);
					// A detached Q03 host can retain the bridge pipe after the bridge exits.
					if (options.q03 && !cleanupAttempted) await stopOwned();
				} catch (error) {
					errors.push(error);
				}
			}
			if (!cleanupAttempted) {
				try { await stopOwned(); } catch (error) { errors.push(error); }
			}
			await Promise.all(drained);
			// Preserve diagnostics outside disposable infrastructure before removal.
			// Never archive credentials or delete another harness's root.
			const evidenceDir = options.q03 ? undefined : options.evidenceDir ?? process.env.ZGW_TEST_EVIDENCE_DIR;
			let archiveFailed = false;
			if (evidenceDir) {
				const archive = join(evidenceDir, basename(root));
				try {
					mkdirSync(archive, { recursive: true });
					if (existsSync(sessionDir)) cpSync(sessionDir, join(archive, "sessions"), { recursive: true });
					if (existsSync(fakeModelLog)) cpSync(fakeModelLog, join(archive, "fake-model.jsonl"));
					writeFileSync(join(archive, "process.log"), processOutput.join(""));
				} catch (error) { archiveFailed = true; errors.push(error); }
			}
			// A read error is still reported, but is not a reason to retain a stopped fixture.
			// A process/drain timeout is different: keep its ownership data for recovery.
			if (!archiveFailed && ownedStopped && procs.every((proc) => (proc.exitCode !== null || proc.signalCode !== null) && drainedProcesses.has(proc))) {
				if (options.cleanupRoot) await options.cleanupRoot(root);
				else rmSync(root, { recursive: true, force: true });
			}
			if (errors.length === 0 && existsSync(root)) errors.push(new Error(`contract harness folder left behind: ${basename(root)}`));
			if (errors.length > 0) throw new AggregateError(errors, "contract harness teardown failed");
		})();
		return stopPromise;
	};

	// Bug 756: the engine always gets an address of this test, never the gateway installed on this Mac.
	const gateway = options.workUrl === undefined ? startRefusingGateway() : { url: options.workUrl, close: async () => {} };
	let ended: Promise<void> | undefined;
	const stopAll = (): Promise<void> => ended ??= (async () => {
		const errors: unknown[] = [];
		for (const end of [stop, gateway.close]) await end().catch((error: unknown) => { errors.push(error); });
		if (errors.length > 0) throw errors.length === 1 ? errors[0] : new AggregateError(errors, "contract harness teardown failed");
	})();

	try {
		if (!options.q03) {
			const fake = Bun.spawn(["bun", options.modelFixture ?? join(ROOT, "test/fixtures/fake-model.ts")], {
				env: { ...process.env, FAKE_MODEL_PORT: String(modelPort), FAKE_MODEL_LOG: fakeModelLog },
				stdin: "ignore",
				stdout: "pipe",
				stderr: "pipe",
			});
			procs.push(fake);
			const fakeMonitor = waitForLine(fake, /fake model listening/, "fake model", 10_000, (text) => processOutput.push(`[fake-model] ${text}`));
			drains.set(fake, fakeMonitor.drained.finally(() => { drainedProcesses.add(fake); }));
			await fakeMonitor.ready;
		}
		if (fakeAuthPort !== undefined) {
			const gate = Bun.spawn(["bun", join(ROOT, "test/fixtures/fake-oauth-provider.ts")], {
				env: { ...process.env, FAKE_AUTH_PORT: String(fakeAuthPort), FAKE_AUTH_UPSTREAM: `http://127.0.0.1:${modelPort}`, FAKE_AUTH_LOG: fakeAuthLog },
				stdin: "ignore",
				stdout: "pipe",
				stderr: "pipe",
			});
			procs.push(gate);
			const gateMonitor = waitForLine(gate, /fake auth gate listening/, "fake auth gate", 10_000, (text) => processOutput.push(`[fake-auth] ${text}`));
			drains.set(gate, gateMonitor.drained.finally(() => { drainedProcesses.add(gate); }));
			await gateMonitor.ready;
		}

		const bridgePort = freePort();
		const inheritedBridgeEnv = options.q03 ? isolatedQ03Environment(options.inheritedEnv ?? process.env) :
			isolatedBridgeEnvironment(options.inheritedEnv ?? process.env);
		const bridgeEnv: Record<string, string | undefined> = {
			...(fakeAuthPort === undefined ? inheritedBridgeEnv : {
				...await withoutProviderCredentials(inheritedBridgeEnv, options.omoBin ?? omoUnderTest()),
				ZGW_FAKE_AUTH_URL: `http://127.0.0.1:${fakeAuthPort}`,
				ZGW_FAKE_AUTH_STATE: join(root, "fake-auth-state.json"),
			}),
			HOME: userHome,
			ZGW_HOME: home,
			ZIGMINI_HOME: home,
			ZGW_OMO_PORT: String(bridgePort),
			OMO_MEMORY_HOME: join(root, "omo-memory"),
			ZGW_OMO_BIN: options.omoBin ?? omoUnderTest(),
			ZGW_WORK_URL: gateway.url,
			// Without a gateway the git check must find none, too: an answer it cannot use, as the refusing one gives, refuses every commit.
			ZGW_PORT: String(options.gatewayPort ?? (options.workUrl === undefined ? freePort() : new URL(gateway.url).port)),
		};
		if (options.q03) {
			const wrapper = join(root, "q03-omo");
			const launch = '"$ATTACHMENT_Q03_BUN" --preload "$ATTACHMENT_Q03_PRELOAD" "$ATTACHMENT_Q03_CLI" --extension "$ATTACHMENT_Q03_PLUGIN" "$@"';
			const profile = options.q03.hostNetworkSandbox
				? q03HostNetworkProfile(root, options.q03.hostNetworkSandbox.allowedTcpPort)
				: undefined;
			if (profile !== undefined) {
				const bin = join(root, "q03-process-bin");
				const socket = join(root, "q03-ps.sock");
				const token = randomBytes(32).toString("hex");
				mkdirSync(bin, { mode: 0o700 });
				const proxy = join(bin, "ps");
				cpSync(join(ROOT, "test/fixtures/attachments/runtime/q03-ps-proxy.py"), proxy);
				chmodSync(proxy, 0o755);
				const broker = Bun.spawn([
					"/Library/Developer/CommandLineTools/usr/bin/python3",
					join(ROOT, "test/fixtures/attachments/runtime/q03-ps-broker.py"), socket,
				], {
					cwd: root,
					env: {
						HOME: userHome, TMPDIR: root, PATH: "/usr/bin:/bin", LANG: "C",
						ATTACHMENT_Q03_PS_ROOT: root, ATTACHMENT_Q03_PS_TOKEN: token,
					},
					stdin: "ignore", stdout: "pipe", stderr: "pipe",
				});
				procs.push(broker);
				const ready = waitForLine(broker, /Q03_PS_BROKER_READY/, "Q03 ps broker", 10_000,
					(text) => { if (text.trim()) processOutput.push("[Q03 ps broker output]"); });
				drains.set(broker, ready.drained.finally(() => { drainedProcesses.add(broker); }));
				await ready.ready;
				bridgeEnv.PATH = `${bin}:${bridgeEnv.PATH ?? "/usr/bin:/bin"}`;
				bridgeEnv.TZ = "UTC";
				bridgeEnv.ATTACHMENT_Q03_PS_SOCKET = socket;
				bridgeEnv.ATTACHMENT_Q03_PS_TOKEN = token;
				if (options.q03.hostNetworkSandbox?.sdkBroker) {
					const sdkSocket = join(root, "q03-sdk.sock");
					const sdkToken = randomBytes(32).toString("hex");
					const sdkBinary = join(options.q03.candidateRoot, "node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude");
					let sdkProfile: string | undefined;
					const profileProbe = createQ03Spawner(sdkBinary, root, options.q03.relayOrigin, options.q03.protectedHome,
						(_command, args) => { sdkProfile = args[1]; return undefined; });
					profileProbe({
						command: sdkBinary, args: [], cwd: root,
						env: { HOME: root, ANTHROPIC_BASE_URL: options.q03.relayOrigin }, signal: new AbortController().signal,
					});
					if (!sdkProfile) throw new Error("q03_sdk_profile_unavailable");
					const sdkBroker = Bun.spawn([
						"/Library/Developer/CommandLineTools/usr/bin/python3",
						join(ROOT, "test/fixtures/attachments/runtime/q03-sdk-broker.py"), sdkSocket,
					], {
						cwd: root,
						env: {
							HOME: userHome, TMPDIR: root, PATH: "/usr/bin:/bin", LANG: "C",
							ATTACHMENT_Q03_SDK_ROOT: root, ATTACHMENT_Q03_SDK_BINARY: realpathSync(sdkBinary),
							ATTACHMENT_Q03_SDK_RELAY: options.q03.relayOrigin,
							ATTACHMENT_Q03_SDK_PROFILE: sdkProfile, ATTACHMENT_Q03_SDK_TOKEN: sdkToken,
						},
						stdin: "ignore", stdout: "pipe", stderr: "pipe",
					});
					procs.push(sdkBroker);
					const sdkReady = waitForLine(sdkBroker, /Q03_SDK_BROKER_READY/, "Q03 SDK broker", 10_000,
						(text) => { if (text.trim()) processOutput.push("[Q03 SDK broker output]"); });
					drains.set(sdkBroker, sdkReady.drained.finally(() => { drainedProcesses.add(sdkBroker); }));
					await sdkReady.ready;
					bridgeEnv.ATTACHMENT_Q03_SDK_SOCKET = sdkSocket;
					bridgeEnv.ATTACHMENT_Q03_SDK_TOKEN = sdkToken;
					bridgeEnv.ATTACHMENT_Q03_SDK_PROXY = join(ROOT, "test/fixtures/attachments/runtime/q03-sdk-proxy.py");
				}
			}
			writeFileSync(wrapper, `#!/bin/sh\nexec ${profile ? '"/usr/bin/sandbox-exec" -p "$ATTACHMENT_Q03_HOST_NETWORK_PROFILE" ' : ""}${launch}\n`);
			chmodSync(wrapper, 0o700);
			Object.assign(bridgeEnv, {
				ZGW_OMO_BIN: wrapper,
				ATTACHMENT_Q03_BUN: process.execPath,
				ATTACHMENT_Q03_CORE: join(options.q03.candidateRoot, "node_modules/@code-yeongyu/senpi/dist/core"),
				ATTACHMENT_Q03_CLI: join(options.q03.candidateRoot, "node_modules/@code-yeongyu/senpi/dist/cli.js"),
				ATTACHMENT_Q03_PLUGIN: join(options.q03.candidateRoot, "node_modules/omo-ai/plugin"),
				ATTACHMENT_Q03_PRELOAD: join(ROOT, "test/fixtures/attachments/runtime/live-q03-preload.ts"),
				ATTACHMENT_Q03_AUTH_PATH: options.q03.authPath,
				ATTACHMENT_Q03_RELAY_ORIGIN: options.q03.relayOrigin,
				ATTACHMENT_Q03_CLAUDE_BIN: join(options.q03.candidateRoot, "node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude"),
				ATTACHMENT_Q03_HOST_ROOT: root,
				ATTACHMENT_Q03_PROTECTED_HOME: options.q03.protectedHome,
				...(profile === undefined ? {} : { ATTACHMENT_Q03_HOST_NETWORK_PROFILE: profile }),
				CLAUDE_CODE_EXECUTABLE: join(options.q03.candidateRoot, "node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude"),
			});
		}
		delete bridgeEnv.ZGW_OMO_AGENT_DIR;
		delete bridgeEnv.ZGW_OMO_SESSION_DIR;
		if (options.agentDirMode !== "default") bridgeEnv.ZGW_OMO_AGENT_DIR = agentDir;
		const bridge = Bun.spawn(["bun", join(ROOT, "host/omo-bridge/bridge.ts")], {
			// OMO_MEMORY_HOME keeps omo's memory (one folder per session cwd: work, s1, s2, ...) inside the temp home;
			// without it every run left a dozen folders in the real ~/.omo/memory/agents.
			env: bridgeEnv,
			stdin: "ignore",
			stdout: "pipe",
			stderr: "pipe",
		});
		procs.push(bridge);
		const bridgeMonitor = waitForLine(
			bridge,
			/omo bridge: ws:\/\//,
			"omo bridge",
			90_000,
			(text) => { if (options.q03) recordQ03Output(text); else recordOutput(`[bridge] ${text}`); },
			options.injectedBridgeStdoutReadFailure,
		);
		drains.set(bridge, bridgeMonitor.drained.finally(() => { drainedProcesses.add(bridge); }));
		await bridgeMonitor.ready;

		const events: OmoEvent[] = [];
		const waiters: { pred: (e: OmoEvent) => boolean; resolve: (e: OmoEvent) => void }[] = [];
		const token = readFileSync(join(home, "secrets", "omo-ws-token"), "utf8").trim();
		const ready = Promise.withResolvers<void>();
		omo = new OmoClient(`ws://127.0.0.1:${bridgePort}`, token, {
			onEvent: (e) => {
				events.push(e);
				options.onEvent?.(e);
				for (const w of [...waiters]) {
					if (w.pred(e)) {
						waiters.splice(waiters.indexOf(w), 1);
						w.resolve(e);
					}
				}
			},
			onStatus: (s: OmoStatus, detail?: string) => {
				if (s === "ready") ready.resolve();
				else if (detail) ready.reject(new Error(`omo connect failed: ${detail}`));
			},
		});
		omo.start();
		await ready.promise;

		const waitForEvent = (label: string, pred: (e: OmoEvent) => boolean, timeoutMs = 30_000): Promise<OmoEvent> => {
			const hit = events.find(pred);
			if (hit) return Promise.resolve(hit);
			return new Promise((resolve, reject) => {
				const timer = setTimeout(() => reject(new Error(`timeout waiting for ${label}; saw: ${events.map((e) => e.type).join(",")}`)), timeoutMs);
				waiters.push({
					pred,
					resolve: (e) => {
						clearTimeout(timer);
						resolve(e);
					},
				});
			});
		};
		const fakeModelRequests = () =>
			(existsSync(fakeModelLog) ? readFileSync(fakeModelLog, "utf8") : "")
				.trim()
				.split("\n")
				.filter(Boolean)
				.map((l) => JSON.parse(l) as ReturnType<Harness["fakeModelRequests"]>[number]);

		const stopBridge = async (proc: Subprocess) => {
			if (proc.exitCode === null) proc.kill("SIGTERM");
			await within(proc.exited, `bridge ${proc.pid} exit`, 30_000);
		};
		const spawnBridge = async (env: Readonly<Record<string, string>>, label: string) => {
			const port = Number(env.ZGW_OMO_PORT ?? freePort());
			const extra = Bun.spawn(["bun", join(ROOT, "host/omo-bridge/bridge.ts")], {
				env: { ...bridgeEnv, ...env, ZGW_OMO_PORT: String(port) }, stdin: "ignore", stdout: "pipe", stderr: "pipe",
			});
			procs.push(extra);
			const monitor = waitForLine(extra, /omo bridge: ws:\/\//, label, 90_000, (text) => recordOutput(`[${label}] ${text}`));
			drains.set(extra, monitor.drained.finally(() => { drainedProcesses.add(extra); }));
			// A bridge that refuses to start (a draining slot) exits; that is an answer here, not a startup failure.
			await Promise.race([monitor.ready.catch(() => undefined), extra.exited]);
			return { url: `ws://127.0.0.1:${port}`, exited: extra.exited, stop: () => stopBridge(extra) };
		};
		const waitForOutput = (pattern: RegExp, label: string, timeoutMs = 60_000): Promise<void> => {
			if (pattern.test(processOutput.join(""))) return Promise.resolve();
			return within(new Promise<void>((resolve) => { outputWaiters.push({ pattern, resolve }); }), label, timeoutMs);
		};
		return {
			home,
			agentDir,
			legacyAgentDir,
			workDir,
			sessionDir,
			fakeModelLog,
			fakeModelUrl: `http://127.0.0.1:${modelPort}`,
			canonicalAuth,
			legacySettings,
			legacyAuth,
			url: `ws://127.0.0.1:${bridgePort}`,
			token,
			omo,
			events,
			waitForEvent,
			fakeModelRequests,
			processLog: () => processOutput.join(""),
			fakeAuthRequests: () =>
				(existsSync(fakeAuthLog) ? readFileSync(fakeAuthLog, "utf8") : "")
					.trim()
					.split("\n")
					.filter(Boolean)
					.map((l) => JSON.parse(l) as ReturnType<Harness["fakeAuthRequests"]>[number]),
			spawnBridge,
			stopBridge: async () => {
				await stopBridge(bridge);
				bridgeEnded = true;
			},
			waitForOutput,
			stop: stopAll,
		};
	} catch (error) {
		try { await stopAll(); }
		catch (cleanup) { throw new AggregateError([error, cleanup], "harness startup and cleanup failed"); }
		throw error;
	}
}

/**
 * The omo these tests exercise: ZGW_OMO_BIN (a candidate from ./check-omo.sh), else the built contract engine
 * (bug 339, test/fixtures/contract-engine.ts). The bridge started by the harness gets the same one.
 */
export { omoUnderTest };

/** The upstream omo version, as src/engine/compat.json pins it (an engine zigmini builds prints 5.1.188-zigmini.0.0.1-beta, or 5.1.188-zgw.1 before it had a version), and the senpi version the engine tells. */
export function installedVersions(): { omo: string; senpi: string } {
	const out = Bun.spawnSync([omoUnderTest(), "--version"]).stdout.toString();
	const m = /omo\s+(\S+)\s+\(engine:\s*senpi\s+([^)\s]+)\)/.exec(out);
	if (!m) throw new Error(`unrecognised omo --version output: ${out}`);
	return { omo: (m[1] as string).replace(/-(?:zgw|zigmini)\..+$/, ""), senpi: m[2] as string };
}

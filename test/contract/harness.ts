import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { Subprocess } from "bun";
import { OmoClient, type OmoEvent, type OmoStatus } from "../../src/omo/client.ts";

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
		count: number;
		roles: string[];
		userMessages: string[];
		system: string;
		customTypes: (string | null)[];
		workUpdateNotificationIds: string[];
		tools: string[];
	}[];
	processLog(): string;
	/** Improvement 77: one more bridge on the same home (a runtime slot); it is stopped with the harness. */
	spawnBridge(env: Readonly<Record<string, string>>, label: string): Promise<{ readonly url: string; readonly exited: Promise<number> }>;
	/** Resolves when any harness process prints a line matching `pattern` (already printed output counts). */
	waitForOutput(pattern: RegExp, label: string, timeoutMs?: number): Promise<void>;
	stop(): Promise<void>;
}

export interface HarnessOptions {
	/** Browser QA can move its stopped temporary root to Trash instead of deleting it. */
	readonly cleanupRoot?: (root: string) => Promise<void>;
	/** Copy a candidate registry model's full production geometry into the HTTP fake. */
	readonly modelGeometry?: { readonly contextWindow: number; readonly maxTokens: number };
	/** Recovery tests must switch between different real model budgets. */
	readonly secondModelGeometry?: { readonly contextWindow: number; readonly maxTokens: number };
	readonly compactionSettings?: Readonly<Record<string, unknown>>;
	/** Explicit old generation for a package-transition fixture. */
	readonly omoBin?: string;
	/** Independent deterministic provider fixture; does not alter the shared inbox model. */
	readonly modelFixture?: string;
	/** Fake model reasoning capabilities, loaded before the native host starts. */
	readonly thinkingLevelMap?: Readonly<Record<string, string | null>>;
	/** Durable evidence location outside the disposable fixture root. */
	readonly evidenceDir?: string;
	readonly agentDirMode?: "default" | "override";
	readonly extensions?: readonly string[];
	/** OMO `askUser.timeoutMinutes` (minimum 1) for question-timeout fixtures. */
	readonly askUserTimeoutMinutes?: number;
	readonly workUrl?: string;
	readonly onEvent?: (event: OmoEvent) => void;
	/** Test-owned environment presented to the isolated bridge; the caller environment is never mutated. */
	readonly inheritedEnv?: Readonly<Record<string, string | undefined>>;
	/** Test-only fault injection for the bridge stdout reader. */
	readonly injectedBridgeStdoutReadFailure?: Promise<never>;
}

const RPC_CONTROL_ENV = /^(?:[A-Z][A-Z0-9]*_)?RPC_(?:HOST|SOCKET|SESSION)_/;

export function isolatedBridgeEnvironment(inherited: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> {
	const env = { ...inherited };
	for (const key of Object.keys(env)) {
		if (RPC_CONTROL_ENV.test(key)) delete env[key];
	}
	return env;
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
	// gateway-data/ marks ZGW_HOME as a legacy-layout home (src/runtime/paths.ts), so the bridge keeps omo-agent/sessions.
	for (const dir of [agentDir, legacyAgentDir, workDir, sessionDir, userHome, join(home, "gateway-data")]) mkdirSync(dir, { recursive: true });

	const modelPort = freePort();
	const canonicalModels = JSON.stringify({
		providers: {
			[FAKE_PROVIDER]: {
				baseUrl: `http://127.0.0.1:${modelPort}/v1`,
				api: "openai-completions",
				apiKey: "fake",
				models: [FAKE_MODEL, SECOND_FAKE_MODEL].map((id) => ({
					id, reasoning: true,
					...(options.modelGeometry === undefined ? {} : {
						contextWindow: options.modelGeometry.contextWindow, maxTokens: options.modelGeometry.maxTokens,
					}),
					...(id === SECOND_FAKE_MODEL ? options.secondModelGeometry ?? {} : {}),
					...(options.thinkingLevelMap === undefined ? {} : { thinkingLevelMap: options.thinkingLevelMap }),
				})),
			},
		},
	});
	const canonicalSettings = JSON.stringify({
		defaultProvider: FAKE_PROVIDER,
		defaultModel: FAKE_MODEL,
		permissionPreset: "read-only",
		...(options.compactionSettings === undefined ? {} : { compaction: options.compactionSettings }),
		// Bug 63: MCP servers (bundled grep_app/context7 over the network, local ast_grep) register their tools at an
		// uncontrolled time after the session binds, and OMO aborts any in-flight compaction on that tool change
		// (agent-session.js setActiveToolsByName). No contract test uses MCP; senpi docs/mcp.md "Disabling MCP entirely".
		disabledBuiltinExtensions: ["mcp"],
		...(options.extensions === undefined ? {} : { extensions: options.extensions }),
		...(options.askUserTimeoutMinutes === undefined ? {} : { askUser: { timeoutMinutes: options.askUserTimeoutMinutes } }),
	});
	const canonicalAuth = JSON.stringify({ [FAKE_PROVIDER]: { type: "api_key", key: "canonical-key" } });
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
	let omo: OmoClient | null = null;
	let stopPromise: Promise<void> | undefined;
	const stop = (): Promise<void> => {
		if (stopPromise !== undefined) return stopPromise;
		stopPromise = (async () => {
			const errors: unknown[] = [];
			if (omo?.currentStatus === "ready") {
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
			for (const proc of [...procs].reverse()) {
				try {
					if (proc.exitCode === null) proc.kill("SIGTERM");
					await within(proc.exited, `owned process ${proc.pid} exit`, 30_000);
					const drained = drains.get(proc);
					if (drained !== undefined) await within(drained, `owned process ${proc.pid} descendant drain`, 30_000);
				} catch (error) {
					errors.push(error);
				}
			}
			let ownedStopped = false;
			try {
				// Native helpers (including the LSP daemon) can detach and rename
				// their process title. Their fixture cwd is still an ownership proof.
				const cleanup = Bun.spawn(["python3", join(ROOT, "test/fixtures/owned-processes.py"), root, "--stop"], {
					stdout: "pipe", stderr: "pipe",
				});
				const [code, stdout, stderr] = await Promise.all([
					cleanup.exited, new Response(cleanup.stdout).text(), new Response(cleanup.stderr).text(),
				]);
				processOutput.push(`[owned-cleanup] ${stdout}${stderr}`);
				if (code !== 0) throw new Error(`owned fixture cleanup failed (${code}): ${stderr}`);
				ownedStopped = true;
			} catch (error) { errors.push(error); }
			// Preserve diagnostics outside disposable infrastructure before removal.
			// Never archive credentials or delete another harness's root.
			const evidenceDir = options.evidenceDir ?? process.env.ZGW_TEST_EVIDENCE_DIR;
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
			if (errors.length > 0) throw new AggregateError(errors, "contract harness teardown failed");
		})();
		return stopPromise;
	};

	try {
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

		const bridgePort = freePort();
		const bridgeEnv: Record<string, string | undefined> = {
			...isolatedBridgeEnvironment(options.inheritedEnv ?? process.env),
			HOME: userHome,
			ZGW_HOME: home,
			ZIGMINI_HOME: home,
			ZGW_OMO_PORT: String(bridgePort),
			OMO_MEMORY_HOME: join(root, "omo-memory"),
			ZGW_OMO_BIN: options.omoBin ?? omoUnderTest(),
			...(options.workUrl === undefined ? {} : { ZGW_WORK_URL: options.workUrl }),
		};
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
			(text) => recordOutput(`[bridge] ${text}`),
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
			return { url: `ws://127.0.0.1:${port}`, exited: extra.exited };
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
			spawnBridge,
			waitForOutput,
			stop,
		};
	} catch (error) {
		try { await stop(); }
		catch (cleanup) { throw new AggregateError([error, cleanup], "harness startup and cleanup failed"); }
		throw error;
	}
}

/**
 * The omo these tests exercise: ZGW_OMO_BIN (a candidate from ./check-omo.sh), else the gateway's pinned omo,
 * else the omo on PATH. The bridge started by the harness gets the same one.
 */
export function omoUnderTest(): string {
	if (process.env.ZGW_OMO_BIN) return process.env.ZGW_OMO_BIN;
	const pinned = join(process.env.HOME ?? ".", ".zigmini-gateway", "omo", "current", "node_modules", ".bin", "omo");
	return existsSync(pinned) ? pinned : "omo";
}

export function installedVersions(): { omo: string; senpi: string } {
	const out = Bun.spawnSync([omoUnderTest(), "--version"]).stdout.toString();
	const m = /omo\s+(\S+)\s+\(engine:\s*senpi\s+([^)\s]+)\)/.exec(out);
	if (!m) throw new Error(`unrecognised omo --version output: ${out}`);
	return { omo: m[1] as string, senpi: m[2] as string };
}

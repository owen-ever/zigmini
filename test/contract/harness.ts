import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
	fakeModelRequests(): { count: number; tools: string[] }[];
	processOutput(): string;
	stop(): Promise<void>;
}

export interface HarnessOptions {
	readonly agentDirMode?: "default" | "override";
	readonly modelFixture?: string;
	readonly extensions?: readonly string[];
	readonly onEvent?: (event: OmoEvent) => void;
}

function freePort(): number {
	const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
	const port = probe.port as number;
	probe.stop(true);
	return port;
}

const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];

// Keeps draining both pipes for the life of the process (a full pipe would block omo) and resolves once `pattern` appears.
// The bridge's omo child inherits these pipes, so stop() cancels the readers instead of waiting for every holder to exit.
function waitForLine(
	proc: Subprocess<"ignore", "pipe", "pipe">,
	pattern: RegExp,
	label: string,
	timeoutMs: number,
	capture?: (text: string) => void,
): Promise<void> {
	const decoder = new TextDecoder();
	let seen = "";
	const ready = Promise.withResolvers<void>();
	const drain = async (stream: ReadableStream<Uint8Array>): Promise<void> => {
		const reader = stream.getReader();
		readers.push(reader);
		for (;;) {
			const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
			if (done) return;
			const text = decoder.decode(value);
			capture?.(text);
			seen = (seen + text).slice(-20_000);
			if (pattern.test(seen)) ready.resolve();
		}
	};
	void Promise.all([drain(proc.stdout), drain(proc.stderr)]).then(() => ready.reject(new Error(`${label} exited before ready. output:\n${seen.slice(-2000)}`)));
	const timer = setTimeout(() => ready.reject(new Error(`${label} not ready within ${timeoutMs}ms. output:\n${seen.slice(-2000)}`)), timeoutMs);
	return ready.promise.finally(() => clearTimeout(timer));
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
	for (const dir of [agentDir, legacyAgentDir, workDir, sessionDir, userHome]) mkdirSync(dir, { recursive: true });

	const modelPort = freePort();
	const canonicalModels = JSON.stringify({
		providers: {
			[FAKE_PROVIDER]: {
				baseUrl: `http://127.0.0.1:${modelPort}/v1`,
				api: "openai-completions",
				apiKey: "fake",
				models: [
					{ id: FAKE_MODEL, reasoning: true },
					{ id: SECOND_FAKE_MODEL, reasoning: true },
				],
			},
		},
	});
	const canonicalSettings = JSON.stringify({
		defaultProvider: FAKE_PROVIDER,
		defaultModel: FAKE_MODEL,
		permissionPreset: "read-only",
		...(options.extensions === undefined ? {} : { extensions: options.extensions }),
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
	let processOutput = "";
	const capture = (text: string): void => {
		processOutput = (processOutput + text).slice(-40_000);
	};
	let omo: OmoClient | null = null;
	const stop = async (): Promise<void> => {
		omo?.stop();
		for (const p of procs.reverse()) {
			p.kill("SIGTERM");
			await p.exited;
		}
		for (const r of readers.splice(0)) await r.cancel().catch(() => {});
		const cleanup = Bun.spawn(["python3", join(ROOT, "test/fixtures/owned-processes.py"), root, "--stop"], {
			stdin: "ignore",
			stdout: "pipe",
			stderr: "pipe",
		});
		const [code, stdout, stderr] = await Promise.all([
			cleanup.exited,
			new Response(cleanup.stdout).text(),
			new Response(cleanup.stderr).text(),
		]);
		capture(`[owned-cleanup] ${stdout}${stderr}`);
		if (code !== 0) throw new Error(`owned fixture cleanup failed (${code}): ${stderr}`);
		rmSync(root, { recursive: true, force: true });
	};

	try {
		const fake = Bun.spawn(["bun", options.modelFixture ?? join(ROOT, "test/fixtures/fake-model.ts")], {
			env: { ...process.env, FAKE_MODEL_PORT: String(modelPort), FAKE_MODEL_LOG: fakeModelLog },
			stdin: "ignore",
			stdout: "pipe",
			stderr: "pipe",
		});
		procs.push(fake);
		await waitForLine(fake, /fake model listening/, "fake model", 10_000, capture);

		const bridgePort = freePort();
		const bridgeEnv: Record<string, string | undefined> = {
			...process.env,
			HOME: userHome,
			ZGW_HOME: home,
			ZGW_OMO_PORT: String(bridgePort),
			OMO_MEMORY_HOME: join(root, "omo-memory"),
			ZGW_OMO_BIN: omoUnderTest(),
		};
		delete bridgeEnv.ZGW_OMO_AGENT_DIR;
		delete bridgeEnv.ZGW_OMO_SESSION_DIR;
		for (const key of Object.keys(bridgeEnv)) {
			if (key.startsWith("SENPI_RPC_HOST_")) delete bridgeEnv[key];
		}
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
		await waitForLine(bridge, /omo bridge: ws:\/\//, "omo bridge", 90_000, capture);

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
				.map((l) => JSON.parse(l) as { count: number; tools: string[] });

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
			processOutput: () => processOutput,
			stop,
		};
	} catch (error) {
		await stop();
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

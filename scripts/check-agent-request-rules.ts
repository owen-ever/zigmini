/**
 * Provider-boundary probe; no dependencies, no default engine, no implicit live calls.
 *
 * bun scripts/check-agent-request-rules.ts --engine <candidate-root>
 * bun scripts/check-agent-request-rules.ts --engine <candidate-root> \
 *   --list-models --shared-auth <shared-auth-path>
 * bun scripts/check-agent-request-rules.ts --engine <candidate-root> --live \
 *   --shared-auth <shared-auth-path> [--gpt-model <id>] [--claude-model <id>]
 *
 * Candidate root contains node_modules/@code-yeongyu/senpi and
 * node_modules/@earendil-works/pi-ai. The candidate is imported, never patched.
 * Mock mode denies network and replaces only fetch and the SDK query boundaries.
 * Live mode runs exactly GPT/Claude x ko/en, once each, in separate isolated
 * children. Outputs are observations, not a style/compliance certification.
 *
 * This probes ModelRuntime -> onPayload -> provider. The parent separately
 * verifies ExtensionRunner/task-control registration and actual agent-loop use.
 */
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runWorker } from "../test/fixtures/request-rules-provider.ts";
import { MARKER, ProbeFailure, requireProbe } from "../test/fixtures/request-rules-provider-mock.ts";

export interface Cli {
	readonly engine: string;
	readonly live: boolean;
	readonly listModels: boolean;
	readonly sharedAuth?: string;
	readonly gptModel?: string;
	readonly claudeModel?: string;
	readonly worker?: string;
}
function parseCli(args: string[]): Cli {
	const values = new Map<string, string>();
	let live = false;
	let listModels = false;
	for (let i = 0; i < args.length; i++) {
		const name = args[i];
		if (name === "--live") {
			requireProbe(!live, "duplicate_live");
			live = true;
			continue;
		}
		if (name === "--list-models") {
			requireProbe(!listModels, "duplicate_list_models");
			listModels = true;
			continue;
		}
		requireProbe(name && ["--engine", "--shared-auth", "--gpt-model", "--claude-model", "--worker"].includes(name), "unknown_option");
		const value = args[++i];
		requireProbe(value && !value.startsWith("--") && !values.has(name), "missing_or_duplicate_option");
		values.set(name, value);
	}
	const engine = values.get("--engine");
	requireProbe(engine, "required_engine");
	requireProbe(!(live && listModels), "choose_live_or_list_models");
	requireProbe(!(live || listModels) || values.has("--shared-auth"), "shared_auth_required");
	requireProbe(live || listModels || !values.has("--shared-auth"), "mock_must_not_open_shared_auth");
	const worker = values.get("--worker");
	requireProbe(!worker || ["mock", "catalog", "gpt-ko", "gpt-en", "claude-ko", "claude-en"].includes(worker), "invalid_worker");
	requireProbe(!worker || (worker === "catalog" ? listModels : worker === "mock" ? !live && !listModels : live), "worker_mode_mismatch");
	return {
		engine: resolve(engine), live, listModels, worker,
		sharedAuth: values.has("--shared-auth") ? resolve(values.get("--shared-auth") ?? "") : undefined,
		gptModel: values.get("--gpt-model"), claudeModel: values.get("--claude-model"),
	};
}
async function supervise(cli: Cli): Promise<void> {
	const candidate = await realpath(cli.engine);
	// This tool does not write the engine even when pointed at an installed root.
	const workers = cli.listModels ? ["catalog"] : cli.live ? ["gpt-ko", "gpt-en", "claude-ko", "claude-en"] : ["mock"];
	let failed = false;
	let cancelled = false;
	for (const worker of workers) {
		const home = await realpath(await mkdtemp(join(tmpdir(), "request-rules-provider-")));
		const agent = join(home, "agent");
		const cwd = join(home, "work");
		const args = [fileURLToPath(import.meta.url), "--engine", candidate, "--worker", worker];
		if (cli.live && cli.sharedAuth) args.push("--live", "--shared-auth", cli.sharedAuth);
		if (cli.listModels && cli.sharedAuth) args.push("--list-models", "--shared-auth", cli.sharedAuth);
		if (cli.gptModel) args.push("--gpt-model", cli.gptModel);
		if (cli.claudeModel) args.push("--claude-model", cli.claudeModel);
		// Allowlist, not an inherited environment: no host provider keys, SDK config,
		// brand profile, telemetry endpoints or production agent/session directory.
		const env: NodeJS.ProcessEnv = {
			PATH: process.env.PATH, HOME: home, TMPDIR: home, LANG: "en_US.UTF-8",
			XDG_CONFIG_HOME: join(home, "config"), XDG_CACHE_HOME: join(home, "cache"),
			CLAUDE_CONFIG_DIR: join(home, "claude"),
			SENPI_CODING_AGENT_DIR: agent, PI_CODING_AGENT_DIR: agent, OMO_CODING_AGENT_DIR: agent,
			SENPI_OFFLINE: "1", PI_OFFLINE: "1", OMO_OFFLINE: "1",
			SENPI_CLAUDE_SDK_OAUTH_ENABLED: "true",
			SENPI_CLAUDE_SDK_OAUTH_SYSTEM_PROMPT_MODE: "full",
			SENPI_CLAUDE_SDK_OAUTH_SETTING_SOURCES: "",
			SENPI_CLAUDE_SDK_OAUTH_TOKEN_INJECTION: cli.live || cli.listModels ? "oauth-slots" : "ambient",
			SENPI_CLAUDE_SDK_OAUTH_RESUME: "off",
			CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
		};
		if (!cli.live) env.CLAUDE_CODE_EXECUTABLE = process.execPath;
		let child: ReturnType<typeof spawn> | undefined;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let killTimer: ReturnType<typeof setTimeout> | undefined;
		let timedOut = false;
		let records = 0;
		let pending = "";
		const killTree = (signal: NodeJS.Signals) => {
			if (!child?.pid) return;
			try { process.kill(-child.pid, signal); }
			catch (error) { if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error; }
		};
		const stop = () => { cancelled = true; killTree("SIGTERM"); };
		process.once("SIGINT", stop);
		process.once("SIGTERM", stop);
		try {
			await mkdir(agent);
			await mkdir(cwd);
			child = spawn(process.execPath, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "ignore"] });
			child.stdout?.setEncoding("utf8");
			child.stdout?.on("data", (chunk: string) => {
				pending += chunk;
				if (pending.length > 262_144) {
					failed = true;
					killTree("SIGTERM");
					return;
				}
				let end: number;
				while ((end = pending.indexOf("\n")) >= 0) {
					const line = pending.slice(0, end);
					pending = pending.slice(end + 1);
					if (!line.startsWith(MARKER)) continue;
					// Only our allowlisted report reaches the terminal; engine stderr
					// and unmarked stdout (including raw SDK errors) are never echoed.
					process.stdout.write(`${line.slice(MARKER.length)}\n`);
					records++;
				}
			});
			timer = setTimeout(() => {
				timedOut = true;
				killTree("SIGTERM");
				killTimer = setTimeout(() => killTree("SIGKILL"), 1_500);
			}, 88_000);
			const code = await new Promise<number | null>((done, reject) => {
				child?.once("error", reject);
				child?.once("close", done);
			});
			const ok = code === 0 && !timedOut && records > 0;
			failed ||= !ok;
			console.log(JSON.stringify({ worker, ok, timedOut, records }));
		} finally {
			if (timer) clearTimeout(timer);
			if (killTimer) clearTimeout(killTimer);
			killTree("SIGKILL");
			process.removeListener("SIGINT", stop);
			process.removeListener("SIGTERM", stop);
			await rm(home, { recursive: true, force: true });
		}
		requireProbe(!cancelled, "probe_cancelled");
	}
	requireProbe(!failed, "provider_worker_failed");
}

if (import.meta.main) {
	try {
		const cli = parseCli(process.argv.slice(2));
		if (cli.worker) await runWorker(cli);
		else await supervise(cli);
	} catch (error) {
		// Do not print provider errors/stacks: those may include headers or paths.
		const code = error instanceof ProbeFailure ? error.code : error instanceof Error ? `unexpected_${error.name}` : "unexpected_probe_failure";
		process.stdout.write(`${process.argv.includes("--worker") ? MARKER : ""}${JSON.stringify({ ok: false, code })}\n`);
		process.exitCode = 1;
	}
}

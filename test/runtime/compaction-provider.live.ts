#!/usr/bin/env bun
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { bindCandidate, bindOriginalCandidate } from "../fixtures/compaction-live-candidate.ts";
import { runOriginal357Sequence } from "../fixtures/compaction-live-original.ts";
import { LiveObserver, record } from "../fixtures/compaction-live-boundaries.ts";
import { createNativeDriver } from "../fixtures/compaction-live-native.ts";
import { LiveBudget, LiveFailure, parseLiveArgs, runLiveSequence, type LiveOptions } from "../fixtures/compaction-live.ts";
import { supervised } from "../fixtures/mutation.ts";
import { killGroup, killTree, reapTree, removeTemp } from "../fixtures/mutation-safe.ts";

const bind = (options: LiveOptions) => options.scenario === "original357"
	? bindOriginalCandidate(options.candidateBin) : bindCandidate(options.candidateBin);

async function worker(options: LiveOptions): Promise<void> {
	const report: Record<string, unknown> = { schema: "zgw.compaction-live.v1", provider: options.provider, status: "FAIL",
		limits: { dispatches: options.maxDispatches, queries: options.maxQueries, deadlineMs: options.deadlineMs, inputTokens: options.maxInputTokens },
		counting: "Runtime stream/streamSimple plus direct remote compact dispatches. Claude SDK query starts, or GPT responses/compact HTTP starts including retries. Claude SDK internal HTTP is observed separately, not bounded by query count.",
		semanticLiveEvidence: false };
	const original357 = options.scenario === "original357";
	if (original357) Object.assign(report, { scenario: "original357",
		sendCounting: "original357 also admits each Claude SDK internal /messages HTTP request (hidden requests and retries) against the query limit, and the cumulative estimated input tokens of every observed request against the input limit, before it is sent." });
	const started = Number(process.env.COMPACTION_LIVE_STARTED);
	if (!Number.isSafeInteger(started)) throw new LiveFailure("worker_environment");
	const budget = new LiveBudget(options, Date.now, started);
	const observer = new LiveObserver(budget);
	const controller = new AbortController();
	// Leave time for genuine disposal before the supervising process's hard wall limit.
	const timer = setTimeout(() => {
		controller.abort(new LiveFailure("wall_budget"));
		observer.abort();
	}, Math.max(1, options.deadlineMs - (Date.now() - started) - 5000));
	const stop = () => { controller.abort(new LiveFailure("interrupted")); observer.abort(); };
	process.on("SIGTERM", stop);
	process.on("SIGINT", stop);
	try {
		const binding = await bind(options);
		report.candidate = binding.receipt;
		const sharedAuthPath = process.env.COMPACTION_LIVE_AUTH_PATH;
		const temp = process.env.COMPACTION_LIVE_TEMP;
		if (!sharedAuthPath || !temp) throw new LiveFailure("worker_environment");
		process.chdir(temp);
		if (options.provider === "anthropic-subscription") await observer.installClaude(`${binding.dist}/core`);
		else observer.installGpt();
		observer.phase = "history";
		const driver = await createNativeDriver({ dist: binding.dist, temp, sharedAuthPath, budget, observer,
			signal: controller.signal, report });
		if (original357) await runOriginal357Sequence(driver, budget, observer, report);
		else await runLiveSequence(driver, budget);
		report.status = "PASS";
		report.semanticLiveEvidence = true;
	} catch (error) {
		// Native errors may contain secrets or paths. Persist only our closed error codes.
		report.failure = error instanceof LiveFailure ? error.code : "native_failure";
		// A refused SDK request surfaces as a native error; the admission that refused it is the closed cause.
		if (original357 && report.failure === "native_failure" && budget.exhausted) report.failure = `${budget.exhausted}_budget`;
		process.exitCode = 1;
	} finally {
		clearTimeout(timer);
		process.off("SIGTERM", stop);
		process.off("SIGINT", stop);
		await observer.close();
		report.dispatches = budget.dispatches;
		report.queries = budget.queries;
		report.exhausted = budget.exhausted;
		if (original357) Object.assign(report, { sdkMessageHttpAdmitted: budget.http, estimatedInputTokensTotal: budget.inputTotal,
			providerInputTokens: observer.providerUsageReports > 0 ? observer.providerInputTokens : null,
			providerUsageReports: observer.providerUsageReports });
		report.sdkHttp = observer.sdkHttp;
		report.sdkAuxiliaryHttp = observer.sdkAuxiliaryHttp;
		report.sdkStarts = observer.sdkStarts;
		report.sdkResults = observer.sdkResults;
		report.otherHttp = observer.otherHttp;
		report.payloads = observer.payloads;
		report.httpResponses = observer.httpResponses;
		report.observedModels = [...observer.observedModels];
		report.elapsedMs = Date.now() - budget.started;
		report.observerClosed = true;
		writeFileSync(join(options.evidenceDir, "result.json"), `${JSON.stringify(report, null, 2)}\n`);
	}
}

/** Exported for deterministic invalid-CLI checks; importing never starts a provider operation. */
export async function main(args: readonly string[]): Promise<void> {
	let options = parseLiveArgs(args, process.env.ZGW_OMO_BIN, process.env.COMPACTION_LIVE_ACCOUNT_LABEL);
	const accountReceipt = process.env.COMPACTION_LIVE_ACCOUNT_RECEIPT;
	if (options.accountLabel === undefined && accountReceipt !== undefined) {
		const selection = record(JSON.parse(readFileSync(accountReceipt, "utf8")));
		const label = record(selection.authSelection).label;
		if (selection.provider !== options.provider || typeof label !== "string") throw new LiveFailure("account_receipt_invalid");
		options = parseLiveArgs(args, process.env.ZGW_OMO_BIN, label);
	}
	if (process.env.COMPACTION_LIVE_WORKER === "1") return worker(options);
	const started = Date.now();
	// Binding and argument errors precede credentials, SDK loading and process creation.
	await bind(options);
	const evidenceDir = resolve(options.evidenceDir);
	mkdirSync(evidenceDir, { recursive: true });
	if (existsSync(join(evidenceDir, "result.json"))) throw new LiveFailure("evidence_already_exists");
	const temp = mkdtempSync(join(tmpdir(), "zgw-mutant-live-"));
	const env: Record<string, string> = {};
	for (const key of ["PATH", "USER", "LANG", "LC_ALL", "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS", "COMPACTION_LIVE_CANDIDATE_RECEIPT"]) {
		const value = process.env[key];
		if (value !== undefined) env[key] = value;
	}
	Object.assign(env, {
		HOME: join(temp, "home"), TMPDIR: temp, CLAUDE_CONFIG_DIR: join(temp, "claude"),
		OMO_CODING_AGENT_DIR: join(temp, "agent"), SENPI_CODING_AGENT_DIR: join(temp, "agent"),
		OMO_OFFLINE: "1", SENPI_OFFLINE: "1", DISABLE_AUTOUPDATER: "1", DISABLE_TELEMETRY: "1",
		SENPI_CLAUDE_SDK_OAUTH_ENABLED: "true", SENPI_CLAUDE_SDK_OAUTH_TOKEN_INJECTION: "oauth-slots",
		SENPI_CLAUDE_SDK_OAUTH_RESUME: "auto", SENPI_CLAUDE_SDK_OAUTH_COMPACTION_OWNER: "senpi",
		SENPI_CLAUDE_SDK_OAUTH_SETTING_SOURCES: "",
		ZGW_OMO_BIN: resolve(options.candidateBin), COMPACTION_LIVE_WORKER: "1", COMPACTION_LIVE_TEMP: temp,
		COMPACTION_LIVE_STARTED: String(started),
		COMPACTION_LIVE_AUTH_PATH: join(homedir(), ".omo/agent/auth.json"),
	});
	// Keep a private selection out of argv, receipts and the shared host configuration.
	if (options.accountLabel !== undefined) env.COMPACTION_LIVE_ACCOUNT_LABEL = options.accountLabel;
	mkdirSync(env.HOME ?? join(temp, "home"));
	const workerArgs = [...args];
	const evidenceIndex = workerArgs.indexOf("--evidence-dir");
	workerArgs[evidenceIndex + 1] = evidenceDir;
	const child = Bun.spawn(supervised([process.execPath, import.meta.path, ...workerArgs], [temp]),
		{ cwd: temp, env, stdin: "pipe", stdout: "ignore", stderr: "ignore" });
	let timedOut = false;
	let killing: Promise<void> = Promise.resolve();
	const timer = setTimeout(() => { timedOut = true; killing = killTree(child.pid); },
		Math.max(1, options.deadlineMs - (Date.now() - started) - 2000));
	try {
		const code = await child.exited;
		await killing;
		if (timedOut || code !== 0) throw new LiveFailure(timedOut ? "wall_budget" : "worker_failed");
	} finally {
		clearTimeout(timer);
		child.stdin.end();
		killGroup(child.pid);
		await reapTree(temp);
		removeTemp(temp);
		const file = join(evidenceDir, "result.json");
		const report: Record<string, unknown> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { status: "FAIL", semanticLiveEvidence: false };
		report.parentCleanup = { processTreeReaped: true, tempRemoved: true, hardDeadlineTriggered: timedOut,
			totalElapsedMs: Date.now() - started };
		writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
	}
}
if (import.meta.main) {
	try { await main(process.argv.slice(2)); }
	catch (error) {
		console.error(error instanceof LiveFailure ? error.code : "live_utility_failure");
		process.exitCode = 1;
	}
}

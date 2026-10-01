#!/usr/bin/env bun
/**
 * One-shot completion of cutover-run-20261001-d. Importing is inert.
 * Only execute may mutate production, and only after every admission and
 * preservation check passes. There is no retry, rollback, or teardown path.
 */
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import {
	appendFileSync,
	closeSync,
	copyFileSync,
	existsSync,
	mkdirSync,
	openSync,
	readFileSync,
	readSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { OmoClient } from "../../../../src/omo/client.ts";
import { bounded, record } from "../../../../src/maintenance.ts";
import {
	assertIdle,
	assertOwnership,
	assertPreserved,
	assertResolvedTools,
	canonical,
	composeIdentity,
	digest,
	env,
	futurePlist,
	gatewayGoalCommand,
	Hold,
	latestTodo,
	parentRow,
	recovery,
	resumeOnce,
	TARGET,
	waitGatewayQuiescent,
} from "./cutover.ts";

const ARTIFACT = join(TARGET.repo, ".omo/evidence/session-continuity/maintenance-rollout");
const PRIOR = join(ARTIFACT, "cutover-run-20261001-d");
const GOAL = join(TARGET.zgw, "omo-agent/sessions/extensions/goal", `${TARGET.uuid}.json`);
const TOKEN = join(TARGET.zgw, "secrets/omo-ws-token");
const OPERATOR_LABEL = "com.zigmini.continuity-finalize";
const EXPECTED_CONTAINER_PREFIX = "b855034e6437";
const EXPECTED_BRIDGE_PID = 16616;
const EXPECTED_NATIVE_PID = 16619;
const LABELS = ["com.zigmini.gateway", "com.zigmini.omo-check"] as const;
const OLD_PIDS = [36602, 40959] as const;
const EXPECTED_PRIOR_JOURNAL = [
	{ stage: "backed-up", data: { backup: "/data/backups/continuity-20261001-d.sqlite" } },
	{ stage: "gateway-stop-attempted" },
	{ stage: "native-drain-attempted" },
	{ stage: "native-exited", data: { pid: 40959, barrier: "NOTE_EXIT" } },
	{ stage: "bridge-owner-retirement-attempted", data: { service: "gui/501/com.zigmini.omo-bridge" } },
	{ stage: "bridge-stop-attempted" },
	{ stage: "bridge-owner-retired", data: { service: "gui/501/com.zigmini.omo-bridge" } },
	{ stage: "start-attempted" },
] as const;

type Snapshot = Parameters<typeof assertPreserved>[0];
type RuntimeIdentity = {
	readonly bridge: number;
	readonly native: number;
	readonly bridgeIdentity: string;
	readonly nativeIdentity: string;
	readonly processGroup: string;
};

function requireFact(condition: unknown, code: string, detail?: unknown): asserts condition {
	if (!condition) throw new Hold(code, detail);
}
function object(value: unknown, label: string): Record<string, unknown> {
	requireFact(record(value), `${label}_shape`);
	return value;
}
function array(value: unknown, label: string): unknown[] {
	requireFact(Array.isArray(value), `${label}_shape`);
	return value;
}
function text(value: unknown, label: string): string {
	requireFact(typeof value === "string" && value.length > 0, `${label}_shape`);
	return value;
}
function json(path: string): unknown {
	return JSON.parse(readFileSync(path, "utf8"));
}
function fileHash(path: string): string {
	return createHash("sha256").update(readFileSync(path)).digest("hex");
}
function assertProtectedConfig(value: unknown): void {
	const config = object(value, "protected_config");
	requireFact(realpathSync(join(TARGET.zgw, "omo/current")) === config.pin, "pin_changed");
	for (const raw of array(config.hashes, "protected_hashes")) {
		const pair = array(raw, "protected_hash");
		requireFact(pair.length === 2, "protected_hash_shape");
		const path = text(pair[0], "protected_path");
		requireFact((existsSync(path) ? fileHash(path) : null) === pair[1], "protected_config_changed", path);
	}
}
function save(path: string, value: unknown): void {
	writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx", mode: 0o600 });
}

const exec = promisify(execFile);
async function command(argv: readonly string[], project?: string, timeout = 15_000): Promise<string> {
	const [bin, ...args] = argv;
	requireFact(bin, "empty_command");
	try {
		const result = await exec(bin, args, {
			cwd: TARGET.repo,
			env: { ...env, ...(project ? { COMPOSE_PROJECT_NAME: project } : {}) },
			timeout,
			killSignal: "SIGTERM",
			maxBuffer: 64 * 1024 * 1024,
		});
		return result.stdout.trim();
	} catch (error) {
		if (error instanceof Error) throw new Hold("command_failed_or_timed_out", { argv, error: error.message });
		throw error;
	}
}
async function http(path: string, body?: Record<string, unknown>): Promise<{ status: number; value: unknown }> {
	const response = await fetch(`${TARGET.gateway}${path}`, {
		method: body ? "POST" : "GET",
		redirect: "error",
		signal: AbortSignal.timeout(20_000),
		headers: body
			? { authorization: `Bearer ${readFileSync(TOKEN, "utf8").trim()}`, "content-type": "application/json" }
			: {},
		...(body ? { body: JSON.stringify(body) } : {}),
	});
	return { status: response.status, value: await response.json() };
}
async function connect(): Promise<OmoClient> {
	const ready = Promise.withResolvers<void>();
	const client = new OmoClient(TARGET.bridge, readFileSync(TOKEN, "utf8").trim(), {
		onEvent() {},
		onStatus(status, detail) {
			if (status === "ready") ready.resolve();
			else if (detail) ready.reject(new Hold("observer_connection", detail));
		},
	});
	client.start();
	try {
		await bounded(ready.promise, AbortSignal.timeout(10_000));
		return client;
	} catch (error) {
		client.stop();
		throw error;
	}
}
async function rpc(client: OmoClient, type: string, params: Record<string, unknown> = {}): Promise<unknown> {
	return bounded(client.command(type, params), AbortSignal.timeout(15_000));
}
async function waitOwnership(client: OmoClient, handle: string): Promise<void> {
	const deadline = Date.now() + 120_000;
	let latest: unknown;
	do {
		latest = await rpc(client, "extension_request", {
			sessionId: handle,
			name: "zgw.continuity_readiness",
		});
		try {
			assertOwnership(latest, TARGET.session, TARGET.uuid);
			return;
		} catch (error) {
			if (!(error instanceof Hold) || error.code !== "bootstrap_ownership_unproved") throw error;
		}
		await Bun.sleep(Math.min(250, Math.max(0, deadline - Date.now())));
	} while (Date.now() < deadline);
	throw new Hold("bootstrap_ownership_unproved", latest);
}
async function observe(label: string, check: () => Promise<boolean>, timeoutMs: number): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	do {
		if (await check()) return;
		await Bun.sleep(Math.min(250, Math.max(0, deadline - Date.now())));
	} while (Date.now() < deadline);
	throw new Hold("observation_timeout", label);
}

export function assertFinalizationOperator(report: string, pid: number, args: readonly string[]): void {
	const properties = /^\tproperties = (.+)$/m.exec(report)?.[1]?.split(" | ") ?? [];
	const loadedArgs = /^\targuments = \{\n([\s\S]*?)^\t\}/m.exec(report)?.[1]?.trim().split("\n").map(line => line.trim());
	requireFact(
		report.startsWith(`gui/501/${OPERATOR_LABEL} = {\n`) &&
			/^\ttype = LaunchAgent$/m.test(report) &&
			/^\tstate = running$/m.test(report) &&
			/^\tpid = (\d+)$/m.exec(report)?.[1] === String(pid) &&
			properties.includes("abandon process group") &&
			!properties.includes("keepalive") &&
			canonical(loadedArgs) === canonical(args),
		"operator_lifecycle_unproved",
	);
}

export function assertPriorRunAdmission(journalText: string, holdValue: unknown, resumeMarkerExists: boolean): void {
	requireFact(!resumeMarkerExists, "prior_resume_marker_exists");
	const entries = journalText.trimEnd().split("\n").map(line => object(JSON.parse(line), "prior_journal_entry"));
	const normalized = entries.map(entry => {
		text(entry.at, "prior_journal_time");
		requireFact(Object.keys(entry).every(key => ["at", "stage", "data"].includes(key)), "prior_journal_shape");
		return entry.data === undefined ? { stage: entry.stage } : { stage: entry.stage, data: entry.data };
	});
	requireFact(canonical(normalized) === canonical(EXPECTED_PRIOR_JOURNAL), "prior_journal_mismatch", normalized);
	const expectedHold = {
		stage: "start-attempted",
		reason: {
			name: "Hold",
			message: "HOLD: bootstrap_ownership_unproved",
			detail: {
				version: 1,
				status: "unknown",
				reason: "native_wake_ownership",
				sessionPath: TARGET.session,
				sessionId: TARGET.uuid,
			},
		},
		recovery: recovery("start-attempted"),
		automaticRetry: false,
	};
	requireFact(canonical(holdValue) === canonical(expectedHold), "prior_hold_mismatch", holdValue);
}

export function createFinalizationEvidenceDirectory(root: string, runName: string): string {
	requireFact(/^[a-zA-Z0-9_-]{1,60}$/.test(runName), "run_name");
	const directory = join(root, `finalize-run-${runName}`);
	mkdirSync(directory, { mode: 0o700 });
	appendFileSync(
		join(directory, "journal.jsonl"),
		`${JSON.stringify({ at: new Date().toISOString(), stage: "preflight" })}\n`,
		{ flag: "wx", mode: 0o600 },
	);
	return directory;
}

export function savedSnapshot(directory: string = PRIOR): Snapshot {
	const protectedPath = join(directory, "protected-before.json");
	const marker = Buffer.from('\n  "entries": [');
	const fd = openSync(protectedPath, "r");
	const chunks: Buffer[] = [];
	let total = 0;
	try {
		while (total < 2 * 1024 * 1024) {
			const chunk = Buffer.allocUnsafe(64 * 1024);
			const count = readSync(fd, chunk, 0, chunk.length, total);
			requireFact(count > 0, "saved_snapshot_prefix_missing");
			chunks.push(chunk.subarray(0, count));
			total += count;
			const joined = Buffer.concat(chunks);
			const index = joined.indexOf(marker);
			if (index < 0) continue;
			const header = object(JSON.parse(`${joined.subarray(0, index).toString()}\n  "entries": []\n}`), "saved_snapshot");
			const sessionBytes = readFileSync(join(directory, "parent-before.jsonl"));
			const [sessionHeader, ...entries] = sessionBytes.toString().trimEnd().split("\n").map(line => JSON.parse(line));
			requireFact(record(sessionHeader) && sessionHeader.type === "session" &&
				sessionHeader.id === TARGET.uuid, "saved_session_header");
			const goalBytes = readFileSync(join(directory, "goal-before.json"));
			return {
				handle: text(header.handle, "saved_handle"),
				state: object(header.state, "saved_state"),
				entries,
				todo: latestTodo(entries),
				goal: JSON.parse(goalBytes.toString()),
				sessionBytes,
				goalBytes,
			};
		}
		throw new Hold("saved_snapshot_prefix_too_large");
	} finally {
		closeSync(fd);
	}
}

async function snapshot(client: OmoClient): Promise<Snapshot> {
	const protocol = object(await rpc(client, "get_protocol_info"), "protocol");
	requireFact(
		protocol.mode === "multi" &&
			protocol.engineVersion === "2026.9.27" &&
			array(protocol.capabilities, "capabilities").includes("durable_session_id"),
		"native_protocol_version",
	);
	const row = parentRow(await rpc(client, "list_sessions", { include_workers: true, include_all: true }), 1, true);
	const commands = object(await rpc(client, "get_commands", { sessionId: row.sessionId }), "commands");
	requireFact(
		array(commands.commands, "commands").some(command =>
			record(command) && command.name === "goal" && command.source === "extension"),
		"public_goal_command_unavailable",
	);
	const state = object(await rpc(client, "get_state", { sessionId: row.sessionId }), "state");
	assertIdle(state);
	requireFact(state.sessionFile === TARGET.session && realpathSync(TARGET.session) === TARGET.session, "canonical_path");
	requireFact(
		state.thinkingLevel === "high" &&
			state.autoCompactionEnabled === true &&
			record(state.model) &&
			state.model.id === "gpt-6-astra" &&
			state.model.provider === "chatgpt-subscription",
		"protected_model_controls",
	);
	const entries = array(object(await rpc(client, "get_entries", { sessionId: row.sessionId }), "entries_reply").entries, "entries");
	assertResolvedTools(entries);
	const sessionBytes = readFileSync(TARGET.session);
	const header = object(JSON.parse(sessionBytes.toString().split("\n")[0] ?? ""), "session_header");
	requireFact(header.id === TARGET.uuid, "durable_header_uuid");
	const goalBytes = readFileSync(GOAL);
	const goal = JSON.parse(goalBytes.toString());
	const goalData = object(object(goal, "goal_store").goal, "goal");
	requireFact(
		goalData.id === TARGET.goal && goalData.threadId === TARGET.uuid && goalData.status === "paused",
		"goal_identity_status",
	);
	const veto = object(await rpc(client, "check_reload_veto", { sessionId: row.sessionId }), "reload_veto");
	requireFact(veto.cancelled === false, "reload_veto", veto);
	await waitOwnership(client, row.sessionId);
	return {
		handle: row.sessionId,
		state,
		entries,
		todo: latestTodo(entries),
		goal,
		sessionBytes,
		goalBytes,
	};
}

async function runtimeIdentity(): Promise<RuntimeIdentity> {
	const bridgePids = (await command(["lsof", "-t", "-nP", "-iTCP:18990", "-sTCP:LISTEN"]))
		.split(/\s+/).filter(Boolean).map(Number);
	requireFact(bridgePids.length === 1 && Number.isSafeInteger(bridgePids[0]), "bridge_listener_not_unique", bridgePids);
	const bridge = bridgePids[0];
	requireFact(bridge === EXPECTED_BRIDGE_PID, "replacement_bridge_identity", bridge);
	const bridgeIdentity = await command(["ps", "-ww", "-p", String(bridge), "-o", "pid=,ppid=,lstart=,command="]);
	requireFact(
		bridgeIdentity.endsWith(`/opt/homebrew/bin/bun ${join(PRIOR, "bridge/bridge.build.js")}`) &&
			await command(["ps", "-p", String(bridge), "-o", "ppid="]) === "1",
		"replacement_bridge_identity",
		bridgeIdentity,
	);
	const children = (await command(["ps", "-A", "-o", "pid=,ppid="]))
		.split("\n").map(line => line.trim().split(/\s+/))
		.filter(row => row[1] === String(bridge)).map(row => Number(row[0]));
	requireFact(children.length === 1 && Number.isSafeInteger(children[0]), "native_child_not_unique", children);
	const native = children[0];
	requireFact(native === EXPECTED_NATIVE_PID, "native_child_not_unique", native);
	const nativeIdentity = await command(["ps", "-ww", "-p", String(native), "-o", "pid=,ppid=,lstart=,command="]);
	const bridgeGroup = await command(["ps", "-p", String(bridge), "-o", "pgid="]);
	const nativeGroup = await command(["ps", "-p", String(native), "-o", "pgid="]);
	requireFact(bridgeGroup === nativeGroup, "replacement_process_group");
	requireFact(
		(await command(["lsof", "-a", "-p", String(native), "-U"])).includes(join(TARGET.zgw, "run/omo-rpc.sock")),
		"native_socket_owner",
	);
	requireFact(
		(await command(["lsof", "-a", "-p", String(native), "-d", "txt", "-Fn"]))
			.split("\n").includes(`n${realpathSync(TARGET.node)}`),
		"native_executable_changed",
	);
	const jobs = await command(["launchctl", "list"]);
	requireFact(
		!jobs.split("\n").some(line => line.trim().split(/\s+/).at(-1) === "com.zigmini.omo-bridge"),
		"retired_bridge_owner_returned",
	);
	return { bridge, native, bridgeIdentity, nativeIdentity, processGroup: bridgeGroup };
}

async function dockerIdentity(): Promise<{ id: string; project: string; image: string }> {
	const ids = (await command(["docker", "ps", "-q", "--filter", "label=com.docker.compose.service=gateway"]))
		.split(/\s+/).filter(Boolean);
	requireFact(ids.length === 1, "exclusive_gateway_container", ids);
	return composeIdentity(JSON.parse(await command(["docker", "inspect", ...ids])));
}
async function assertContainerSource(container: string): Promise<void> {
	const tree = await command(["git", "ls-tree", "-r", TARGET.source, "--", "src", "web", "package.json", "bun.lock"]);
	const expected = tree.split("\n").map(line => {
		const match = /^\d+ blob ([a-f0-9]+)\t(.+)$/.exec(line);
		requireFact(match?.[1] && match[2], "source_tree_shape");
		return [match[2], match[1]];
	}).sort();
	const actual: unknown = JSON.parse(await command([
		"docker", "exec", container, "bun", "-e",
		'const fs=require("node:fs"),c=require("node:crypto"),p=require("node:path"); const files=["package.json","bun.lock",...["src","web"].flatMap(d=>fs.readdirSync("/app/"+d,{recursive:true,withFileTypes:true}).filter(x=>x.isFile()).map(x=>p.join(x.parentPath,x.name).slice(5)))]; console.log(JSON.stringify(files.map(f=>{const b=fs.readFileSync("/app/"+f);return [f,c.createHash("sha1").update("blob "+b.length+"\\0").update(b).digest("hex")]}).sort()));',
	]));
	requireFact(canonical(actual) === canonical(expected), "container_source_mismatch", TARGET.source);
}
async function reviewedSource(): Promise<string> {
	await command(["git", "merge-base", "--is-ancestor", TARGET.source, "HEAD"]);
	const paths = ["src", "host", "web", "Dockerfile", "compose.yaml", "deploy.sh", "package.json", "bun.lock"];
	requireFact((await command(["git", "diff", TARGET.source, "--", ...paths])) === "", "source_dirty");
	requireFact(
		(await command(["git", "ls-files", "--others", "--exclude-standard", "--", "src", "host", "web"])) === "",
		"unreviewed_product_file",
	);
	for (const name of [".env", "compose.override.yaml", "compose.override.yml", "docker-compose.override.yaml", "docker-compose.override.yml"]) {
		requireFact(!existsSync(join(TARGET.repo, name)), "unreviewed_compose_overlay", name);
	}
	const original = await command(["git", "show", `${TARGET.source}:start.sh`]);
	requireFact(
		readFileSync(join(TARGET.repo, "start.sh"), "utf8").trim() ===
			original.replace('(cd "$ROOT" && docker compose up -d --build)', '(cd "$ROOT" && ./deploy.sh)'),
		"start_script_unreviewed",
	);
	const files = (await command(["git", "ls-tree", "-r", "--name-only", TARGET.source, "--", ...paths])).split("\n");
	return digest(canonical(files.map(path => [path, fileHash(join(TARGET.repo, path))])
		.concat([["start.sh", fileHash(join(TARGET.repo, "start.sh"))]])));
}
async function assertDeployNoop(): Promise<void> {
	const current = await command([
		"/bin/bash",
		"-c",
		"find Dockerfile compose.yaml package.json bun.lock src web -type f -print0 | sort -z | xargs -0 shasum -a 256 | shasum -a 256 | cut -d' ' -f1",
	]);
	const deployed = readFileSync(join(TARGET.zgw, "run/deployed-source.sha256"), "utf8").trim();
	requireFact(current === deployed, "start_would_deploy_or_replace", { current, deployed });
	const listeners = await command(["lsof", "-nP", "-iTCP", "-sTCP:LISTEN"]);
	for (const port of [8787, 23244, 23245]) {
		requireFact(listeners.includes(`:${port} (LISTEN)`), "start_would_launch_unrelated_service", port);
	}
}
async function healthy(): Promise<void> {
	const result = await http("/api/health");
	const value = object(result.value, "health");
	requireFact(
		result.status === 200 &&
			value.ok === true &&
			value.omo === "ready" &&
			value.busy === false &&
			value.maintenanceHeld === false,
		"gateway_not_quiescent",
		value,
	);
}
function plistPath(label: string): string {
	return join(TARGET.home, "Library/LaunchAgents", `${label}.plist`);
}
export async function readPlistFile(path: string): Promise<Record<string, unknown>> {
	return object(JSON.parse(await command(["plutil", "-convert", "json", "-o", "-", path])), "plist");
}
async function readPlist(label: string): Promise<Record<string, unknown>> {
	return readPlistFile(plistPath(label));
}
async function pidGone(pid: number): Promise<boolean> {
	return !(await command(["ps", "-A", "-o", "pid="])).split(/\s+/).includes(String(pid));
}

async function execute(runName: string): Promise<void> {
	requireFact(
		process.ppid === 1 && process.env.XPC_SERVICE_NAME === OPERATOR_LABEL,
		"external_launchd_operator_required",
	);
	const args = ["/opt/homebrew/bin/bun", join(ARTIFACT, "finalize-bootstrap.ts"), "execute", runName];
	assertFinalizationOperator(
		await command(["launchctl", "print", `gui/501/${OPERATOR_LABEL}`]),
		process.pid,
		args,
	);
	const directory = createFinalizationEvidenceDirectory(ARTIFACT, runName);
	let stage = "preflight";
	const mark = (next: string, data?: unknown): void => {
		stage = next;
		appendFileSync(
			join(directory, "journal.jsonl"),
			`${JSON.stringify({ at: new Date().toISOString(), stage, ...(data === undefined ? {} : { data }) })}\n`,
			{ mode: 0o600 },
		);
	};
	let client: OmoClient | undefined;
	try {
		assertPriorRunAdmission(
			readFileSync(join(PRIOR, "journal.jsonl"), "utf8"),
			json(join(PRIOR, "HOLD.json")),
			existsSync(join(PRIOR, "resume-attempt.json")),
		);
		for (const name of ["reviewed-plan.json", "protected-before.json", "parent-before.jsonl", "goal-before.json"]) {
			requireFact(existsSync(join(PRIOR, name)), "prior_evidence_missing", name);
		}
		const plan = object(json(join(PRIOR, "reviewed-plan.json")), "reviewed_plan");
		requireFact(canonical(plan.target) === canonical(TARGET), "reviewed_target_changed");
		requireFact(await reviewedSource() === plan.source, "reviewed_source_changed");
		assertProtectedConfig(plan.config);
		const continuation = object(json(join(ARTIFACT, "run-d-live-continuation-observed.json")), "continuation_evidence");
		requireFact(
			continuation.run === "20261001-d" &&
				continuation.newContainer === EXPECTED_CONTAINER_PREFIX &&
				continuation.newBridgePid === EXPECTED_BRIDGE_PID &&
				continuation.newNativePid === EXPECTED_NATIVE_PID &&
				continuation.sameParentUuid === TARGET.uuid &&
				continuation.sameGoalId === TARGET.goal &&
				continuation.goalStillPaused === true &&
				continuation.exactGoalBytesPreserved === true &&
				continuation.entireBeforeHistoryPrefixPreserved === true &&
				continuation.oldBridgeAndNativeAbsent === true &&
				continuation.goalResumeAttempted === false,
			"continuation_evidence_mismatch",
			continuation,
		);
		const project = text(object(plan.docker, "reviewed_docker").project, "reviewed_project");
		requireFact(project === "zigmini-gateway", "reviewed_compose_project_changed");
		const originalServices = await Promise.all(LABELS.map(label =>
			readPlistFile(join(PRIOR, `${label}.before.plist`))));
		const futureServices = array(plan.futureServices, "future_services").map((value, index) => {
			const service = object(value, "future_service");
			const original = object(originalServices[index], "original_plist");
			requireFact(
				canonical(service) === canonical(futurePlist(original, index === 1, project)),
				"reviewed_future_service_changed",
				LABELS[index],
			);
			return service;
		});
		requireFact(futureServices.length === LABELS.length, "future_services_shape");
		await waitGatewayQuiescent(TARGET.gateway);
		await healthy();
		client = await connect();
		const before = savedSnapshot();
		const current = await snapshot(client);
		assertPreserved(before, current);
		const runtime = await runtimeIdentity();
		for (const pid of OLD_PIDS) requireFact(await pidGone(pid), "old_pid_returned", pid);
		const docker = await dockerIdentity();
		requireFact(
			docker.project === project && docker.id.startsWith(EXPECTED_CONTAINER_PREFIX),
			"replacement_compose_identity",
			docker,
		);
		await assertContainerSource(docker.id);
		await assertDeployNoop();
		const hashes = array(plan.plistHashes, "plist_hashes");
		requireFact(hashes.length === LABELS.length, "plist_hashes_shape");
		for (const [index, label] of LABELS.entries()) {
			requireFact(fileHash(plistPath(label)) === hashes[index], "launchagent_changed", label);
			const service = await command(["launchctl", "print", `gui/501/${label}`]);
			requireFact(
				service.includes("state = not running") && !/^\s*pid =/m.test(service),
				"launchagent_active",
				label,
			);
		}
		mark("preserved", { docker, bridgePid: runtime.bridge, nativePid: runtime.native });
		const guard = await http("/internal/maintenance", { operation: "acquire", id: crypto.randomUUID() });
		const refusal = object(guard.value, "guard");
		requireFact(
			guard.status === 409 && refusal.error === "native_unfinished_goal" && refusal.held === false,
			"guard_did_not_safely_refuse_paused_goal",
			guard,
		);
		await healthy();
		assertPreserved(before, await snapshot(client));
		mark("guard-proved", guard);
		for (const [index, label] of LABELS.entries()) {
			const next = join(directory, `${label}.next.plist`);
			save(next, futureServices[index]);
			await command(["plutil", "-convert", "xml1", next]);
			await command(["plutil", "-lint", next]);
		}
		mark("services-install-attempted");
		assertProtectedConfig(plan.config);
		for (const [index, label] of LABELS.entries()) {
			requireFact(fileHash(plistPath(label)) === hashes[index], "launchagent_changed", label);
			const service = await command(["launchctl", "print", `gui/501/${label}`]);
			requireFact(
				service.includes("state = not running") && !/^\s*pid =/m.test(service),
				"launchagent_active",
				label,
			);
			await command(["launchctl", "bootout", `gui/501/${label}`]);
			copyFileSync(join(directory, `${label}.next.plist`), plistPath(label));
			await command(["launchctl", "bootstrap", "gui/501", plistPath(label)]);
			requireFact(canonical(await readPlist(label)) === canonical(futureServices[index]), "installed_service_mismatch", label);
			if (index === 0) {
				await observe("future gateway RunAtLoad completed", async () => {
					const state = await command(["launchctl", "print", `gui/501/${label}`]);
					if (!state.includes("state = not running")) return false;
					requireFact(state.includes("last exit code = 0"), "gateway_launchagent_failed", state);
					return !/^\s*pid =/m.test(state);
				}, 1_200_000);
			}
		}
		requireFact(canonical(await runtimeIdentity()) === canonical(runtime), "runtime_identity_changed_after_start");
		requireFact(canonical(await dockerIdentity()) === canonical(docker), "container_identity_changed_after_start");
		await healthy();
		assertPreserved(before, await snapshot(client));
		assertProtectedConfig(plan.config);
		mark("services-installed");
		mark("resume-attempted", { uuid: TARGET.uuid, goal: TARGET.goal });
		await resumeOnce(() => gatewayGoalCommand(TARGET.gateway, "resume"), directory, current.handle);
		await observe("same Goal resumed", async () => {
			const goal = object(object(json(GOAL), "goal_store").goal, "goal");
			requireFact(goal.id === TARGET.goal && goal.threadId === TARGET.uuid, "resumed_goal_identity");
			return goal.status === "active" || goal.status === "complete";
		}, 30_000);
		const receipt = {
			status: "FINALIZED",
			uuid: TARGET.uuid,
			goal: TARGET.goal,
			container: docker.id,
			composeProject: docker.project,
			bridgePid: runtime.bridge,
			nativePid: runtime.native,
			services: LABELS,
			resumeMarker: join(directory, "resume-attempt.json"),
		};
		save(join(directory, "receipt.json"), receipt);
		mark("complete");
		console.log(JSON.stringify(receipt, null, 2));
	} catch (error) {
		const reason = error instanceof Error
			? { name: error.name, message: error.message, ...(error instanceof Hold ? { detail: error.detail } : {}) }
			: { value: String(error) };
		save(join(directory, "HOLD.json"), {
			stage,
			reason,
			automaticRetry: false,
			resumeAttempted: existsSync(join(directory, "resume-attempt.json")),
		});
		throw error;
	} finally {
		client?.stop();
	}
}

export async function main(args: readonly string[]): Promise<void> {
	requireFact(args[0] === "execute" && args.length === 2, "usage");
	const runName = args[1];
	requireFact(runName, "usage");
	await execute(runName);
}

if (import.meta.main) {
	try {
		await main(process.argv.slice(2));
	} catch (error) {
		console.error(JSON.stringify(error instanceof Hold
			? { status: "HOLD", code: error.code, detail: error.detail }
			: { status: "HOLD", error: error instanceof Error ? error.message : String(error) }, null, 2));
		process.exitCode = 2;
	}
}

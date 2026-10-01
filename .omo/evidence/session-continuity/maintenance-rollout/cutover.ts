#!/usr/bin/env bun
/**
 * One-time, operator-owned bootstrap. Importing this file performs no work.
 * plan/check never pause, attach, open, reload, deploy, or register a service.
 * Legacy bootstrap uses native-enforced drain, never a partial idle check as
 * authority for native termination. New-runtime readiness remains mandatory.
 */
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import {
	appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync,
	realpathSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { OmoClient } from "../../../../src/omo/client.ts";
import { bounded, record } from "../../../../src/maintenance.ts";
import { bridgeOwner, BRIDGE_LABEL, BRIDGE_SERVICE } from "./bridge-owner.ts";
import { watchProcessExits } from "./process-exit.ts";

export const TARGET = {
	repo: "/Users/janos/Developer/zigmini-gateway-wt/session-continuity-maintenance",
	root: "/Users/janos/Developer/zigmini-gateway",
	home: "/Users/janos",
	zgw: "/Users/janos/.zigmini-gateway",
	source: "60451b41063d5665320b1b1d12da5e6ced13b2b5",
	protected: "54214ac",
	uuid: "01a0f554-3f54-7e0d-a5b6-6acbad6ce47d",
	goal: "cfdf3ef3-163f-4b80-ac40-81615089e8cf",
	session: "/Users/janos/.zigmini-gateway/omo-agent/sessions/zgw-main-20261001T023850Z.jsonl",
	version: "5.0.1",
	node: "/Users/janos/.hermes/node/bin/node",
	nodeVersion: "v26.9.0",
	bunVersion: "1.4.2",
	bridge: "ws://127.0.0.1:18990",
	gateway: "http://127.0.0.1:8700",
} as const;
const ARTIFACT = join(TARGET.repo, ".omo/evidence/session-continuity/maintenance-rollout");
const GOAL = join(TARGET.zgw, "omo-agent/sessions/extensions/goal", `${TARGET.uuid}.json`);
const TOKEN = join(TARGET.zgw, "secrets/omo-ws-token");
const LABELS = ["com.zigmini.gateway", "com.zigmini.omo-check"] as const;
const LIFECYCLE_FILES = ["bridge-owner.ts", "process-exit.ts", "process-exit.py"] as const;
const BUNDLES = {
	"bridge.build.js": "f2037e9e83e32d46920c85c965f37a212d8f16cdf66336f26567887559d14688",
	"gateway.build.js": "6a3705dd7482a730f5da051914c393551b3c355b9f635883c8b704a0778d625e",
	"checker.build.js": "be1d7851b9317de5d1bb278a749bcc5c23f7b135c48928caaee34117a1cf1e54",
} as const;

export class Hold extends Error {
	override readonly name = "Hold";
	constructor(readonly code: string, readonly detail: unknown = null) {
		super(`HOLD: ${code}`);
	}
}
export function requireFact(condition: unknown, code: string, detail?: unknown): asserts condition {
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
function json(path: string): unknown { return JSON.parse(readFileSync(path, "utf8")); }
export function canonical(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
	if (record(value)) return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
	return JSON.stringify(value) ?? "undefined";
}
export function digest(value: string | Uint8Array): string {
	return createHash("sha256").update(value).digest("hex");
}
function fileHash(path: string): string { return digest(readFileSync(path)); }
const exec = promisify(execFile);
export const env = {
	HOME: TARGET.home, ZGW_HOME: TARGET.zgw,
	PATH: `${dirname(TARGET.node)}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`,
	OMO_RUNTIME: "node",
};
async function command(argv: readonly string[], project?: string, timeout = 15_000): Promise<string> {
	const [bin, ...args] = argv;
	requireFact(bin, "empty_command");
	try {
		const result = await exec(bin, args, {
			cwd: TARGET.repo, env: { ...env, ...(project ? { COMPOSE_PROJECT_NAME: project } : {}) },
			timeout, killSignal: "SIGTERM", maxBuffer: 64 * 1024 * 1024,
		});
		return result.stdout.trim();
	} catch (error) {
		if (error instanceof Error) throw new Hold("command_failed_or_timed_out", { argv, error: error.message });
		throw error;
	}
}
async function http(path: string, body?: Record<string, unknown>, baseUrl: string = TARGET.gateway): Promise<{ status: number; value: unknown }> {
	const response = await fetch(`${baseUrl}${path}`, {
		method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(20_000),
		headers: body ? { authorization: `Bearer ${readFileSync(TOKEN, "utf8").trim()}`, "content-type": "application/json" } : {},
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

export function composeIdentity(value: unknown): { id: string; project: string; image: string } {
	const rows = array(value, "docker");
	requireFact(rows.length === 1, "exclusive_gateway_container");
	const container = object(rows[0], "container");
	const config = object(container.Config, "container_config");
	const labels = object(config.Labels, "compose_labels");
	const project = text(labels["com.docker.compose.project"], "compose_project");
	requireFact(/^[a-z0-9][a-z0-9_-]*$/.test(project), "compose_project_invalid");
	requireFact(labels["com.docker.compose.service"] === "gateway" &&
		labels["com.docker.compose.oneoff"] === "False", "compose_service");
	const mounts = array(container.Mounts, "mounts").map(x => object(x, "mount"));
	requireFact(mounts.some(x => x.Source === join(TARGET.zgw, "gateway-data") && x.Destination === "/data" && x.RW === true),
		"database_mount");
	requireFact(object(container.State, "container_state").Running === true, "gateway_not_running");
	return { id: text(container.Id, "container_id"), project, image: text(container.Image, "image") };
}
async function dockerIdentity() {
	const ids = (await command(["docker", "ps", "-q", "--filter", "label=com.docker.compose.service=gateway"])).split(/\s+/).filter(Boolean);
	requireFact(ids.length === 1, "exclusive_gateway_container", ids);
	return composeIdentity(JSON.parse(await command(["docker", "inspect", ...ids])));
}
export function assertIdle(value: unknown): void {
	const state = object(value, "state");
	requireFact(["isStreaming", "isCompacting", "isBashRunning"].every(k => state[k] === false) &&
		state.pendingMessageCount === 0 && state.retryAttempt === 0, "native_not_idle");
	for (const key of ["pendingQuestions", "steering", "followUp", "ordered"]) {
		requireFact(array(state[key], key).length === 0, `native_${key}_pending`);
	}
}
export function assertOwnership(value: unknown, path: string, uuid: string): void {
	const ready = object(value, "readiness");
	requireFact(ready.version === 1 && ready.sessionId === uuid && ready.sessionPath === path,
		"readiness_identity");
	// This endpoint checks native run/queue/compaction and initialized task/wake
	// ownership BEFORE durableReadiness returns unfinished_goal. It is not an
	// ordinary-maintenance grant. Unknown, absent, or positive ownership is HOLD.
	requireFact(ready.status === "unknown" && ready.reason === "unfinished_goal",
		"bootstrap_ownership_unproved", ready);
}
export function assertDrainProtocol(value: unknown): void {
	const protocol = object(value, "drain_protocol");
	requireFact(protocol.mode === "multi" && protocol.engineVersion === "2026.9.27" &&
		array(protocol.capabilities, "drain_capabilities").includes("generation_handoff"),
		"native_drain_unavailable");
}
export function parentRow(value: unknown, attachments: number, upgraded: boolean) {
	const rows = array(object(value, "registry").sessions, "sessions");
	requireFact(rows.length === 1, "exclusive_parent_registry", rows);
	const row = object(rows[0], "parent");
	const context = object(row.context, "parent_context");
	requireFact(row.kind === "interactive" && row.status === "open" &&
		row.attachments === attachments && row.durableSessionId === TARGET.uuid &&
		row.sessionPath === TARGET.session && context.zgw_conv === "main" &&
		(upgraded ? context.zgw_role === "main" : context.zgw_role === undefined || context.zgw_role === "main"),
		"parent_identity_or_owner", row);
	return { ...row, sessionId: text(row.sessionId, "routing_handle") };
}
export function latestTodo(entries: readonly unknown[]): unknown {
	let todo: unknown;
	for (const raw of entries) {
		const entry = object(raw, "entry");
		if (entry.type === "custom" && entry.customType === "senpi.todo-state") todo = entry.data;
	}
	const state = object(todo, "todo");
	requireFact(state.schema === "v2", "todo_schema");
	for (const raw of array(state.phases, "todo_phases")) {
		const phase = object(raw, "todo_phase");
		text(phase.name, "phase_name");
		for (const rawTask of array(phase.tasks, "todo_tasks")) {
			const task = object(rawTask, "todo_task");
			text(task.content, "task_content");
			requireFact(["pending", "in_progress", "completed", "abandoned"].includes(String(task.status)), "todo_status");
		}
	}
	return todo;
}
export function assertResolvedTools(entries: readonly unknown[]): void {
	const results = new Set(entries.flatMap(raw => {
		const entry = object(raw, "entry");
		return record(entry.message) && entry.message.role === "toolResult" ? [entry.message.toolCallId] : [];
	}));
	for (const raw of entries) {
		const message = object(raw, "entry").message;
		if (!record(message) || message.role !== "assistant" || !Array.isArray(message.content)) continue;
		for (const part of message.content) if (record(part) && part.type === "toolCall") {
			requireFact(typeof part.id === "string" && results.has(part.id), "unresolved_tool", part.id);
		}
	}
}
type Snapshot = {
	readonly handle: string;
	readonly state: Record<string, unknown>;
	readonly entries: readonly unknown[];
	readonly todo: unknown;
	readonly goal: unknown;
	readonly sessionBytes: Buffer;
	readonly goalBytes: Buffer;
};
async function snapshot(client: OmoClient, attachments: number, upgraded: boolean): Promise<Snapshot> {
	const protocol = object(await rpc(client, "get_protocol_info"), "protocol");
	requireFact(protocol.mode === "multi" && protocol.engineVersion === "2026.9.27" &&
		array(protocol.capabilities, "capabilities").includes("durable_session_id"), "native_protocol_version");
	const row = parentRow(await rpc(client, "list_sessions", { include_workers: true, include_all: true }), attachments, upgraded);
	const commands = object(await rpc(client, "get_commands", { sessionId: row.sessionId }), "commands");
	requireFact(array(commands.commands, "commands").some(command =>
		record(command) && command.name === "goal" && command.source === "extension"), "public_goal_command_unavailable");
	const state = object(await rpc(client, "get_state", { sessionId: row.sessionId }), "state");
	assertIdle(state);
	requireFact(state.sessionFile === TARGET.session && realpathSync(TARGET.session) === TARGET.session, "canonical_path");
	requireFact(state.thinkingLevel === "high" && state.autoCompactionEnabled === true &&
		record(state.model) && state.model.id === "gpt-6-astra" && state.model.provider === "chatgpt-subscription", "protected_model_controls");
	const entries = array(object(await rpc(client, "get_entries", { sessionId: row.sessionId }), "entries_reply").entries, "entries");
	assertResolvedTools(entries);
	const todo = latestTodo(entries);
	const sessionBytes = readFileSync(TARGET.session);
	const header = object(JSON.parse(sessionBytes.toString().split("\n")[0] ?? ""), "session_header");
	requireFact(header.id === TARGET.uuid, "durable_header_uuid");
	const goalBytes = readFileSync(GOAL);
	const goal = JSON.parse(goalBytes.toString());
	const g = object(object(goal, "goal_store").goal, "goal");
	requireFact(g.id === TARGET.goal && g.threadId === TARGET.uuid &&
		(g.status === "active" || g.status === "paused"), "goal_identity_status");
	const veto = object(await rpc(client, "check_reload_veto", { sessionId: row.sessionId }), "reload_veto");
	requireFact(veto.cancelled === false, "reload_veto", veto);
	if (upgraded) {
		const readiness = await rpc(client, "extension_request", { sessionId: row.sessionId, name: "zgw.continuity_readiness" });
		assertOwnership(readiness, TARGET.session, TARGET.uuid);
	} else {
		// This is not proof of zero hidden activity. The old native is never
		// SIGTERM'ed: its advertised drain must settle/park its own work.
		assertDrainProtocol(protocol);
	}
	return { handle: row.sessionId, state, entries, todo, goal, sessionBytes, goalBytes };
}
export function assertPreserved(before: Snapshot, after: Snapshot): void {
	requireFact(canonical(before.goal) === canonical(after.goal), "goal_changed");
	requireFact(before.goalBytes.equals(after.goalBytes), "goal_bytes_changed");
	requireFact(canonical(before.todo) === canonical(after.todo), "todo_changed");
	for (const key of ["model", "thinkingLevel", "thinkingSelection", "autoCompactionEnabled", "sessionFile"]) {
		requireFact(canonical(before.state[key]) === canonical(after.state[key]), `protected_${key}_changed`);
	}
	requireFact(canonical(after.entries.slice(0, before.entries.length)) === canonical(before.entries), "history_prefix_changed");
	requireFact(after.sessionBytes.subarray(0, before.sessionBytes.length).equals(before.sessionBytes), "durable_prefix_changed");
}
async function processes() {
	const bridge = Number(await command(["lsof", "-t", "-nP", "-iTCP:18990", "-sTCP:LISTEN"]));
	requireFact(Number.isSafeInteger(bridge) && bridge > 1, "bridge_listener_not_unique");
	const bridgeIdentity = await command(["ps", "-ww", "-p", String(bridge), "-o", "pid=,ppid=,lstart=,command="]);
	requireFact(bridgeIdentity.endsWith(`/opt/homebrew/bin/bun ${TARGET.root}/host/omo-bridge/bridge.ts`), "legacy_bridge_command");
	requireFact(await command(["ps", "-p", String(bridge), "-o", "pgid="]) === String(bridge), "legacy_bridge_process_group");
	const native = await nativeChild(bridge);
	const nativeIdentity = await command(["ps", "-ww", "-p", String(native), "-o", "pid=,ppid=,lstart=,command="]);
	return { bridge, native, bridgeIdentity, nativeIdentity };
}
async function nativeChild(bridge: number): Promise<number> {
	const children = (await command(["ps", "-A", "-o", "pid=,ppid="]))
		.split("\n").map(line => line.trim().split(/\s+/))
		.filter(row => row[1] === String(bridge)).map(row => Number(row[0]));
	requireFact(children.length === 1, "native_child_not_unique", children);
	const native = children[0];
	requireFact(typeof native === "number" && Number.isSafeInteger(native) && native > 1, "native_child_not_unique");
	const socket = await command(["lsof", "-a", "-p", String(native), "-U"]);
	requireFact(socket.includes(join(TARGET.zgw, "run/omo-rpc.sock")), "native_socket_owner");
	const executable = await command(["lsof", "-a", "-p", String(native), "-d", "txt", "-Fn"]);
	requireFact(executable.split("\n").includes(`n${realpathSync(TARGET.node)}`), "native_executable_changed");
	return native;
}
async function sourceChecks() {
	// Root may commit the reviewed start.sh packaging fix and its tests. Pin the
	// product bytes to the bundle's source, not the incidental checkout HEAD.
	await command(["git", "merge-base", "--is-ancestor", TARGET.source, "HEAD"]);
	const paths = ["src", "host", "web", "Dockerfile", "compose.yaml", "deploy.sh", "package.json", "bun.lock"];
	requireFact((await command(["git", "diff", TARGET.source, "--", ...paths])) === "", "source_dirty");
	requireFact((await command(["git", "ls-files", "--others", "--exclude-standard", "--", "src", "host", "web"])) === "", "unreviewed_product_file");
	for (const name of [".env", "compose.override.yaml", "compose.override.yml", "docker-compose.override.yaml", "docker-compose.override.yml"]) {
		requireFact(!existsSync(join(TARGET.repo, name)), "unreviewed_compose_overlay", name);
	}
	requireFact(object(json(join(TARGET.repo, "package.json")), "package").version === "0.2.3-beta", "main_only_version");
	const original = await command(["git", "show", `${TARGET.source}:start.sh`]);
	requireFact(readFileSync(join(TARGET.repo, "start.sh"), "utf8").trim() === original.replace(
		'(cd "$ROOT" && docker compose up -d --build)', '(cd "$ROOT" && ./deploy.sh)'), "start_script_unreviewed");
	for (const [name, hash] of Object.entries(BUNDLES)) requireFact(fileHash(join(ARTIFACT, name)) === hash, "bundle_digest", name);
	const files = (await command(["git", "ls-tree", "-r", "--name-only", TARGET.source, "--", ...paths])).split("\n");
	return digest(canonical(files.map(path => [path, fileHash(join(TARGET.repo, path))]).concat([["start.sh", fileHash(join(TARGET.repo, "start.sh"))]])));
}
async function imageSource(container: string, commit: string) {
	const tree = await command(["git", "ls-tree", "-r", commit, "--", "src", "web", "package.json", "bun.lock"]);
	const expected = tree.split("\n").map(line => {
		const match = /^\d+ blob ([a-f0-9]+)\t(.+)$/.exec(line);
		requireFact(match?.[1] && match[2], "source_tree_shape");
		return [match[2], match[1]];
	}).sort();
	const actual: unknown = JSON.parse(await command(["docker", "exec", container, "bun", "-e",
		'const fs=require("node:fs"),c=require("node:crypto"); const files=["package.json","bun.lock",...["src","web"].flatMap(d=>fs.readdirSync("/app/"+d,{recursive:true,withFileTypes:true}).filter(x=>x.isFile()).map(x=>require("node:path").join(x.parentPath,x.name).slice(5)))]; console.log(JSON.stringify(files.map(p=>{const b=fs.readFileSync("/app/"+p);return [p,c.createHash("sha1").update("blob "+b.length+"\\0").update(b).digest("hex")]}).sort()));']));
	requireFact(canonical(actual) === canonical(expected), "container_source_mismatch", commit);
}
function protectedConfig() {
	const paths = [
		join(TARGET.home, ".omo/agent/auth.json"), join(TARGET.home, ".omo/agent/settings.json"),
		join(TARGET.home, ".omo/agent/models.json"), join(TARGET.home, ".omo/omo.jsonc"),
		TOKEN, join(TARGET.zgw, "secrets/notion-token"),
		TARGET.node, "/opt/homebrew/bin/bun",
	];
	const pin = realpathSync(join(TARGET.zgw, "omo/current"));
	requireFact(pin === join(TARGET.zgw, "omo", TARGET.version), "pin_changed");
	requireFact(object(json(join(pin, "node_modules/omo-ai/package.json")), "installed_package").version === TARGET.version, "installed_version");
	return { pin, hashes: paths.map(path => [path, existsSync(path) ? fileHash(path) : null]) };
}
function plistPath(label: string) { return join(TARGET.home, "Library/LaunchAgents", `${label}.plist`); }
async function readPlist(label: string) {
	return object(JSON.parse(await command(["plutil", "-convert", "json", "-o", "-", plistPath(label)])), "plist");
}
export function futurePlist(plist: Record<string, unknown>, checker: boolean, project: string): Record<string, unknown> {
	requireFact(plist.KeepAlive === undefined && plist.AbandonProcessGroup === true, "launchd_lifecycle");
	const vars = object(plist.EnvironmentVariables, "launchd_environment");
	requireFact(vars.ZGW_HOME === TARGET.zgw &&
		Object.keys(vars).every(k => ["PATH", "ZGW_HOME", "COMPOSE_PROJECT_NAME"].includes(k)), "unknown_launchd_environment");
	requireFact(vars.COMPOSE_PROJECT_NAME === undefined || vars.COMPOSE_PROJECT_NAME === project, "launchd_compose_project");
	requireFact(plist.WorkingDirectory === TARGET.root, "legacy_service_directory");
	requireFact(canonical(plist.ProgramArguments) === canonical(checker
		? ["/opt/homebrew/bin/bun", join(TARGET.root, "host/omo-check/check.ts"), "latest"]
		: ["/bin/bash", join(TARGET.root, "start.sh")]), "legacy_service_arguments");
	if (checker) requireFact(canonical(plist.StartCalendarInterval) === canonical({ Hour: 4, Minute: 0 }) &&
		plist.RunAtLoad === undefined, "checker_schedule");
	else requireFact(plist.RunAtLoad === true, "gateway_boot_policy");
	return {
		...plist,
		WorkingDirectory: TARGET.repo,
		ProgramArguments: checker
			? ["/opt/homebrew/bin/bun", join(TARGET.repo, "host/omo-check/check.ts"), "latest", "--nightly"]
			: ["/bin/bash", join(TARGET.repo, "start.sh")],
		EnvironmentVariables: {
			...vars, COMPOSE_PROJECT_NAME: project, OMO_RUNTIME: env.OMO_RUNTIME,
			PATH: `${dirname(TARGET.node)}:${text(vars.PATH, "launchd_path")}`,
		},
	};
}
export const STAGES = [
	"preflight", "pause-attempted", "backed-up", "gateway-stop-attempted",
	"native-drain-attempted", "native-exited", "bridge-owner-retirement-attempted",
	"bridge-stop-attempted", "bridge-owner-retired", "start-attempted", "preserved", "guard-proved",
	"services-install-attempted", "resume-attempted", "complete",
] as const;
export type Stage = typeof STAGES[number];
export function recovery(stage: Stage): string {
	switch (stage) {
		case "preflight": return "No runtime mutation. Old gateway/bridge and public Goal controls remain authoritative.";
		case "pause-attempted":
		case "backed-up": return "Old runtime remains. Inspect the same Goal; a public resume is an operator decision, never an automatic retry.";
		case "gateway-stop-attempted": return "Do not kill the bridge if ownership recheck fails. The native socket and external operator remain the recovery channel. Restore gateway only through reviewed start.sh/deploy.sh with the captured Compose project.";
		case "native-drain-attempted": return "Drain outcome may be unknown. Never kill native or automatically continue the frozen bridge after a drain request. Inspect exact process and service state using the external recovery channel.";
		case "native-exited":
		case "bridge-owner-retirement-attempted": return "Native execution ended. Service retirement may be uncertain; do not automatically continue the frozen bridge or start a replacement. Inspect the exact service owner and process incarnation using the external recovery channel.";
		case "bridge-stop-attempted":
		case "bridge-owner-retired":
		case "start-attempted": return "Bootstrap outcome may be partial. Inspect exact PIDs, socket and container before any action. External operator plus durable backups remain the recovery channel. No automatic DB/history restore or legacy deploy.";
		case "preserved":
		case "guard-proved":
		case "services-install-attempted": return "Keep the new paused parent alive. Inspect HOLD/lease state; never delete fences. Complete or reverse service definitions only after fresh identity and ownership checks.";
		case "resume-attempted":
		case "complete": return "Resume may have started active work. Never kill, roll back, pause, or send resume again automatically. Reconnect to the same parent and inspect the journal and Goal.";
	}
}
async function plan() {
	const docker = await dockerIdentity();
	requireFact(docker.project === "zigmini-gateway", "reviewed_compose_project_changed", docker.project);
	const processIdentity = await processes();
	const owner = bridgeOwner(await command(["launchctl", "print", BRIDGE_SERVICE]), processIdentity.bridge, TARGET.root);
	requireFact(await command([TARGET.node, "--version"]) === TARGET.nodeVersion, "native_node_version_changed");
	requireFact(await command(["/opt/homebrew/bin/bun", "--version"]) === TARGET.bunVersion, "bridge_bun_version_changed");
	const source = await sourceChecks();
	const config = protectedConfig();
	const plists = await Promise.all(LABELS.map(readPlist));
	const uid = Number(await command(["id", "-u"]));
	requireFact(uid === 501, "run_as_janos_not_os_root");
	for (const label of LABELS) {
		const state = await command(["launchctl", "print", `gui/${uid}/${label}`]);
		requireFact(state.includes("state = not running") && !/^\s*pid =/m.test(state), "launchd_job_active", label);
	}
	await imageSource(docker.id, TARGET.protected);
	const binding = JSON.parse(await command(["docker", "exec", docker.id, "bun", "-e",
		'const {Database}=require("bun:sqlite"); const db=new Database("/data/gateway.sqlite",{readonly:true}); try { console.log(JSON.stringify(db.query("SELECT id,thread_id FROM conversations").all())); } finally {db.close();}']));
	requireFact(array(binding, "bindings").filter(row => record(row) && row.id === "main" && row.thread_id === TARGET.session).length === 1,
		"gateway_main_binding");
	const durable = readFileSync(TARGET.session);
	const entries: unknown[] = durable.toString().trimEnd().split("\n").map(line => JSON.parse(line));
	requireFact(object(entries[0], "header").id === TARGET.uuid, "durable_header_uuid");
	const goal = object(object(json(GOAL), "goal_store").goal, "goal");
	requireFact(goal.id === TARGET.goal && goal.threadId === TARGET.uuid, "goal_identity");
	return {
		version: 1, target: TARGET, docker, processIdentity, bridgeOwner: owner, source, config, uid,
		checkoutHead: await command(["git", "rev-parse", "HEAD"]),
		controllerSha256: fileHash(join(ARTIFACT, "cutover.ts")),
		lifecycleHashes: LIFECYCLE_FILES.map(name => [name, fileHash(join(ARTIFACT, name))]),
		protectedState: {
			historySha256: digest(durable), goalSha256: fileHash(GOAL), todoSha256: digest(canonical(latestTodo(entries))),
			goalObjectiveSha256: digest(text(goal.objective, "goal_objective")),
		},
		legacyBridgeSource: ["bridge.ts", "model-control.ts"].map(name => [name, fileHash(join(TARGET.root, "host/omo-bridge", name))]),
		plistHashes: LABELS.map(label => fileHash(plistPath(label))),
		futureServices: plists.map((p, i) => futurePlist(p, i === 1, docker.project)),
		steps: STAGES.map(stage => ({ stage, failure: recovery(stage) })),
		commands: [
			"Nonattaching identity, state, resolved-tool and reload-veto checks; legacy native drain capability is mandatory",
			"Public /goal pause only; capture exact paused Goal, todo, state and complete raw JSONL",
			`docker compose -p ${docker.project} exec -T gateway bun -e <VACUUM INTO unique backup; integrity_check>`,
			`docker compose -p ${docker.project} kill -s SIGTERM gateway; bounded stopped-state observation`,
			"Repeat native checks with zero gateway attachments; revalidate PID identities",
			"Subscribe to exact process exits, freeze the old bridge, request native SIGUSR1 drain, and require native NOTE_EXIT",
			"Retire the reviewed Submitted KeepAlive owner before TERM/CONT; require bridge NOTE_EXIT, absent job/process group and free endpoints",
			"Start verified bridge bundle beside unchanged model/continuity helpers in run evidence",
			`COMPOSE_PROJECT_NAME=${docker.project} /bin/bash ${TARGET.repo}/start.sh (calls ./deploy.sh)`,
			"Gateway /api/model opens retained canonical parent BEFORE observer; verify exact preservation",
			"Acquire ordinary guard; require native_unfinished_goal and held=false, not maintenance eligibility",
			"Repoint existing gateway/checker LaunchAgents; checker latest --nightly, unchanged 04:00 and cutoff",
			"Write resume-attempted journal BEFORE exactly one public /goal resume; never replay",
		],
	};
}
export function reviewDigest(value: Record<string, unknown>): string {
	const { historySha256: _history, goalSha256: _goal, ...binding } = object(value.protectedState, "plan_state");
	// The reviewed identity/objective/todo/source/config remain bound. History
	// and Goal usage accounting can append while this very turn finishes.
	// Capture and compare their exact quiescent bytes before/after teardown.
	return digest(canonical({ ...value, protectedState: binding }));
}

async function healthy(upgraded: boolean) {
	const result = await http("/api/health");
	const value = object(result.value, "health");
	requireFact(result.status === 200 && value.ok === true && value.omo === "ready" && value.busy === false, "gateway_not_quiescent");
	if (upgraded) requireFact(value.maintenanceHeld === false, "gateway_maintenance_held");
}
export async function waitGatewayQuiescent(url: string): Promise<void> {
	const completed = Promise.withResolvers<void>();
	const socket = new WebSocket(`${url.replace(/^http/, "ws")}/ws`);
	let checking = false;
	let checkAgain = false;
	const check = async () => {
		checkAgain = true;
		if (checking) return;
		checking = true;
		try {
			do {
				checkAgain = false;
				const result = await http("/api/health", undefined, url);
				const value = object(result.value, "health");
				requireFact(result.status === 200 && value.ok === true && value.omo === "ready" &&
					typeof value.busy === "boolean", "gateway_not_ready");
				if (!value.busy) { completed.resolve(); return; }
			} while (checkAgain);
		} finally { checking = false; }
	};
	socket.onopen = () => socket.send(JSON.stringify({
		type: "hello", data: { client: "continuity-cutover", version: "1" },
	}));
	socket.onmessage = event => {
		try {
			const value = object(JSON.parse(String(event.data)), "gateway_event");
			if (value.type === "state.snapshot" || (value.type === "turn.completed" && value.conv === "main")) {
				void check().catch((error: unknown) =>
					completed.reject(error instanceof Error ? error : new Hold("gateway_settlement_error", error)));
			}
		} catch (error) {
			completed.reject(error instanceof Error ? error : new Hold("gateway_settlement_error", error));
		}
	};
	socket.onerror = () => completed.reject(new Hold("gateway_settlement_socket_error"));
	socket.onclose = () => completed.reject(new Hold("gateway_settlement_socket_closed"));
	try { await bounded(completed.promise, AbortSignal.timeout(120_000)); }
	finally { socket.close(); }
}
async function observe(label: string, check: () => Promise<boolean>, ms: number): Promise<void> {
	const deadline = Date.now() + ms;
	do {
		if (await check()) return;
		// Operational bounded state observation, never used by isolated tests.
		await Bun.sleep(Math.min(250, Math.max(0, deadline - Date.now())));
	} while (Date.now() < deadline);
	throw new Hold("observation_timeout", label);
}
async function pidGone(pid: number): Promise<boolean> {
	const rows = await command(["ps", "-A", "-o", "pid="]);
	return !rows.split(/\s+/).includes(String(pid));
}
async function signalProcess(pid: number, identity: string, signal: NodeJS.Signals): Promise<void> {
	requireFact(await command(["ps", "-ww", "-p", String(pid), "-o", "pid=,ppid=,lstart=,command="]) === identity,
		"process_identity_changed_before_signal", { pid, signal });
	process.kill(pid, signal);
}
function save(path: string, value: unknown) {
	writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx", mode: 0o600 });
}
export async function gatewayGoalCommand(url: string, mode: "pause" | "resume"): Promise<void> {
	const completed = Promise.withResolvers<void>();
	const socket = new WebSocket(`${url.replace(/^http/, "ws")}/ws`);
	const message = `/goal ${mode}`;
	let sent = false;
	socket.onopen = () => socket.send(JSON.stringify({
		type: "hello", data: { client: "continuity-cutover", version: "1" },
	}));
	socket.onmessage = event => {
		try {
			const value = object(JSON.parse(String(event.data)), "gateway_event");
			if (value.type === "state.snapshot" && !sent) {
				requireFact(object(value.data, "gateway_snapshot").omo === "ready", "gateway_not_ready_for_goal");
				sent = true;
				socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: message } }));
			} else if (sent && value.type === "message.user" && value.conv === "main" &&
				record(value.data) && value.data.text === message) completed.resolve();
			else if (value.type === "error") completed.reject(new Hold("gateway_goal_error", value.data));
		} catch (error) {
			completed.reject(error instanceof Error ? error : new Hold("gateway_goal_invalid_event", error));
		}
	};
	socket.onerror = () => completed.reject(new Hold("gateway_goal_socket_error"));
	socket.onclose = () => completed.reject(new Hold("gateway_goal_socket_closed"));
	try { await bounded(completed.promise, AbortSignal.timeout(15_000)); }
	finally { socket.close(); }
}
export async function resumeOnce(dispatch: () => Promise<void>, directory: string, handle: string): Promise<void> {
	// An exclusive durable marker survives a lost response or operator crash.
	// Even a caller that erroneously retries cannot send a second resume.
	save(join(directory, "resume-attempt.json"), { uuid: TARGET.uuid, goal: TARGET.goal, handle });
	await dispatch();
}
export function assertExternalOperator(report: string, pid: number, args: readonly string[]): void {
	const properties = /^\tproperties = (.+)$/m.exec(report)?.[1]?.split(" | ") ?? [];
	const loadedArgs = /^\targuments = \{\n([\s\S]*?)^\t\}/m.exec(report)?.[1]?.trim().split("\n").map(line => line.trim());
	requireFact(report.startsWith("gui/501/com.zigmini.continuity-cutover = {\n") &&
		/^\ttype = LaunchAgent$/m.test(report) && /^\tstate = running$/m.test(report) &&
		/^\tpid = (\d+)$/m.exec(report)?.[1] === String(pid) &&
		properties.includes("abandon process group") && !properties.includes("keepalive") &&
		canonical(loadedArgs) === canonical(args), "operator_lifecycle_unproved");
}
async function execute(review: string, runName: string) {
	requireFact(/^[a-zA-Z0-9_-]{1,60}$/.test(runName), "run_name");
	requireFact(process.ppid === 1 && process.env.XPC_SERVICE_NAME === "com.zigmini.continuity-cutover",
		"external_launchd_operator_required");
	assertExternalOperator(await command(["launchctl", "print", "gui/501/com.zigmini.continuity-cutover"]),
		process.pid, ["/opt/homebrew/bin/bun", join(ARTIFACT, "cutover.ts"), "execute", review, runName]);
	const beforePlan = await plan();
	requireFact(reviewDigest(beforePlan) === review, "review_digest_mismatch");
	const dir = join(ARTIFACT, `cutover-run-${runName}`);
	mkdirSync(dir, { mode: 0o700 }); // Existing run means HOLD: never retry a partial execution.
	let stage: Stage = "preflight";
	const mark = (next: Stage, data?: unknown) => {
		stage = next;
		appendFileSync(join(dir, "journal.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), stage, data })}\n`, { mode: 0o600 });
	};
	let client: OmoClient | undefined;
	let exits: ReturnType<typeof watchProcessExits> | undefined;
	try {
		save(join(dir, "reviewed-plan.json"), beforePlan);
		client = await connect();
		assertDrainProtocol(await rpc(client, "get_protocol_info"));
		const initialRow = parentRow(await rpc(client, "list_sessions", { include_workers: true, include_all: true }), 1, false);
		const g = object(object(json(GOAL), "goal").goal, "goal");
		requireFact(g.id === TARGET.goal && g.threadId === TARGET.uuid &&
			digest(text(g.objective, "goal_objective")) === beforePlan.protectedState.goalObjectiveSha256, "reviewed_goal_changed");
		if (g.status === "active") {
			mark("pause-attempted");
			await gatewayGoalCommand(TARGET.gateway, "pause");
		}
		await observe("public Goal pause", async () => object(object(json(GOAL), "goal").goal, "goal").status === "paused", 30_000);
		const pausedClient = client;
		await observe("current native turn settled", async () => {
			const state = await rpc(pausedClient, "get_state", { sessionId: initialRow.sessionId });
			try { assertIdle(state); return true; }
			catch (error) {
				if (error instanceof Hold && (error.code === "native_not_idle" ||
					/^native_(pendingQuestions|steering|followUp|ordered)_pending$/.test(error.code))) return false;
				throw error;
			}
		}, 120_000);
		await waitGatewayQuiescent(TARGET.gateway);
		const before = await snapshot(client, 1, false);
		requireFact(object(object(before.goal, "goal").goal, "goal").status === "paused", "goal_not_paused");
		requireFact(digest(canonical(before.todo)) === beforePlan.protectedState.todoSha256 &&
			digest(text(object(object(before.goal, "goal").goal, "goal").objective, "goal_objective")) ===
			beforePlan.protectedState.goalObjectiveSha256, "reviewed_state_changed");
		save(join(dir, "protected-before.json"), before);
		writeFileSync(join(dir, "parent-before.jsonl"), before.sessionBytes, { flag: "wx", mode: 0o600 });
		writeFileSync(join(dir, "goal-before.json"), before.goalBytes, { flag: "wx", mode: 0o600 });
		for (const label of LABELS) copyFileSync(plistPath(label), join(dir, `${label}.before.plist`));
		const backup = `/data/backups/continuity-${runName}.sqlite`;
		const backupResult = await command(["docker", "compose", "-p", beforePlan.docker.project, "exec", "-T", "gateway", "bun", "-e",
			`const {Database}=require("bun:sqlite"); const fs=require("node:fs"); fs.mkdirSync("/data/backups",{recursive:true}); const db=new Database("/data/gateway.sqlite"); try {db.query("VACUUM INTO ?").run(${JSON.stringify(backup)});}finally{db.close();} const copy=new Database(${JSON.stringify(backup)},{readonly:true}); try{const checks=copy.query("PRAGMA integrity_check").values(); if(JSON.stringify(checks)!=='[["ok"]]')throw new Error("backup integrity"); console.log(JSON.stringify({backup:${JSON.stringify(backup)},checks}));}finally{copy.close();}`],
			beforePlan.docker.project, 60_000);
		save(join(dir, "sqlite-backup.json"), JSON.parse(backupResult));
		mark("backed-up", { backup });
		requireFact(fileHash(join(ARTIFACT, "cutover.ts")) === beforePlan.controllerSha256 &&
			canonical(LIFECYCLE_FILES.map(name => [name, fileHash(join(ARTIFACT, name))])) ===
			canonical(beforePlan.lifecycleHashes), "reviewed_controller_changed");
		requireFact(canonical(protectedConfig()) === canonical(beforePlan.config), "protected_config_changed");
		requireFact(canonical(await processes()) === canonical(beforePlan.processIdentity), "old_process_identity_changed");
		requireFact(canonical(bridgeOwner(await command(["launchctl", "print", BRIDGE_SERVICE]),
			beforePlan.processIdentity.bridge, TARGET.root)) === canonical(beforePlan.bridgeOwner), "bridge_owner_changed");
		assertPreserved(before, await snapshot(client, 1, false));
		requireFact(canonical(await dockerIdentity()) === canonical(beforePlan.docker), "container_identity_changed");
		for (const label of LABELS) {
			const service = await command(["launchctl", "print", `gui/${beforePlan.uid}/${label}`]);
			requireFact(service.includes("state = not running") && !/^\s*pid =/m.test(service), "launchagent_active_before_teardown", label);
		}
		// start.sh would start unrelated voice services if they disappeared.
		// Refuse rather than expanding this cutover's scope.
		const listeners = await command(["lsof", "-nP", "-iTCP", "-sTCP:LISTEN"]);
		for (const port of [8787, 23244, 23245]) requireFact(
			listeners.includes(`:${port} (LISTEN)`), "unrelated_service_not_running", port);
		// Fail before stopping the gateway if the OS exit observer cannot start.
		exits = watchProcessExits(beforePlan.processIdentity);
		await exits.expect("ready");
		// Stop ingress first; never let the old gateway claim the new requester.
		mark("gateway-stop-attempted");
		await command(["docker", "compose", "-p", beforePlan.docker.project, "kill", "-s", "SIGTERM", "gateway"], beforePlan.docker.project);
		await observe("old gateway stopped", async () =>
			(await command(["docker", "inspect", "-f", "{{.State.Running}}", beforePlan.docker.id])) === "false", 30_000);
		assertPreserved(before, await snapshot(client, 0, false));
		requireFact(canonical(await processes()) === canonical(beforePlan.processIdentity), "old_process_identity_changed");
		requireFact(canonical(beforePlan.legacyBridgeSource) === canonical(
			["bridge.ts", "model-control.ts"].map(name => [name, fileHash(join(TARGET.root, "host/omo-bridge", name))])),
			"legacy_bridge_source_changed");
		assertDrainProtocol(await rpc(client, "get_protocol_info"));
		client.stop(); client = undefined;
		const watcher = exits;
		let bridgePaused = false;
		let drainRequested = false;
		try {
			mark("native-drain-attempted");
			await signalProcess(beforePlan.processIdentity.bridge, beforePlan.processIdentity.bridgeIdentity, "SIGSTOP");
			bridgePaused = true;
			requireFact((await command(["ps", "-p", String(beforePlan.processIdentity.bridge), "-o", "state="])).includes("T"),
				"bridge_not_stopped");
			drainRequested = true;
			await signalProcess(beforePlan.processIdentity.native, beforePlan.processIdentity.nativeIdentity, "SIGUSR1");
			await watcher.expect("native-exited");
			mark("native-exited", { pid: beforePlan.processIdentity.native, barrier: "NOTE_EXIT" });
			requireFact(canonical(bridgeOwner(await command(["launchctl", "print", BRIDGE_SERVICE]),
				beforePlan.processIdentity.bridge, TARGET.root)) === canonical(beforePlan.bridgeOwner), "bridge_owner_changed");
			requireFact(await command(["ps", "-ww", "-p", String(beforePlan.processIdentity.bridge),
				"-o", "pid=,ppid=,lstart=,command="]) === beforePlan.processIdentity.bridgeIdentity, "bridge_identity_changed");
			mark("bridge-owner-retirement-attempted", { service: BRIDGE_SERVICE });
			await command(["launchctl", "remove", BRIDGE_LABEL]);
			mark("bridge-stop-attempted");
			await signalProcess(beforePlan.processIdentity.bridge, beforePlan.processIdentity.bridgeIdentity, "SIGTERM");
			await signalProcess(beforePlan.processIdentity.bridge, beforePlan.processIdentity.bridgeIdentity, "SIGCONT");
			bridgePaused = false;
			await watcher.expect("bridge-exited");
		} finally {
			// An unsuccessful observer does not prove that native is still alive.
			// Once drain was requested, keep an uncertain generation frozen.
			if (bridgePaused && !drainRequested) {
				await signalProcess(beforePlan.processIdentity.bridge, beforePlan.processIdentity.bridgeIdentity, "SIGCONT");
			}
		}
		await watcher.stop();
		exits = undefined;
		// NOTE_EXIT precedes reaping, and launchctl remove is asynchronous.
		// Wait for positive retirement state; silence over an interval is not proof.
		await observe("retired bridge owner and process group", async () => {
			const registered = await command(["launchctl", "list"]);
			const remaining = await command(["ps", "-A", "-o", "pid=,pgid="]);
			return !registered.split("\n").some(line => line.trim().split(/\s+/).at(-1) === BRIDGE_LABEL) &&
				!remaining.split("\n").some(line => line.trim().split(/\s+/)[1] === String(beforePlan.processIdentity.bridge));
		}, 30_000);
		const vacant = await command(["lsof", "-nP", "-iTCP", "-sTCP:LISTEN"]);
		requireFact(!vacant.includes(":18990 (LISTEN)") && !existsSync(join(TARGET.zgw, "run/omo-rpc.sock")),
			"replacement_endpoint_occupied");
		mark("bridge-owner-retired", { service: BRIDGE_SERVICE });
		requireFact(await sourceChecks() === beforePlan.source, "source_changed_before_start");
		requireFact(canonical(protectedConfig()) === canonical(beforePlan.config), "protected_config_changed");
		const bundleDir = join(dir, "bridge");
		mkdirSync(bundleDir, { mode: 0o700 });
		copyFileSync(join(ARTIFACT, "bridge.build.js"), join(bundleDir, "bridge.build.js"));
		for (const name of ["model-control.ts", "continuity-control.ts"]) {
			copyFileSync(join(TARGET.repo, "host/omo-bridge", name), join(bundleDir, name));
		}
		mark("start-attempted");
		// The external launchd operator has AbandonProcessGroup; this bridge is the
		// replacement production bridge, not disposable test infrastructure.
		const bridge = Bun.spawn(["/opt/homebrew/bin/bun", join(bundleDir, "bridge.build.js")], {
			cwd: TARGET.home, env, stdin: "ignore",
			stdout: Bun.file(join(dir, "bridge.log")), stderr: Bun.file(join(dir, "bridge-error.log")),
		});
		bridge.unref();
		await observe("replacement listener", async () => {
			requireFact(bridge.exitCode === null, "new_bridge_exited", bridge.exitCode);
			const ports = await command(["lsof", "-nP", "-iTCP", "-sTCP:LISTEN"]);
			return ports.split("\n").some(line => line.trim().split(/\s+/)[1] === String(bridge.pid) && line.includes(":18990 (LISTEN)"));
		}, 90_000);
		await command(["/bin/bash", join(TARGET.repo, "start.sh")], beforePlan.docker.project, 1_200_000);
		await healthy(true);
		const opened = await http("/api/model");
		requireFact(opened.status === 200, "gateway_parent_open_failed");
		client = await connect(); // Never an open_session or attach_session.
		const after = await snapshot(client, 1, true);
		assertPreserved(before, after);
		const newNative = await nativeChild(bridge.pid);
		save(join(dir, "protected-after.json"), after);
		requireFact(await pidGone(beforePlan.processIdentity.bridge) && await pidGone(beforePlan.processIdentity.native), "old_pid_returned");
		requireFact(canonical(protectedConfig()) === canonical(beforePlan.config), "protected_config_changed");
		const newDocker = await dockerIdentity();
		requireFact(newDocker.project === beforePlan.docker.project && newDocker.id !== beforePlan.docker.id, "replacement_compose_identity");
		await imageSource(newDocker.id, TARGET.source);
		mark("preserved", { newDocker, bridgePid: bridge.pid, nativePid: newNative });
		const guard = await http("/internal/maintenance", { operation: "acquire", id: crypto.randomUUID() });
		const refusal = object(guard.value, "guard");
		requireFact(guard.status === 409 && refusal.error === "native_unfinished_goal" && refusal.held === false,
			"guard_did_not_safely_refuse_paused_goal", guard);
		await healthy(true);
		mark("guard-proved", guard);
		// Existing checker stays untouched until the full new guard has refused
		// the unfinished Goal and released its own check fence positively.
		mark("services-install-attempted");
		for (const [index, label] of LABELS.entries()) {
			requireFact(fileHash(plistPath(label)) === beforePlan.plistHashes[index], "launchagent_changed", label);
			const service = await command(["launchctl", "print", `gui/${beforePlan.uid}/${label}`]);
			requireFact(service.includes("state = not running") && !/^\s*pid =/m.test(service), "launchagent_active", label);
			const next = join(dir, `${label}.next.plist`);
			save(next, beforePlan.futureServices[index]);
			await command(["plutil", "-convert", "xml1", next]);
			await command(["plutil", "-lint", next]);
			await command(["launchctl", "bootout", `gui/${beforePlan.uid}/${label}`]);
			copyFileSync(next, plistPath(label));
			await command(["launchctl", "bootstrap", `gui/${beforePlan.uid}`, plistPath(label)]);
			requireFact(canonical(await readPlist(label)) === canonical(beforePlan.futureServices[index]), "installed_service_mismatch");
			if (index === 0) {
				// RunAtLoad launches another start.sh. It must have finished before
				// resume; otherwise deploy could race with resumed native work.
				await observe("future gateway boot completed", async () => {
					const state = await command(["launchctl", "print", `gui/${beforePlan.uid}/${label}`]);
					if (!state.includes("state = not running")) return false;
					requireFact(state.includes("last exit code = 0"), "gateway_launchagent_failed", state);
					return !/^\s*pid =/m.test(state);
				}, 1_200_000);
			}
		}
		assertPreserved(before, await snapshot(client, 1, true));
		requireFact(canonical(protectedConfig()) === canonical(beforePlan.config), "protected_config_changed");
		await healthy(true);
		// A journal write precedes the irreversible dispatch: response loss MUST
		// NOT permit another resume or teardown in a catch/finally branch.
		mark("resume-attempted", { uuid: TARGET.uuid, goal: TARGET.goal });
		await resumeOnce(() => gatewayGoalCommand(TARGET.gateway, "resume"), dir, after.handle);
		await observe("same Goal resumed", async () => {
			const current = object(object(json(GOAL), "goal_store").goal, "goal");
			requireFact(current.id === TARGET.goal && current.threadId === TARGET.uuid, "resumed_goal_identity");
			return current.status === "active" || current.status === "complete";
		}, 30_000);
		mark("complete");
	} catch (error) {
		const reason = error instanceof Error ? { name: error.name, message: error.message, ...(error instanceof Hold ? { detail: error.detail } : {}) } : { value: String(error) };
		save(join(dir, "HOLD.json"), { stage, reason, recovery: recovery(stage), automaticRetry: false });
		throw error;
	} finally {
		client?.stop(); // Only the nonattaching observer, never a live owner.
		await exits?.stop();
	}
}

export async function main(args: readonly string[]): Promise<void> {
	switch (args[0] ?? "plan") {
		case "plan": {
			requireFact(args.length <= 1, "usage");
			const value = await plan();
			console.log(JSON.stringify({ reviewSha256: reviewDigest(value), plan: value }, null, 2));
			return;
		}
		case "check": {
			requireFact(args.length === 1, "usage");
			const value = await plan();
			await healthy(false);
			const client = await connect();
			try {
				const state = await snapshot(client, 1, false);
				console.log(JSON.stringify({
					status: "CHECKED_NOT_EXECUTED", reviewSha256: reviewDigest(value),
					legacyDrainStillRequired: true,
					uuid: TARGET.uuid, goal: TARGET.goal, todoSha256: digest(canonical(state.todo)),
					historyEntries: state.entries.length, sessionSha256: digest(state.sessionBytes),
				}, null, 2));
			} finally { client.stop(); }
			return;
		}
		case "execute": {
			requireFact(args.length === 3 && /^[a-f0-9]{64}$/.test(args[1] ?? ""), "usage");
			const review = args[1]; const runName = args[2];
			requireFact(review && runName, "usage");
			await execute(review, runName);
			return;
		}
		default: throw new Hold("usage", "cutover.ts plan | check | execute REVIEW_SHA256 UNIQUE_RUN_NAME");
	}
}
if (import.meta.main) {
	try { await main(process.argv.slice(2)); }
	catch (error) {
		console.error(JSON.stringify(error instanceof Hold
			? { status: "HOLD", code: error.code, detail: error.detail }
			: { status: "HOLD", error: error instanceof Error ? error.message : String(error) }, null, 2));
		process.exitCode = 2;
	}
}

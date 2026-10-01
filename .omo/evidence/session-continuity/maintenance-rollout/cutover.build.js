#!/usr/bin/env bun
// @bun

// .omo/evidence/session-continuity/maintenance-rollout/cutover.ts
import { createHash } from "crypto";
import { execFile } from "child_process";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  watch,
  writeFileSync
} from "fs";
import { dirname, join } from "path";
import { promisify } from "util";

// src/omo/client.ts
class OmoCommandError extends Error {
  command;
  code;
  constructor(command, code) {
    super(`${command}: ${code}`);
    this.command = command;
    this.code = code;
  }
}

class OmoClient {
  url;
  token;
  handlers;
  connectionId;
  ws = null;
  nextId = 1;
  instanceId = crypto.randomUUID();
  pending = new Map;
  status = "disconnected";
  stopped = false;
  retryMs = 1000;
  retryTimer;
  constructor(url, token, handlers, connectionId) {
    this.url = url;
    this.token = token;
    this.handlers = handlers;
    this.connectionId = connectionId;
  }
  get currentStatus() {
    return this.status;
  }
  start() {
    this.stopped = false;
    this.connect();
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    this.ws?.close();
  }
  command(type, params = {}) {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN)
      return Promise.reject(new Error("omo_not_connected"));
    const id = `g${this.instanceId}:${this.nextId++}`;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { command: type, resolve, reject });
      ws.send(JSON.stringify({ id, type, ...params }));
    });
  }
  send(record) {
    this.ws?.send(JSON.stringify(record));
  }
  resumeUi() {
    return this.connectionId ? this.command("zgw_transport_resume") : Promise.resolve();
  }
  setStatus(status, detail) {
    this.status = status;
    this.handlers.onStatus(status, detail);
  }
  connect() {
    this.setStatus("connecting");
    if (this.stopped)
      return;
    const ws = new WebSocket(this.url, { headers: {
      Authorization: `Bearer ${this.token}`,
      ...this.connectionId ? { "x-zgw-connection-id": this.connectionId } : {}
    } });
    this.ws = ws;
    ws.onopen = () => {
      let continuityLoss;
      (this.connectionId ? this.command("zgw_transport_info") : Promise.resolve({ previousFailure: null })).then((transport) => {
        if (transport.previousFailure)
          continuityLoss = `requester_continuity_lost:${transport.previousFailure}`;
        return this.command("get_protocol_info");
      }).then((info) => {
        const mode = info.mode;
        if (mode !== "multi")
          throw new Error(`omo host is not multi-session (mode=${mode})`);
        return this.command("set_client_info", { width: 100, capabilities: ["question", "extension_events"] });
      }).then(() => {
        if (this.ws !== ws || this.stopped)
          return;
        this.retryMs = 1000;
        this.setStatus("ready", continuityLoss);
      }).catch((error) => {
        this.setStatus("disconnected", error.message);
        ws.close();
      });
    };
    ws.onmessage = (event) => {
      if (this.ws === ws)
        this.handleLine(String(event.data));
    };
    ws.onclose = (event) => {
      if (this.ws !== ws)
        return;
      for (const [, p] of this.pending)
        p.reject(new Error("omo_disconnected"));
      this.pending.clear();
      this.ws = null;
      this.setStatus("disconnected", event.reason || undefined);
      if (!this.stopped) {
        this.retryTimer = setTimeout(() => this.connect(), this.retryMs);
        this.retryMs = Math.min(this.retryMs * 2, 30000);
      }
    };
    ws.onerror = () => ws.close();
  }
  handleLine(line) {
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      return;
    }
    if (record.type === "response") {
      const response = record;
      const p = this.pending.get(response.id);
      if (!p)
        return;
      this.pending.delete(response.id);
      if (response.success)
        p.resolve(response.data);
      else
        p.reject(new OmoCommandError(p.command, response.error ?? "unknown_error"));
      return;
    }
    this.handlers.onEvent(record);
  }
}

// src/maintenance.ts
class MaintenanceError extends Error {
  code;
  status;
  constructor(code, status = 409) {
    super(code);
    this.code = code;
    this.status = status;
  }
}
function record(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
async function bounded(operation, signal) {
  signal.throwIfAborted();
  let abort;
  try {
    return await Promise.race([
      operation,
      new Promise((_, reject) => {
        abort = () => reject(new MaintenanceError("maintenance_timeout", 503));
        signal.addEventListener("abort", abort, { once: true });
      })
    ]);
  } finally {
    if (abort)
      signal.removeEventListener("abort", abort);
  }
}

// .omo/evidence/session-continuity/maintenance-rollout/cutover.ts
var TARGET = {
  repo: "/Users/janos/Developer/zigmini-gateway-wt/session-continuity-maintenance",
  root: "/Users/janos/Developer/zigmini-gateway",
  home: "/Users/janos",
  zgw: "/Users/janos/.zigmini-gateway",
  source: "60451b41063d5665320b1b1d12da5e6ced13b2b5",
  protected: "54214ac",
  uuid: "01a0f25b-cbd7-7f75-b3ba-f236d81bf905",
  goal: "c21191e6-68c4-458f-9c17-fc5273bda440",
  session: "/Users/janos/.zigmini-gateway/omo-agent/sessions/zgw-main-20260930T115358Z.jsonl",
  version: "5.0.1",
  bridge: "ws://127.0.0.1:18990",
  gateway: "http://127.0.0.1:8700"
};
var ARTIFACT = join(TARGET.repo, ".omo/evidence/session-continuity/maintenance-rollout");
var GOAL = join(TARGET.zgw, "omo-agent/sessions/extensions/goal", `${TARGET.uuid}.json`);
var TOKEN = join(TARGET.zgw, "secrets/omo-ws-token");
var LABELS = ["com.zigmini.gateway", "com.zigmini.omo-check"];
var BUNDLES = {
  "bridge.build.js": "f2037e9e83e32d46920c85c965f37a212d8f16cdf66336f26567887559d14688",
  "gateway.build.js": "6a3705dd7482a730f5da051914c393551b3c355b9f635883c8b704a0778d625e",
  "checker.build.js": "be1d7851b9317de5d1bb278a749bcc5c23f7b135c48928caaee34117a1cf1e54"
};

class Hold extends Error {
  code;
  detail;
  name = "Hold";
  constructor(code, detail = null) {
    super(`HOLD: ${code}`);
    this.code = code;
    this.detail = detail;
  }
}
function requireFact(condition, code, detail) {
  if (!condition)
    throw new Hold(code, detail);
}
function object(value, label) {
  requireFact(record(value), `${label}_shape`);
  return value;
}
function array(value, label) {
  requireFact(Array.isArray(value), `${label}_shape`);
  return value;
}
function text(value, label) {
  requireFact(typeof value === "string" && value.length > 0, `${label}_shape`);
  return value;
}
function json(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}
function canonical(value) {
  if (Array.isArray(value))
    return `[${value.map(canonical).join(",")}]`;
  if (record(value))
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  return JSON.stringify(value) ?? "undefined";
}
function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}
function fileHash(path) {
  return digest(readFileSync(path));
}
var exec = promisify(execFile);
var env = {
  HOME: TARGET.home,
  ZGW_HOME: TARGET.zgw,
  PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
};
async function command(argv, project, timeout = 15000) {
  const [bin, ...args] = argv;
  requireFact(bin, "empty_command");
  try {
    const result = await exec(bin, args, {
      cwd: TARGET.repo,
      env: { ...env, ...project ? { COMPOSE_PROJECT_NAME: project } : {} },
      timeout,
      killSignal: "SIGTERM",
      maxBuffer: 64 * 1024 * 1024
    });
    return result.stdout.trim();
  } catch (error) {
    if (error instanceof Error)
      throw new Hold("command_failed_or_timed_out", { argv, error: error.message });
    throw error;
  }
}
async function http(path, body, baseUrl = TARGET.gateway) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: body ? "POST" : "GET",
    redirect: "error",
    signal: AbortSignal.timeout(20000),
    headers: body ? { authorization: `Bearer ${readFileSync(TOKEN, "utf8").trim()}`, "content-type": "application/json" } : {},
    ...body ? { body: JSON.stringify(body) } : {}
  });
  return { status: response.status, value: await response.json() };
}
async function connect() {
  const ready = Promise.withResolvers();
  const client = new OmoClient(TARGET.bridge, readFileSync(TOKEN, "utf8").trim(), {
    onEvent() {},
    onStatus(status, detail) {
      if (status === "ready")
        ready.resolve();
      else if (detail)
        ready.reject(new Hold("observer_connection", detail));
    }
  });
  client.start();
  try {
    await bounded(ready.promise, AbortSignal.timeout(1e4));
    return client;
  } catch (error) {
    client.stop();
    throw error;
  }
}
async function rpc(client, type, params = {}) {
  return bounded(client.command(type, params), AbortSignal.timeout(15000));
}
function composeIdentity(value) {
  const rows = array(value, "docker");
  requireFact(rows.length === 1, "exclusive_gateway_container");
  const container = object(rows[0], "container");
  const config = object(container.Config, "container_config");
  const labels = object(config.Labels, "compose_labels");
  const project = text(labels["com.docker.compose.project"], "compose_project");
  requireFact(/^[a-z0-9][a-z0-9_-]*$/.test(project), "compose_project_invalid");
  requireFact(labels["com.docker.compose.service"] === "gateway" && labels["com.docker.compose.oneoff"] === "False", "compose_service");
  const mounts = array(container.Mounts, "mounts").map((x) => object(x, "mount"));
  requireFact(mounts.some((x) => x.Source === join(TARGET.zgw, "gateway-data") && x.Destination === "/data" && x.RW === true), "database_mount");
  requireFact(object(container.State, "container_state").Running === true, "gateway_not_running");
  return { id: text(container.Id, "container_id"), project, image: text(container.Image, "image") };
}
async function dockerIdentity() {
  const ids = (await command(["docker", "ps", "-q", "--filter", "label=com.docker.compose.service=gateway"])).split(/\s+/).filter(Boolean);
  requireFact(ids.length === 1, "exclusive_gateway_container", ids);
  return composeIdentity(JSON.parse(await command(["docker", "inspect", ...ids])));
}
function assertIdle(value) {
  const state = object(value, "state");
  requireFact(["isStreaming", "isCompacting", "isBashRunning"].every((k) => state[k] === false) && state.pendingMessageCount === 0 && state.retryAttempt === 0, "native_not_idle");
  for (const key of ["pendingQuestions", "steering", "followUp", "ordered"]) {
    requireFact(array(state[key], key).length === 0, `native_${key}_pending`);
  }
}
function assertOwnership(value, path, uuid) {
  const ready = object(value, "readiness");
  requireFact(ready.version === 1 && ready.sessionId === uuid && ready.sessionPath === path, "readiness_identity");
  requireFact(ready.status === "unknown" && ready.reason === "unfinished_goal", "bootstrap_ownership_unproved", ready);
}
function assertDrainProtocol(value) {
  const protocol = object(value, "drain_protocol");
  requireFact(protocol.mode === "multi" && protocol.engineVersion === "2026.9.27" && array(protocol.capabilities, "drain_capabilities").includes("generation_handoff"), "native_drain_unavailable");
}
function parentRow(value, attachments, upgraded) {
  const rows = array(object(value, "registry").sessions, "sessions");
  requireFact(rows.length === 1, "exclusive_parent_registry", rows);
  const row = object(rows[0], "parent");
  const context = object(row.context, "parent_context");
  requireFact(row.kind === "interactive" && row.status === "open" && row.attachments === attachments && row.durableSessionId === TARGET.uuid && row.sessionPath === TARGET.session && context.zgw_conv === "main" && (upgraded ? context.zgw_role === "main" : context.zgw_role === undefined || context.zgw_role === "main"), "parent_identity_or_owner", row);
  return { ...row, sessionId: text(row.sessionId, "routing_handle") };
}
function latestTodo(entries) {
  let todo;
  for (const raw of entries) {
    const entry = object(raw, "entry");
    if (entry.type === "custom" && entry.customType === "senpi.todo-state")
      todo = entry.data;
    if (record(entry.message) && entry.message.role === "toolResult" && ["todo", "todowrite"].includes(String(entry.message.toolName)))
      todo = entry.message.details;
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
function assertResolvedTools(entries) {
  const results = new Set(entries.flatMap((raw) => {
    const entry = object(raw, "entry");
    return record(entry.message) && entry.message.role === "toolResult" ? [entry.message.toolCallId] : [];
  }));
  for (const raw of entries) {
    const message = object(raw, "entry").message;
    if (!record(message) || message.role !== "assistant" || !Array.isArray(message.content))
      continue;
    for (const part of message.content)
      if (record(part) && part.type === "toolCall") {
        requireFact(typeof part.id === "string" && results.has(part.id), "unresolved_tool", part.id);
      }
  }
}
async function snapshot(client, attachments, upgraded) {
  const protocol = object(await rpc(client, "get_protocol_info"), "protocol");
  requireFact(protocol.mode === "multi" && protocol.engineVersion === "2026.9.27" && array(protocol.capabilities, "capabilities").includes("durable_session_id"), "native_protocol_version");
  const row = parentRow(await rpc(client, "list_sessions", { include_workers: true, include_all: true }), attachments, upgraded);
  const commands = object(await rpc(client, "get_commands", { sessionId: row.sessionId }), "commands");
  requireFact(array(commands.commands, "commands").some((command) => record(command) && command.name === "goal" && command.source === "extension"), "public_goal_command_unavailable");
  const state = object(await rpc(client, "get_state", { sessionId: row.sessionId }), "state");
  assertIdle(state);
  requireFact(state.sessionFile === TARGET.session && realpathSync(TARGET.session) === TARGET.session, "canonical_path");
  requireFact(state.thinkingLevel === "high" && state.autoCompactionEnabled === true && record(state.model) && state.model.id === "gpt-6-astra" && state.model.provider === "chatgpt-subscription", "protected_model_controls");
  const entries = array(object(await rpc(client, "get_entries", { sessionId: row.sessionId }), "entries_reply").entries, "entries");
  assertResolvedTools(entries);
  const todo = latestTodo(entries);
  const sessionBytes = readFileSync(TARGET.session);
  const header = object(JSON.parse(sessionBytes.toString().split(`
`)[0] ?? ""), "session_header");
  requireFact(header.id === TARGET.uuid, "durable_header_uuid");
  const goalBytes = readFileSync(GOAL);
  const goal = JSON.parse(goalBytes.toString());
  const g = object(object(goal, "goal_store").goal, "goal");
  requireFact(g.id === TARGET.goal && g.threadId === TARGET.uuid && (g.status === "active" || g.status === "paused"), "goal_identity_status");
  const veto = object(await rpc(client, "check_reload_veto", { sessionId: row.sessionId }), "reload_veto");
  requireFact(veto.cancelled === false, "reload_veto", veto);
  if (upgraded) {
    const readiness = await rpc(client, "extension_request", { sessionId: row.sessionId, name: "zgw.continuity_readiness" });
    assertOwnership(readiness, TARGET.session, TARGET.uuid);
  } else {
    assertDrainProtocol(protocol);
  }
  return { handle: row.sessionId, state, entries, todo, goal, sessionBytes, goalBytes };
}
function assertPreserved(before, after) {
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
  const children = (await command(["ps", "-A", "-o", "pid=,ppid="])).split(`
`).map((line) => line.trim().split(/\s+/)).filter((row) => row[1] === String(bridge)).map((row) => Number(row[0]));
  requireFact(children.length === 1, "native_child_not_unique", children);
  const native = children[0];
  requireFact(typeof native === "number" && Number.isSafeInteger(native) && native > 1, "native_child_not_unique");
  const nativeIdentity = await command(["ps", "-ww", "-p", String(native), "-o", "pid=,ppid=,lstart=,command="]);
  const socket = await command(["lsof", "-a", "-p", String(native), "-U"]);
  requireFact(socket.includes(join(TARGET.zgw, "run/omo-rpc.sock")), "native_socket_owner");
  return { bridge, native, bridgeIdentity, nativeIdentity };
}
async function sourceChecks() {
  await command(["git", "merge-base", "--is-ancestor", TARGET.source, "HEAD"]);
  const paths = ["src", "host", "web", "Dockerfile", "compose.yaml", "deploy.sh", "package.json", "bun.lock"];
  requireFact(await command(["git", "diff", TARGET.source, "--", ...paths]) === "", "source_dirty");
  requireFact(await command(["git", "ls-files", "--others", "--exclude-standard", "--", "src", "host", "web"]) === "", "unreviewed_product_file");
  for (const name of [".env", "compose.override.yaml", "compose.override.yml", "docker-compose.override.yaml", "docker-compose.override.yml"]) {
    requireFact(!existsSync(join(TARGET.repo, name)), "unreviewed_compose_overlay", name);
  }
  requireFact(object(json(join(TARGET.repo, "package.json")), "package").version === "0.2.3-beta", "main_only_version");
  const original = await command(["git", "show", `${TARGET.source}:start.sh`]);
  requireFact(readFileSync(join(TARGET.repo, "start.sh"), "utf8").trim() === original.replace('(cd "$ROOT" && docker compose up -d --build)', '(cd "$ROOT" && ./deploy.sh)'), "start_script_unreviewed");
  for (const [name, hash] of Object.entries(BUNDLES))
    requireFact(fileHash(join(ARTIFACT, name)) === hash, "bundle_digest", name);
  const files = (await command(["git", "ls-tree", "-r", "--name-only", TARGET.source, "--", ...paths])).split(`
`);
  return digest(canonical(files.map((path) => [path, fileHash(join(TARGET.repo, path))]).concat([["start.sh", fileHash(join(TARGET.repo, "start.sh"))]])));
}
async function imageSource(container, commit) {
  const tree = await command(["git", "ls-tree", "-r", commit, "--", "src", "web", "package.json", "bun.lock"]);
  const expected = tree.split(`
`).map((line) => {
    const match = /^\d+ blob ([a-f0-9]+)\t(.+)$/.exec(line);
    requireFact(match?.[1] && match[2], "source_tree_shape");
    return [match[2], match[1]];
  }).sort();
  const actual = JSON.parse(await command([
    "docker",
    "exec",
    container,
    "bun",
    "-e",
    'const fs=require("node:fs"),c=require("node:crypto"); const files=["package.json","bun.lock",...["src","web"].flatMap(d=>fs.readdirSync("/app/"+d,{recursive:true,withFileTypes:true}).filter(x=>x.isFile()).map(x=>require("node:path").join(x.parentPath,x.name).slice(5)))]; console.log(JSON.stringify(files.map(p=>{const b=fs.readFileSync("/app/"+p);return [p,c.createHash("sha1").update("blob "+b.length+"\\0").update(b).digest("hex")]}).sort()));'
  ]));
  requireFact(canonical(actual) === canonical(expected), "container_source_mismatch", commit);
}
function protectedConfig() {
  const paths = [
    join(TARGET.home, ".omo/agent/auth.json"),
    join(TARGET.home, ".omo/agent/settings.json"),
    join(TARGET.home, ".omo/agent/models.json"),
    join(TARGET.home, ".omo/omo.jsonc"),
    TOKEN,
    join(TARGET.zgw, "secrets/notion-token")
  ];
  const pin = realpathSync(join(TARGET.zgw, "omo/current"));
  requireFact(pin === join(TARGET.zgw, "omo", TARGET.version), "pin_changed");
  requireFact(object(json(join(pin, "node_modules/omo-ai/package.json")), "installed_package").version === TARGET.version, "installed_version");
  return { pin, hashes: paths.map((path) => [path, existsSync(path) ? fileHash(path) : null]) };
}
function plistPath(label) {
  return join(TARGET.home, "Library/LaunchAgents", `${label}.plist`);
}
async function readPlist(label) {
  return object(JSON.parse(await command(["plutil", "-convert", "json", "-o", "-", plistPath(label)])), "plist");
}
function futurePlist(plist, checker, project) {
  requireFact(plist.KeepAlive === undefined && plist.AbandonProcessGroup === true, "launchd_lifecycle");
  const vars = object(plist.EnvironmentVariables, "launchd_environment");
  requireFact(vars.ZGW_HOME === TARGET.zgw && Object.keys(vars).every((k) => ["PATH", "ZGW_HOME", "COMPOSE_PROJECT_NAME"].includes(k)), "unknown_launchd_environment");
  requireFact(vars.COMPOSE_PROJECT_NAME === undefined || vars.COMPOSE_PROJECT_NAME === project, "launchd_compose_project");
  requireFact(plist.WorkingDirectory === TARGET.root, "legacy_service_directory");
  requireFact(canonical(plist.ProgramArguments) === canonical(checker ? ["/opt/homebrew/bin/bun", join(TARGET.root, "host/omo-check/check.ts"), "latest"] : ["/bin/bash", join(TARGET.root, "start.sh")]), "legacy_service_arguments");
  if (checker)
    requireFact(canonical(plist.StartCalendarInterval) === canonical({ Hour: 4, Minute: 0 }) && plist.RunAtLoad === undefined, "checker_schedule");
  else
    requireFact(plist.RunAtLoad === true, "gateway_boot_policy");
  return {
    ...plist,
    WorkingDirectory: TARGET.repo,
    ProgramArguments: checker ? ["/opt/homebrew/bin/bun", join(TARGET.repo, "host/omo-check/check.ts"), "latest", "--nightly"] : ["/bin/bash", join(TARGET.repo, "start.sh")],
    EnvironmentVariables: { ...vars, COMPOSE_PROJECT_NAME: project }
  };
}
var STAGES = [
  "preflight",
  "pause-attempted",
  "backed-up",
  "gateway-stop-attempted",
  "native-drain-attempted",
  "bridge-stop-attempted",
  "start-attempted",
  "preserved",
  "guard-proved",
  "services-install-attempted",
  "resume-attempted",
  "complete"
];
function recovery(stage) {
  switch (stage) {
    case "preflight":
      return "No runtime mutation. Old gateway/bridge and public Goal controls remain authoritative.";
    case "pause-attempted":
    case "backed-up":
      return "Old runtime remains. Inspect the same Goal; a public resume is an operator decision, never an automatic retry.";
    case "gateway-stop-attempted":
      return "Do not kill the bridge if ownership recheck fails. The native socket and external operator remain the recovery channel. Restore gateway only through reviewed start.sh/deploy.sh with the captured Compose project.";
    case "native-drain-attempted":
      return "The bridge is continued in finally. Never kill a native whose drain has not finished. Inspect drain/socket/Goal state before recovery; no automatic retry.";
    case "bridge-stop-attempted":
    case "start-attempted":
      return "Bootstrap outcome may be partial. Inspect exact PIDs, socket and container before any action. External operator plus durable backups remain the recovery channel. No automatic DB/history restore or legacy deploy.";
    case "preserved":
    case "guard-proved":
    case "services-install-attempted":
      return "Keep the new paused parent alive. Inspect HOLD/lease state; never delete fences. Complete or reverse service definitions only after fresh identity and ownership checks.";
    case "resume-attempted":
    case "complete":
      return "Resume may have started active work. Never kill, roll back, pause, or send resume again automatically. Reconnect to the same parent and inspect the journal and Goal.";
  }
}
async function plan() {
  const docker = await dockerIdentity();
  requireFact(docker.project === "zigmini-gateway", "reviewed_compose_project_changed", docker.project);
  const processIdentity = await processes();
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
  const binding = JSON.parse(await command([
    "docker",
    "exec",
    docker.id,
    "bun",
    "-e",
    'const {Database}=require("bun:sqlite"); const db=new Database("/data/gateway.sqlite",{readonly:true}); try { console.log(JSON.stringify(db.query("SELECT id,thread_id FROM conversations").all())); } finally {db.close();}'
  ]));
  requireFact(array(binding, "bindings").filter((row) => record(row) && row.id === "main" && row.thread_id === TARGET.session).length === 1, "gateway_main_binding");
  const durable = readFileSync(TARGET.session);
  const entries = durable.toString().trimEnd().split(`
`).map((line) => JSON.parse(line));
  requireFact(object(entries[0], "header").id === TARGET.uuid, "durable_header_uuid");
  const goal = object(object(json(GOAL), "goal_store").goal, "goal");
  requireFact(goal.id === TARGET.goal && goal.threadId === TARGET.uuid, "goal_identity");
  return {
    version: 1,
    target: TARGET,
    docker,
    processIdentity,
    source,
    config,
    uid,
    checkoutHead: await command(["git", "rev-parse", "HEAD"]),
    controllerSha256: fileHash(join(ARTIFACT, "cutover.ts")),
    protectedState: {
      historySha256: digest(durable),
      goalSha256: fileHash(GOAL),
      todoSha256: digest(canonical(latestTodo(entries))),
      goalObjectiveSha256: digest(text(goal.objective, "goal_objective"))
    },
    legacyBridgeSource: ["bridge.ts", "model-control.ts"].map((name) => [name, fileHash(join(TARGET.root, "host/omo-bridge", name))]),
    plistHashes: LABELS.map((label) => fileHash(plistPath(label))),
    futureServices: plists.map((p, i) => futurePlist(p, i === 1, docker.project)),
    steps: STAGES.map((stage) => ({ stage, failure: recovery(stage) })),
    commands: [
      "Nonattaching identity, state, resolved-tool and reload-veto checks; legacy native drain capability is mandatory",
      "Public /goal pause only; capture exact paused Goal, todo, state and complete raw JSONL",
      `docker compose -p ${docker.project} exec -T gateway bun -e <VACUUM INTO unique backup; integrity_check>`,
      `docker compose -p ${docker.project} kill -s SIGTERM gateway; bounded stopped-state observation`,
      "Repeat native checks with zero gateway attachments; revalidate PID identities",
      "Freeze the old bridge, request advertised native SIGUSR1 drain, await its socket removal; then terminate/continue the empty bridge and observe both PIDs gone",
      "Start verified bridge bundle beside unchanged model/continuity helpers in run evidence",
      `COMPOSE_PROJECT_NAME=${docker.project} /bin/bash ${TARGET.repo}/start.sh (calls ./deploy.sh)`,
      "Gateway /api/model opens retained canonical parent BEFORE observer; verify exact preservation",
      "Acquire ordinary guard; require native_unfinished_goal and held=false, not maintenance eligibility",
      "Repoint existing gateway/checker LaunchAgents; checker latest --nightly, unchanged 04:00 and cutoff",
      "Write resume-attempted journal BEFORE exactly one public /goal resume; never replay"
    ]
  };
}
function reviewDigest(value) {
  const { historySha256: _history, goalSha256: _goal, ...binding } = object(value.protectedState, "plan_state");
  return digest(canonical({ ...value, protectedState: binding }));
}
async function healthy(upgraded) {
  const result = await http("/api/health");
  const value = object(result.value, "health");
  requireFact(result.status === 200 && value.ok === true && value.omo === "ready" && value.busy === false, "gateway_not_quiescent");
  if (upgraded)
    requireFact(value.maintenanceHeld === false, "gateway_maintenance_held");
}
async function waitGatewayQuiescent(url) {
  const completed = Promise.withResolvers();
  const socket = new WebSocket(`${url.replace(/^http/, "ws")}/ws`);
  let checking = false;
  let checkAgain = false;
  const check = async () => {
    checkAgain = true;
    if (checking)
      return;
    checking = true;
    try {
      do {
        checkAgain = false;
        const result = await http("/api/health", undefined, url);
        const value = object(result.value, "health");
        requireFact(result.status === 200 && value.ok === true && value.omo === "ready" && typeof value.busy === "boolean", "gateway_not_ready");
        if (!value.busy) {
          completed.resolve();
          return;
        }
      } while (checkAgain);
    } finally {
      checking = false;
    }
  };
  socket.onopen = () => socket.send(JSON.stringify({
    type: "hello",
    data: { client: "continuity-cutover", version: "1" }
  }));
  socket.onmessage = (event) => {
    try {
      const value = object(JSON.parse(String(event.data)), "gateway_event");
      if (value.type === "state.snapshot" || value.type === "turn.completed" && value.conv === "main") {
        check().catch((error) => completed.reject(error instanceof Error ? error : new Hold("gateway_settlement_error", error)));
      }
    } catch (error) {
      completed.reject(error instanceof Error ? error : new Hold("gateway_settlement_error", error));
    }
  };
  socket.onerror = () => completed.reject(new Hold("gateway_settlement_socket_error"));
  socket.onclose = () => completed.reject(new Hold("gateway_settlement_socket_closed"));
  try {
    await bounded(completed.promise, AbortSignal.timeout(120000));
  } finally {
    socket.close();
  }
}
async function observe(label, check, ms) {
  const deadline = Date.now() + ms;
  do {
    if (await check())
      return;
    await Bun.sleep(Math.min(250, Math.max(0, deadline - Date.now())));
  } while (Date.now() < deadline);
  throw new Hold("observation_timeout", label);
}
async function pidGone(pid) {
  const rows = await command(["ps", "-A", "-o", "pid="]);
  return !rows.split(/\s+/).includes(String(pid));
}
function save(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}
`, { flag: "wx", mode: 384 });
}
async function gatewayGoalCommand(url, mode) {
  const completed = Promise.withResolvers();
  const socket = new WebSocket(`${url.replace(/^http/, "ws")}/ws`);
  const message = `/goal ${mode}`;
  let sent = false;
  socket.onopen = () => socket.send(JSON.stringify({
    type: "hello",
    data: { client: "continuity-cutover", version: "1" }
  }));
  socket.onmessage = (event) => {
    try {
      const value = object(JSON.parse(String(event.data)), "gateway_event");
      if (value.type === "state.snapshot" && !sent) {
        requireFact(object(value.data, "gateway_snapshot").omo === "ready", "gateway_not_ready_for_goal");
        sent = true;
        socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: message } }));
      } else if (sent && value.type === "message.user" && value.conv === "main" && record(value.data) && value.data.text === message)
        completed.resolve();
      else if (value.type === "error")
        completed.reject(new Hold("gateway_goal_error", value.data));
    } catch (error) {
      completed.reject(error instanceof Error ? error : new Hold("gateway_goal_invalid_event", error));
    }
  };
  socket.onerror = () => completed.reject(new Hold("gateway_goal_socket_error"));
  socket.onclose = () => completed.reject(new Hold("gateway_goal_socket_closed"));
  try {
    await bounded(completed.promise, AbortSignal.timeout(15000));
  } finally {
    socket.close();
  }
}
async function resumeOnce(dispatch, directory, handle) {
  save(join(directory, "resume-attempt.json"), { uuid: TARGET.uuid, goal: TARGET.goal, handle });
  await dispatch();
}
async function execute(review, runName) {
  requireFact(/^[a-zA-Z0-9_-]{1,60}$/.test(runName), "run_name");
  requireFact(process.ppid === 1 && process.env.XPC_SERVICE_NAME === "com.zigmini.continuity-cutover", "external_launchd_operator_required");
  const beforePlan = await plan();
  requireFact(reviewDigest(beforePlan) === review, "review_digest_mismatch");
  const dir = join(ARTIFACT, `cutover-run-${runName}`);
  mkdirSync(dir, { mode: 448 });
  let stage = "preflight";
  const mark = (next, data) => {
    stage = next;
    appendFileSync(join(dir, "journal.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), stage, data })}
`, { mode: 384 });
  };
  let client;
  try {
    save(join(dir, "reviewed-plan.json"), beforePlan);
    client = await connect();
    assertDrainProtocol(await rpc(client, "get_protocol_info"));
    const initialRow = parentRow(await rpc(client, "list_sessions", { include_workers: true, include_all: true }), 1, false);
    const g = object(object(json(GOAL), "goal").goal, "goal");
    requireFact(g.id === TARGET.goal && g.threadId === TARGET.uuid && digest(text(g.objective, "goal_objective")) === beforePlan.protectedState.goalObjectiveSha256, "reviewed_goal_changed");
    if (g.status === "active") {
      mark("pause-attempted");
      await gatewayGoalCommand(TARGET.gateway, "pause");
    }
    await observe("public Goal pause", async () => object(object(json(GOAL), "goal").goal, "goal").status === "paused", 30000);
    const pausedClient = client;
    await observe("current native turn settled", async () => {
      const state = await rpc(pausedClient, "get_state", { sessionId: initialRow.sessionId });
      try {
        assertIdle(state);
        return true;
      } catch (error) {
        if (error instanceof Hold && (error.code === "native_not_idle" || /^native_(pendingQuestions|steering|followUp|ordered)_pending$/.test(error.code)))
          return false;
        throw error;
      }
    }, 120000);
    await waitGatewayQuiescent(TARGET.gateway);
    const before = await snapshot(client, 1, false);
    requireFact(object(object(before.goal, "goal").goal, "goal").status === "paused", "goal_not_paused");
    requireFact(digest(canonical(before.todo)) === beforePlan.protectedState.todoSha256 && digest(text(object(object(before.goal, "goal").goal, "goal").objective, "goal_objective")) === beforePlan.protectedState.goalObjectiveSha256, "reviewed_state_changed");
    save(join(dir, "protected-before.json"), before);
    writeFileSync(join(dir, "parent-before.jsonl"), before.sessionBytes, { flag: "wx", mode: 384 });
    writeFileSync(join(dir, "goal-before.json"), before.goalBytes, { flag: "wx", mode: 384 });
    for (const label of LABELS)
      copyFileSync(plistPath(label), join(dir, `${label}.before.plist`));
    const backup = `/data/backups/continuity-${runName}.sqlite`;
    const backupResult = await command([
      "docker",
      "compose",
      "-p",
      beforePlan.docker.project,
      "exec",
      "-T",
      "gateway",
      "bun",
      "-e",
      `const {Database}=require("bun:sqlite"); const fs=require("node:fs"); fs.mkdirSync("/data/backups",{recursive:true}); const db=new Database("/data/gateway.sqlite"); try {db.query("VACUUM INTO ?").run(${JSON.stringify(backup)});}finally{db.close();} const copy=new Database(${JSON.stringify(backup)},{readonly:true}); try{const checks=copy.query("PRAGMA integrity_check").values(); if(JSON.stringify(checks)!=='[["ok"]]')throw new Error("backup integrity"); console.log(JSON.stringify({backup:${JSON.stringify(backup)},checks}));}finally{copy.close();}`
    ], beforePlan.docker.project, 60000);
    save(join(dir, "sqlite-backup.json"), JSON.parse(backupResult));
    mark("backed-up", { backup });
    requireFact(canonical(protectedConfig()) === canonical(beforePlan.config), "protected_config_changed");
    requireFact(canonical(await processes()) === canonical(beforePlan.processIdentity), "old_process_identity_changed");
    assertPreserved(before, await snapshot(client, 1, false));
    requireFact(canonical(await dockerIdentity()) === canonical(beforePlan.docker), "container_identity_changed");
    for (const label of LABELS) {
      const service = await command(["launchctl", "print", `gui/${beforePlan.uid}/${label}`]);
      requireFact(service.includes("state = not running") && !/^\s*pid =/m.test(service), "launchagent_active_before_teardown", label);
    }
    const listeners = await command(["lsof", "-nP", "-iTCP", "-sTCP:LISTEN"]);
    for (const port of [8787, 23244, 23245])
      requireFact(listeners.includes(`:${port} (LISTEN)`), "unrelated_service_not_running", port);
    mark("gateway-stop-attempted");
    await command(["docker", "compose", "-p", beforePlan.docker.project, "kill", "-s", "SIGTERM", "gateway"], beforePlan.docker.project);
    await observe("old gateway stopped", async () => await command(["docker", "inspect", "-f", "{{.State.Running}}", beforePlan.docker.id]) === "false", 30000);
    assertPreserved(before, await snapshot(client, 0, false));
    requireFact(canonical(await processes()) === canonical(beforePlan.processIdentity), "old_process_identity_changed");
    requireFact(canonical(beforePlan.legacyBridgeSource) === canonical(["bridge.ts", "model-control.ts"].map((name) => [name, fileHash(join(TARGET.root, "host/omo-bridge", name))])), "legacy_bridge_source_changed");
    assertDrainProtocol(await rpc(client, "get_protocol_info"));
    client.stop();
    client = undefined;
    const socket = join(TARGET.zgw, "run/omo-rpc.sock");
    requireFact(existsSync(socket), "native_socket_missing_before_drain");
    const drained = Promise.withResolvers();
    const watcher = watch(dirname(socket), () => {
      if (!existsSync(socket))
        drained.resolve();
    });
    let bridgePaused = false;
    try {
      mark("native-drain-attempted");
      process.kill(beforePlan.processIdentity.bridge, "SIGSTOP");
      bridgePaused = true;
      process.kill(beforePlan.processIdentity.native, "SIGUSR1");
      await bounded(drained.promise, AbortSignal.timeout(120000));
      mark("bridge-stop-attempted", { nativeSocketRemovedByDrain: true });
      process.kill(beforePlan.processIdentity.bridge, "SIGTERM");
    } finally {
      watcher.close();
      if (bridgePaused)
        process.kill(beforePlan.processIdentity.bridge, "SIGCONT");
    }
    await observe("old bridge and native gone", async () => await pidGone(beforePlan.processIdentity.bridge) && await pidGone(beforePlan.processIdentity.native), 30000);
    requireFact(await sourceChecks() === beforePlan.source, "source_changed_before_start");
    const bundleDir = join(dir, "bridge");
    mkdirSync(bundleDir, { mode: 448 });
    copyFileSync(join(ARTIFACT, "bridge.build.js"), join(bundleDir, "bridge.build.js"));
    for (const name of ["model-control.ts", "continuity-control.ts"]) {
      copyFileSync(join(TARGET.repo, "host/omo-bridge", name), join(bundleDir, name));
    }
    mark("start-attempted");
    const bridge = Bun.spawn(["/opt/homebrew/bin/bun", join(bundleDir, "bridge.build.js")], {
      cwd: TARGET.home,
      env,
      stdin: "ignore",
      stdout: Bun.file(join(dir, "bridge.log")),
      stderr: Bun.file(join(dir, "bridge-error.log"))
    });
    bridge.unref();
    await observe("replacement listener", async () => {
      requireFact(bridge.exitCode === null, "new_bridge_exited", bridge.exitCode);
      const ports = await command(["lsof", "-nP", "-iTCP", "-sTCP:LISTEN"]);
      return ports.split(`
`).some((line) => line.trim().split(/\s+/)[1] === String(bridge.pid) && line.includes(":18990 (LISTEN)"));
    }, 90000);
    await command(["/bin/bash", join(TARGET.repo, "start.sh")], beforePlan.docker.project, 1200000);
    await healthy(true);
    const opened = await http("/api/model");
    requireFact(opened.status === 200, "gateway_parent_open_failed");
    client = await connect();
    const after = await snapshot(client, 1, true);
    assertPreserved(before, after);
    save(join(dir, "protected-after.json"), after);
    requireFact(await pidGone(beforePlan.processIdentity.bridge) && await pidGone(beforePlan.processIdentity.native), "old_pid_returned");
    requireFact(canonical(protectedConfig()) === canonical(beforePlan.config), "protected_config_changed");
    const newDocker = await dockerIdentity();
    requireFact(newDocker.project === beforePlan.docker.project && newDocker.id !== beforePlan.docker.id, "replacement_compose_identity");
    await imageSource(newDocker.id, TARGET.source);
    mark("preserved", { newDocker, bridgePid: bridge.pid });
    const guard = await http("/internal/maintenance", { operation: "acquire", id: crypto.randomUUID() });
    const refusal = object(guard.value, "guard");
    requireFact(guard.status === 409 && refusal.error === "native_unfinished_goal" && refusal.held === false, "guard_did_not_safely_refuse_paused_goal", guard);
    await healthy(true);
    mark("guard-proved", guard);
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
        await observe("future gateway boot completed", async () => {
          const state = await command(["launchctl", "print", `gui/${beforePlan.uid}/${label}`]);
          if (!state.includes("state = not running"))
            return false;
          requireFact(state.includes("last exit code = 0"), "gateway_launchagent_failed", state);
          return !/^\s*pid =/m.test(state);
        }, 1200000);
      }
    }
    assertPreserved(before, await snapshot(client, 1, true));
    requireFact(canonical(protectedConfig()) === canonical(beforePlan.config), "protected_config_changed");
    await healthy(true);
    mark("resume-attempted", { uuid: TARGET.uuid, goal: TARGET.goal });
    await resumeOnce(() => gatewayGoalCommand(TARGET.gateway, "resume"), dir, after.handle);
    await observe("same Goal resumed", async () => {
      const current = object(object(json(GOAL), "goal_store").goal, "goal");
      requireFact(current.id === TARGET.goal && current.threadId === TARGET.uuid, "resumed_goal_identity");
      return current.status === "active" || current.status === "complete";
    }, 30000);
    mark("complete");
  } catch (error) {
    const reason = error instanceof Error ? { name: error.name, message: error.message, ...error instanceof Hold ? { detail: error.detail } : {} } : { value: String(error) };
    save(join(dir, "HOLD.json"), { stage, reason, recovery: recovery(stage), automaticRetry: false });
    throw error;
  } finally {
    client?.stop();
  }
}
async function main(args) {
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
          status: "CHECKED_NOT_EXECUTED",
          reviewSha256: reviewDigest(value),
          legacyDrainStillRequired: true,
          uuid: TARGET.uuid,
          goal: TARGET.goal,
          todoSha256: digest(canonical(state.todo)),
          historyEntries: state.entries.length,
          sessionSha256: digest(state.sessionBytes)
        }, null, 2));
      } finally {
        client.stop();
      }
      return;
    }
    case "execute": {
      requireFact(args.length === 3 && /^[a-f0-9]{64}$/.test(args[1] ?? ""), "usage");
      const review = args[1];
      const runName = args[2];
      requireFact(review && runName, "usage");
      await execute(review, runName);
      return;
    }
    default:
      throw new Hold("usage", "cutover.ts plan | check | execute REVIEW_SHA256 UNIQUE_RUN_NAME");
  }
}
if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(JSON.stringify(error instanceof Hold ? { status: "HOLD", code: error.code, detail: error.detail } : { status: "HOLD", error: error instanceof Error ? error.message : String(error) }, null, 2));
    process.exitCode = 2;
  }
}
export {
  Hold,
  STAGES,
  TARGET,
  assertDrainProtocol,
  assertIdle,
  assertOwnership,
  assertPreserved,
  assertResolvedTools,
  canonical,
  composeIdentity,
  digest,
  futurePlist,
  gatewayGoalCommand,
  latestTodo,
  main,
  parentRow,
  recovery,
  requireFact,
  resumeOnce,
  reviewDigest,
  waitGatewayQuiescent
};

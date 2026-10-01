// @bun
// host/omo-bridge/bridge.ts
import { existsSync as existsSync2, mkdirSync, readFileSync as readFileSync2, realpathSync, rmSync, writeFileSync as writeFileSync2 } from "fs";
import { randomBytes, randomUUID as randomUUID2 } from "crypto";
import { dirname, join } from "path";

// src/maintenance.ts
import { timingSafeEqual } from "crypto";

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
function maintenanceLease(value) {
  if (!record(value) || value.version !== 1 || typeof value.id !== "string" || !value.id || typeof value.epoch !== "string" || !value.epoch || typeof value.generation !== "string" || !value.generation || typeof value.binary !== "string" || !value.binary || value.phase !== "checking" && value.phase !== "held" && value.phase !== "mutating" && value.phase !== "released" || value.step !== null && typeof value.step !== "string" || value.failure !== null && typeof value.failure !== "string") {
    throw new MaintenanceError("maintenance_capability_invalid", 503);
  }
  return {
    version: 1,
    id: value.id,
    epoch: value.epoch,
    generation: value.generation,
    binary: value.binary,
    phase: value.phase,
    step: value.step,
    failure: value.failure
  };
}
function maintenanceAuth(req, trusted, token) {
  if (!trusted)
    return Response.json({ error: "not_found" }, { status: 404 });
  if (req.headers.has("origin"))
    return Response.json({ error: "forbidden_origin" }, { status: 403 });
  const actual = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${token}`);
  if (!token || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  return null;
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

// host/omo-bridge/maintenance.ts
import { existsSync, readFileSync, renameSync, writeFileSync } from "fs";
import { randomUUID } from "crypto";
class BridgeMaintenance {
  path;
  runtime;
  idleTransport;
  restart;
  epoch = randomUUID();
  lease = null;
  invalid = false;
  restarting = false;
  constructor(path, runtime, idleTransport, restart) {
    this.path = path;
    this.runtime = runtime;
    this.idleTransport = idleTransport;
    this.restart = restart;
    if (existsSync(path)) {
      try {
        this.lease = maintenanceLease(JSON.parse(readFileSync(path, "utf8")));
      } catch {
        this.invalid = true;
      }
    }
  }
  get held() {
    return this.invalid || this.lease !== null && this.lease.phase !== "released";
  }
  allows(value) {
    if (!this.held)
      return true;
    if (!record(value))
      return false;
    if (["zgw_transport_info", "get_protocol_info", "set_client_info", "list_sessions", "get_state", "get_entries"].includes(String(value.type))) {
      return true;
    }
    return value.type === "extension_request" && value.name === "zgw.continuity_readiness";
  }
  save(lease) {
    this.lease = lease;
    try {
      writeFileSync(`${this.path}.tmp`, JSON.stringify(lease), { mode: 384 });
      renameSync(`${this.path}.tmp`, this.path);
    } catch (error) {
      this.invalid = true;
      throw error;
    }
    return lease;
  }
  async handle(body) {
    if (!record(body) || typeof body.id !== "string" || !/^[0-9a-f-]{36}$/.test(body.id)) {
      throw new MaintenanceError("invalid_maintenance_request", 400);
    }
    if (this.invalid)
      throw new MaintenanceError("maintenance_state_unknown");
    if (body.operation === "acquire" && !this.held) {
      if (this.lease?.id === body.id)
        throw new MaintenanceError("maintenance_id_reused");
      if (!this.idleTransport())
        throw new MaintenanceError("maintenance_transport_pending");
      return this.save({
        version: 1,
        id: body.id,
        epoch: this.epoch,
        ...this.runtime(),
        phase: "checking",
        step: null,
        failure: null
      });
    }
    const lease = this.lease;
    if (!lease || lease.id !== body.id)
      throw new MaintenanceError("maintenance_owner_mismatch");
    if (lease.epoch !== this.epoch)
      throw new MaintenanceError("maintenance_bridge_generation_unknown");
    if (body.operation === "status")
      return lease;
    if (this.restarting)
      throw new MaintenanceError("maintenance_restart_in_progress");
    if (body.operation === "restart" && typeof body.step === "string" && lease.step === body.step)
      return lease;
    if (body.epoch !== lease.epoch || body.generation !== lease.generation) {
      throw new MaintenanceError("maintenance_generation_mismatch");
    }
    switch (body.operation) {
      case "authorize":
        if (lease.phase !== "checking" || !this.idleTransport()) {
          throw new MaintenanceError("maintenance_transport_pending");
        }
        return this.save({ ...lease, phase: "held" });
      case "begin":
        if (lease.phase !== "held" || !this.idleTransport() || this.runtime().generation !== lease.generation) {
          throw new MaintenanceError("maintenance_not_held");
        }
        return this.save({ ...lease, phase: "mutating" });
      case "restart": {
        if (lease.phase !== "mutating" || typeof body.step !== "string" || !body.step) {
          throw new MaintenanceError("maintenance_restart_refused");
        }
        this.restarting = true;
        this.save({ ...lease, step: body.step, failure: "restart_unconfirmed" });
        try {
          await this.restart();
          return this.save({ ...lease, ...this.runtime(), step: body.step, failure: null });
        } catch (error) {
          this.save({ ...lease, ...this.runtime(), step: body.step, failure: "restart_failed" });
          throw error;
        } finally {
          this.restarting = false;
        }
      }
      case "cancel":
        if (lease.phase !== "checking" && lease.phase !== "held") {
          throw new MaintenanceError("maintenance_mutation_started");
        }
        return this.save({ ...lease, phase: "released" });
      case "release":
        if (lease.phase === "released")
          return lease;
        if (lease.phase !== "mutating" || lease.failure || !this.idleTransport() || this.runtime().generation !== lease.generation) {
          throw new MaintenanceError("maintenance_release_unproved");
        }
        return this.save({ ...lease, phase: "released" });
      default:
        throw new MaintenanceError("invalid_maintenance_operation", 400);
    }
  }
}

// host/omo-bridge/bridge.ts
var home = process.env.ZGW_HOME ?? join(process.env.HOME ?? ".", ".zigmini-gateway");
var agentDir = process.env.ZGW_OMO_AGENT_DIR ?? join(process.env.HOME ?? ".", ".omo", "agent");
var sessionDir = process.env.ZGW_OMO_SESSION_DIR ?? join(home, "omo-agent", "sessions");
var socketPath = process.env.ZGW_OMO_SOCKET ?? join(home, "run", "omo-rpc.sock");
var tokenFile = process.env.ZGW_OMO_TOKEN_FILE ?? join(home, "secrets", "omo-ws-token");
var port = Number(process.env.ZGW_OMO_PORT ?? 18990);
var pidFile = join(home, "run", "omo-bridge.pid");
for (const dir of [sessionDir, dirname(socketPath), dirname(tokenFile), dirname(pidFile)]) {
  mkdirSync(dir, { recursive: true, mode: 448 });
}
writeFileSync2(pidFile, `${process.pid}
`);
if (!existsSync2(tokenFile))
  writeFileSync2(tokenFile, randomBytes(32).toString("hex"), { mode: 384 });
var token = readFileSync2(tokenFile, "utf8").trim();
var pinnedBin = join(home, "omo", "current", "node_modules", ".bin", "omo");
var shuttingDown = false;
var restartDelayMs = 1000;
var nativeGeneration = randomUUID2();
var nativeBinary = "";
var maintenance;
function spawnOmo() {
  const omoBin = process.env.ZGW_OMO_BIN || (existsSync2(pinnedBin) ? pinnedBin : "omo");
  const omoPath = omoBin === "omo" ? process.env.PATH : [dirname(omoBin), join(dirname(omoBin), "..", "omo-ai", "node_modules", ".bin"), process.env.PATH].join(":");
  nativeGeneration = randomUUID2();
  nativeBinary = omoBin === "omo" ? omoBin : realpathSync(omoBin);
  console.log(`omo bridge: using ${omoBin}`);
  if (existsSync2(socketPath))
    rmSync(socketPath);
  const child = Bun.spawn([
    omoBin,
    "--mode",
    "rpc",
    "--listen",
    `unix://${socketPath}`,
    "--session-dir",
    sessionDir,
    "-e",
    join(import.meta.dir, "model-control.ts")
  ], {
    cwd: process.env.HOME ?? home,
    env: { ...process.env, PATH: omoPath, OMO_CODING_AGENT_DIR: agentDir, SENPI_CODING_AGENT_DIR: agentDir },
    stdout: "inherit",
    stderr: "inherit"
  });
  const startedAt = Date.now();
  child.exited.then(async (code) => {
    if (shuttingDown || maintenance?.held)
      return;
    if (Date.now() - startedAt > 60000)
      restartDelayMs = 1000;
    console.error(`omo rpc host exited with ${code}; restarting in ${restartDelayMs}ms`);
    await Bun.sleep(restartDelayMs);
    restartDelayMs = Math.min(restartDelayMs * 2, 60000);
    if (!shuttingDown && !maintenance?.held)
      omo = spawnOmo();
  });
  return child;
}
async function waitForSocket(child) {
  for (let i = 0;i < 600; i++) {
    if (existsSync2(socketPath))
      return;
    if (child.exitCode !== null)
      throw new Error(`omo rpc host exited with ${child.exitCode}`);
    await Bun.sleep(100);
  }
  throw new Error("omo rpc socket did not appear within 60s");
}
var omo = spawnOmo();
await waitForSocket(omo);
var MAX_BYTES = 8 * 1024 * 1024;
var MAX_UI = 1024;
var MAX_TRANSPORTS = 32;
var retained = new Map;
var links = new Set;
maintenance = new BridgeMaintenance(join(home, "run", "maintenance.json"), () => ({ generation: nativeGeneration, binary: nativeBinary }), () => omo.exitCode === null && [...links].filter((link) => link.nativeGeneration === nativeGeneration).every((link) => !link.connecting && !link.activeOut && link.out.length === 0 && link.pending.size === 0 && link.pendingUiWrites.size === 0 && !link.untrackedWrite && link.ui.size === 0), async () => {
  const old = omo;
  if (old.exitCode === null)
    old.kill();
  await bounded(old.exited, AbortSignal.timeout(15000));
  if (shuttingDown)
    throw new MaintenanceError("maintenance_bridge_stopping");
  omo = spawnOmo();
  await waitForSocket(omo);
});
var dialogMethods = new Set(["select", "confirm", "input", "editor", "question"]);
function record2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function uiKey(frame) {
  return JSON.stringify([frame.sessionId, frame.id]);
}
function forget(link, key) {
  const prior = link.ui.get(key);
  if (prior)
    link.uiBytes -= Buffer.byteLength(prior.line);
  link.ui.delete(key);
}
function expire(link) {
  for (const [key, ui] of link.ui)
    if (ui.deadline !== null && ui.deadline <= Date.now())
      forget(link, key);
}
function fail(link, reason) {
  if (link.failure)
    return;
  link.failure = reason;
  console.error(`omo bridge: requester ${link.epoch} lost: ${reason}`);
  link.frontend?.close(1011, reason);
  link.upstream?.end();
  link.upstream = null;
  link.activeOut = null;
  link.out = [];
  link.outBytes = 0;
  link.frontendOut = [];
  link.frontendOutBytes = 0;
  link.frontendBlocked = false;
  link.ui.clear();
  link.uiBytes = 0;
  link.buffer = [];
  if (!link.identity)
    links.delete(link);
}
function flushFrontend(link) {
  const ws = link.frontend;
  if (!ws || ws.readyState !== WebSocket.OPEN)
    return;
  link.frontendBlocked = false;
  while (link.frontendOut.length > 0) {
    const pending = link.frontendOut.shift();
    link.frontendOutBytes -= pending.bytes;
    const status = ws.send(pending.line);
    if (status === 0) {
      fail(link, "gateway_frontend_backpressure");
      return;
    }
    if (status < 0) {
      link.frontendBlocked = true;
      return;
    }
  }
}
function deliver(link, line) {
  const ws = link.frontend;
  if (!ws || ws.readyState !== WebSocket.OPEN)
    return;
  if (link.frontendBlocked || link.frontendOut.length > 0) {
    const bytes = Buffer.byteLength(line);
    if (link.frontendOutBytes + bytes > MAX_BYTES) {
      fail(link, "gateway_frontend_backpressure");
      return;
    }
    link.frontendOut.push({ line, bytes });
    link.frontendOutBytes += bytes;
    return;
  }
  const status = ws.send(line);
  if (status === 0)
    fail(link, "gateway_frontend_backpressure");
  else if (status < 0)
    link.frontendBlocked = true;
}
function receive(link, line) {
  const frame = JSON.parse(line);
  if (!record2(frame))
    return;
  if (frame.type === "response" && typeof frame.id === "string") {
    const count = link.pending.get(frame.id) ?? 0;
    if (count > 1)
      link.pending.set(frame.id, count - 1);
    else
      link.pending.delete(frame.id);
  }
  if (frame.type === "question_resolved")
    link.pendingUiWrites.delete(uiKey(frame));
  if (frame.type === "session_closed") {
    for (const key of link.pendingUiWrites.keys())
      if (JSON.parse(key)[0] === frame.sessionId)
        link.pendingUiWrites.delete(key);
  }
  if (frame.type === "extension_event" && frame.name === "zgw.native_permission_replied" && record2(frame.data)) {
    for (const [key, ui] of link.pendingUiWrites) {
      const native = ui?.frame.nativePermission;
      if (record2(native) && ui?.frame.sessionId === frame.sessionId && native.requestID === frame.data.requestID && native.sessionID === frame.data.sessionID && native.correlationId === frame.data.correlationId)
        link.pendingUiWrites.delete(key);
    }
  }
  if (!link.identity) {
    deliver(link, line);
    return;
  }
  expire(link);
  if (frame.type === "question_resolved")
    forget(link, uiKey(frame));
  if (frame.type === "session_closed" || frame.type === "session_parked") {
    for (const [key, ui] of link.ui)
      if (ui.frame.sessionId === frame.sessionId)
        forget(link, key);
  }
  if (frame.type === "extension_event" && frame.name === "zgw.native_permission_replied" && record2(frame.data)) {
    for (const [key, ui] of link.ui) {
      const native = ui.frame.nativePermission;
      if (ui.frame.sessionId === frame.sessionId && record2(native) && native.requestID === frame.data.requestID && native.sessionID === frame.data.sessionID && native.correlationId === frame.data.correlationId)
        forget(link, key);
    }
  }
  if (frame.type === "extension_ui_request") {
    if (typeof frame.id === "string" && typeof frame.sessionId === "string" && dialogMethods.has(String(frame.method))) {
      const key = uiKey(frame);
      if (link.ui.has(key))
        return;
      if (link.ui.size >= MAX_UI || link.uiBytes + Buffer.byteLength(line) > MAX_BYTES) {
        fail(link, "gateway_pending_ui_overflow");
        return;
      }
      const deadline = typeof frame.deadlineAtMs === "number" ? frame.deadlineAtMs : typeof frame.timeout === "number" && frame.timeout > 0 ? Date.now() + frame.timeout : null;
      link.ui.set(key, { frame, line, deadline });
      link.uiBytes += Buffer.byteLength(line);
    }
    if (!link.ready)
      return;
  }
  deliver(link, line);
}
var encoder = new TextEncoder;
function flush(link) {
  const upstream = link.upstream;
  if (!upstream)
    return;
  while (link.activeOut) {
    const chunk = link.activeOut;
    const written = Math.max(upstream.write(chunk), 0);
    if (written < chunk.length) {
      link.activeOut = chunk.subarray(written);
      return;
    }
    link.activeOut = link.out.shift() ?? null;
    if (link.activeOut)
      link.outBytes -= link.activeOut.length;
  }
}
function forward(link, line) {
  const chunk = encoder.encode(`${line}
`);
  if (!link.activeOut) {
    link.activeOut = chunk;
    flush(link);
    return;
  }
  if (link.outBytes + chunk.length > MAX_BYTES) {
    fail(link, "gateway_upstream_backpressure");
    return;
  }
  link.out.push(chunk);
  link.outBytes += chunk.length;
}
var server = Bun.serve({
  port,
  hostname: "127.0.0.1",
  async fetch(req, srv) {
    if (new URL(req.url).pathname === "/internal/maintenance") {
      const denied = maintenanceAuth(req, true, token);
      if (denied)
        return denied;
      if (req.method !== "POST")
        return Response.json({ error: "method_not_allowed" }, { status: 405 });
      try {
        if (!maintenance)
          throw new MaintenanceError("maintenance_unavailable", 503);
        return Response.json(await maintenance.handle(await req.json()));
      } catch (error) {
        return Response.json({ error: error instanceof MaintenanceError ? error.code : "maintenance_unavailable" }, { status: error instanceof MaintenanceError ? error.status : 503 });
      }
    }
    if (req.headers.get("authorization") !== `Bearer ${token}`)
      return new Response("unauthorized", { status: 401 });
    if (req.headers.get("origin"))
      return new Response("forbidden", { status: 403 });
    const identity = req.headers.get("x-zgw-connection-id");
    if (identity !== null && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(identity)) {
      return new Response("invalid connection identity", { status: 400 });
    }
    const existing = identity === null ? undefined : retained.get(identity);
    if (existing?.frontend && existing.frontend.readyState !== WebSocket.CLOSED) {
      return new Response("requester already connected", { status: 409 });
    }
    if (identity !== null && !existing && retained.size >= MAX_TRANSPORTS) {
      return new Response("requester capacity exceeded", { status: 503 });
    }
    const link = existing && !existing.failure ? existing : {
      nativeGeneration,
      pending: new Map,
      pendingUiWrites: new Map,
      untrackedWrite: false,
      identity,
      epoch: randomUUID2(),
      previousFailure: existing?.failure ?? null,
      upstream: null,
      frontend: null,
      connecting: false,
      ready: false,
      failure: null,
      activeOut: null,
      out: [],
      outBytes: 0,
      frontendOut: [],
      frontendOutBytes: 0,
      frontendBlocked: false,
      buffer: [],
      decoder: new TextDecoder,
      ui: new Map,
      uiBytes: 0
    };
    if (!srv.upgrade(req, { data: link }))
      return new Response("upgrade required", { status: 426 });
    if (existing && existing !== link)
      links.delete(existing);
    links.add(link);
    if (identity !== null)
      retained.set(identity, link);
  },
  websocket: {
    backpressureLimit: MAX_BYTES,
    closeOnBackpressureLimit: false,
    async open(ws) {
      const link = ws.data;
      if (link.frontend && link.frontend !== ws) {
        ws.close(1008, "requester already connected");
        return;
      }
      link.frontend = ws;
      link.ready = link.identity === null;
      if (link.failure) {
        ws.close(1011, link.failure);
        return;
      }
      if (link.upstream || link.connecting)
        return;
      link.connecting = true;
      try {
        const upstream = await Bun.connect({
          unix: socketPath,
          socket: {
            data(_s, chunk) {
              if (link.failure)
                return;
              const text = link.decoder.decode(chunk, { stream: true });
              let start = 0;
              let at = text.indexOf(`
`);
              while (at >= 0) {
                const line = `${link.buffer.join("")}${text.slice(start, at)}`.replace(/\r$/, "");
                link.buffer = [];
                if (line)
                  receive(link, line);
                start = at + 1;
                at = text.indexOf(`
`, start);
              }
              if (start < text.length)
                link.buffer.push(text.slice(start));
            },
            drain() {
              flush(link);
            },
            close() {
              fail(link, "omo_requester_disconnected");
            },
            error() {
              fail(link, "omo_requester_error");
            }
          }
        });
        if (link.failure || shuttingDown) {
          upstream.end();
          return;
        }
        link.upstream = upstream;
        flush(link);
      } catch {
        fail(link, "omo_requester_unavailable");
      } finally {
        link.connecting = false;
      }
    },
    drain(ws) {
      const link = ws.data;
      if (link.frontend === ws && !link.failure)
        flushFrontend(link);
    },
    message(ws, message) {
      const link = ws.data;
      if (link.frontend !== ws || link.failure)
        return;
      let line = String(message).replace(/\n/g, "");
      try {
        const request = JSON.parse(line);
        if (maintenance && !maintenance.allows(request)) {
          deliver(link, JSON.stringify({
            type: "response",
            id: record2(request) ? request.id : undefined,
            command: record2(request) ? request.type : undefined,
            success: false,
            error: "maintenance_held"
          }));
          return;
        }
        if (record2(request) && link.identity) {
          if (request.type === "zgw_transport_info" || request.type === "zgw_transport_resume") {
            if (request.type === "zgw_transport_resume" && !link.ready) {
              link.ready = true;
              expire(link);
              for (const ui of link.ui.values()) {
                deliver(link, typeof ui.frame.timeout === "number" && ui.deadline !== null ? JSON.stringify({ ...ui.frame, timeout: Math.max(1, ui.deadline - Date.now()) }) : ui.line);
              }
            }
            deliver(link, JSON.stringify({
              type: "response",
              id: request.id,
              command: request.type,
              success: true,
              data: { epoch: link.epoch, previousFailure: link.previousFailure }
            }));
            return;
          }
          if (request.type === "extension_ui_response") {
            const key = uiKey(request);
            const ui = link.ui.get(key);
            if (!link.ready || !ui) {
              deliver(link, JSON.stringify({
                type: "response",
                command: request.type,
                success: false,
                error: "unknown_extension_ui_request"
              }));
              return;
            }
            link.pendingUiWrites.set(key, ui);
            if (ui.frame.method !== "question")
              forget(link, key);
          }
        }
        if (typeof request === "object" && request !== null && "type" in request && request.type === "open_session") {
          const context = "context" in request ? request.context : undefined;
          const mainContext = typeof context === "object" && context !== null && "zgw_conv" in context && !("zgw_role" in context) ? { ...context, zgw_role: "main" } : context;
          line = JSON.stringify({
            ...request,
            ..."sessionPath" in request ? {} : { sessionPath: join(sessionDir, `zgw-${randomUUID2()}.jsonl`) },
            ...mainContext === undefined ? {} : { context: mainContext }
          });
        }
        if (record2(request)) {
          if (request.type === "extension_ui_response") {
            if (!link.identity)
              link.pendingUiWrites.set(uiKey(request), undefined);
          } else if (typeof request.id === "string") {
            link.pending.set(request.id, (link.pending.get(request.id) ?? 0) + 1);
          } else {
            link.untrackedWrite = true;
          }
        }
      } catch (error) {
        if (!(error instanceof SyntaxError))
          throw error;
        if (maintenance?.held) {
          deliver(link, JSON.stringify({ type: "response", success: false, error: "maintenance_held" }));
          return;
        }
        link.untrackedWrite = true;
      }
      forward(link, line);
    },
    close(ws) {
      const link = ws.data;
      if (link.frontend !== ws)
        return;
      link.frontend = null;
      link.ready = false;
      link.frontendOut = [];
      link.frontendOutBytes = 0;
      link.frontendBlocked = false;
      if (!link.identity)
        fail(link, "frontend_closed");
    }
  }
});
console.log(`omo bridge: ws://127.0.0.1:${port} -> ${socketPath} (agent dir ${agentDir})`);
function shutdown() {
  shuttingDown = true;
  for (const link of links) {
    link.upstream?.end();
    link.upstream = null;
  }
  server.stop(true);
  omo.kill();
  if (existsSync2(pidFile) && readFileSync2(pidFile, "utf8").trim() === String(process.pid))
    rmSync(pidFile);
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

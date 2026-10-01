// @bun
// src/main.ts
import { readFileSync as readFileSync3 } from "fs";
import { join as join4, normalize } from "path";

// src/adapters/voice/stt.ts
class OpenAiCompatibleStt {
  baseUrl;
  token;
  name = "openai-compatible";
  constructor(baseUrl, token) {
    this.baseUrl = baseUrl;
    this.token = token;
  }
  async transcribe(audio, options) {
    const form = new FormData;
    form.append("file", audio, options.filename);
    form.append("language", options.language);
    if (options.prompt)
      form.append("prompt", options.prompt);
    form.append("response_format", "json");
    const headers = {};
    if (this.token)
      headers.Authorization = `Bearer ${this.token}`;
    const res = await fetch(`${this.baseUrl.replace(/\/$/, "")}/audio/transcriptions`, { method: "POST", body: form, headers });
    if (!res.ok)
      throw new Error(`stt_failed:${res.status}`);
    const body = await res.json();
    if (typeof body.text !== "string")
      throw new Error("stt_bad_response");
    return body.text;
  }
}
function createSttProvider(provider, baseUrl, token) {
  switch (provider) {
    case "openai-compatible":
      return new OpenAiCompatibleStt(baseUrl, token);
    default:
      throw new Error(`unknown_stt_provider:${provider}`);
  }
}

// src/adapters/voice/tts.ts
class OpenAiCompatibleTts {
  options;
  name = "openai-compatible";
  constructor(options) {
    this.options = options;
  }
  async synthesize(text) {
    const chunks = splitForTts(text);
    if (chunks.length <= 1)
      return this.request(text);
    const parts = [];
    for (const chunk of chunks)
      parts.push((await this.request(chunk)).body);
    return { contentType: "audio/wav", body: concatWav(parts) };
  }
  async request(text) {
    const payload = {
      model: this.options.model,
      input: text,
      language: this.options.language,
      response_format: "wav"
    };
    if (this.options.voice)
      payload.voice = this.options.voice;
    const headers = { "content-type": "application/json" };
    if (this.options.token)
      headers.Authorization = `Bearer ${this.options.token}`;
    const res = await fetch(`${this.options.baseUrl.replace(/\/$/, "")}/audio/speech`, { method: "POST", headers, body: JSON.stringify(payload) });
    if (!res.ok)
      throw new Error(`tts_failed:${res.status}`);
    return { contentType: res.headers.get("content-type") ?? "audio/wav", body: await res.arrayBuffer() };
  }
}
function createTtsProvider(provider, options) {
  switch (provider) {
    case "openai-compatible":
      return new OpenAiCompatibleTts(options);
    default:
      throw new Error(`unknown_tts_provider:${provider}`);
  }
}
function splitForTts(text, maxChars = 200, firstMaxChars = maxChars) {
  const chunks = [];
  const limit = () => chunks.length === 0 ? firstMaxChars : maxChars;
  let current = "";
  for (const sentence of text.split(/(?<=[.!?\u3002\u2026~])\s+/)) {
    let rest = sentence.trim();
    while (rest) {
      let piece = rest;
      if (rest.length > limit()) {
        const space = rest.lastIndexOf(" ", limit());
        piece = rest.slice(0, space > 0 ? space : limit());
      }
      rest = rest.slice(piece.length).trim();
      piece = piece.trim();
      if (current && current.length + 1 + piece.length > limit()) {
        chunks.push(current);
        current = piece;
      } else {
        current = current ? `${current} ${piece}` : piece;
      }
    }
  }
  if (current)
    chunks.push(current);
  return chunks;
}
function wavParts(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const tag = (at) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.length < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE")
    throw new Error("tts_bad_wav");
  let fmt = null;
  for (let at = 12;at + 8 <= bytes.length; ) {
    const size = view.getUint32(at + 4, true);
    const body = bytes.subarray(at + 8, Math.min(at + 8 + size, bytes.length));
    if (tag(at) === "fmt ")
      fmt = body;
    else if (tag(at) === "data" && fmt)
      return { fmt, data: body };
    at += 8 + size + (size & 1);
  }
  throw new Error("tts_bad_wav");
}
function concatWav(buffers) {
  const parts = buffers.map(wavParts);
  const fmt = parts[0]?.fmt;
  if (!fmt)
    throw new Error("tts_no_audio");
  if (parts.some((p) => p.fmt.length !== fmt.length || p.fmt.some((b, i) => b !== fmt[i])))
    throw new Error("tts_wav_format_mismatch");
  const dataLength = parts.reduce((sum, p) => sum + p.data.length, 0);
  const out = new Uint8Array(20 + fmt.length + 8 + dataLength + (dataLength & 1));
  const view = new DataView(out.buffer);
  const put = (at, tag) => out.set([...tag].map((c) => c.charCodeAt(0)), at);
  put(0, "RIFF");
  view.setUint32(4, out.length - 8, true);
  put(8, "WAVE");
  put(12, "fmt ");
  view.setUint32(16, fmt.length, true);
  out.set(fmt, 20);
  put(20 + fmt.length, "data");
  view.setUint32(24 + fmt.length, dataLength, true);
  let at = 28 + fmt.length;
  for (const p of parts) {
    out.set(p.data, at);
    at += p.data.length;
  }
  return out.buffer;
}
function speakableText(markdown, maxChars = 1000) {
  const text = markdown.replace(/^[ \t]{0,3}>[ \t]*Ask:.*(?:\n[ \t]{0,3}>.*)*/gm, "").replace(/```[\s\S]*?```/g, " \uCF54\uB4DC \uC0DD\uB7B5. ").replace(/`([^`]*)`/g, "$1").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "").replace(/[*_~|]/g, "").replace(/\s+/g, " ").trim();
  return text.length > maxChars ? `${text.slice(0, maxChars)}\u2026` : text;
}

// src/approvals.ts
class DialogGate {
  timeoutMs;
  pending = new Map;
  constructor(timeoutMs) {
    this.timeoutMs = timeoutMs;
  }
  open(request, onResolved) {
    const createdAt = Date.now();
    const full = { ...request, createdAt, deadlineAt: createdAt + this.timeoutMs };
    const timer = setTimeout(() => {
      this.settle({ actionId: full.actionId, answer: { kind: "cancel", reason: "\uAE30\uD55C\uC774 \uC9C0\uB098 \uC790\uB3D9\uC73C\uB85C \uCDE8\uC18C\uD588\uC2B5\uB2C8\uB2E4." }, by: "timeout" });
    }, this.timeoutMs);
    this.pending.set(full.actionId, { request: full, resolve: onResolved, timer });
    return full;
  }
  answer(actionId, answer) {
    const entry = this.pending.get(actionId);
    if (!entry)
      return false;
    if (answer.kind === "value" && entry.request.method === "select" && !entry.request.options.includes(answer.value))
      return false;
    return this.settle({ actionId, answer, by: "user" });
  }
  cancel(actionId, reason) {
    return this.settle({ actionId, answer: { kind: "cancel", reason }, by: "cancelled" });
  }
  cancelConversation(conv, reason) {
    for (const entry of [...this.pending.values()]) {
      if (entry.request.conv === conv)
        this.cancel(entry.request.actionId, reason);
    }
  }
  get(actionId) {
    return this.pending.get(actionId)?.request ?? null;
  }
  list(conv) {
    return [...this.pending.values()].map((e) => e.request).filter((r) => conv === undefined || r.conv === conv);
  }
  settle(resolution) {
    const entry = this.pending.get(resolution.actionId);
    if (!entry)
      return false;
    this.pending.delete(resolution.actionId);
    clearTimeout(entry.timer);
    entry.resolve(resolution);
    return true;
  }
}

// src/devices.ts
import { createHash, randomBytes, randomInt, timingSafeEqual } from "crypto";
var DEVICE_COOKIE = "zgw_device";
var MAX_PAIRING_ATTEMPTS = 3;
var PAIRING_TIMEOUT_MS = 30000;
var COOKIE_MAX_AGE_S = 400 * 24 * 60 * 60;
function pairingGate(failures, pending) {
  if (failures >= MAX_PAIRING_ATTEMPTS)
    return "locked";
  return failures + pending >= MAX_PAIRING_ATTEMPTS ? "busy" : "open";
}
function pairingMsLeft(d, now) {
  return Math.max(0, PAIRING_TIMEOUT_MS - (now - Date.parse(d.createdAt)));
}
function hashSecret(secret) {
  return createHash("sha256").update(secret).digest("hex");
}
function newDeviceCredentials() {
  return { id: randomBytes(8).toString("hex"), secret: randomBytes(32).toString("hex"), code: String(randomInt(1000, 1e4)) };
}
function deviceCookie(id, secret) {
  return `${DEVICE_COOKIE}=${id}.${secret}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${COOKIE_MAX_AGE_S}`;
}
function readDeviceCookie(header) {
  if (!header)
    return null;
  for (const part of header.split(";")) {
    const [name, value] = part.trim().split("=", 2);
    if (name !== DEVICE_COOKIE || !value)
      continue;
    const m = /^([0-9a-f]{16})\.([0-9a-f]{64})$/.exec(value);
    if (m)
      return { id: m[1], secret: m[2] };
  }
  return null;
}
function identifyDevice(store, cookieHeader) {
  const cred = readDeviceCookie(cookieHeader);
  if (!cred)
    return null;
  const device = store.getDevice(cred.id);
  if (!device)
    return null;
  const a = Buffer.from(hashSecret(cred.secret), "hex");
  const b = Buffer.from(device.secretHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b) ? device : null;
}
function publicDevice(d) {
  const { secretHash: _secretHash, ...rest } = d;
  return rest;
}
var APP_DEVICE_NAME = "Android \xB7 \uC9C0\uADF8\uBBF8\uB2C8 \uC571";
function isAppUserAgent(userAgent) {
  return /^zigmini-android\//.test(userAgent ?? "");
}
function deviceName(userAgent) {
  const ua = userAgent ?? "";
  if (isAppUserAgent(ua))
    return APP_DEVICE_NAME;
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "\uAE30\uAE30";
  const browser = /CriOS|Chrome\//.test(ua) && !/Edg/.test(ua) ? "Chrome" : /Edg/.test(ua) ? "Edge" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Safari/.test(ua) ? "Safari" : "\uBE0C\uB77C\uC6B0\uC800";
  return `${os} \xB7 ${browser}`;
}

// src/config.ts
function env(name, fallback) {
  const value = process.env[name];
  return value === undefined || value === "" ? fallback : value;
}
function loadConfig() {
  return {
    port: Number(env("ZGW_PORT", "8700")),
    host: env("ZGW_HOST", "127.0.0.1"),
    lanPort: Number(env("ZGW_LAN_PORT", "0")),
    lanHost: env("ZGW_LAN_HOST", "0.0.0.0"),
    dataDir: env("ZGW_DATA_DIR", "./data"),
    webDir: env("ZGW_WEB_DIR", new URL("../web", import.meta.url).pathname),
    omoUrl: env("ZGW_OMO_URL", "ws://127.0.0.1:18990"),
    omoTokenFile: env("ZGW_OMO_TOKEN_FILE", `${process.env.HOME}/.zigmini-gateway/secrets/omo-ws-token`),
    omoCwd: env("ZGW_OMO_CWD", process.env.HOME ?? "/"),
    omoSessionDir: env("ZGW_OMO_SESSION_DIR", `${process.env.HOME}/.zigmini-gateway/omo-agent/sessions`),
    omoPermissionPreset: env("ZGW_OMO_PERMISSION_PRESET", "read-only"),
    sttProvider: env("ZGW_STT_PROVIDER", "openai-compatible"),
    sttBaseUrl: env("ZGW_STT_BASE_URL", "http://127.0.0.1:8787/v1"),
    sttTokenFile: process.env.ZGW_STT_TOKEN_FILE || null,
    sttLanguage: env("ZGW_STT_LANGUAGE", "ko"),
    ttsProvider: env("ZGW_TTS_PROVIDER", "openai-compatible"),
    ttsBaseUrl: env("ZGW_TTS_BASE_URL", "http://127.0.0.1:23244/v1"),
    ttsTokenFile: process.env.ZGW_TTS_TOKEN_FILE || null,
    ttsModel: env("ZGW_TTS_MODEL", "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16"),
    ttsLanguage: env("ZGW_TTS_LANGUAGE", "korean"),
    ttsVoice: process.env.ZGW_TTS_VOICE || null,
    ttsSummaryModels: env("ZGW_TTS_SUMMARY_MODELS", "anthropic-subscription=claude-sonnet-5,chatgpt-subscription=gpt-6-luna-fast"),
    approvalTimeoutMs: Number(env("ZGW_APPROVAL_TIMEOUT_MS", String(10 * 60 * 1000))),
    sessionMaxAgeMs: Number(env("ZGW_SESSION_MAX_AGE_MS", String(6 * 60 * 60 * 1000))),
    sessionIdleMs: Number(env("ZGW_SESSION_IDLE_MS", String(20 * 60 * 1000))),
    sessionSweepMs: Number(env("ZGW_SESSION_SWEEP_MS", String(5 * 60 * 1000))),
    transcriptDir: env("ZGW_TRANSCRIPT_DIR", `${env("ZGW_DATA_DIR", "./data")}/transcripts`),
    mediaDir: env("ZGW_MEDIA_DIR", `${env("ZGW_DATA_DIR", "./data")}/media`),
    mediaHostDir: process.env.ZGW_MEDIA_HOST_DIR || null,
    timeZone: env("ZGW_TIMEZONE", "Asia/Seoul"),
    notionTokenFile: env("ZGW_NOTION_TOKEN_FILE", "/run/secrets/notion-token"),
    scheduleFile: env("ZGW_SCHEDULE_FILE", `${env("ZGW_DATA_DIR", "./data")}/schedule.json`),
    remindDefaultMinutes: Number(env("ZGW_REMIND_DEFAULT_MIN", "10")),
    remindAllDayHour: Number(env("ZGW_REMIND_ALLDAY_HOUR", "8")),
    reminderTickMs: Number(env("ZGW_REMINDER_TICK_MS", String(60 * 1000)))
  };
}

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

// src/protocol.ts
var PROTOCOL_VERSION = 1;

// src/hub.ts
import { readFileSync, statSync } from "fs";

// src/media.ts
import { randomBytes as randomBytes2 } from "crypto";
import { lstatSync, mkdirSync, writeFileSync } from "fs";
import { join } from "path";
var TYPES = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp"
};
var MEDIA_MAX_BYTES = 10 * 1024 * 1024;
var NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}\.([A-Za-z]{3,4})$/;
function mediaFile(dir, name) {
  const m = NAME.exec(name);
  const type = m ? TYPES[m[1].toLowerCase()] : undefined;
  if (!type)
    return null;
  const path = join(dir, name);
  try {
    const st = lstatSync(path);
    if (!st.isFile() || st.size > MEDIA_MAX_BYTES)
      return null;
  } catch {
    return null;
  }
  return { path, type };
}
function sniffImage(bytes) {
  const b = (i) => bytes[i] ?? -1;
  if (b(0) === 137 && b(1) === 80 && b(2) === 78 && b(3) === 71)
    return { ext: "png", type: "image/png" };
  if (b(0) === 255 && b(1) === 216 && b(2) === 255)
    return { ext: "jpg", type: "image/jpeg" };
  if (b(0) === 71 && b(1) === 73 && b(2) === 70 && b(3) === 56)
    return { ext: "gif", type: "image/gif" };
  if (b(0) === 82 && b(1) === 73 && b(2) === 70 && b(3) === 70 && b(8) === 87 && b(9) === 69 && b(10) === 66 && b(11) === 80) {
    return { ext: "webp", type: "image/webp" };
  }
  return null;
}
function saveUpload(dir, bytes, now = new Date) {
  if (bytes.length === 0)
    return { error: "missing_file" };
  if (bytes.length > MEDIA_MAX_BYTES)
    return { error: "too_large" };
  const kind = sniffImage(bytes);
  if (!kind)
    return { error: "unsupported_type" };
  mkdirSync(dir, { recursive: true });
  const stamp = now.toISOString().replace(/[-:]/g, "").slice(0, 15);
  const name = `up-${stamp}-${randomBytes2(4).toString("hex")}.${kind.ext}`;
  writeFileSync(join(dir, name), bytes, { flag: "wx" });
  return { name, type: kind.type };
}
function serveMedia(dir, name) {
  const file = mediaFile(dir, name);
  if (!file)
    return new Response("not found", { status: 404 });
  return new Response(Bun.file(file.path), {
    headers: {
      "content-type": file.type,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": "private, max-age=300"
    }
  });
}

// src/transcript.ts
import { appendFileSync, existsSync, mkdirSync as mkdirSync2, writeFileSync as writeFileSync2 } from "fs";
import { join as join2 } from "path";
var BACKFILL_MARKER = ".backfilled-v1";

class TranscriptLog {
  dir;
  timeZone;
  constructor(dir, timeZone) {
    this.dir = dir;
    this.timeZone = timeZone;
    mkdirSync2(dir, { recursive: true });
  }
  append(record) {
    const day = new Date(record.ts).toLocaleDateString("sv-SE", { timeZone: this.timeZone });
    const convDir = join2(this.dir, safeName(record.conv));
    mkdirSync2(convDir, { recursive: true });
    appendFileSync(join2(convDir, `${day}.jsonl`), `${JSON.stringify(record)}
`);
  }
  backfill(store) {
    const marker = join2(this.dir, BACKFILL_MARKER);
    if (existsSync(marker))
      return 0;
    let count = 0;
    for (const conv of store.listConversations()) {
      let session = null;
      const events = store.eventsAfter(conv.id, 0);
      const firstThread = events.find((e) => e.type === "conversation.thread")?.data;
      session = firstThread?.threadId ?? conv.threadId;
      for (const e of events) {
        const record = toRecord(e.type, e.data, { ts: e.ts, conv: conv.id, session });
        if (e.type === "conversation.thread")
          session = e.data.threadId ?? session;
        if (!record)
          continue;
        this.append(record);
        count += 1;
      }
    }
    writeFileSync2(marker, `${new Date().toISOString()} ${count}
`);
    return count;
  }
}
function toRecord(type, data, base) {
  const d = data ?? {};
  if (type === "message.user" && typeof d.text === "string")
    return { ...base, role: "user", text: d.text, src: d.src, trust: d.trust };
  if (type === "message.final" && typeof d.text === "string")
    return { ...base, role: "assistant", text: d.text };
  if (type === "session.rotated") {
    return { ...base, role: "system", event: "session.rotated", text: `omo \uC138\uC158 \uAD50\uCCB4 (${String(d.reason)}): ${String(d.from)} -> ${String(d.to)}` };
  }
  return null;
}
function safeName(conv) {
  return conv.replace(/[^A-Za-z0-9_-]/g, "_");
}

// src/maintenance.ts
import { timingSafeEqual as timingSafeEqual2 } from "crypto";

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
  if (!token || actual.length !== expected.length || !timingSafeEqual2(actual, expected)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  return null;
}
async function maintenanceRequest(base, token, body, signal = AbortSignal.timeout(15000)) {
  const url = new URL("/internal/maintenance", base.replace(/^ws/, "http"));
  if (!["127.0.0.1", "localhost", "[::1]", "host.docker.internal"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new MaintenanceError("maintenance_listener_not_local", 503);
  }
  const response = await fetch(url, {
    method: "POST",
    redirect: "error",
    signal,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const value = await response.json();
  if (!response.ok) {
    throw new MaintenanceError(record(value) && typeof value.error === "string" ? value.error : `maintenance_http_${response.status}`, response.status);
  }
  const lease = maintenanceLease(value);
  if (lease.id !== body.id || body.epoch !== undefined && lease.epoch !== body.epoch || body.operation !== "restart" && body.generation !== undefined && lease.generation !== body.generation) {
    throw new MaintenanceError("maintenance_reply_mismatch", 503);
  }
  return lease;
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
async function nativeMaintenanceBlocker(rpc, owners, signal) {
  const call = (type, params) => bounded(rpc(type, params), signal);
  const protocol = await call("get_protocol_info");
  if (!record(protocol) || protocol.mode !== "multi" || !Array.isArray(protocol.capabilities)) {
    return "native_registry_capability_missing";
  }
  const capabilities = protocol.capabilities;
  if (!["session_kind", "session_context", "durable_session_id"].every((capability) => capabilities.includes(capability))) {
    return "native_registry_capability_missing";
  }
  const listed = await call("list_sessions", { include_workers: true });
  if (!record(listed) || !Array.isArray(listed.sessions))
    return "native_registry_invalid";
  const paths = new Set;
  const handles = new Set;
  for (const row of listed.sessions) {
    if (!record(row) || typeof row.sessionId !== "string" || !row.sessionId || typeof row.durableSessionId !== "string" || !row.durableSessionId || typeof row.sessionPath !== "string" || !row.sessionPath.startsWith("/") || row.kind !== "interactive" && row.kind !== "worker" || !Number.isSafeInteger(row.attachments) || Number(row.attachments) < 0 || paths.has(row.sessionPath) || handles.has(row.sessionId)) {
      return "native_registry_invalid";
    }
    paths.add(row.sessionPath);
    handles.add(row.sessionId);
    if (row.status !== "open")
      return "native_lifecycle_unknown";
    if (row.kind !== "interactive" || owners.get(row.sessionId) !== row.sessionPath || !record(row.context) || row.context.zgw_role !== "main") {
      return "native_owner_unverified";
    }
    const ready = await call("extension_request", {
      sessionId: row.sessionId,
      name: "zgw.continuity_readiness"
    });
    if (!record(ready) || ready.version !== 1 || ready.sessionPath !== row.sessionPath || ready.sessionId !== row.durableSessionId || ready.status !== "ready" || ready.reason !== null) {
      return record(ready) && typeof ready.reason === "string" ? `native_${ready.reason}` : "native_readiness_unproved";
    }
    const state = await call("get_state", { sessionId: row.sessionId });
    if (!record(state) || state.isStreaming !== false || state.isCompacting !== false || state.isBashRunning !== false || state.pendingMessageCount !== 0 || state.retryAttempt !== 0 || !Array.isArray(state.pendingQuestions) || state.pendingQuestions.length !== 0) {
      return "native_state_not_idle";
    }
  }
  if ([...owners].some(([id, path]) => !handles.has(id) || !paths.has(path)))
    return "native_owner_missing";
  return null;
}

class MaintenanceController {
  owner;
  bridge;
  token;
  recovered;
  flight = false;
  constructor(owner, bridge, token, recovered) {
    this.owner = owner;
    this.bridge = bridge;
    this.token = token;
    this.recovered = recovered;
  }
  async handle(req, trusted) {
    const denied = maintenanceAuth(req, trusted, this.token);
    if (denied)
      return denied;
    if (req.method !== "POST")
      return Response.json({ error: "method_not_allowed" }, { status: 405 });
    const body = await req.json().catch(() => null);
    if (!record(body) || typeof body.operation !== "string" || typeof body.id !== "string" || !/^[0-9a-f-]{36}$/.test(body.id)) {
      return Response.json({ error: "invalid_maintenance_request" }, { status: 400 });
    }
    if (this.flight)
      return Response.json({ error: "maintenance_operation_in_progress" }, { status: 409 });
    this.flight = true;
    const signal = AbortSignal.timeout(body.operation === "restart" ? 90000 : 15000);
    const call = (data) => maintenanceRequest(this.bridge, this.token, data, signal);
    try {
      if (body.operation === "acquire") {
        const blocked = this.owner.holdMaintenance(body.id);
        if (blocked)
          throw new MaintenanceError(blocked);
        let lease;
        try {
          lease = await call(body);
        } catch (error) {
          if (error instanceof MaintenanceError && error.code === "maintenance_transport_pending") {
            this.owner.releaseMaintenance(body.id);
            await this.recovered();
          }
          throw error;
        }
        if (lease.phase !== "checking")
          throw new MaintenanceError("maintenance_acquisition_unknown");
        const reason = await this.owner.checkMaintenance(signal);
        if (reason) {
          lease = await call({ ...lease, operation: "cancel" });
          if (lease.phase !== "released")
            throw new MaintenanceError("maintenance_release_unproved");
          this.owner.releaseMaintenance(lease.id);
          await this.recovered();
          throw new MaintenanceError(reason);
        }
        lease = await call({ ...lease, operation: "authorize" });
        if (lease.phase !== "held")
          throw new MaintenanceError("maintenance_acquisition_unknown");
        return Response.json(lease);
      }
      if (this.owner.maintenanceOwner() !== body.id)
        throw new MaintenanceError("maintenance_owner_mismatch");
      if (!["status", "begin", "restart", "release", "cancel"].includes(body.operation)) {
        throw new MaintenanceError("invalid_maintenance_operation", 400);
      }
      if (body.operation === "release") {
        const blocked = await this.owner.checkMaintenance(signal);
        if (blocked)
          throw new MaintenanceError(blocked);
      }
      const lease = await call(body);
      if ((body.operation === "release" || body.operation === "cancel") && lease.phase === "released") {
        this.owner.releaseMaintenance(lease.id);
        await this.recovered();
      }
      return Response.json(lease);
    } catch (error) {
      return Response.json({
        error: error instanceof MaintenanceError ? error.code : "maintenance_unavailable",
        held: this.owner.maintenanceOwner() !== null
      }, { status: error instanceof MaintenanceError ? error.status : 503 });
    } finally {
      this.flight = false;
    }
  }
}

// src/hub.ts
var HISTORY_PAGE = 100;
var HISTORY_MAX_PAGE = 500;
var HISTORY_MAX_RESUME = 1000;
var PROMPT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
var MAX_ATTACHMENTS = 4;
var ROTATE_MAX_AGE_MS = 6 * 60 * 60 * 1000;
var ROTATE_IDLE_MS = 20 * 60 * 1000;
var HANDOFF_MAX_CHARS = 8000;
var HANDOFF_LINE_CHARS = 600;
var CONTEXT_OVERFLOW = /prompt is too long|context overflow/i;
var QUESTION_OUTCOME_BY = { answered: "user", "comment-submitted": "user", timed_out: "timeout", cancelled: "cancelled" };
var DIALOG_METHODS = new Set(["select", "confirm", "input", "editor"]);
var ASK_TOOL = /(^|__)ask_user_question$/;
var QUESTION_GRACE_MS = 4000;
var PERMISSION_PREFIX = "Permission required:";
var AUTO_CONTINUE_LIMIT = 2;
var CONTINUE_PROMPT = "[\uAC8C\uC774\uD2B8\uC6E8\uC774 \uC54C\uB9BC] \uAC8C\uC774\uD2B8\uC6E8\uC774\uB098 omo\uAC00 \uC7AC\uC2DC\uC791\uB418\uBA74\uC11C \uC774\uC804 \uC791\uC5C5\uC774 \uC911\uAC04\uC5D0 \uB04A\uACBC\uC2B5\uB2C8\uB2E4. \uC138\uC158 \uAE30\uB85D\uC5D0\uC11C \uB9C8\uC9C0\uB9C9\uC73C\uB85C \uD55C \uC77C\uC744 \uD655\uC778\uD558\uACE0, \uC774\uBBF8 \uB05D\uB09C \uB2E8\uACC4\uB294 \uBC18\uBCF5\uD558\uC9C0 \uB9D0\uACE0 \uB04A\uAE34 \uC9C0\uC810\uBD80\uD130 \uC774\uC5B4\uC11C \uB9C8\uBB34\uB9AC\uD574 \uC8FC\uC138\uC694.";
var MODEL_SETTING = "omo.model";
var DATED_MODEL_ID = /-\d{8}$/;
function modelChoice(m) {
  return { provider: m.provider, id: m.id, name: m.name || m.id };
}
function modelOptions(models) {
  const ids = new Set(models.map((m) => `${m.provider}/${m.id}`));
  return models.filter((m) => !(DATED_MODEL_ID.test(m.id) && ids.has(`${m.provider}/${m.id.replace(DATED_MODEL_ID, "")}`))).map(modelChoice);
}

class Hub {
  store;
  dialogs;
  stt;
  options;
  broadcast;
  runtime = new Map;
  sessionToConv = new Map;
  questions = new Map;
  askWatches = new Map;
  omoStatus = "disconnected";
  omo = null;
  counter = 0;
  generation = 0;
  admissions = 0;
  maintenanceId = null;
  constructor(store, dialogs, stt, options, broadcast) {
    this.store = store;
    this.dialogs = dialogs;
    this.stt = stt;
    this.options = options;
    this.broadcast = broadcast;
    if (!store.getConversation("main"))
      store.createConversation("main", "main");
    this.maintenanceId = store.getSetting("maintenance.owner") || null;
  }
  attachOmo(omo) {
    this.omo = omo;
  }
  busy() {
    for (const rt of this.runtime.values()) {
      if (rt.running || rt.opening || rt.rotating || rt.admitting > 0)
        return true;
    }
    return false;
  }
  maintenanceOwner() {
    return this.maintenanceId;
  }
  maintenanceBlocker() {
    if (this.omoStatus !== "ready")
      return "maintenance_omo_not_ready";
    if (this.admissions > 0)
      return "maintenance_admission_pending";
    if (this.dialogs.list().length > 0 || this.questions.size > 0 || this.askWatches.size > 0) {
      return "maintenance_decisions_pending";
    }
    for (const conv of this.store.listConversations()) {
      if (this.rotationBlocked(conv.id) || this.closeUncertain(conv.id))
        return "maintenance_gateway_work";
    }
    return null;
  }
  holdMaintenance(id) {
    if (this.maintenanceId)
      return "maintenance_already_held";
    const blocked = this.maintenanceBlocker();
    if (blocked)
      return blocked;
    this.maintenanceId = id;
    this.store.setSetting("maintenance.owner", id);
    return null;
  }
  releaseMaintenance(id) {
    if (this.maintenanceId !== id)
      throw new MaintenanceError("maintenance_owner_mismatch");
    this.store.setSetting("maintenance.owner", "");
    this.maintenanceId = null;
  }
  async checkMaintenance(signal) {
    const blocked = this.maintenanceBlocker();
    if (blocked)
      return blocked;
    const generation = this.generation;
    const owners = new Map;
    for (const [conv, rt] of this.runtime) {
      const path = this.store.getConversation(conv)?.threadId;
      if (rt.sessionId && path)
        owners.set(rt.sessionId, path);
    }
    const reason = await nativeMaintenanceBlocker((type, params) => this.requireOmo().command(type, params), owners, signal);
    if (generation !== this.generation || this.omoStatus !== "ready") {
      return "maintenance_generation_changed";
    }
    return reason ?? this.maintenanceBlocker();
  }
  async admitNative(operation) {
    if (this.maintenanceId)
      throw new MaintenanceError("maintenance_held");
    this.admissions += 1;
    try {
      return await operation();
    } finally {
      this.admissions -= 1;
    }
  }
  snapshot() {
    return {
      conversations: this.store.listConversations(),
      approvals: [...this.dialogs.list(), ...this.questions.values()],
      sessionTransitions: [...this.runtime].filter(([, runtime]) => runtime.rotating).map(([conv]) => conv),
      omo: this.omoStatus,
      stt: this.stt.name
    };
  }
  history(conv, query = {}) {
    const limit = Math.min(Math.max(Math.trunc(query.limit ?? HISTORY_PAGE), 1), HISTORY_MAX_PAGE);
    const toEnvelope = (e) => ({ v: PROTOCOL_VERSION, id: `h${e.seq}`, ts: e.ts, conv: e.conv, type: e.type, data: e.data, seq: e.seq });
    if (query.after !== undefined) {
      const missed = this.store.eventsAfter(conv, query.after, HISTORY_MAX_RESUME + 1);
      if (missed.length <= HISTORY_MAX_RESUME)
        return { mode: "after", events: missed.map(toEnvelope), hasMore: null };
    }
    const rows = query.before !== undefined ? this.store.eventsBefore(conv, query.before, limit + 1) : this.store.recentEvents(conv, limit + 1);
    const hasMore = rows.length > limit;
    const events = (hasMore ? rows.slice(1) : rows).map(toEnvelope);
    if (query.before !== undefined)
      return { mode: "before", events, hasMore };
    return { mode: "latest", events, hasMore, ...query.after !== undefined ? { reset: true } : {} };
  }
  async models(convId = "main") {
    const conv = this.store.getConversation(convId);
    if (!conv)
      throw new Error(`unknown_conversation:${convId}`);
    const omo = this.requireOmo();
    const { sessionId } = await this.ensureSession(conv);
    const [available, state] = await Promise.all([
      omo.command("get_available_models", { sessionId }),
      omo.command("get_state", { sessionId })
    ]);
    return {
      current: state.model ? modelChoice(state.model) : null,
      thinkingLevel: state.thinkingLevel ?? null,
      options: modelOptions(available.models ?? [])
    };
  }
  async setModel(provider, modelId) {
    const offered = await this.models("main");
    if (!offered.options.some((o) => o.provider === provider && o.id === modelId))
      throw new Error(`unknown_model:${provider}/${modelId}`);
    this.store.setSetting(MODEL_SETTING, JSON.stringify({ provider, modelId }));
    const omo = this.requireOmo();
    for (const rt of this.runtime.values()) {
      if (rt.sessionId)
        await omo.command("extension_request", { sessionId: rt.sessionId, name: "zgw.set_model", data: { provider, modelId } });
    }
    const info = await this.models("main");
    this.emit("*", "model.changed", info, false);
    return info;
  }
  savedModel() {
    const raw = this.store.getSetting(MODEL_SETTING);
    if (!raw)
      return null;
    try {
      const v = JSON.parse(raw);
      return typeof v.provider === "string" && typeof v.modelId === "string" ? { provider: v.provider, modelId: v.modelId } : null;
    } catch {
      return null;
    }
  }
  createConversation(title) {
    const conv = this.store.createConversation(this.nextId("c"), title.trim() || "\uC0C8 \uB300\uD654");
    this.emit("*", "conversation.created", conv);
    return conv;
  }
  onOmoStatus(status, detail) {
    this.omoStatus = status;
    if (status !== "ready") {
      this.generation += 1;
      this.sessionToConv.clear();
      this.questions.clear();
      for (const [conv, rt] of this.runtime) {
        rt.sessionId = null;
        rt.opening = null;
        rt.running = false;
        this.dialogs.cancelConversation(conv, "omo \uC5F0\uACB0\uC774 \uB04A\uACBC\uC2B5\uB2C8\uB2E4.");
      }
    }
    this.emit("*", "omo.status", { status, detail: detail ?? null }, false);
    return status === "ready" && !this.maintenanceId ? this.recover() : Promise.resolve();
  }
  async recover() {
    if (this.maintenanceId)
      return;
    for (const conv of this.store.listConversations()) {
      try {
        if (this.hasUnfinishedTurn(conv.id))
          await this.recoverConversation(conv);
        else if (this.openQuestionCards(conv.id).size > 0)
          await this.ensureSession(conv);
      } catch (error) {
        this.emit(conv.id, "error", { message: `\uC774\uC804 \uC791\uC5C5 \uBCF5\uAD6C \uC2E4\uD328: ${errorMessage(error)}` });
      }
    }
  }
  async sendText(convId, text, src, trust, images = []) {
    if (this.maintenanceId)
      throw new MaintenanceError("maintenance_held");
    const conv = this.store.getConversation(convId);
    if (!conv)
      throw new Error(`unknown_conversation:${convId}`);
    const body = text.trim();
    const dir = this.options.media?.dir;
    const attached = dir ? [...new Set(images)].filter((n) => mediaFile(dir, n)).slice(0, MAX_ATTACHMENTS) : [];
    if (!body && attached.length === 0)
      return;
    this.emit(convId, "message.user", { text: body, src, trust, ...attached.length ? { images: attached } : {} });
    const rotationDone = this.rt(convId).rotationDone;
    if (rotationDone)
      await rotationDone;
    if (this.closeUncertain(convId))
      throw new Error("session_close_unknown");
    await this.prompt(convId, body, attached);
  }
  attachments(names) {
    const media = this.options.media;
    if (!media || names.length === 0)
      return { images: [], note: "" };
    const images = [];
    for (const name of names) {
      const file = mediaFile(media.dir, name);
      if (!file || statSync(file.path).size > PROMPT_IMAGE_MAX_BYTES)
        continue;
      images.push({ type: "image", data: readFileSync(file.path).toString("base64"), mimeType: file.type });
    }
    const where = media.hostDir ?? media.dir;
    return { images, note: `[\uCCA8\uBD80 \uC774\uBBF8\uC9C0 ${names.length}\uC7A5: ${names.map((n) => `${where}/${n}`).join(", ")}]` };
  }
  async rotateSession(convId, reason) {
    if (this.maintenanceId)
      throw new MaintenanceError("maintenance_held");
    const conv = this.store.getConversation(convId);
    if (!conv)
      throw new Error(`unknown_conversation:${convId}`);
    const rt = this.rt(convId);
    if (rt.rotating || this.rotationBlocked(convId))
      throw new Error("turn_running");
    if (this.omoStatus !== "ready" || this.closeUncertain(convId))
      throw new Error("session_ownership_unknown");
    const from = conv.threadId;
    const admittedUser = this.store.lastSeq(convId, "message.user");
    const handoffThrough = this.store.recentEvents(convId, 1).at(-1)?.seq ?? 0;
    const latch = Promise.withResolvers();
    rt.rotating = true;
    rt.rotationDone = latch.promise;
    rt.finishRotation = latch.resolve;
    this.emit(convId, "session.transition", { active: true, label: "\uC138\uC158 \uAD50\uCCB4 \uC911" }, false);
    try {
      const { sessionId } = await this.ensureSession(conv, true);
      const readiness = await this.requireOmo().command("extension_request", { sessionId, name: "zgw.continuity_readiness" });
      const state = await this.requireOmo().command("get_state", { sessionId });
      const source = this.store.getConversation(convId)?.threadId;
      if (readiness.version !== 1 || readiness.status !== "ready" || typeof readiness.sessionId !== "string" || typeof readiness.sessionPath !== "string" || readiness.sessionId !== state.sessionId || readiness.sessionPath !== state.sessionFile || readiness.sessionPath !== source) {
        throw new Error(`session_ownership_unknown:${readiness.reason ?? "readiness_unavailable"}`);
      }
      if (state.isStreaming !== false || state.isCompacting !== false || state.isBashRunning !== false || state.pendingMessageCount !== 0 || state.retryAttempt !== 0 || !Array.isArray(state.pendingQuestions) || state.pendingQuestions.length !== 0) {
        throw new Error("session_native_busy");
      }
      if (this.omoStatus !== "ready" || rt.sessionId !== sessionId || from !== source || this.store.lastSeq(convId, "message.user") !== admittedUser || this.rotationBlocked(convId)) {
        throw new Error("turn_running");
      }
      try {
        await this.requireOmo().command("close_session", { sessionId });
        const listed = await this.requireOmo().command("list_sessions", { include_all: true, include_workers: true });
        if (!Array.isArray(listed.sessions) || listed.sessions.some((entry) => !entry || typeof entry.sessionId !== "string" || typeof entry.sessionPath !== "string" || entry.sessionId === sessionId || entry.sessionPath === source)) {
          throw new Error("session_retirement_unconfirmed");
        }
      } catch (error) {
        this.emit(convId, "session.close.unknown", {
          sessionPath: source,
          sessionId,
          message: errorMessage(error)
        });
        throw error;
      }
      this.sessionToConv.delete(sessionId);
      rt.sessionId = null;
      rt.itemId = null;
      rt.itemText = "";
      this.unwatchConversation(convId);
      this.dialogs.cancelConversation(convId, "omo \uC138\uC158\uC744 \uC0C8\uB85C \uC2DC\uC791\uD588\uC2B5\uB2C8\uB2E4.");
      for (const [id, card] of this.questions)
        if (card.conv === convId)
          this.questions.delete(id);
      const to = `${this.options.sessionDir.replace(/\/$/, "")}/zgw-${conv.id}-${fileStamp(this.now())}-${crypto.randomUUID().slice(0, 8)}.jsonl`;
      const handoff = this.buildHandoff(convId, reason, source, handoffThrough);
      this.store.rotateThread(convId, to, new Date(this.now()).toISOString(), handoff);
      this.syncQuestions(convId, []);
      this.emit(convId, "conversation.thread", { threadId: to });
      this.emit(convId, "session.rotated", { reason, from, to });
      this.emit(convId, "notice", {
        kind: "session-rotated",
        level: "info",
        message: `\uC0C8 omo \uC138\uC158\uC73C\uB85C \uAD50\uCCB4\uD588\uC2B5\uB2C8\uB2E4 (${this.reasonLabel(reason)}). \uD654\uBA74\uC758 \uB300\uD654 \uAE30\uB85D\uC740 \uADF8\uB300\uB85C\uC774\uACE0, \uB2E4\uC74C \uBA54\uC2DC\uC9C0\uBD80\uD130 \uC0C8 \uC138\uC158\uC5D0\uC11C \uC774\uC5B4\uC9D1\uB2C8\uB2E4.`
      });
      return this.store.getConversation(convId) ?? conv;
    } finally {
      rt.rotating = false;
      this.emit(convId, "session.transition", { active: false, label: null }, false);
      rt.finishRotation?.();
      rt.finishRotation = null;
      rt.rotationDone = null;
    }
  }
  closeUncertain(conv) {
    return this.store.lastSeq(conv, "session.close.unknown") > this.store.lastSeq(conv, "session.rotated");
  }
  rotationBlocked(conv) {
    const rt = this.rt(conv);
    return rt.running || rt.opening !== null || rt.admitting > 0 || this.hasUnfinishedTurn(conv) || this.dialogs.list().some((dialog) => dialog.conv === conv) || [...this.questions.values()].some((question) => question.conv === conv);
  }
  async sweepSessions() {
    if (this.maintenanceId)
      return;
    if (this.omoStatus !== "ready")
      return;
    for (const conv of this.store.listConversations()) {
      if (!this.rotationEligible(conv))
        continue;
      await this.rotateSession(conv.id, "age").catch((error) => {
        console.error(`session rotation failed (${conv.id}): ${errorMessage(error)}`);
      });
    }
  }
  rotationEligible(conv) {
    if (!conv.threadId?.startsWith("/") || this.closeUncertain(conv.id) || this.rotationBlocked(conv.id))
      return false;
    const started = Date.parse(this.store.getSessionMeta(conv.id).startedAt ?? conv.createdAt);
    const used = this.store.lastSeq(conv.id, "message.user") > this.store.lastSeq(conv.id, "session.rotated");
    if (!used)
      return false;
    const now = this.now();
    const last = this.store.lastActivity(conv.id);
    const quietFor = last ? now - Date.parse(last) : Number.POSITIVE_INFINITY;
    return now - started >= (this.options.rotation?.maxAgeMs ?? ROTATE_MAX_AGE_MS) && quietFor >= (this.options.rotation?.idleMs ?? ROTATE_IDLE_MS);
  }
  reasonLabel(reason) {
    const hours = Math.round((this.options.rotation?.maxAgeMs ?? ROTATE_MAX_AGE_MS) / 3600000);
    return reason === "manual" ? "\uC9C1\uC811 \uC694\uCCAD" : `\uC138\uC158\uC774 ${hours}\uC2DC\uAC04\uC744 \uB118\uACA8 \uC26C\uB294 \uC911`;
  }
  buildHandoff(conv, reason, from, throughSeq = Number.POSITIVE_INFINITY) {
    const lines = [];
    let budget = HANDOFF_MAX_CHARS;
    const said = this.store.recentEvents(conv, 400).filter((event) => event.seq <= throughSeq && (event.type === "message.user" || event.type === "message.final"));
    for (const e of said.reverse()) {
      const text = e.data.text?.trim();
      if (!text)
        continue;
      const clipped = text.length > HANDOFF_LINE_CHARS ? `${text.slice(0, HANDOFF_LINE_CHARS)}\u2026` : text;
      const line = `${e.type === "message.user" ? "\uC790\uB178" : "\uC9C0\uADF8"}: ${clipped}`;
      if (line.length > budget)
        break;
      budget -= line.length;
      lines.unshift(line);
    }
    return [
      `[\uAC8C\uC774\uD2B8\uC6E8\uC774 \uC54C\uB9BC] \uC774 \uB300\uD654\uB294 \uC0C8 omo \uC138\uC158\uC73C\uB85C \uAD50\uCCB4\uB410\uC2B5\uB2C8\uB2E4 (${this.reasonLabel(reason)}).`,
      from ? `\uC774\uC804 \uC138\uC158\uC758 \uC804\uCCB4 \uAE30\uB85D\uC740 ${from} \uC5D0 \uB0A8\uC544 \uC788\uC2B5\uB2C8\uB2E4. \uD30C\uC77C\uC774 \uD06C\uB2C8 \uD544\uC694\uD560 \uB54C \uD544\uC694\uD55C \uBD80\uBD84\uB9CC \uAC80\uC0C9\uD574\uC11C \uBCF4\uC138\uC694.` : "",
      "\uC544\uB798\uB294 \uC9C1\uC804 \uB300\uD654\uC758 \uCD5C\uADFC \uBD80\uBD84\uC785\uB2C8\uB2E4. \uB9E5\uB77D\uC73C\uB85C\uB9CC \uCC38\uACE0\uD558\uC138\uC694.",
      "---",
      ...lines,
      "---"
    ].filter(Boolean).join(`
`);
  }
  async prompt(convId, body, images = []) {
    const conv = this.store.getConversation(convId);
    if (!conv)
      return;
    const rt = this.rt(convId);
    try {
      const { sessionId } = await this.ensureSession(conv);
      const handoff = rt.running ? null : this.store.getSessionMeta(convId).handoff;
      const attached = this.attachments(images);
      const text = [body, attached.note].filter(Boolean).join(`

`);
      const params = { sessionId, message: handoff ? `${handoff}

[\uC774\uBC88 \uBA54\uC2DC\uC9C0]
${text}` : text };
      if (attached.images.length)
        params.images = attached.images;
      if (rt.running)
        params.streamingBehavior = "steer";
      await this.requireOmo().command("prompt", params);
      if (handoff)
        this.store.setHandoff(convId, null);
    } catch (error) {
      if (error instanceof Error) {
        this.emit(convId, "error", this.continuityError(error.message));
      } else {
        this.emit(convId, "error", this.continuityError(String(error)));
      }
    }
  }
  continuityError(message) {
    if (!CONTEXT_OVERFLOW.test(message))
      return { message };
    return {
      kind: "continuity-protected",
      message: `${message}. \uAC19\uC740 omo \uC138\uC158\uC744 \uC720\uC9C0\uD569\uB2C8\uB2E4. \uC6D0\uC778\uC744 \uD574\uACB0\uD55C \uB4A4 \uACC4\uC18D\uD560 \uC9C0\uC2DC\uB97C \uBCF4\uB0B4 \uC8FC\uC138\uC694. \uC774\uC804 \uC785\uB825\uC740 \uC790\uB3D9 \uC7AC\uC804\uC1A1\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.`
    };
  }
  now() {
    return this.options.now?.() ?? Date.now();
  }
  async sendVoice(convId, audio, filename, src) {
    if (this.maintenanceId)
      throw new MaintenanceError("maintenance_held");
    const rt = this.rt(convId);
    rt.admitting += 1;
    try {
      const text = await this.stt.transcribe(audio, { language: this.options.sttLanguage, filename });
      await this.sendText(convId, text, { ...src, device: src.device ?? "mic" }, "owner-voice");
      return text;
    } finally {
      rt.admitting -= 1;
    }
  }
  async interrupt(convId) {
    if (this.maintenanceId)
      throw new MaintenanceError("maintenance_held");
    const rt = this.rt(convId);
    if (!rt.sessionId || !rt.running)
      return;
    await this.requireOmo().command("abort", { sessionId: rt.sessionId });
    this.dialogs.cancelConversation(convId, "\uC0AC\uC6A9\uC790\uAC00 \uC791\uC5C5\uC744 \uC911\uB2E8\uD588\uC2B5\uB2C8\uB2E4.");
  }
  async commands(convId) {
    const conv = this.store.getConversation(convId);
    if (!conv)
      throw new Error(`unknown_conversation:${convId}`);
    const { sessionId } = await this.ensureSession(conv);
    const { commands } = await this.requireOmo().command("get_commands", { sessionId });
    return commands.map((c) => ({ name: c.name, description: c.description ?? "", source: c.source }));
  }
  answerAction(data) {
    if (this.maintenanceId)
      throw new MaintenanceError("maintenance_held");
    const question = this.questions.get(data.actionId);
    if (question)
      return this.answerQuestion(question, data);
    let answer;
    if (data.cancel)
      answer = { kind: "cancel", reason: null };
    else if (typeof data.confirmed === "boolean")
      answer = { kind: "confirm", confirmed: data.confirmed };
    else if (typeof data.value === "string")
      answer = { kind: "value", value: data.value };
    else
      return false;
    return this.dialogs.answer(data.actionId, answer);
  }
  onEvent(event) {
    if (event.type === "question_resolved") {
      this.resolveQuestion(event);
      return;
    }
    const sessionId = typeof event.sessionId === "string" ? event.sessionId : null;
    const conv = sessionId ? this.sessionToConv.get(sessionId) : undefined;
    if (!conv || !sessionId)
      return;
    const rt = this.rt(conv);
    switch (event.type) {
      case "agent_start":
        if (!rt.running) {
          rt.running = true;
          this.emit(conv, "turn.started", {});
        }
        return;
      case "message_start": {
        const message = event.message;
        if (message?.role === "assistant") {
          rt.itemId = this.nextId("m");
          rt.itemText = "";
        }
        return;
      }
      case "message_update": {
        const delta = event.assistantMessageEvent;
        if (typeof delta?.delta !== "string" || !rt.itemId)
          return;
        if (delta.type === "text_delta") {
          rt.itemText += delta.delta;
          this.emit(conv, "message.delta", { itemId: rt.itemId, delta: delta.delta }, false);
        } else if (delta.type === "thinking_delta") {
          this.emit(conv, "thinking.delta", { itemId: rt.itemId, delta: delta.delta }, false);
        }
        return;
      }
      case "message_end": {
        const message = event.message;
        if (message?.role !== "assistant")
          return;
        const itemId = rt.itemId ?? this.nextId("m");
        const content = message.content ?? [];
        const thinking = content.filter((c) => c.type === "thinking").map((c) => c.thinking ?? "").join(`

`).trim();
        if (thinking)
          this.emit(conv, "thinking.final", { itemId, text: thinking });
        const text = content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
        if (text || rt.itemText)
          this.emit(conv, "message.final", { itemId, text: text || rt.itemText });
        if (message.stopReason === "aborted") {
          this.emit(conv, "notice", { message: "\uC791\uC5C5\uC744 \uC911\uB2E8\uD588\uC2B5\uB2C8\uB2E4.", level: "info" });
        } else if (message.stopReason === "error" || message.errorMessage) {
          this.emit(conv, "error", this.continuityError(message.errorMessage ?? "\uBAA8\uB378 \uC751\uB2F5 \uC624\uB958"));
        }
        rt.itemId = null;
        rt.itemText = "";
        return;
      }
      case "tool_execution_start":
        this.emit(conv, "progress.update", {
          itemId: event.toolCallId,
          kind: event.toolName,
          summary: summarizeArgs(event.args),
          status: "inProgress"
        });
        if (ASK_TOOL.test(String(event.toolName)))
          this.watchAsk(conv, String(event.toolCallId), event.args);
        return;
      case "tool_execution_end": {
        this.unwatchAsk(String(event.toolCallId));
        const result = event.result;
        const output = (result?.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join(`
`);
        this.emit(conv, "progress.update", {
          itemId: event.toolCallId,
          kind: event.toolName,
          summary: summarizeArgs(event.args),
          status: event.isError ? "failed" : "completed",
          output: output.slice(0, 2000)
        });
        return;
      }
      case "compaction_start":
        this.emit(conv, "session.compaction", { status: "running", reason: event.reason, requestId: event.requestId });
        return;
      case "compaction_end": {
        const failed = typeof event.errorMessage === "string" || event.accepted === false || event.accepted !== true && (typeof event.result !== "object" || event.result === null);
        this.emit(conv, "session.compaction", {
          status: event.aborted === true ? "cancelled" : failed ? "failed" : "completed",
          reason: event.reason,
          requestId: event.requestId,
          accepted: event.accepted,
          error: event.errorMessage,
          rejectionCause: event.rejectionCause
        });
        if (event.aborted === true) {
          this.emit(conv, "notice", {
            kind: "compaction-cancelled",
            level: "warning",
            message: "\uCEE8\uD14D\uC2A4\uD2B8 \uC555\uCD95\uC774 \uCDE8\uC18C\uB410\uC2B5\uB2C8\uB2E4. \uAC19\uC740 \uC138\uC158\uC744 \uC720\uC9C0\uD558\uBA70 \uC774\uC804 \uC785\uB825\uC744 \uC790\uB3D9\uC73C\uB85C \uB2E4\uC2DC \uBCF4\uB0B4\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4."
          });
        } else if (failed) {
          this.emit(conv, "error", {
            kind: "compaction-failed",
            message: `\uCEE8\uD14D\uC2A4\uD2B8 \uC555\uCD95 \uC2E4\uD328: ${event.errorMessage ?? event.rejectionCause ?? "\uC644\uB8CC \uACB0\uACFC\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4"}. \uAC19\uC740 \uC138\uC158\uC744 \uC720\uC9C0\uD569\uB2C8\uB2E4. \uC6D0\uC778\uC744 \uD574\uACB0\uD55C \uB4A4 \uACC4\uC18D\uD560 \uC9C0\uC2DC\uB97C \uBCF4\uB0B4 \uC8FC\uC138\uC694. \uC774\uC804 \uC785\uB825\uC740 \uC790\uB3D9 \uC7AC\uC804\uC1A1\uD558\uC9C0 \uC54A\uC2B5\uB2C8\uB2E4.`
          });
        }
        return;
      }
      case "agent_settled":
        rt.running = false;
        this.unwatchConversation(conv);
        this.dialogs.cancelConversation(conv, "\uC791\uC5C5\uC774 \uB05D\uB0AC\uC2B5\uB2C8\uB2E4.");
        this.emit(conv, "turn.completed", { status: "completed" });
        this.saveCursor(conv, sessionId);
        return;
      case "extension_ui_request":
        this.onUiRequest(conv, sessionId, event);
        return;
      case "session_closed":
      case "session_parked":
        this.sessionToConv.delete(sessionId);
        rt.sessionId = null;
        rt.running = false;
        return;
      default:
        return;
    }
  }
  onUiRequest(conv, sessionId, event) {
    const method = event.method;
    const requestId = String(event.id);
    if (method === "notify") {
      this.emit(conv, "notice", { message: event.message, level: event.notifyType ?? "info" });
      return;
    }
    if (method === "question") {
      this.unwatchConversation(conv);
      this.openQuestion(conv, event);
      return;
    }
    if (!DIALOG_METHODS.has(method))
      return;
    this.unwatchConversation(conv);
    const rawTitle = typeof event.title === "string" ? event.title : "";
    const permission = method === "select" && rawTitle.startsWith(PERMISSION_PREFIX);
    const [firstLine, ...rest] = rawTitle.split(`
`);
    const detailParts = [rest.join(`
`).trim(), typeof event.message === "string" ? event.message : "", typeof event.prefill === "string" ? event.prefill : ""];
    const actionId = this.nextId("a");
    const request = this.dialogs.open({
      actionId,
      conv,
      method,
      permission,
      title: permission ? `\uAD8C\uD55C \uC694\uCCAD: ${firstLine?.slice(PERMISSION_PREFIX.length).trim() ?? ""}` : firstLine ?? "",
      detail: detailParts.filter(Boolean).join(`

`),
      options: Array.isArray(event.options) ? event.options.map(String) : []
    }, (resolution) => this.onDialogResolved(sessionId, requestId, conv, resolution));
    this.emit(conv, "action.request", request);
  }
  onDialogResolved(sessionId, requestId, conv, resolution) {
    if (resolution.by !== "cancelled" || this.sessionToConv.has(sessionId)) {
      const base = { type: "extension_ui_response", id: requestId, sessionId };
      const a = resolution.answer;
      if (a.kind === "value")
        this.omo?.send({ ...base, value: a.value });
      else if (a.kind === "confirm")
        this.omo?.send({ ...base, confirmed: a.confirmed });
      else
        this.omo?.send({ ...base, cancelled: true });
    }
    this.emit(conv, "action.resolved", resolution);
  }
  openQuestion(conv, frame) {
    if (this.questions.has(frame.id))
      return;
    const now = Date.now();
    const card = {
      actionId: frame.id,
      conv,
      method: "question",
      permission: false,
      title: frame.questions.map((q) => q.header || q.question).join(" \xB7 "),
      detail: "",
      options: [],
      questions: frame.questions,
      createdAt: frame.askedAtMs ?? now,
      deadlineAt: frame.deadlineAtMs ?? now
    };
    this.questions.set(frame.id, card);
    if (!this.openQuestionCards(conv).has(frame.id))
      this.emit(conv, "action.request", card);
  }
  answerQuestion(card, data) {
    const sessionId = this.rt(card.conv).sessionId;
    if (!sessionId || !this.omo)
      return false;
    const base = { type: "extension_ui_response", id: card.actionId, sessionId };
    if (data.cancel)
      this.omo.send({ ...base, cancelled: true });
    else if (data.answers)
      this.omo.send({ ...base, answers: data.answers, comment: data.comment ?? "" });
    else
      return false;
    return true;
  }
  resolveQuestion(event) {
    const id = String(event.id);
    const card = this.questions.get(id);
    if (!card)
      return;
    this.questions.delete(id);
    const outcome = String(event.outcome);
    this.emit(card.conv, "action.resolved", {
      actionId: id,
      answer: { kind: "question", outcome, answers: event.answers ?? {}, comment: event.comment ?? "" },
      by: QUESTION_OUTCOME_BY[outcome] ?? "user"
    });
  }
  syncQuestions(conv, pending) {
    for (const frame of pending)
      this.openQuestion(conv, frame);
    const live = new Set(pending.map((f) => f.id));
    for (const id of this.openQuestionCards(conv)) {
      if (live.has(id))
        continue;
      this.emit(conv, "action.resolved", { actionId: id, answer: { kind: "cancel", reason: "\uAC8C\uC774\uD2B8\uC6E8\uC774\uAC00 \uAEBC\uC838 \uC788\uB358 \uB3D9\uC548 \uB05D\uB09C \uC9C8\uBB38\uC785\uB2C8\uB2E4." }, by: "cancelled" });
    }
  }
  openQuestionCards(conv) {
    const open = new Set;
    for (const e of this.store.recentEvents(conv)) {
      const data = e.data;
      if (!data.actionId)
        continue;
      if (e.type === "action.request" && data.method === "question")
        open.add(data.actionId);
      else if (e.type === "action.resolved")
        open.delete(data.actionId);
    }
    return open;
  }
  async recoverConversation(conv) {
    const { sessionId, streaming } = await this.ensureSession(conv);
    const rt = this.rt(conv.id);
    if (streaming)
      rt.running = true;
    const { entries, leafId } = await this.entriesOfOpenTurn(conv.id, sessionId);
    const recovered = this.emitMissedAnswers(conv.id, entries);
    if (!this.hasUnfinishedTurn(conv.id))
      return;
    if (rt.running) {
      this.emit(conv.id, "notice", { kind: "reattached", level: "info", message: `\uAC8C\uC774\uD2B8\uC6E8\uC774\uAC00 \uB2E4\uC2DC \uC5F0\uACB0\uB3FC \uC9C4\uD589 \uC911\uC778 \uC791\uC5C5\uC744 \uC774\uC5B4\uC11C \uBC1B\uC2B5\uB2C8\uB2E4.${recoveredNote(recovered)}` });
      return;
    }
    const last = [...entries].reverse().find((e) => e.type === "message" && e.message)?.message;
    if (last?.role === "assistant" && last.stopReason === "stop") {
      if (leafId)
        this.store.setCursor(conv.id, leafId);
      this.emit(conv.id, "notice", { kind: "recovered", level: "info", message: `\uAC8C\uC774\uD2B8\uC6E8\uC774\uAC00 \uAEBC\uC838 \uC788\uB358 \uB3D9\uC548 \uB05D\uB09C \uC791\uC5C5 \uACB0\uACFC\uB97C \uAC00\uC838\uC654\uC2B5\uB2C8\uB2E4.${recoveredNote(recovered)}` });
      this.emit(conv.id, "turn.completed", { status: "completed" });
      return;
    }
    const tries = this.store.eventsAfter(conv.id, this.store.lastSeq(conv.id, "message.user")).filter((e) => e.type === "notice" && e.data.kind === "auto-continue").length;
    if (tries >= AUTO_CONTINUE_LIMIT) {
      this.emit(conv.id, "notice", { kind: "interrupted", level: "warning", message: `\uC791\uC5C5\uC774 \uB04A\uACA8 \uC790\uB3D9\uC73C\uB85C ${tries}\uBC88 \uC774\uC5B4 \uBCF4\uB0C8\uC9C0\uB9CC \uB05D\uB098\uC9C0 \uC54A\uC558\uC2B5\uB2C8\uB2E4. \uD655\uC778 \uD6C4 \uB2E4\uC2DC \uC9C0\uC2DC\uD574 \uC8FC\uC138\uC694.` });
      this.emit(conv.id, "turn.completed", { status: "interrupted" });
      return;
    }
    const promptReached = entries.some((e) => e.type === "message" && e.message?.role === "user");
    const lastUser = this.store.eventsAfter(conv.id, this.store.lastSeq(conv.id, "message.user") - 1)[0]?.data;
    const message = promptReached || !lastUser?.text ? CONTINUE_PROMPT : lastUser.text;
    this.emit(conv.id, "notice", { kind: "auto-continue", level: "warning", message: `\uC7AC\uC2DC\uC791\uC73C\uB85C \uB04A\uAE34 \uC791\uC5C5\uC744 \uC774\uC5B4\uC11C \uC9C4\uD589\uD569\uB2C8\uB2E4 (${tries + 1}/${AUTO_CONTINUE_LIMIT}).${recoveredNote(recovered)}` });
    await this.requireOmo().command("prompt", { sessionId, message });
  }
  hasUnfinishedTurn(conv) {
    return this.store.lastSeq(conv, "turn.started") > this.store.lastSeq(conv, "turn.completed");
  }
  async entriesOfOpenTurn(conv, sessionId) {
    const omo = this.requireOmo();
    const cursor = this.store.getCursor(conv);
    if (cursor) {
      try {
        return await omo.command("get_entries", { sessionId, since: cursor });
      } catch (error) {
        if (!(error instanceof OmoCommandError))
          throw error;
      }
    }
    const all = await omo.command("get_entries", { sessionId });
    const firstUser = this.store.eventsAfter(conv, this.store.lastSeq(conv, "turn.completed")).find((e) => e.type === "message.user");
    if (!firstUser)
      return all;
    const since = new Date(Date.parse(firstUser.ts) - 5000).toISOString();
    return { leafId: all.leafId, entries: all.entries.filter((e) => (e.timestamp ?? "") >= since) };
  }
  emitMissedAnswers(conv, entries) {
    const shown = new Set(this.store.eventsAfter(conv, this.store.lastSeq(conv, "turn.completed")).filter((e) => e.type === "message.final").map((e) => e.data.text));
    let count = 0;
    for (const entry of entries) {
      if (entry.type !== "message" || entry.message?.role !== "assistant")
        continue;
      const text = contentText(entry.message.content);
      if (!text || shown.has(text))
        continue;
      shown.add(text);
      this.emit(conv, "message.final", { itemId: this.nextId("m"), text, recovered: true });
      count += 1;
    }
    return count;
  }
  async saveCursor(conv, sessionId) {
    const cursor = this.store.getCursor(conv);
    try {
      const result = await this.requireOmo().command("get_entries", cursor ? { sessionId, since: cursor } : { sessionId });
      if (this.rt(conv).sessionId !== sessionId)
        return;
      if (result.leafId)
        this.store.setCursor(conv, result.leafId);
    } catch (error) {
      console.error(`omo cursor update failed (${conv}): ${errorMessage(error)}`);
    }
  }
  openSession(conv) {
    const storedPath = conv.threadId?.startsWith("/") ? conv.threadId : null;
    const sessionPath = storedPath ?? `${this.options.sessionDir.replace(/\/$/, "")}/zgw-${conv.id}.jsonl`;
    const opened = this.requireOmo().command("open_session", {
      sessionPath,
      cwd: this.options.cwd,
      permissionPreset: this.options.permissionPreset,
      retain_on_disconnect: true,
      kind: "interactive",
      context: { zgw_conv: conv.id, zgw_role: "main" }
    });
    return { sessionPath, opened };
  }
  watchAsk(conv, toolCallId, args) {
    this.unwatchAsk(toolCallId);
    const timer = setTimeout(() => void this.recoverMissingQuestion(conv, toolCallId, args), this.options.questionGraceMs ?? QUESTION_GRACE_MS);
    this.askWatches.set(toolCallId, { conv, timer });
  }
  unwatchAsk(toolCallId) {
    const watch = this.askWatches.get(toolCallId);
    if (!watch)
      return;
    clearTimeout(watch.timer);
    this.askWatches.delete(toolCallId);
  }
  unwatchConversation(conv) {
    for (const [id, watch] of this.askWatches)
      if (watch.conv === conv)
        this.unwatchAsk(id);
  }
  async recoverMissingQuestion(conv, toolCallId, args) {
    if (!this.askWatches.delete(toolCallId))
      return;
    const info = this.store.getConversation(conv);
    if (info) {
      try {
        const { state } = await this.openSession(info).opened;
        const pending = state?.pendingQuestions ?? [];
        for (const frame of pending)
          this.openQuestion(conv, frame);
        if (pending.some((f) => f.toolCallId === toolCallId || f.toolCallId === undefined))
          return;
      } catch (error) {
        console.error(`question recovery failed (${conv}): ${errorMessage(error)}`);
      }
    }
    this.emit(conv, "notice", { kind: "question-unreachable", level: "warning", message: unreachableQuestionText(args) });
  }
  async ensureSession(conv, duringRotation = false) {
    if (this.maintenanceId)
      throw new MaintenanceError("maintenance_held");
    if (this.closeUncertain(conv.id))
      throw new Error("session_close_unknown");
    const rt = this.rt(conv.id);
    if (rt.rotating && !duringRotation)
      throw new Error("session_rotating");
    if (rt.sessionId)
      return { sessionId: rt.sessionId, streaming: rt.running };
    if (rt.opening)
      return rt.opening;
    const { sessionPath, opened } = this.openSession(conv);
    rt.opening = opened.then(async (data) => {
      if (data.state?.autoCompactionEnabled !== true) {
        await this.requireOmo().command("set_auto_compaction", { sessionId: data.sessionId, enabled: true });
      }
      const saved = this.savedModel();
      if (saved) {
        await this.requireOmo().command("extension_request", { sessionId: data.sessionId, name: "zgw.set_model", data: saved }).catch((error) => {
          console.error(`saved model not applied (${saved.provider}/${saved.modelId}): ${errorMessage(error)}`);
          this.emit(conv.id, "notice", { kind: "model-unavailable", level: "warning", message: `\uC120\uD0DD\uD55C \uBAA8\uB378(${saved.modelId})\uC744 \uC4F8 \uC218 \uC5C6\uC5B4 omo \uAE30\uBCF8 \uBAA8\uB378\uB85C \uC9C4\uD589\uD569\uB2C8\uB2E4.` });
        });
      }
      rt.sessionId = data.sessionId;
      this.sessionToConv.set(data.sessionId, conv.id);
      if (conv.threadId !== sessionPath) {
        this.store.setThread(conv.id, sessionPath);
        if (!this.store.getSessionMeta(conv.id).startedAt)
          this.store.setSessionStarted(conv.id, new Date(this.now()).toISOString());
        this.emit(conv.id, "conversation.thread", { threadId: sessionPath });
      }
      this.syncQuestions(conv.id, data.state?.pendingQuestions ?? []);
      return { sessionId: data.sessionId, streaming: data.state?.isStreaming === true };
    }).finally(() => {
      rt.opening = null;
    });
    return rt.opening;
  }
  requireOmo() {
    if (!this.omo)
      throw new Error("omo_not_attached");
    return this.omo;
  }
  rt(conv) {
    let rt = this.runtime.get(conv);
    if (!rt) {
      rt = {
        sessionId: null,
        opening: null,
        running: false,
        rotating: false,
        rotationDone: null,
        finishRotation: null,
        admitting: 0,
        itemId: null,
        itemText: ""
      };
      this.runtime.set(conv, rt);
    }
    return rt;
  }
  nextId(prefix) {
    return `${prefix}${Date.now().toString(36)}${(this.counter++).toString(36)}`;
  }
  emit(conv, type, data, persist = true) {
    const stored = persist && conv !== "*" ? this.store.appendEvent(conv, type, data) : null;
    if (stored && this.options.transcript) {
      const record = toRecord(type, data, { ts: stored.ts, conv, session: this.store.getConversation(conv)?.threadId ?? null });
      try {
        if (record)
          this.options.transcript.append(record);
      } catch (error) {
        console.error(`transcript append failed (${conv}): ${errorMessage(error)}`);
      }
    }
    this.broadcast({ v: PROTOCOL_VERSION, id: this.nextId("e"), ts: stored?.ts ?? new Date().toISOString(), conv, type, data, ...stored ? { seq: stored.seq } : {} });
  }
}
function unreachableQuestionText(args) {
  const questions = args?.questions ?? [];
  const lines = questions.map((q) => {
    const options = (q.options ?? []).map((o) => o.label).join(" / ");
    return `- ${q.header ? `[${q.header}] ` : ""}${q.question ?? ""}${q.multiSelect ? " (\uC5EC\uB7EC \uAC1C \uC120\uD0DD \uAC00\uB2A5)" : ""}${options ? `: ${options}` : ""}`;
  });
  return ["\uC9C8\uBB38 \uCC3D\uC774 \uC6F9\uC5D0 \uB3C4\uCC29\uD558\uC9C0 \uC54A\uC558\uC2B5\uB2C8\uB2E4. \uC911\uB2E8 \uBC84\uD2BC\uC744 \uB204\uB978 \uB4A4 \uCC44\uD305\uC73C\uB85C \uB2F5\uD574 \uC8FC\uC138\uC694.", ...lines].join(`
`);
}
function fileStamp(ms) {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
}
function summarizeArgs(args) {
  if (!args || typeof args !== "object")
    return "";
  const a = args;
  for (const key of ["command", "path", "file_path", "url", "query", "code"]) {
    if (typeof a[key] === "string")
      return String(a[key]).slice(0, 300);
  }
  return JSON.stringify(a).slice(0, 300);
}
function contentText(content) {
  if (typeof content === "string")
    return content;
  return (content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
}
function recoveredNote(count) {
  return count > 0 ? ` \uB193\uCE5C \uB2F5\uBCC0 ${count}\uAC1C\uB97C \uCC44\uC6E0\uC2B5\uB2C8\uB2E4.` : "";
}
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

// src/speech-summary.ts
var INSTRUCTION = `[\uC74C\uC131 \uC694\uC57D \uC791\uC5C5] \uB3C4\uAD6C\uB97C \uC4F0\uC9C0 \uB9D0\uACE0, \uD615\uC2DD \uBE14\uB85D\uC774\uB098 \uBA38\uB9AC\uB9D0 \uC5C6\uC774, \uC544\uB798 \uB2F5\uBCC0\uC744 \uC18C\uB9AC \uB0B4\uC5B4 \uC77D\uC744 \uD55C\uAD6D\uC5B4 1~2\uBB38\uC7A5\uC73C\uB85C \uC694\uC57D\uD55C \uBB38\uC7A5\uB9CC \uCD9C\uB825\uD558\uC138\uC694. \uD30C\uC77C \uACBD\uB85C, \uCF54\uB4DC, \uBA85\uB839\uC5B4\uB294 \uBE7C\uAC70\uB098 \uB9D0\uB85C \uD480\uC5B4 \uC8FC\uC138\uC694.
---
`;
var ROTATE_AFTER = 20;
var TIMEOUT_MS = 30000;
function parseSummaryModels(spec) {
  const models = {};
  for (const pair of spec.split(",")) {
    const [provider, modelId] = pair.split("=").map((s) => s.trim());
    if (provider && modelId)
      models[provider] = modelId;
  }
  return models;
}

class SpeechSummarizer {
  omo;
  options;
  workers = new Map;
  workerSessions = new Set;
  waiters = new Map;
  queue = Promise.resolve();
  lastProvider = null;
  constructor(omo, options) {
    this.omo = omo;
    this.options = options;
  }
  onEvent(event) {
    const sessionId = typeof event.sessionId === "string" ? event.sessionId : null;
    if (!sessionId)
      return;
    const message = event.message;
    if (!this.workerSessions.has(sessionId)) {
      if (event.type === "message_end" && message?.role === "assistant" && message.provider)
        this.lastProvider = message.provider;
      return;
    }
    const waiter = this.waiters.get(sessionId);
    if (!waiter)
      return;
    if (event.type === "message_end" && message?.role === "assistant") {
      waiter.text = (message.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
    } else if (event.type === "agent_settled") {
      this.waiters.delete(sessionId);
      waiter.resolve(waiter.text.trim());
    }
  }
  reset() {
    this.workers.clear();
    this.workerSessions.clear();
    for (const waiter of this.waiters.values())
      waiter.resolve("");
    this.waiters.clear();
  }
  summarize(text) {
    const run = this.queue.then(() => this.run(text));
    this.queue = run.catch(() => {});
    return run;
  }
  async run(text) {
    const provider = this.lastProvider ?? Object.keys(this.options.models)[0];
    const modelId = provider ? this.options.models[provider] : undefined;
    if (!provider || !modelId)
      throw new Error(`no_summary_model:${provider ?? "none"}`);
    const worker = await this.worker(provider, modelId);
    const done = new Promise((resolve) => this.waiters.set(worker.sessionId, { text: "", resolve }));
    await this.omo.command("prompt", { sessionId: worker.sessionId, message: INSTRUCTION + text });
    worker.uses += 1;
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("summary_timeout")), TIMEOUT_MS);
    });
    try {
      const summary = await Promise.race([done, timeout]);
      if (!summary)
        throw new Error("summary_empty");
      return summary;
    } catch (error) {
      this.waiters.delete(worker.sessionId);
      await this.retire(provider, worker);
      throw error;
    } finally {
      clearTimeout(timer);
      if (worker.uses >= ROTATE_AFTER)
        await this.retire(provider, worker);
    }
  }
  worker(provider, modelId) {
    let worker = this.workers.get(provider);
    if (!worker) {
      const sessionPath = `${this.options.sessionDir.replace(/\/$/, "")}/zgw-summary-${provider}-${Date.now()}.jsonl`;
      worker = this.omo.command("open_session", {
        sessionPath,
        cwd: this.options.cwd,
        provider,
        modelId,
        thinkingLevel: "off",
        permissionPreset: "read-only",
        kind: "worker",
        auto_title: false
      }).then((data) => {
        this.workerSessions.add(data.sessionId);
        return { sessionId: data.sessionId, uses: 0 };
      });
      worker.catch(() => this.workers.delete(provider));
      this.workers.set(provider, worker);
    }
    return worker;
  }
  async retire(provider, worker) {
    if (await this.workers.get(provider) === worker)
      this.workers.delete(provider);
    this.workerSessions.delete(worker.sessionId);
    await this.omo.command("close_session", { sessionId: worker.sessionId }).catch(() => {});
  }
}

// src/schedule/reminders.ts
import { existsSync as existsSync2, readFileSync as readFileSync2 } from "fs";

// src/schedule/notion.ts
var NOTION_VERSION = "2025-09-03";
var PROP = {
  title: "\uC774\uB984",
  when: "\uC77C\uC2DC",
  remind: "\uC54C\uB9BC(\uBD84 \uC804)",
  status: "\uC0C1\uD0DC",
  note: "\uBA54\uBAA8"
};
var STATUS = { planned: "\uC608\uC815", done: "\uC644\uB8CC", cancelled: "\uCDE8\uC18C" };

class NotionError extends Error {
  status;
  code;
  constructor(status, code, message) {
    super(`notion ${status} ${code}: ${message}`);
    this.status = status;
    this.code = code;
  }
}

class NotionSchedule {
  token;
  dataSourceId;
  baseUrl;
  fetchImpl;
  constructor(token, dataSourceId, baseUrl = "https://api.notion.com", fetchImpl = fetch) {
    this.token = token;
    this.dataSourceId = dataSourceId;
    this.baseUrl = baseUrl;
    this.fetchImpl = fetchImpl;
  }
  async list(from, to) {
    const events = [];
    let cursor;
    do {
      const body = {
        filter: {
          and: [
            { property: PROP.when, date: { on_or_after: from.toISOString() } },
            { property: PROP.when, date: { before: to.toISOString() } }
          ]
        },
        sorts: [{ property: PROP.when, direction: "ascending" }],
        page_size: 100,
        ...cursor ? { start_cursor: cursor } : {}
      };
      const res = await notionRequest(this.fetchImpl, this.baseUrl, this.token, "POST", `/v1/data_sources/${this.dataSourceId}/query`, body);
      for (const page of res.results ?? []) {
        const event = toEvent(page);
        if (event && event.status !== STATUS.cancelled)
          events.push(event);
      }
      cursor = res.has_more ? res.next_cursor : undefined;
    } while (cursor);
    return events;
  }
  async get(id) {
    return toEvent(await notionRequest(this.fetchImpl, this.baseUrl, this.token, "GET", `/v1/pages/${id}`));
  }
  async add(input) {
    const page = await notionRequest(this.fetchImpl, this.baseUrl, this.token, "POST", "/v1/pages", {
      parent: { type: "data_source_id", data_source_id: this.dataSourceId },
      properties: toProperties({ status: STATUS.planned, ...input })
    });
    return mustEvent(page);
  }
  async update(id, input) {
    let patch = input;
    if (input.start !== undefined && input.end === undefined) {
      const current = await this.get(id);
      patch = { ...input, end: shiftedEnd(current, input.start) };
    }
    const page = await notionRequest(this.fetchImpl, this.baseUrl, this.token, "PATCH", `/v1/pages/${id}`, { properties: toProperties(patch) });
    return mustEvent(page);
  }
  async remove(id) {
    await notionRequest(this.fetchImpl, this.baseUrl, this.token, "PATCH", `/v1/pages/${id}`, { in_trash: true });
  }
}
var ROUTINE_PROP = { title: "\uC774\uB984", time: "\uC2DC\uAC01", days: "\uC694\uC77C", note: "\uBA54\uBAA8", active: "\uC0AC\uC6A9" };
var WEEKDAYS = ["\uC77C", "\uC6D4", "\uD654", "\uC218", "\uBAA9", "\uAE08", "\uD1A0"];

class NotionRoutines {
  token;
  dataSourceId;
  baseUrl;
  fetchImpl;
  constructor(token, dataSourceId, baseUrl = "https://api.notion.com", fetchImpl = fetch) {
    this.token = token;
    this.dataSourceId = dataSourceId;
    this.baseUrl = baseUrl;
    this.fetchImpl = fetchImpl;
  }
  async list(includeInactive = false) {
    const out = [];
    let cursor;
    do {
      const res = await notionRequest(this.fetchImpl, this.baseUrl, this.token, "POST", `/v1/data_sources/${this.dataSourceId}/query`, {
        page_size: 100,
        ...cursor ? { start_cursor: cursor } : {}
      });
      for (const page of res.results ?? []) {
        const r = toRoutine(page);
        if (r && (includeInactive || r.active))
          out.push(r);
      }
      cursor = res.has_more ? res.next_cursor : undefined;
    } while (cursor);
    return out;
  }
  async add(input) {
    const page = await notionRequest(this.fetchImpl, this.baseUrl, this.token, "POST", "/v1/pages", {
      parent: { type: "data_source_id", data_source_id: this.dataSourceId },
      properties: toRoutineProperties({ active: true, ...input })
    });
    return mustRoutine(page);
  }
  async update(id, input) {
    return mustRoutine(await notionRequest(this.fetchImpl, this.baseUrl, this.token, "PATCH", `/v1/pages/${id}`, { properties: toRoutineProperties(input) }));
  }
  async remove(id) {
    await notionRequest(this.fetchImpl, this.baseUrl, this.token, "PATCH", `/v1/pages/${id}`, { in_trash: true });
  }
}
function toRoutineProperties(input) {
  const props = {};
  const text = (s) => s ? [{ type: "text", text: { content: s } }] : [];
  if (input.title !== undefined)
    props[ROUTINE_PROP.title] = { title: text(input.title) };
  if (input.time !== undefined)
    props[ROUTINE_PROP.time] = { rich_text: text(input.time) };
  if (input.days !== undefined)
    props[ROUTINE_PROP.days] = { multi_select: (input.days ?? []).map((d) => ({ name: WEEKDAYS[d] })) };
  if (input.note !== undefined)
    props[ROUTINE_PROP.note] = { rich_text: text(input.note) };
  if (input.active !== undefined)
    props[ROUTINE_PROP.active] = { checkbox: input.active };
  return props;
}
function mustRoutine(page) {
  const r = toRoutine(page);
  if (!r)
    throw new NotionError(500, "bad_page", "Notion returned a routine page without a time");
  return r;
}
function toRoutine(page) {
  if (page.in_trash || page.archived)
    return null;
  const props = page.properties ?? {};
  const time = plain(props[ROUTINE_PROP.time]?.rich_text).trim();
  if (!time)
    return null;
  const names = (props[ROUTINE_PROP.days]?.multi_select ?? []).map((o) => o.name);
  const days = names.map((n) => WEEKDAYS.indexOf(n)).filter((d) => d >= 0);
  const note = plain(props[ROUTINE_PROP.note]?.rich_text);
  return {
    id: page.id,
    title: plain(props[ROUTINE_PROP.title]?.title) || "(\uC81C\uBAA9 \uC5C6\uC74C)",
    time,
    ...days.length ? { days } : {},
    ...note ? { note } : {},
    active: props[ROUTINE_PROP.active]?.checkbox === true,
    url: page.url ?? null
  };
}
async function notionRequest(fetchImpl, baseUrl, token, method, path, body) {
  for (let attempt = 0;; attempt++) {
    const res = await fetchImpl(`${baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        "notion-version": NOTION_VERSION,
        ...body === undefined ? {} : { "content-type": "application/json" }
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok)
      return json;
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      const wait = Number(res.headers.get("retry-after")) || attempt + 1;
      await Bun.sleep(Math.min(wait, 10) * 1000);
      continue;
    }
    throw new NotionError(res.status, String(json.code ?? "http_error"), String(json.message ?? res.statusText));
  }
}
function toProperties(input) {
  const props = {};
  if (input.title !== undefined)
    props[PROP.title] = { title: [{ type: "text", text: { content: input.title } }] };
  if (input.start !== undefined)
    props[PROP.when] = { date: { start: input.start, end: input.end ?? null } };
  if (input.remindMinutes !== undefined)
    props[PROP.remind] = { number: input.remindMinutes };
  if (input.status !== undefined)
    props[PROP.status] = { select: { name: input.status } };
  if (input.note !== undefined)
    props[PROP.note] = { rich_text: input.note ? [{ type: "text", text: { content: input.note } }] : [] };
  return props;
}
function shiftedEnd(current, newStart) {
  if (!current?.end || current.allDay || !newStart.includes("T"))
    return null;
  const length = Date.parse(current.end) - Date.parse(current.start);
  const start = Date.parse(newStart);
  if (!Number.isFinite(length) || !Number.isFinite(start))
    return null;
  return withOffsetOf(newStart, start + length);
}
function withOffsetOf(like, ms) {
  const m = /([+-])(\d{2}):(\d{2})$/.exec(like);
  if (!m)
    return new Date(ms).toISOString();
  const offsetMin = (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  return `${new Date(ms + offsetMin * 60000).toISOString().slice(0, 19)}${m[0]}`;
}
function mustEvent(page) {
  const event = toEvent(page);
  if (!event)
    throw new NotionError(500, "bad_page", "Notion returned a page without a date");
  return event;
}
function plain(rich) {
  return Array.isArray(rich) ? rich.map((r) => r.plain_text ?? "").join("") : "";
}
function toEvent(page) {
  if (page.in_trash || page.archived)
    return null;
  const props = page.properties ?? {};
  const date = props[PROP.when]?.date ?? null;
  if (!date?.start)
    return null;
  const remind = props[PROP.remind]?.number;
  return {
    id: page.id,
    title: plain(props[PROP.title]?.title) || "(\uC81C\uBAA9 \uC5C6\uC74C)",
    start: date.start,
    end: date.end ?? null,
    allDay: !date.start.includes("T"),
    remindMinutes: typeof remind === "number" ? remind : null,
    status: props[PROP.status]?.select?.name ?? null,
    note: plain(props[PROP.note]?.rich_text),
    url: page.url ?? null
  };
}

// src/schedule/reminders.ts
var LOOKBACK_MS = 60 * 60 * 1000;
var LOOKAHEAD_MS = 48 * 60 * 60 * 1000;
var LATE_GRACE_MS = 30 * 60 * 1000;
var RESEND_WINDOW_MS = 12 * 60 * 60 * 1000;
var QUIET_END_HOUR = 7;
function utcOffset(timeZone, at) {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /GMT([+-]\d{2}:\d{2})/.exec(name);
  return m ? m[1] : "+00:00";
}
function planReminders(events, opts) {
  const planned = [];
  for (const e of events) {
    const minutes = e.remindMinutes ?? opts.defaultMinutes;
    if (minutes < 0)
      continue;
    let fireAt;
    if (e.allDay) {
      const day = e.start.slice(0, 10);
      const hour = String(opts.allDayHour).padStart(2, "0");
      fireAt = Date.parse(`${day}T${hour}:00:00${utcOffset(opts.timeZone, Date.parse(`${day}T12:00:00Z`))}`);
    } else {
      fireAt = Date.parse(e.start) - minutes * 60000;
    }
    if (!Number.isFinite(fireAt))
      continue;
    planned.push({
      id: `${e.id}@${new Date(fireAt).toISOString()}`,
      fireAt,
      data: { id: "", title: e.title, start: e.start, end: e.end, allDay: e.allDay, minutesBefore: e.allDay ? 0 : minutes, note: e.note }
    });
  }
  for (const p of planned)
    p.data.id = p.id;
  return planned;
}
var ROUTINE_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
function localDay(ms, timeZone) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone }).format(ms);
}
function routinePayload(r, id, fireAt, timeZone) {
  const offset = utcOffset(timeZone, fireAt);
  const local = new Date(fireAt + offsetMinutes(offset) * 60000).toISOString().slice(0, 19);
  return { id, title: r.title, start: `${local}${offset}`, end: null, allDay: false, minutesBefore: 0, note: r.note ?? "" };
}
function offsetMinutes(offset) {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(offset);
  return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}
function planRoutines(routines, from, to, timeZone) {
  const planned = [];
  const days = new Set;
  for (let t = from - 24 * 60 * 60 * 1000;t <= to + 24 * 60 * 60 * 1000; t += 12 * 60 * 60 * 1000)
    days.add(localDay(t, timeZone));
  for (const r of routines) {
    if (!ROUTINE_TIME.test(r.time))
      continue;
    for (const day of days) {
      const fireAt = Date.parse(`${day}T${r.time}:00${utcOffset(timeZone, Date.parse(`${day}T12:00:00Z`))}`);
      if (fireAt < from || fireAt >= to)
        continue;
      if (r.days && !r.days.includes(new Date(Date.parse(`${day}T12:00:00Z`)).getUTCDay()))
        continue;
      const id = `routine:${r.id}@${new Date(fireAt).toISOString()}`;
      planned.push({ id, fireAt, data: routinePayload(r, id, fireAt, timeZone) });
    }
  }
  return planned.sort((a, b) => a.fireAt - b.fireAt);
}
function readNotionConfig(tokenFile, configFile) {
  if (!existsSync2(tokenFile) || !existsSync2(configFile))
    return null;
  const token = readFileSync2(tokenFile, "utf8").trim();
  return token ? { token, cfg: JSON.parse(readFileSync2(configFile, "utf8")) } : null;
}
function notionRoutineSource(tokenFile, configFile) {
  return async () => {
    const found = readNotionConfig(tokenFile, configFile);
    const ds = found?.cfg.routines?.dataSourceId;
    return found && ds ? new NotionRoutines(found.token, ds, found.cfg.apiBase ?? undefined).list() : [];
  };
}
function fileScheduleSource(tokenFile, configFile) {
  return () => {
    const found = readNotionConfig(tokenFile, configFile);
    return found?.cfg.dataSourceId ? new NotionSchedule(found.token, found.cfg.dataSourceId, found.cfg.apiBase ?? undefined) : null;
  };
}

class ReminderLoop {
  store;
  source;
  push;
  opts;
  routines;
  lastError = null;
  constructor(store, source, push, opts, routines = () => []) {
    this.store = store;
    this.source = source;
    this.push = push;
    this.opts = opts;
    this.routines = routines;
  }
  async tick(now) {
    const from = now - LOOKBACK_MS;
    const to = now + LOOKAHEAD_MS;
    const errors = [];
    let events = [];
    try {
      const schedule = this.source();
      if (schedule)
        events = planReminders(await schedule.list(new Date(from - 24 * 60 * 60 * 1000), new Date(to)), this.opts);
    } catch (error) {
      events = null;
      errors.push(`schedule: ${error instanceof Error ? error.message : String(error)}`);
    }
    let routines;
    try {
      routines = planRoutines(await this.routines(), from, to, this.opts.timeZone);
    } catch (error) {
      routines = null;
      errors.push(`routines: ${error instanceof Error ? error.message : String(error)}`);
    }
    const planned = [...events ?? [], ...routines ?? []].filter((p) => p.fireAt >= from && p.fireAt < to);
    if (events && routines)
      this.store.syncReminders(planned, from, to);
    else
      this.store.upsertReminders(planned);
    this.lastError = errors.length ? errors.join("; ") : null;
    if (this.lastError)
      console.error(`reminders: ${this.lastError}`);
    for (const due of this.store.dueReminders(now)) {
      if (now - due.fireAt > LATE_GRACE_MS) {
        this.store.markReminderFired(due.id, now, true);
        continue;
      }
      this.store.markReminderFired(due.id, now);
      this.push(due.data);
    }
  }
  pending(now) {
    return this.store.unackedReminders(now - RESEND_WINDOW_MS).map((r) => r.data);
  }
  async testRoutine(routineId, now) {
    const routine = (await this.routines()).find((r) => r.id === routineId);
    if (!routine)
      return null;
    return this.sendNow(`test:${routine.id}@${new Date(now).toISOString()}`, routine.title, routine.note ?? "", now);
  }
  notify(title, note, now) {
    const id = `notice:${new Date(now).toISOString()}`;
    const day = localDay(now, this.opts.timeZone);
    const quietEnd = Date.parse(`${day}T${String(QUIET_END_HOUR).padStart(2, "0")}:00:00${utcOffset(this.opts.timeZone, now)}`);
    if (now < quietEnd) {
      const data = routinePayload({ id, time: "00:00", title, note }, id, quietEnd, this.opts.timeZone);
      this.store.upsertReminders([{ id, fireAt: quietEnd, data }]);
      return { sent: data, deferredUntil: new Date(quietEnd).toISOString() };
    }
    return { sent: this.sendNow(id, title, note, now), deferredUntil: null };
  }
  sendNow(id, title, note, now) {
    const data = routinePayload({ id, time: "00:00", title, note }, id, now, this.opts.timeZone);
    this.store.upsertReminders([{ id, fireAt: now, data }]);
    this.store.markReminderFired(id, now);
    this.push(data);
    return data;
  }
  ack(id, now) {
    return this.store.ackReminder(id, now);
  }
}

// src/store.ts
import { Database } from "bun:sqlite";
import { mkdirSync as mkdirSync3 } from "fs";
import { join as join3 } from "path";
function toDevice(r) {
  return { id: r.id, name: r.name, secretHash: r.secret_hash, code: r.code, status: r.status, createdAt: r.created_at, lastSeen: r.last_seen };
}

class Store {
  db;
  constructor(dataDir) {
    mkdirSync3(dataDir, { recursive: true });
    this.db = new Database(join3(dataDir, "gateway.sqlite"), { create: true });
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA synchronous = NORMAL;");
    this.db.exec(`
			CREATE TABLE IF NOT EXISTS conversations (
				id TEXT PRIMARY KEY,
				title TEXT NOT NULL,
				thread_id TEXT,
				created_at TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS events (
				seq INTEGER PRIMARY KEY AUTOINCREMENT,
				conv TEXT NOT NULL,
				type TEXT NOT NULL,
				data TEXT NOT NULL,
				ts TEXT NOT NULL
			);
			CREATE INDEX IF NOT EXISTS events_conv ON events(conv, seq);
			CREATE TABLE IF NOT EXISTS devices (
				id TEXT PRIMARY KEY,
				name TEXT NOT NULL,
				secret_hash TEXT NOT NULL,
				code TEXT NOT NULL,
				status TEXT NOT NULL,
				created_at TEXT NOT NULL,
				last_seen TEXT
			);
			CREATE TABLE IF NOT EXISTS memo (
				id INTEGER PRIMARY KEY CHECK (id = 1),
				text TEXT NOT NULL,
				width INTEGER,
				height INTEGER,
				updated_at TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS settings (
				key TEXT PRIMARY KEY,
				value TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS pairing_guard (
				id INTEGER PRIMARY KEY CHECK (id = 1),
				failures INTEGER NOT NULL
			);
			CREATE TABLE IF NOT EXISTS reminders (
				id TEXT PRIMARY KEY,
				fire_at INTEGER NOT NULL,
				data TEXT NOT NULL,
				fired_at INTEGER,
				acked_at INTEGER
			);
			CREATE INDEX IF NOT EXISTS reminders_fire ON reminders(fired_at, fire_at);
		`);
    const columns = this.db.query("PRAGMA table_info(conversations)").all();
    if (!columns.some((c) => c.name === "omo_cursor"))
      this.db.exec("ALTER TABLE conversations ADD COLUMN omo_cursor TEXT");
    if (!columns.some((c) => c.name === "session_started_at"))
      this.db.exec("ALTER TABLE conversations ADD COLUMN session_started_at TEXT");
    if (!columns.some((c) => c.name === "handoff"))
      this.db.exec("ALTER TABLE conversations ADD COLUMN handoff TEXT");
  }
  syncReminders(planned, from, to) {
    const tx = this.db.transaction(() => {
      const keep = new Set(planned.map((p) => p.id));
      const pending = this.db.query("SELECT id FROM reminders WHERE fired_at IS NULL AND fire_at >= ? AND fire_at < ? AND id NOT LIKE 'notice:%' AND id NOT LIKE 'test:%'").all(from, to);
      const drop = this.db.query("DELETE FROM reminders WHERE id = ?");
      for (const r of pending)
        if (!keep.has(r.id))
          drop.run(r.id);
      this.upsertReminders(planned);
    });
    tx();
  }
  upsertReminders(planned) {
    const put = this.db.query("INSERT INTO reminders (id, fire_at, data) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data WHERE reminders.fired_at IS NULL");
    for (const p of planned)
      put.run(p.id, p.fireAt, JSON.stringify(p.data));
  }
  dueReminders(now) {
    return this.db.query("SELECT id, fire_at, data FROM reminders WHERE fired_at IS NULL AND fire_at <= ? ORDER BY fire_at").all(now).map((r) => ({ id: r.id, fireAt: r.fire_at, data: JSON.parse(r.data) }));
  }
  markReminderFired(id, at, acked = false) {
    this.db.query("UPDATE reminders SET fired_at = ?, acked_at = ? WHERE id = ?").run(at, acked ? at : null, id);
  }
  ackReminder(id, at) {
    return this.db.query("UPDATE reminders SET acked_at = ? WHERE id = ? AND fired_at IS NOT NULL AND acked_at IS NULL").run(at, id).changes > 0;
  }
  unackedReminders(since) {
    return this.db.query("SELECT id, data FROM reminders WHERE fired_at >= ? AND acked_at IS NULL ORDER BY fire_at").all(since).map((r) => ({ id: r.id, data: JSON.parse(r.data) }));
  }
  getSessionMeta(convId) {
    const row = this.db.query("SELECT session_started_at, handoff FROM conversations WHERE id = ?").get(convId);
    return { startedAt: row?.session_started_at ?? null, handoff: row?.handoff ?? null };
  }
  setSessionStarted(convId, startedAt) {
    this.db.query("UPDATE conversations SET session_started_at = ? WHERE id = ?").run(startedAt, convId);
  }
  setHandoff(convId, handoff) {
    this.db.query("UPDATE conversations SET handoff = ? WHERE id = ?").run(handoff, convId);
  }
  rotateThread(convId, threadId, startedAt, handoff) {
    this.db.query("UPDATE conversations SET thread_id = ?, omo_cursor = NULL, session_started_at = ?, handoff = ? WHERE id = ?").run(threadId, startedAt, handoff, convId);
  }
  lastActivity(conv) {
    return this.db.query("SELECT MAX(ts) AS ts FROM events WHERE conv = ?").get(conv)?.ts ?? null;
  }
  getCursor(convId) {
    return this.db.query("SELECT omo_cursor FROM conversations WHERE id = ?").get(convId)?.omo_cursor ?? null;
  }
  setCursor(convId, cursor) {
    this.db.query("UPDATE conversations SET omo_cursor = ? WHERE id = ?").run(cursor, convId);
  }
  lastSeq(conv, type) {
    return this.db.query("SELECT MAX(seq) AS seq FROM events WHERE conv = ? AND type = ?").get(conv, type)?.seq ?? 0;
  }
  eventsAfter(conv, seq, limit = -1) {
    const rows = this.db.query("SELECT seq, conv, type, data, ts FROM events WHERE conv = ? AND seq > ? ORDER BY seq LIMIT ?").all(conv, seq, limit);
    return rows.map((r) => ({ ...r, data: JSON.parse(r.data) }));
  }
  eventsBefore(conv, seq, limit) {
    const rows = this.db.query("SELECT seq, conv, type, data, ts FROM (SELECT * FROM events WHERE conv = ? AND seq < ? ORDER BY seq DESC LIMIT ?) ORDER BY seq").all(conv, seq, limit);
    return rows.map((r) => ({ ...r, data: JSON.parse(r.data) }));
  }
  listConversations() {
    const rows = this.db.query("SELECT id, title, thread_id, created_at FROM conversations ORDER BY created_at").all();
    return rows.map((r) => ({ id: r.id, title: r.title, threadId: r.thread_id, createdAt: r.created_at }));
  }
  getConversation(id) {
    return this.listConversations().find((c) => c.id === id) ?? null;
  }
  createConversation(id, title) {
    const createdAt = new Date().toISOString();
    this.db.query("INSERT OR IGNORE INTO conversations (id, title, thread_id, created_at) VALUES (?, ?, NULL, ?)").run(id, title, createdAt);
    const conv = this.getConversation(id);
    if (!conv)
      throw new Error(`conversation_create_failed:${id}`);
    return conv;
  }
  setThread(convId, threadId) {
    this.db.query("UPDATE conversations SET thread_id = ? WHERE id = ?").run(threadId, convId);
  }
  appendEvent(conv, type, data) {
    const ts = new Date().toISOString();
    const result = this.db.query("INSERT INTO events (conv, type, data, ts) VALUES (?, ?, ?, ?)").run(conv, type, JSON.stringify(data), ts);
    return { seq: Number(result.lastInsertRowid), conv, type, data, ts };
  }
  recentEvents(conv, limit = 500) {
    const rows = this.db.query("SELECT seq, conv, type, data, ts FROM (SELECT * FROM events WHERE conv = ? ORDER BY seq DESC LIMIT ?) ORDER BY seq").all(conv, limit);
    return rows.map((r) => ({ ...r, data: JSON.parse(r.data) }));
  }
  getSetting(key) {
    return this.db.query("SELECT value FROM settings WHERE key = ?").get(key)?.value ?? null;
  }
  setSetting(key, value) {
    this.db.query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
  }
  getMemo() {
    const row = this.db.query("SELECT text, width, height, updated_at FROM memo WHERE id = 1").get();
    return row ? { text: row.text, width: row.width, height: row.height, updatedAt: row.updated_at } : { text: "", width: null, height: null, updatedAt: null };
  }
  setMemo(patch) {
    const next = { ...this.getMemo(), ...patch, updatedAt: new Date().toISOString() };
    this.db.query("INSERT INTO memo (id, text, width, height, updated_at) VALUES (1, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET text = excluded.text, width = excluded.width, height = excluded.height, updated_at = excluded.updated_at").run(next.text, next.width, next.height, next.updatedAt);
    return next;
  }
  createDevice(device) {
    this.db.query("INSERT INTO devices (id, name, secret_hash, code, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)").run(device.id, device.name, device.secretHash, device.code, new Date().toISOString());
    const created = this.getDevice(device.id);
    if (!created)
      throw new Error(`device_create_failed:${device.id}`);
    return created;
  }
  getDevice(id) {
    const row = this.db.query("SELECT * FROM devices WHERE id = ?").get(id);
    return row ? toDevice(row) : null;
  }
  listDevices() {
    return this.db.query("SELECT * FROM devices ORDER BY created_at").all().map(toDevice);
  }
  getPairingFailures() {
    return this.db.query("SELECT failures FROM pairing_guard WHERE id = 1").get()?.failures ?? 0;
  }
  addPairingFailure() {
    this.db.query("INSERT INTO pairing_guard (id, failures) VALUES (1, 1) ON CONFLICT(id) DO UPDATE SET failures = failures + 1").run();
  }
  resetPairingFailures() {
    this.db.query("DELETE FROM pairing_guard").run();
  }
  setDeviceStatus(id, status) {
    return this.db.query("UPDATE devices SET status = ? WHERE id = ?").run(status, id).changes > 0;
  }
  deleteDevice(id) {
    return this.db.query("DELETE FROM devices WHERE id = ?").run(id).changes > 0;
  }
  touchDevice(id) {
    this.db.query("UPDATE devices SET last_seen = ? WHERE id = ?").run(new Date().toISOString(), id);
  }
  snapshotTo(path) {
    this.db.query("VACUUM INTO ?").run(path);
  }
  close() {
    this.db.close();
  }
}

// src/main.ts
var config = loadConfig();
var store = new Store(config.dataDir);
var transcript = new TranscriptLog(config.transcriptDir, config.timeZone);
var backfilled = transcript.backfill(store);
if (backfilled > 0)
  console.log(`transcript: wrote ${backfilled} earlier lines to ${config.transcriptDir}`);
var dialogs = new DialogGate(config.approvalTimeoutMs);
var sttToken = config.sttTokenFile ? readFileSync3(config.sttTokenFile, "utf8").trim() : null;
var stt = createSttProvider(config.sttProvider, config.sttBaseUrl, sttToken);
var tts = createTtsProvider(config.ttsProvider, {
  baseUrl: config.ttsBaseUrl,
  token: config.ttsTokenFile ? readFileSync3(config.ttsTokenFile, "utf8").trim() : null,
  model: config.ttsModel,
  language: config.ttsLanguage,
  voice: config.ttsVoice
});
var TOPIC = "clients";
var publish = () => {};
var hub = new Hub(store, dialogs, stt, {
  cwd: config.omoCwd,
  sessionDir: config.omoSessionDir,
  permissionPreset: config.omoPermissionPreset,
  sttLanguage: config.sttLanguage,
  transcript,
  media: { dir: config.mediaDir, hostDir: config.mediaHostDir ?? undefined },
  rotation: { maxAgeMs: config.sessionMaxAgeMs, idleMs: config.sessionIdleMs }
}, (e) => publish(e));
var omoToken = readFileSync3(config.omoTokenFile, "utf8").trim();
var connectionId = store.getSetting("omo.requesterConnectionId") ?? crypto.randomUUID();
store.setSetting("omo.requesterConnectionId", connectionId);
var connectionGeneration = 0;
var omo = new OmoClient(config.omoUrl, omoToken, {
  onEvent: (e) => {
    summarizer.onEvent(e);
    hub.onEvent(e);
  },
  onStatus: (s, d) => {
    const generation = ++connectionGeneration;
    if (s !== "ready")
      summarizer.reset();
    const recovered = hub.onOmoStatus(s, d);
    if (s === "ready") {
      recovered.then(async () => {
        if (generation === connectionGeneration && omo.currentStatus === "ready" && !hub.maintenanceOwner()) {
          await omo.resumeUi();
        }
      }).catch((error) => console.error("owner recovery:", error));
    }
  }
}, connectionId);
hub.attachOmo(omo);
var summarizer = new SpeechSummarizer(omo, {
  sessionDir: config.omoSessionDir,
  cwd: config.omoCwd,
  models: parseSummaryModels(config.ttsSummaryModels)
});
var maintenance = new MaintenanceController(hub, config.omoUrl, omoToken, async () => {
  await hub.recover();
  if (omo.currentStatus === "ready")
    await omo.resumeUi();
});
var WEB_SOURCE = { channel: "web", adapter: "web-1" };
var MEMO_MAX_CHARS = 1e5;
function envelope(type, data, conv = "*") {
  return JSON.stringify({ v: PROTOCOL_VERSION, id: `s${Date.now().toString(36)}`, ts: new Date().toISOString(), conv, type, data });
}
var TRUSTED_TOPIC = "trusted";
var deviceSockets = new Map;
var reminders = new ReminderLoop(store, fileScheduleSource(config.notionTokenFile, config.scheduleFile), (r) => {
  const text = envelope("reminder", r);
  for (const sockets of deviceSockets.values())
    for (const ws of sockets)
      ws.send(text);
}, { defaultMinutes: config.remindDefaultMinutes, timeZone: config.timeZone, allDayHour: config.remindAllDayHour }, notionRoutineSource(config.notionTokenFile, config.scheduleFile));
function seqParam(v) {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : undefined;
}
async function handleClient(ws, raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch {
    ws.send(envelope("error", { message: "invalid_json" }));
    return;
  }
  if (ws.data.notifyOnly && msg.type !== "hello" && msg.type !== "reminder.ack")
    return;
  if (hub.maintenanceOwner() && ["input.text", "input.action", "input.interrupt", "conversation.rotate"].includes(msg.type)) {
    ws.send(envelope("error", { message: "maintenance_held" }, "conv" in msg ? msg.conv : "*"));
    return;
  }
  switch (msg.type) {
    case "hello":
      if (ws.data.notifyOnly) {
        for (const r of reminders.pending(Date.now()))
          ws.send(envelope("reminder", r));
        return;
      }
      ws.send(envelope("state.snapshot", hub.snapshot()));
      if (ws.data.trusted) {
        expirePairing();
        ws.send(envelope("device.list", store.listDevices().map(publicDevice)));
        ws.send(envelope("device.pairing", pairingInfo()));
      }
      if (ws.data.deviceId)
        for (const r of reminders.pending(Date.now()))
          ws.send(envelope("reminder", r));
      return;
    case "reminder.ack":
      if (typeof msg.data?.id === "string")
        reminders.ack(msg.data.id, Date.now());
      return;
    case "history.get":
      ws.send(envelope("history", { conv: msg.conv, ...hub.history(msg.conv, { before: seqParam(msg.before), after: seqParam(msg.after), limit: seqParam(msg.limit) }) }, msg.conv));
      return;
    case "conversation.create":
      hub.createConversation(msg.data.title);
      return;
    case "input.text":
      await hub.admitNative(() => hub.sendText(msg.conv, typeof msg.data.text === "string" ? msg.data.text : "", WEB_SOURCE, "owner", Array.isArray(msg.data.images) ? msg.data.images.filter((n) => typeof n === "string") : []));
      return;
    case "input.action":
      if (!hub.answerAction(msg.data)) {
        ws.send(envelope("error", { message: "approval_not_pending", actionId: msg.data.actionId }, msg.conv));
      }
      return;
    case "input.interrupt":
      await hub.admitNative(() => hub.interrupt(msg.conv)).catch((e) => ws.send(envelope("error", { message: String(e) }, msg.conv)));
      return;
    case "conversation.rotate":
      await hub.admitNative(() => hub.rotateSession(msg.conv, "manual")).catch((e) => {
        const message = e instanceof Error && e.message === "turn_running" ? "\uC791\uC5C5\uC774 \uC9C4\uD589 \uC911\uC774\uB77C \uC138\uC158\uC744 \uBC14\uAFC0 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4. \uC911\uB2E8\uD55C \uB4A4 \uB2E4\uC2DC \uB20C\uB7EC \uC8FC\uC138\uC694." : String(e);
        ws.send(envelope("error", { message }, msg.conv));
      });
      return;
  }
}
async function serveStatic(pathname) {
  const rel = pathname === "/" ? "index.html" : pathname.slice(1);
  const full = normalize(join4(config.webDir, rel));
  if (!full.startsWith(normalize(config.webDir)))
    return new Response("not found", { status: 404 });
  const file = Bun.file(full);
  return await file.exists() ? new Response(file, { headers: { "cache-control": "no-cache" } }) : new Response("not found", { status: 404 });
}
function pairingInfo() {
  const failures = store.getPairingFailures();
  return { failures, max: MAX_PAIRING_ATTEMPTS, locked: failures >= MAX_PAIRING_ATTEMPTS };
}
function publishDevices() {
  trustedServer.publish(TRUSTED_TOPIC, envelope("device.list", store.listDevices().map(publicDevice)));
  trustedServer.publish(TRUSTED_TOPIC, envelope("device.pairing", pairingInfo()));
}
function expirePairing() {
  const now = Date.now();
  const expired = store.listDevices().filter((d) => d.status === "pending" && pairingMsLeft(d, now) === 0);
  for (const d of expired) {
    store.setDeviceStatus(d.id, "denied");
    store.addPairingFailure();
  }
  if (expired.length > 0)
    publishDevices();
}
function devicePayload(d) {
  if (d?.status === "pending")
    return { state: "pending", code: d.code, name: d.name, msLeft: pairingMsLeft(d, Date.now()) };
  const { failures, max, locked } = pairingInfo();
  return { state: d?.status ?? "none", attemptsLeft: Math.max(0, max - failures), locked };
}
function deviceStatus(req, trusted) {
  if (trusted)
    return Response.json({ state: "trusted" });
  expirePairing();
  return Response.json(devicePayload(identifyDevice(store, req.headers.get("cookie"))));
}
function deviceRequest(req) {
  expirePairing();
  const existing = identifyDevice(store, req.headers.get("cookie"));
  if (existing && existing.status !== "denied")
    return Response.json(devicePayload(existing));
  const gate = pairingGate(store.getPairingFailures(), store.listDevices().filter((d) => d.status === "pending").length);
  if (gate === "locked")
    return Response.json({ error: "pairing_locked", ...devicePayload(existing) }, { status: 423 });
  if (gate === "busy")
    return Response.json({ error: "pairing_busy" }, { status: 429 });
  if (existing)
    store.deleteDevice(existing.id);
  const cred = newDeviceCredentials();
  const device = store.createDevice({ id: cred.id, name: deviceName(req.headers.get("user-agent")), secretHash: hashSecret(cred.secret), code: cred.code });
  setTimeout(expirePairing, PAIRING_TIMEOUT_MS + 100);
  publishDevices();
  return Response.json(devicePayload(device), { headers: { "set-cookie": deviceCookie(cred.id, cred.secret) } });
}
function deviceAdmin(req, url) {
  if (url.pathname === "/api/devices" && req.method === "GET")
    return Response.json(store.listDevices().map(publicDevice));
  if (url.pathname === "/api/devices/unlock" && req.method === "POST") {
    store.resetPairingFailures();
    publishDevices();
    return Response.json({ ok: true });
  }
  const m = /^\/api\/devices\/([0-9a-f]{16})(?:\/(approve|deny))?$/.exec(url.pathname);
  if (!m)
    return Response.json({ error: "not_found" }, { status: 404 });
  const id = m[1];
  const action = m[2];
  let changed;
  expirePairing();
  if (action && req.method === "POST") {
    const wasPending = store.getDevice(id)?.status === "pending";
    if (action === "approve" && !wasPending)
      return Response.json({ error: "request_expired" }, { status: 409 });
    changed = store.setDeviceStatus(id, action === "approve" ? "approved" : "denied");
    if (action === "approve")
      store.resetPairingFailures();
    else if (wasPending)
      store.addPairingFailure();
  } else if (!action && req.method === "DELETE")
    changed = store.deleteDevice(id);
  else
    return Response.json({ error: "method_not_allowed" }, { status: 405 });
  if (!changed)
    return Response.json({ error: "unknown_device" }, { status: 404 });
  if (action !== "approve")
    for (const ws of deviceSockets.get(id) ?? [])
      ws.close(4401, "device revoked");
  publishDevices();
  return Response.json({ ok: true });
}
async function handle(req, srv, trusted) {
  const url = new URL(req.url);
  if (url.pathname === "/internal/maintenance")
    return maintenance.handle(req, trusted);
  let deviceId = null;
  if (trusted) {
    if (url.pathname === "/api/device/status")
      return deviceStatus(req, true);
    if (url.pathname.startsWith("/api/devices"))
      return deviceAdmin(req, url);
    if (url.pathname === "/api/notify" && req.method === "POST") {
      const body = await req.json().catch(() => null);
      if (typeof body?.title !== "string" || !body.title.trim())
        return Response.json({ error: "title_required" }, { status: 400 });
      return Response.json(reminders.notify(body.title.trim(), typeof body.note === "string" ? body.note : "", Date.now()));
    }
    const routineTest = /^\/api\/routines\/([^/]+)\/test$/.exec(url.pathname);
    if (routineTest && req.method === "POST") {
      const sent = await reminders.testRoutine(decodeURIComponent(routineTest[1]), Date.now());
      const phones = [...deviceSockets.values()].reduce((n, s) => n + [...s].filter((ws) => ws.data.notifyOnly).length, 0);
      return sent ? Response.json({ sent, backgroundConnections: phones }) : Response.json({ error: "unknown_routine" }, { status: 404 });
    }
  } else {
    const appOnly = Response.json({ error: "app_only" }, { status: 403 });
    if (req.headers.has("origin") || !isAppUserAgent(req.headers.get("user-agent")))
      return appOnly;
    if (url.pathname === "/api/device/status")
      return deviceStatus(req, false);
    if (url.pathname === "/api/device/request" && req.method === "POST")
      return deviceRequest(req);
    if (url.pathname.startsWith("/api/devices"))
      return Response.json({ error: "forbidden" }, { status: 403 });
    if (url.pathname !== "/ws" && !url.pathname.startsWith("/api/"))
      return new Response("not found", { status: 404 });
    const device = identifyDevice(store, req.headers.get("cookie"));
    if (device?.status !== "approved")
      return Response.json({ error: "device_not_approved" }, { status: 401 });
    if (device.name !== APP_DEVICE_NAME)
      return appOnly;
    deviceId = device.id;
  }
  if (url.pathname === "/ws") {
    const notifyOnly = url.searchParams.get("role") === "notify";
    return srv.upgrade(req, { data: { trusted, deviceId, notifyOnly } }) ? undefined : new Response("upgrade failed", { status: 400 });
  }
  const nativeRoute = url.pathname === "/api/voice" || url.pathname === "/api/tts/summary" || url.pathname === "/api/model" || url.pathname === "/api/commands";
  if (!nativeRoute)
    return routeApi(req, url);
  try {
    return await hub.admitNative(() => routeApi(req, url));
  } catch (error) {
    if (error instanceof MaintenanceError) {
      return Response.json({ error: error.code }, { status: 503 });
    }
    throw error;
  }
}
async function routeApi(req, url) {
  if (url.pathname === "/api/health") {
    return Response.json({
      ok: true,
      omo: omo.currentStatus,
      stt: stt.name,
      tts: tts.name,
      busy: hub.busy(),
      maintenanceHeld: hub.maintenanceOwner() !== null
    });
  }
  if (url.pathname === "/api/commands" && req.method === "GET") {
    const conv = url.searchParams.get("conv") ?? "main";
    try {
      return Response.json(await hub.commands(conv));
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 503 });
    }
  }
  if (url.pathname === "/api/model" && req.method === "GET") {
    try {
      return Response.json(await hub.models());
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 503 });
    }
  }
  if (url.pathname === "/api/model" && req.method === "PUT") {
    const body = await req.json().catch(() => null);
    if (typeof body?.provider !== "string" || typeof body.modelId !== "string")
      return Response.json({ error: "provider_and_model_required" }, { status: 400 });
    try {
      return Response.json(await hub.setModel(body.provider, body.modelId));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return Response.json({ error: message }, { status: message.startsWith("unknown_model") ? 400 : 503 });
    }
  }
  if (url.pathname === "/api/memo" && req.method === "GET") {
    return Response.json(store.getMemo());
  }
  if (url.pathname === "/api/memo" && req.method === "PUT") {
    const body = await req.json().catch(() => null) ?? {};
    const patch = {};
    if (typeof body?.text === "string")
      patch.text = body.text;
    for (const key of ["width", "height"]) {
      const v = body?.[key];
      if (typeof v === "number" && Number.isFinite(v))
        patch[key] = Math.round(Math.min(Math.max(v, 100), 4000));
    }
    if (Object.keys(patch).length === 0)
      return Response.json({ error: "nothing_to_save" }, { status: 400 });
    if ((patch.text?.length ?? 0) > MEMO_MAX_CHARS)
      return Response.json({ error: "memo_too_long" }, { status: 413 });
    const saved = store.setMemo(patch);
    publish({
      v: PROTOCOL_VERSION,
      id: `s${Date.now().toString(36)}`,
      ts: saved.updatedAt,
      conv: "*",
      type: "memo.updated",
      data: { ...saved, clientId: typeof body.clientId === "string" ? body.clientId : null }
    });
    return Response.json(saved);
  }
  if (url.pathname === "/api/tts/summary" && req.method === "POST") {
    const body = await req.json().catch(() => null);
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    if (!text)
      return Response.json({ error: "text_missing" }, { status: 400 });
    try {
      return Response.json({ summary: await summarizer.summarize(text) });
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 502 });
    }
  }
  if (url.pathname === "/api/tts/chunks" && req.method === "POST") {
    const body = await req.json().catch(() => null);
    const text = typeof body?.text === "string" ? speakableText(body.text) : "";
    return Response.json({ chunks: splitForTts(text, 200, 40) });
  }
  if (url.pathname === "/api/tts" && req.method === "POST") {
    const body = await req.json().catch(() => null);
    const text = typeof body?.text === "string" ? speakableText(body.text) : "";
    if (!text)
      return Response.json({ error: "text_missing" }, { status: 400 });
    try {
      const audio = await tts.synthesize(text);
      return new Response(audio.body, { headers: { "content-type": audio.contentType } });
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 502 });
    }
  }
  if (url.pathname === "/api/transcribe" && req.method === "POST") {
    const form = await req.formData();
    const audio = form.get("audio");
    if (!(audio instanceof Blob))
      return Response.json({ error: "audio_missing" }, { status: 400 });
    const prompt = form.get("prompt");
    try {
      const filename = audio instanceof File && audio.name ? audio.name : "voice.wav";
      const text = await stt.transcribe(audio, { language: config.sttLanguage, filename, prompt: typeof prompt === "string" ? prompt : undefined });
      console.log(`transcribe: ${JSON.stringify(text)}`);
      return Response.json({ text });
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 502 });
    }
  }
  if (url.pathname === "/api/voice" && req.method === "POST") {
    const conv = url.searchParams.get("conv") ?? "main";
    const form = await req.formData();
    const audio = form.get("audio");
    if (!(audio instanceof Blob))
      return Response.json({ error: "audio_missing" }, { status: 400 });
    try {
      const name = audio instanceof File && audio.name ? audio.name : "voice.webm";
      const text = await hub.sendVoice(conv, audio, name, { ...WEB_SOURCE, device: "browser-mic" });
      return Response.json({ text });
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 502 });
    }
  }
  if (url.pathname === "/api/upload" && req.method === "POST") {
    if (Number(req.headers.get("content-length") ?? 0) > MEDIA_MAX_BYTES + 64 * 1024)
      return Response.json({ error: "too_large" }, { status: 413 });
    const form = await req.formData().catch(() => null);
    const image = form?.get("image");
    if (!(image instanceof Blob))
      return Response.json({ error: "missing_file" }, { status: 400 });
    const saved = saveUpload(config.mediaDir, new Uint8Array(await image.arrayBuffer()));
    if ("error" in saved)
      return Response.json(saved, { status: saved.error === "too_large" ? 413 : 400 });
    return Response.json({ name: saved.name });
  }
  const media = /^\/api\/media\/([^/]+)$/.exec(url.pathname);
  if (media && req.method === "GET")
    return serveMedia(config.mediaDir, media[1]);
  return serveStatic(url.pathname);
}
var websocket = {
  open(ws) {
    if (!ws.data.notifyOnly)
      ws.subscribe(TOPIC);
    if (ws.data.trusted && !ws.data.notifyOnly)
      ws.subscribe(TRUSTED_TOPIC);
    const id = ws.data.deviceId;
    if (id) {
      store.touchDevice(id);
      const set = deviceSockets.get(id) ?? new Set;
      set.add(ws);
      deviceSockets.set(id, set);
    }
  },
  message(ws, message) {
    handleClient(ws, String(message)).catch((error) => ws.send(envelope("error", { message: error instanceof Error ? error.message : String(error) })));
  },
  close(ws) {
    if (ws.data.deviceId)
      deviceSockets.get(ws.data.deviceId)?.delete(ws);
  }
};
var trustedServer = Bun.serve({ port: config.port, hostname: config.host, fetch: (req, srv) => handle(req, srv, true), websocket });
var lanServer = config.lanPort ? Bun.serve({ port: config.lanPort, hostname: config.lanHost, fetch: (req, srv) => handle(req, srv, false), websocket }) : null;
publish = (e) => {
  const text = JSON.stringify(e);
  trustedServer.publish(TOPIC, text);
  lanServer?.publish(TOPIC, text);
};
omo.start();
var sessionSweep = setInterval(() => void hub.sweepSessions(), config.sessionSweepMs);
var reminderTick = setInterval(() => void reminders.tick(Date.now()), config.reminderTickMs);
reminders.tick(Date.now());
console.log(`zigmini-gateway listening on http://${config.host}:${config.port}${lanServer ? ` and device-login LAN http://${config.lanHost}:${config.lanPort}` : ""} (omo ${config.omoUrl})`);
function shutdown() {
  clearInterval(sessionSweep);
  clearInterval(reminderTick);
  omo.stop();
  trustedServer.stop();
  lanServer?.stop();
  store.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

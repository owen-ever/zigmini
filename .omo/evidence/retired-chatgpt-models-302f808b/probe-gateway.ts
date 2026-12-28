// Bug 843: a real gateway (bun src/main.ts) whose saved model is one the engine does not list. Can it open main and choose another model?
// Usage (from the repository root): bun .omo/evidence/retired-chatgpt-models-302f808b/probe-gateway.ts <omo binary> <model id> <out.json>
// Isolated home, made-up ChatGPT sign-in, PI_OFFLINE=1 and a sandbox that refuses port 443, as in probe-engine.ts.
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { defaultSessionFile } from "../../../src/session-path.ts";
import { Store } from "../../../src/store.ts";
import { FAKE_MODEL, FAKE_PROVIDER, freePort, startHarness, waitForLine, within } from "../../../test/contract/harness.ts";

const [binary, model, out] = Bun.argv.slice(2);
if (binary === undefined || model === undefined || out === undefined) throw new Error("usage: probe-gateway.ts <omo binary> <model id> <out.json>");
const ROOT = join(import.meta.dir, "../../..");
const CHATGPT = "chatgpt-subscription";
const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-retired-gateway-")));
const omoBin = join(root, "omo");
writeFileSync(omoBin, `#!/bin/sh\nexec /usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network-outbound (remote tcp "*:443"))' '${binary}' "$@"\n`);
chmodSync(omoBin, 0o755);
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const access = `${part({ alg: "none" })}.${part({ "https://api.openai.com/auth": { chatgpt_account_id: "acct-probe" } })}.sig`;
const auth = JSON.stringify({
	fake: { type: "api_key", key: "canonical-key" },
	[CHATGPT]: { type: "oauth", access, refresh: "probe-refresh", expires: Date.now() + 86_400_000, accountId: "acct-probe" },
});

/** `history`: main's file already holds an answered turn and was then switched to the model. */
async function scenario(name: string, history: boolean) {
	const h = await startHarness({ omoBin, inheritedEnv: { ...process.env, PI_OFFLINE: "1" }, evidenceDir: `${out}.sessions`, agentFiles: { "auth.json": auth } });
	const dataDir = join(root, name, "data"), noTailscale = join(root, name, "no-tailscale");
	for (const dir of [dataDir, noTailscale]) mkdirSync(dir, { recursive: true });
	let gateway: ReturnType<typeof Bun.spawn> | undefined, log = "", drained = Promise.resolve();
	const events: { type: string; data?: Record<string, unknown> }[] = [];
	try {
		if (history) {
			const path = defaultSessionFile(h.sessionDir, "main");
			const { sessionId } = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath: path, cwd: h.workDir, kind: "interactive", provider: FAKE_PROVIDER, modelId: FAKE_MODEL });
			await h.omo.command("prompt", { sessionId, message: "hello" });
			await h.waitForEvent("idle", (event) => event.type === "agent_idle" && event.sessionId === sessionId, 60_000);
			await h.omo.command("close_session", { sessionId });
			const last = JSON.parse(readFileSync(path, "utf8").trim().split("\n").at(-1)!) as { id: string };
			appendFileSync(path, `${JSON.stringify({ type: "model_change", id: "probe843", parentId: last.id, timestamp: new Date().toISOString(), provider: CHATGPT, modelId: model })}\n`);
		}
		const store = new Store(dataDir);
		store.setSetting("omo.model", JSON.stringify({ provider: CHATGPT, modelId: model }));
		store.close();
		const port = freePort(), appPort = freePort(), tlsPort = freePort();
		const child = Bun.spawn(["bun", join(ROOT, "src/main.ts")], {
			cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe",
			env: {
				...process.env, PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"), ZGW_TAILSCALE_ROOT: noTailscale, HOME: root,
				ZIGMINI_HOME: h.home, ZGW_HOME: h.home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(port), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(appPort), ZGW_LAN_TLS_PORT: String(tlsPort),
				ZGW_DATA_DIR: dataDir, ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
				ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_PERMISSION_PRESET: "read-only",
				ZGW_TRANSCRIPT_DIR: join(root, name, "transcripts"), ZGW_MEDIA_DIR: join(root, name, "media"), ZGW_MEDIA_HOST_DIR: "", ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "",
			},
		});
		gateway = child;
		const monitor = waitForLine(child, /zigmini-gateway listening/, "gateway", 30_000, (text) => { log += text; });
		drained = monitor.drained;
		await monitor.ready;
		const ready = Promise.withResolvers<void>();
		const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
		const seen: (() => void)[] = [];
		socket.addEventListener("open", () => socket.send(JSON.stringify({ type: "hello" })));
		socket.addEventListener("message", (message) => {
			const event = JSON.parse(String(message.data)) as (typeof events)[number];
			events.push(event);
			if ((event.type === "state.snapshot" && event.data?.omo === "ready") || (event.type === "omo.status" && event.data?.status === "ready")) ready.resolve();
			for (const check of [...seen]) check();
		});
		await within(ready.promise, "gateway ready", 30_000);
		const call = async (method: string, body?: object) => {
			const reply = await fetch(`http://127.0.0.1:${port}/api/model`, { method, ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) });
			const json = await reply.json() as { error?: string; current?: { provider: string; id: string } | null; options?: { provider: string; id: string }[] };
			return { status: reply.status, error: json.error, current: json.current ? `${json.current.provider}/${json.current.id}` : json.current,
				options: json.options?.length, offered: json.options?.some((option) => option.provider === CHATGPT && option.id === model) };
		};
		const read = await call("GET");
		const from = events.length;
		const settled = Promise.withResolvers<void>();
		seen.push(() => { if (events.slice(from).some((event) => event.type === "error" || /(?:turn|run|message)\.(?:end|ended|failed|completed)$/.test(event.type))) settled.resolve(); });
		socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "hello", submissionId: crypto.randomUUID() } }));
		await within(settled.promise, "answer to the message", 20_000).catch(() => {});
		const shown = events.slice(from).map(({ type, data }) => ({ type, message: data?.message, kind: data?.kind, code: data?.code, text: typeof data?.text === "string" ? data.text.slice(0, 160) : undefined }));
		const change = await call("PUT", { provider: FAKE_PROVIDER, modelId: FAKE_MODEL });
		const after = await call("GET");
		socket.close();
		return { read, shown, change, after, log: log.split("\n").filter((line) => /model/i.test(line)).slice(0, 12) };
	} finally {
		gateway?.kill("SIGTERM");
		await gateway?.exited;
		await drained.catch(() => {});
		await h.stop();
	}
}

try {
	const result = { model, newMain: await scenario("new", false), mainWithHistory: await scenario("history", true) };
	writeFileSync(out, `${JSON.stringify(result, null, "\t")}\n`);
	console.log(`GATEWAY_PROBE ${JSON.stringify(result, null, 1)}`);
} finally {
	rmSync(root, { recursive: true, force: true });
}

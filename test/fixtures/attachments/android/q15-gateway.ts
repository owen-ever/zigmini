// Isolated real gateway + bridge + OMO on the fake model, with a tracing relay in front of the app port.
// Default relay mode passes the gateway's snapshot unchanged. `strip off` injects the capability, because this gateway never advertises it.
// Never open the host picker through this fixture: the shipping selector reads the real account's folders.
import { mkdirSync, mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { freePort, isolatedBridgeEnvironment, startHarness, waitForLine } from "../../../contract/harness.ts";

const ROOT = resolve(import.meta.dir, "../../../..");
const toTrash = async (path: string) => { renameSync(path, join(homedir(), ".Trash", `${basename(path)}-${Date.now()}`)); };
const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-android-q15-")));
const h = await startHarness({ cleanupRoot: toTrash });
const [webPort, lanPort, relayPort] = [freePort(), freePort(), freePort()];
const home = join(root, "gateway-home");
for (const dir of ["data", "transcripts", "media"]) mkdirSync(join(home, dir), { recursive: true });
mkdirSync(join(root, "home"), { recursive: true });
writeFileSync(join(home, "access.json"), JSON.stringify({ url: `http://10.0.2.2:${relayPort}` }));
const trashBin = join(root, "fake-trash.sh");
writeFileSync(trashBin, `#!/bin/sh\nmkdir -p '${join(root, "Trash")}'\nmv "$1" '${join(root, "Trash")}/'\n`, { mode: 0o700 });
const inherited = Object.fromEntries(Object.entries(isolatedBridgeEnvironment(process.env)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key)));
const gateway = Bun.spawn(["bun", "src/main.ts"], {
	cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe",
	env: { ...inherited, HOME: join(root, "home"), ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort),
		ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(lanPort), ZGW_DATA_DIR: join(home, "data"), ZGW_TRANSCRIPT_DIR: join(home, "transcripts"),
		ZGW_MEDIA_DIR: join(home, "media"), ZGW_WEB_DIR: join(ROOT, "web"), ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
		ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_AGENT_DIR: h.agentDir, ZGW_OMO_PERMISSION_PRESET: "full-access",
		ZGW_SESSION_SWEEP_MS: "600000", ZGW_REMINDER_TICK_MS: "600000", ZGW_TRASH_BIN: trashBin, ZGW_NOTION_TOKEN_FILE: join(root, "missing-notion-token"),
		ZGW_SCHEDULE_FILE: join(root, "missing-schedule.json"), ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9" },
});
const log: string[] = [];
const watched = waitForLine(gateway, /zigmini-gateway listening on/, "gateway", 120_000, text => log.push(text));
await watched.ready;

type Trace = Record<string, unknown>;
const trace: Trace[] = [];
let strip = true;
type Link = { up: WebSocket; queue: string[] };
const sockets = new Set<Bun.ServerWebSocket<Link>>();
const summarize = (dir: string, raw: string, altered: boolean): Trace => {
	const frame = JSON.parse(raw) as { type?: string; conv?: string; data?: Record<string, unknown> };
	const data = frame.data ?? {};
	return { dir, type: frame.type, conv: frame.conv, altered, capabilities: data.capabilities, text: typeof data.text === "string" ? data.text.slice(0, 120) : undefined,
		dataKeys: Object.keys(data).filter(k => /image|attach|document/i.test(k)), images: data.images };
};
const relay = Bun.serve<Link>({
	hostname: "127.0.0.1", port: relayPort, maxRequestBodySize: 64 * 1024 * 1024,
	async fetch(req, srv) {
		const url = new URL(req.url);
		const headers = new Headers(req.headers);
		headers.delete("host");
		if (url.pathname === "/ws") {
			const up = new WebSocket(`ws://127.0.0.1:${lanPort}/ws`, { headers: Object.fromEntries(headers) } as never);
			return srv.upgrade(req, { data: { up, queue: [] } }) ? undefined : new Response("upgrade", { status: 400 });
		}
		const body = req.method === "GET" || req.method === "HEAD" ? undefined : new Uint8Array(await req.arrayBuffer());
		const response = await fetch(`http://127.0.0.1:${lanPort}${url.pathname}${url.search}`, { method: req.method, headers, body, redirect: "manual" });
		const bytes = new Uint8Array(await response.arrayBuffer());
		trace.push({ dir: "http", method: req.method, path: url.pathname, status: response.status, requestBytes: body?.byteLength ?? 0, responseBytes: bytes.byteLength,
			contentType: req.headers.get("content-type")?.split(";")[0] ?? null });
		const out = new Headers(response.headers);
		out.delete("content-encoding"); out.delete("content-length");
		return new Response(bytes, { status: response.status, headers: out });
	},
	websocket: {
		maxPayloadLength: 64 * 1024 * 1024,
		open(ws) {
			sockets.add(ws);
			const { up, queue } = ws.data;
			up.addEventListener("open", () => { for (const m of queue.splice(0)) up.send(m); });
			up.addEventListener("message", e => {
				let text = String(e.data), altered = false;
				const frame = JSON.parse(text) as { data?: Record<string, unknown> };
				const snapshot = (frame as { type?: string }).type === "state.snapshot" && frame.data !== undefined;
				if (strip && frame.data && "capabilities" in frame.data) { delete frame.data.capabilities; text = JSON.stringify(frame); altered = true; }
				if (!strip && snapshot && frame.data) { frame.data.capabilities = { hostFileAttachments: 1 }; text = JSON.stringify(frame); altered = true; }
				trace.push(summarize("down", text, altered));
				ws.send(text);
			});
			up.addEventListener("close", () => ws.close());
		},
		message(ws, raw) {
			const text = String(raw);
			trace.push(summarize("up", text, false));
			if (ws.data.up.readyState === WebSocket.OPEN) ws.data.up.send(text); else ws.data.queue.push(text);
		},
		close(ws) { sockets.delete(ws); ws.data.up.close(); },
	},
});

const say = (value: unknown) => console.log(JSON.stringify(value));
const probe = async (label: string, init: RequestInit) => {
	const response = await fetch(`http://127.0.0.1:${lanPort}/api/host-file-pickers`, { method: "POST", ...init });
	const text = await response.text();
	return { label, status: response.status, body: text.slice(0, 200) };
};
say({ ready: true, relayPort });
for await (const line of console) {
	const [command, argument] = line.trim().split(" ");
	if (command === "token") {
		const response = await fetch(`http://127.0.0.1:${webPort}/api/enroll/tokens`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ createdBy: "q15" }) });
		say({ token: await response.json(), status: response.status });
	} else if (command === "strip") {
		strip = argument === "on";
		for (const ws of [...sockets]) ws.close();
		trace.push({ dir: "control", strip });
		say({ strip });
	} else if (command === "probe") {
		// Refused at the app-port gate, before any selector code can run.
		const json = { "content-type": "application/json" }, body = JSON.stringify({ conv: "main", draftId: "probe" });
		say({ probes: [
			await probe("unenrolled", { headers: json, body }),
			await probe("browser-origin", { headers: { ...json, origin: `http://127.0.0.1:${lanPort}`, "user-agent": "Mozilla/5.0" }, body }),
			await probe("forged-bearer", { headers: { ...json, authorization: ["Bearer", "forged-not-a-device"].join(" ") }, body }),
		] });
	} else if (command === "trace") {
		say({ trace, modelRequests: h.fakeModelRequests().map(r => ({ count: r.count, userMessages: r.userMessages.map(m => m.slice(0, 160)) })) });
	} else if (command === "stop") break;
}
for (const ws of [...sockets]) ws.close();
relay.stop(true);
gateway.kill("SIGTERM");
await gateway.exited;
await watched.drained;
await h.stop();
await toTrash(root);
say({ stopped: true, gatewayExit: gateway.exitCode });
process.exit(0);

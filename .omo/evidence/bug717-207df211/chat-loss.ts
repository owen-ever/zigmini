// Bug: a chat text sent just before its web socket breaks. Real src/main.ts in an isolated home, a fake engine, a TCP relay
// that can cut the path, and the real web page in one background tab of `aside repl`.
// usage: bun chat-loss.ts <repository> <normal|cut|answer-lost|restart|restart-lag|network>
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const repo = realpathSync(process.argv[2]!), scenario = process.argv[3]!;
const { testTrashEnv } = await import(join(repo, "test/fixtures/owned-temp.ts"));
const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-chat-home-")));
const home = join(root, "home");
for (const dir of [join(home, "secrets"), join(root, "data"), join(root, "work"), join(root, "sessions"), join(root, "no-tailscale")]) mkdirSync(dir, { recursive: true });
writeFileSync(join(home, "secrets", "omo-ws-token"), "chat-loss-test-token\n", { mode: 0o600 });
const freePort = () => { const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() }); const p = s.port!; s.stop(true); return p; };
const out = (o: unknown) => console.log(JSON.stringify(o));

const prompts: string[] = [];
const engine = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req, srv) => srv.upgrade(req) ? undefined : new Response("", { status: 426 }), websocket: {
	message(ws, raw) {
		const f = JSON.parse(String(raw)); if (typeof f.id !== "string") return;
		if (f.type === "prompt") prompts.push(String(f.message ?? f.text ?? ""));
		const state = { sessionId: "native-1", isStreaming: false, clientInputIdentity: false, autoCompactionEnabled: true, pendingQuestions: [] };
		const data = ({ zgw_transport_info: { epoch: "e1", previousFailure: null }, get_protocol_info: { mode: "multi" }, list_sessions: { sessions: [] },
			open_session: { sessionId: "rpc-1", state }, get_state: state, get_entries: { entries: [] }, get_commands: { commands: [] } } as Record<string, unknown>)[f.type] ?? {};
		ws.send(JSON.stringify({ type: "response", id: f.id, command: f.type, success: true, data }));
	} } });

const webPort = freePort(), appPort = freePort();
let gateway: ReturnType<typeof spawnGateway>;
function spawnGateway() {
	const proc = Bun.spawn([process.execPath, join(repo, "src/main.ts")], { cwd: repo, stdin: "ignore", stdout: "pipe", stderr: "ignore", env: {
		PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"), HOME: root, TMPDIR: process.env.TMPDIR ?? tmpdir(), LANG: "en_US.UTF-8",
		ZGW_TAILSCALE_ROOT: join(root, "no-tailscale"), ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort), ZGW_LAN_HOST: "127.0.0.1",
		ZGW_LAN_PORT: String(appPort), ZGW_DATA_DIR: join(root, "data"), ...testTrashEnv(join(root, "test-trash")), ZGW_OMO_URL: `ws://127.0.0.1:${engine.port}`,
		ZGW_OMO_TOKEN_FILE: join(home, "secrets", "omo-ws-token"), ZGW_OMO_CWD: join(root, "work"), ZGW_OMO_SESSION_DIR: join(root, "sessions"),
		ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"), ZGW_WEB_DIR: join(repo, "web") } });
	const ready = (async () => { const dec = new TextDecoder(); let text = ""; let seen: () => void; const listening = new Promise<void>((r) => { seen = r; });
		void (async () => { for await (const c of proc.stdout) { text += dec.decode(c); if (text.includes("zigmini-gateway listening")) seen(); } })(); await listening; })();
	return { proc, ready };
}

type Link = { client: net.Socket; up: net.Socket | null; ws: boolean; dead: boolean; buf: Buffer };
const links = new Set<Link>(); let armed: "drop" | "deliver" | null = null, lag = 0;
const texts: { text: string; relay: string }[] = [];
const relay = net.createServer((client) => {
	const link: Link = { client, up: null, ws: false, dead: false, buf: Buffer.alloc(0) }; links.add(link);
	client.on("error", () => {}); client.on("close", () => { links.delete(link); link.up?.destroy(); });
	client.on("data", (d) => {
		const head = d.subarray(0, 2048).toString("latin1");
		if (head.startsWith("GET /__ctl/")) { void control(head.split(" ")[1]!.slice(7)).then((o) => { const b = JSON.stringify(o);
			client.end(`HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: ${Buffer.byteLength(b)}\r\nconnection: close\r\n\r\n${b}`); }); return; }
		if (!link.up) { const up = net.connect(webPort, "127.0.0.1"); link.up = up; up.on("error", () => {});
			up.on("data", (x) => { if (!link.dead) client.write(x); }); up.on("close", () => { if (!link.dead) client.destroy(); }); }
		if (link.ws) return frames(link, d);
		if (/\r\nupgrade: websocket/i.test(head)) link.ws = true;
		link.up.write(d);
	});
});
function frames(link: Link, d: Buffer) {
	link.buf = Buffer.concat([link.buf, d]);
	for (;;) { const b = link.buf; if (b.length < 6) return; let len = b[1]! & 127, at = 2;
		if (len === 126) { len = b.readUInt16BE(2); at = 4; } else if (len === 127) { if (b.length < 14) return; len = Number(b.readBigUInt64BE(2)); at = 10; }
		if (b.length < at + 4 + len) return; const mask = b.subarray(at, at + 4), raw = Buffer.from(b.subarray(0, at + 4 + len)), body = Buffer.from(b.subarray(at + 4, at + 4 + len));
		for (let i = 0; i < body.length; i++) body[i]! ^= mask[i % 4]!; link.buf = b.subarray(at + 4 + len);
		let f: any = null; if ((raw[0]! & 15) === 1) try { f = JSON.parse(body.toString()); } catch { f = null; }
		const isText = f?.type === "input.text"; const note = (relay: string) => { if (isText) texts.push({ text: f.data.text, relay }); };
		if (link.dead) { note("lost on the dead path"); continue; }
		if (isText && armed === "drop") { armed = null; note("cut before the gateway"); link.client.destroy(); link.up?.destroy(); return; }
		if (isText && armed === "deliver") { armed = null; note("passed, its echo was cut"); link.up?.write(raw); link.dead = true; setTimeout(() => { link.client.destroy(); link.up?.destroy(); }, 200); return; }
		note("passed on"); if (lag) setTimeout(() => link.up?.write(raw), lag); else link.up?.write(raw); }
}
async function stored(): Promise<string[]> {
	const ws = new WebSocket(`ws://127.0.0.1:${webPort}/ws`); const found: string[] = []; const done = Promise.withResolvers<void>(); const timer = setTimeout(() => done.reject(new Error("history timeout")), 15_000);
	const ask = (before?: number) => ws.send(JSON.stringify({ type: "history.get", conv: "main", limit: 100, ...(before ? { before } : {}) }));
	ws.onopen = () => { ws.send(JSON.stringify({ type: "hello", data: { client: "repro", version: "0" } })); ask(); };
	ws.onmessage = (m) => { const e = JSON.parse(String(m.data)); if (e.type !== "history") return; for (const x of e.data.events) if (x.type === "message.user") found.push(x.data.text);
		if (e.data.hasMore && e.data.events.length) ask(e.data.events[0].seq); else done.resolve(); };
	await done.promise; clearTimeout(timer); ws.close(); return found;
}
async function control(path: string): Promise<unknown> {
	const [name, arg] = path.split("/");
	if (name === "arm") { armed = arg as "drop" | "deliver"; return { armed }; }
	if (name === "lag") { lag = Number(arg); return { lag }; }
	if (name === "network-gone") { let n = 0; for (const l of links) if (l.ws) { l.dead = true; n++; } return { deadSockets: n }; }
	if (name === "old-path-closes") { for (const l of links) if (l.dead) { l.client.destroy(); l.up?.destroy(); } return {}; }
	if (name === "restart") { await Bun.sleep(Number(arg)); const t = performance.now(); gateway.proc.kill("SIGTERM"); await gateway.proc.exited; const exited = performance.now() - t;
		gateway = spawnGateway(); await gateway.ready; return { exitMs: Math.round(exited), listeningMs: Math.round(performance.now() - t) }; }
	if (name === "facts") return { stored: await stored(), prompts, texts };
	return { error: "unknown" };
}

const PAGE = String.raw`
const tab = await openTab(URL_); const say = (o) => console.log("R " + JSON.stringify(o));
const until = async (f, ms) => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) return null; await sleep(100); } };
const look = (t) => tab.evaluate((t) => ({ input: document.getElementById("input").value, connection: document.getElementById("conn-status").textContent,
	bubbles: [...document.querySelectorAll("#messages .msg")].filter((m) => m.textContent.includes(t)).length }), t);
const online = () => until(async () => /connected|연결됨/i.test((await look("-")).connection), 20000);
const ctl = (q) => tab.evaluate((q) => fetch("/__ctl/" + q).then((r) => r.json()), q);
const send = (t) => tab.evaluate((t) => { const i = document.getElementById("input"); i.value = t; i.dispatchEvent(new Event("input", { bubbles: true })); document.getElementById("send").click();
	return { inputRightAfter: i.value, connection: document.getElementById("conn-status").textContent }; }, t);
const has = async (t) => { const f = await ctl("facts"); return { storedInGateway: f.stored.filter((x) => x === t).length, reachedEngine: f.prompts.filter((x) => x.includes(t)).length, relay: f.texts.filter((x) => x.text === t).map((x) => x.relay) }; };
try { if (!await online()) throw new Error("page never connected: " + JSON.stringify(await look("-")));
BODY
} catch (e) { say({ failed: String(e) }); } finally { await closeTab(tab); }`;
const single = (arm: string) => `const t = "${scenario} text"; ${arm} say({ step: "sent", ...(await send(t)) }); await sleep(700); say({ step: "0.7 s later", ...(await look(t)) });
await sleep(1500); await online(); await sleep(1500); say({ step: "connected again", ...(await look(t)), ...(await has(t)) }); await sleep(10000); say({ step: "10 s after that", ...(await look(t)), ...(await has(t)) });
const shot = await tab.screenshot({ type: "jpeg", quality: 45 }); console.log("SHOT " + Buffer.from(shot).toString("base64"));`;
const burst = (lagMs: number) => `await ctl("lag/${lagMs}"); const b = await tab.evaluate(async () => { const i = document.getElementById("input"), s = document.getElementById("send"); const ch = new MessageChannel(); const turn = () => new Promise((r) => { ch.port1.onmessage = r; ch.port2.postMessage(0); });
	const restart = fetch("/__ctl/restart/400").then((r) => r.json()); const taken = []; const from = performance.now(); let next = from, n = 0; while (performance.now() - from < 1500) { await turn(); if (performance.now() < next) continue; next += 10; const t = "burst " + n++ + "."; i.value = t; s.click(); if (i.value === "") taken.push(t); else i.value = ""; }
	return { tried: n, taken, restart: await restart }; });
await ctl("lag/0"); await sleep(1800); await online(); await sleep(6000); const f = await ctl("facts"); const kept = new Set(f.stored); const lost = b.taken.filter((t) => !kept.has(t));
const shown = await tab.evaluate((lost) => lost.filter((t) => document.getElementById("messages").textContent.includes(t)).length, lost);
say({ step: "restart", lagMs: ${lagMs}, sentEveryMs: 10, tried: b.tried, takenByThePage: b.taken.length, storedInGateway: b.taken.length - lost.length, lost: lost.length, lostTexts: lost, lostTextsShown: shown, restart: b.restart, after: await look("burst") });`;
const bodies: Record<string, string> = { normal: single(""), cut: single(`await ctl("arm/drop");`), "answer-lost": single(`await ctl("arm/deliver");`), restart: burst(0), "restart-lag": burst(80),
	network: `const t = "network text"; say({ step: "network gone", ...(await ctl("network-gone")) }); say({ step: "sent", ...(await send(t)) }); for (const s of [5, 15, 30]) { await sleep(s === 5 ? 5000 : s === 15 ? 10000 : 15000); say({ step: s + " s later", ...(await look(t)) }); }
await ctl("old-path-closes"); await sleep(1800); await online(); await sleep(6000); say({ step: "connected again", ...(await look(t)), ...(await has(t)) });` };
try {
	gateway = spawnGateway(); await gateway.ready; await new Promise<void>((r) => relay.listen(0, "127.0.0.1", r)); const port = (relay.address() as net.AddressInfo).port;
	const code = PAGE.replace("URL_", JSON.stringify(`http://127.0.0.1:${port}/`)).replace("BODY", () => bodies[scenario]!);
	const aside = Bun.spawn(["aside", "repl", code], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [text, err] = await Promise.all([new Response(aside.stdout).text(), new Response(aside.stderr).text()]); await aside.exited;
	for (const line of text.split("\n")) { if (line.startsWith("SHOT ")) writeFileSync(join(import.meta.dir, `${scenario}.jpg`), Buffer.from(line.slice(5), "base64")); else if (line.trim()) console.log(line.slice(0, 1500)); }
	if (err.trim()) console.log("aside stderr: " + err.trim().slice(0, 600));
} finally {
	for (const l of links) { l.client.destroy(); l.up?.destroy(); } relay.close(); gateway!.proc.kill("SIGTERM"); await gateway!.proc.exited; engine.stop(true);
	const trash = Bun.spawnSync(["/usr/bin/trash", root]); out({ gatewayExited: true, homeMovedToTrash: trash.exitCode === 0 });
}

// Bug 979 (work de1a64fb), the real page in one background tab of `aside repl` against a real gateway in a home of its own. A relay
// in front of the gateway holds back only the answers of GET /api/memo, and serves web/memo.js as it was (BASE) or as it is in this
// tree. The page's clipboard is a stand-in, and nothing is selected or copied. Writes browser-checks.json beside this file.
// Run: bun run heavy test --clean-env -- bun .omo/evidence/web-memo-979-de1a64fb/browser-before-after.ts [folder for pictures]
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freePort, startQuestionGateway, startQuestionRpc, stopQuestionGateway } from "../../../test/contract/question-notifications.harness.ts";

const BASE = "74ef15784";
const pictures = process.argv[2];
const tree = join(import.meta.dir, "../../..");
const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-memo-979-browser-")));
process.env.ZIGMINI_LAUNCHD_PREFIX = "com.zigmini-memo979";
process.env.BUN_INSTALL = join(root, "bun");
const port = freePort();
console.log(JSON.stringify({ home: root.startsWith(realpathSync(tmpdir())) ? "a temporary folder" : "WRONG", port, launchd: process.env.ZIGMINI_LAUNCHD_PREFIX, bun: "a folder in that home" }));
if (port === 8700 || !root.startsWith(realpathSync(tmpdir()))) throw new Error("not isolated");

const gatewayUrl = `http://127.0.0.1:${port}`;
const save = (text: string) => fetch(`${gatewayUrl}/api/memo`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, clientId: "phone" }) }).then((r) => r.json());
const HEAD = `<head><script>localStorage.setItem("zgw.tour.done", "1");
Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {}, readText: async () => "" } });
const run = document.execCommand.bind(document); document.execCommand = (name, ...rest) => /copy|cut|paste/i.test(name) ? true : run(name, ...rest);</script>`;

function relay(memoJs: string | null) {
	let hold = false;
	let free = Promise.withResolvers<void>();
	const seen = { held: 0, puts: [] as string[] };
	const server = Bun.serve<{ up: WebSocket; wait: (string | Buffer)[] }>({
		hostname: "127.0.0.1", port: 0, idleTimeout: 120,
		async fetch(req, srv) {
			const url = new URL(req.url);
			if (url.pathname === "/ws") {
				const up = new WebSocket(`ws://127.0.0.1:${port}/ws`);
				return srv.upgrade(req, { data: { up, wait: [] } }) ? undefined : new Response("", { status: 426 });
			}
			if (url.pathname.startsWith("/__ctl/")) {
				const command = url.pathname.slice(7);
				if (command === "hold") { hold = true; free = Promise.withResolvers(); }
				if (command === "free") { hold = false; free.resolve(); }
				if (command === "phone") await save(url.searchParams.get("text")!);
				return Response.json({ ...seen, memo: await fetch(`${gatewayUrl}/api/memo`).then((r) => r.json()) });
			}
			if (memoJs !== null && url.pathname === "/memo.js") return new Response(memoJs, { headers: { "content-type": "text/javascript; charset=utf-8" } });
			const headers = new Headers(req.headers);
			headers.delete("host");
			headers.delete("accept-encoding");
			if (headers.has("origin")) headers.set("origin", gatewayUrl);
			if (headers.has("referer")) headers.set("referer", `${gatewayUrl}/`);
			const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer();
			const response = await fetch(gatewayUrl + url.pathname + url.search, { method: req.method, headers, body, redirect: "manual" });
			if (url.pathname === "/") return new Response((await response.text()).replace("<head>", HEAD), { headers: { "content-type": "text/html; charset=utf-8" } });
			if (url.pathname === "/api/memo") {
				const text = await response.text();
				if (req.method === "PUT") seen.puts.push((JSON.parse(text) as { text: string }).text);
				else if (hold) { seen.held += 1; await free.promise; }
				return new Response(text, { status: response.status, headers: { "content-type": "application/json" } });
			}
			const kept = new Headers(response.headers);
			kept.delete("content-encoding");
			kept.delete("content-length");
			return new Response(response.body, { status: response.status, headers: kept });
		},
		websocket: {
			open(ws) {
				const { up, wait } = ws.data;
				up.onmessage = (event) => ws.send(event.data as string);
				up.onclose = () => ws.close();
				const flush = () => { for (const message of wait.splice(0)) up.send(message as string); };
				if (up.readyState === WebSocket.OPEN) flush();
				else up.onopen = flush;
			},
			message(ws, message) {
				if (ws.data.up.readyState === WebSocket.OPEN) ws.data.up.send(message as string);
				else ws.data.wait.push(message);
			},
			close(ws) { ws.data.up.close(); },
		},
	});
	return server;
}

const PAGE = String.raw`
const tab = await openTab(URL_); const say = (o) => console.log("R " + JSON.stringify(o));
const until = async (f) => { const end = Date.now() + 15000; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error("timeout " + f); await sleep(50); } };
const ctl = (q) => tab.evaluate((q) => fetch("/__ctl/" + q).then((r) => r.json()), q);
const value = () => tab.evaluate(() => document.getElementById("memo-text").value);
const shot = async (name) => console.log("SHOT " + name + " " + Buffer.from(await tab.screenshot({ type: "jpeg", quality: 70 })).toString("base64"));
const saved = async (text) => { await until(async () => (await ctl("look")).puts.includes(text)); await sleep(100); };
const look = () => tab.evaluate(() => { const s = (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), c.fontSize, c.color, c.backgroundColor, c.opacity].join(" "); };
	return Object.fromEntries(["memo", "memo-text", "memo-add-image", "memo-copy", "memo-images", "memo-status", "memo-resize"].map((id) => [id, s(document.getElementById(id))])); });
const OLD = "지난주에 쓴 글";
try {
	await until(async () => (await value()) === OLD);
	await ctl("hold");
	await tab.locator("#toggle-memo").click();
	await until(async () => (await ctl("look")).held === 1);
	await sleep(400);
	say({ step: "memo open", focus: await tab.evaluate(() => document.activeElement.id), look: await look() });
	await tab.keyboard.press("Enter"); await tab.keyboard.type("방금 쓴 글");
	const typed = await value(); await sleep(1000);
	// The save is due 0.4 seconds after the last key. This says whether the browser lets it pass the read of the same address.
	const passed = (await ctl("look")).puts.length > 0;
	await ctl("free"); await saved(typed);
	const shown = await value(); say({ step: "the late answer of the read", typed, shown, kept: shown === typed, savePassedTheRead: passed }); await shot("late-read");
	await tab.keyboard.press("Enter"); await tab.keyboard.type("이어 쓴 글");
	const more = await value(); await saved(more); const { memo } = await ctl("look");
	say({ step: "writing on", gateway: memo.text, nothingLost: memo.text.includes("방금 쓴 글") });
	await tab.keyboard.press("ArrowLeft"); await tab.keyboard.press("ArrowLeft"); await tab.keyboard.type("가운데");
	const middle = await value(), at = () => tab.evaluate(() => { const t = document.getElementById("memo-text"); return [document.activeElement.id, t.selectionStart, t.selectionEnd]; });
	const was = await at(); await saved(middle); say({ step: "the cursor after a save", stays: JSON.stringify(await at()) === JSON.stringify(was), inTheMiddle: was[1] < middle.length });
	const from = Date.now(); await ctl("phone?text=" + encodeURIComponent("폰에서 고친 글")); await until(async () => (await value()) === "폰에서 고친 글");
	say({ step: "another device's change", shown: await value(), withinMs: Date.now() - from });
	await ctl("hold"); await tab.evaluate(() => { window.beforeReload = true; location.reload(); });
	await until(() => tab.evaluate(() => !window.beforeReload && Boolean(document.getElementById("memo-text")) && document.getElementById("memo").hidden === false));
	await until(async () => (await ctl("look")).held >= 2);
	await tab.evaluate(() => document.getElementById("memo-text").focus()); await tab.keyboard.type("읽기 전에 쓴 글"); await sleep(700);
	await ctl("free"); await until(async () => (await ctl("look")).memo.text.includes("읽기 전에 쓴 글")); await sleep(300);
	const first = await ctl("look"); say({ step: "written before the first read", gateway: first.memo.text, shown: await value(), nothingLost: first.memo.text.includes("폰에서 고친 글") && first.memo.text.includes("읽기 전에 쓴 글") });
	await shot("first-read");
} catch (e) { say({ failed: String(e), value: await value() }); await shot("failed"); } finally { await tab.evaluate(() => localStorage.clear()); await closeTab(tab); }`;

const rpc = startQuestionRpc();
let gateway: Awaited<ReturnType<typeof startQuestionGateway>> | null = null;
const results: Record<string, unknown[]> = {};
try {
	gateway = await startQuestionGateway(root, port, freePort(), rpc.url);
	const old = await Bun.$`git show ${BASE}:web/memo.js`.cwd(tree).text();
	for (const [name, code] of [["before", old], ["after", null]] as const) {
		await save("지난주에 쓴 글");
		const server = relay(code);
		const lines: unknown[] = results[name] = [];
		try {
			const aside = Bun.spawn(["aside", "repl", PAGE.replace("URL_", JSON.stringify(`http://127.0.0.1:${server.port}/`))], { stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 130_000 });
			const [text, err] = await Promise.all([new Response(aside.stdout).text(), new Response(aside.stderr).text()]);
			await aside.exited;
			for (const line of text.split("\n")) {
				const [, shot, data] = /^SHOT ([\w-]+) (.+)$/.exec(line) ?? [];
				if (shot) { if (pictures) writeFileSync(join(pictures, `${name}-${shot}.jpg`), Buffer.from(data!, "base64")); }
				else if (line.startsWith("R ")) lines.push(JSON.parse(line.slice(2)));
				else if (line.trim()) console.error(line.slice(0, 400));
			}
			if (err.trim()) console.error(`aside: ${err.trim().slice(0, 400)}`);
		} finally {
			server.stop(true);
		}
		console.log(name, JSON.stringify(lines, null, 1));
	}
	writeFileSync(join(import.meta.dir, "browser-checks.json"), `${JSON.stringify(results, null, "\t")}\n`);
} finally {
	await stopQuestionGateway(gateway);
	rpc.stop();
	rmSync(root, { recursive: true, force: true });
}

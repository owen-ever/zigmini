// Bug 717, web side: the real page in one background tab of `aside repl`, against a small server that serves web/ and answers
// the web socket by the wire contract. No gateway, engine or home folder is involved.
// usage: bun browser.ts   (writes waiting.jpg, failed.jpg and unknown.jpg beside this file)
import { writeFileSync } from "node:fs";
import { join, normalize } from "node:path";

const web = join(import.meta.dir, "../../../../web");
const stored: { seq: number; data: { text: string }; id: string }[] = [];
const received: { text: string; id: string | null }[] = [];
/** The ids in the order they first came, so that the output shows which sends share one. */
const ids: string[] = [];
const label = (id?: string): string | null => {
	if (!id) return null;
	if (!ids.includes(id)) ids.push(id);
	return `id${ids.indexOf(id) + 1}`;
};
const sockets = new Set<Bun.ServerWebSocket<unknown>>();
let swallow = false, receipts = true, seq = 100;
const server = Bun.serve({
	port: 0, hostname: "127.0.0.1",
	async fetch(req, srv) {
		const { pathname } = new URL(req.url);
		if (pathname === "/ws") return srv.upgrade(req) ? undefined : new Response("", { status: 426 });
		if (pathname.startsWith("/__ctl/")) {
			const command = pathname.slice(7);
			if (command === "swallow") swallow = true;
			if (command === "heal") swallow = false;
			if (command === "old") receipts = false;
			if (command === "cut") for (const ws of sockets) ws.terminate();
			return Response.json({ stored: stored.map((m) => m.data.text), received });
		}
		if (pathname === "/api/settings/language") return Response.json({ language: "ko" });
		if (pathname === "/api/device/status") return Response.json({ state: "trusted" });
		if (pathname.startsWith("/api/")) return Response.json({ error: "not_found" }, { status: 404 });
		// The first-run tour would cover the chat.
		if (pathname === "/") return new Response((await Bun.file(join(web, "index.html")).text()).replace("<head>", '<head><script>localStorage.setItem("zgw.tour.done", "1")</script>'), { headers: { "content-type": "text/html; charset=utf-8" } });
		const file = Bun.file(normalize(join(web, pathname)));
		return await file.exists() ? new Response(file) : new Response("", { status: 404 });
	},
	websocket: {
		open(ws) { sockets.add(ws); },
		close(ws) { sockets.delete(ws); },
		message(ws, raw) {
			const f = JSON.parse(String(raw));
			const answer = (frame: unknown) => ws.send(JSON.stringify(frame));
			if (f.type === "hello") answer({ type: "state.snapshot", data: { conversations: [{ id: "main", title: "main" }], approvals: [], omo: "ready", capabilities: { sendModes: 1, ...(receipts ? { textReceipts: 1 } : {}) } } });
			if (f.type === "history.get") answer({ type: "history", data: { conv: f.conv, mode: f.after === undefined ? "latest" : "after", hasMore: false,
				events: stored.filter((m) => m.seq > (f.after ?? 0)).map((m) => ({ type: "message.user", conv: "main", seq: m.seq, ts: new Date().toISOString(), data: m.data })) } });
			if (f.type !== "input.text") return;
			const { submissionId: id, ...data } = f.data;
			received.push({ text: `${data.text}${swallow ? " (swallowed)" : ""}`, id: label(id) });
			if (swallow) return;
			if (data.text.startsWith("거절")) return answer({ type: "error", conv: "main", data: { message: "시험용 거절", submissionId: id } });
			let message = id ? stored.find((m) => m.id === id) : undefined;
			const fresh = !message;
			if (!message) stored.push(message = { seq: ++seq, data, id });
			if (id) answer({ type: "input.receipt", conv: "main", data: { submissionId: id, state: "stored", messageSeq: message.seq } });
			if (fresh) answer({ type: "message.user", conv: "main", seq: message.seq, ts: new Date().toISOString(), data: f.data });
		},
	},
});

const PAGE = String.raw`
const tab = await openTab(URL_); const say = (o) => console.log("R " + JSON.stringify(o));
const until = async (f) => { const end = Date.now() + 20000; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error("timeout " + f); await sleep(100); } };
const look = () => tab.evaluate(() => ({ online: /연결됨|connected/i.test(document.getElementById("conn-status")?.textContent), input: document.getElementById("input")?.value,
	last: document.getElementById("messages")?.lastElementChild?.className, rows: [...document.querySelectorAll("#messages .msg")].map((m) => [m.querySelector(".msg-text").textContent.trim(),
	m.closest(".outbox") ? m.querySelector(".msg-tag").textContent : "stored", [...m.querySelectorAll(".outbox-actions button")].map((b) => b.textContent + " " + Math.round(b.getBoundingClientRect().height) + "px")]) }));
const ctl = (q) => tab.evaluate((q) => fetch("/__ctl/" + q).then((r) => r.json()), q);
const type = (t) => tab.evaluate((t) => { const i = document.getElementById("input"); i.value = t; i.dispatchEvent(new Event("input", { bubbles: true })); document.getElementById("send").click(); }, t);
const shot = async (name) => console.log("SHOT " + name + " " + Buffer.from(await tab.screenshot({ type: "jpeg", quality: 60 })).toString("base64"));
const waiting = async (n) => until(async () => { const l = await look(); return l.online && l.rows.filter((r) => r[1] !== "stored").length === n ? l : null; });
try {
	await until(async () => (await look()).online);
	await type("먼저 저장된 글"); say({ step: "normal", ...(await waiting(0)) });
	await ctl("swallow"); await type("끊기기 직전에 보낸 글"); await type("바로 뒤에 쓴 글"); say({ step: "waiting", ...(await waiting(2)) }); await shot("waiting");
	await ctl("heal"); await ctl("cut"); say({ step: "reconnected", ...(await waiting(0)) });
	await ctl("swallow"); await type("소리 없이 끊긴 길"); const from = Date.now(); await waiting(1); await ctl("heal");
	const silent = await waiting(0); say({ step: "silent path", seconds: Math.round((Date.now() - from) / 1000), rows: silent.rows.length });
	const saved = () => tab.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("zgw.outbox.")).length);
	await ctl("swallow"); await type("새로 고침 전 첫째"); await type("새로 고침 전 둘째"); await waiting(2); say({ step: "before reload", savedCopies: await saved() });
	await tab.evaluate(() => { window.beforeReload = true; location.reload(); });
	await until(() => tab.evaluate(() => !window.beforeReload && document.querySelectorAll(".outbox .msg").length === 2)); say({ step: "reloaded, still swallowed", ...(await look()), savedCopies: await saved() });
	await ctl("heal"); await ctl("cut"); say({ step: "reload delivered", ...(await waiting(0)), savedCopies: await saved() });
	await type("거절될 글"); await until(async () => (await look()).rows.some((r) => r[2].length)); say({ step: "refused", ...(await look()) }); await shot("failed");
	await tab.evaluate(() => [...document.querySelectorAll(".outbox-actions button")].at(-1).click()); say({ step: "removed", ...(await waiting(0)), focus: await tab.evaluate(() => document.activeElement.id) });
	await ctl("swallow"); await type("옛 게이트웨이로 바뀜"); await waiting(1); await ctl("old"); await ctl("heal"); await ctl("cut");
	await until(async () => (await look()).rows.some((r) => r[2].length)); say({ step: "old gateway", ...(await look()) }); await shot("unknown");
	say({ step: "gateway", ...(await ctl("facts")) });
} catch (e) { say({ failed: String(e), ...(await look()), page: await tab.evaluate(() => document.documentElement.outerHTML.slice(0, 300)) }); } finally { await tab.evaluate(() => localStorage.clear()); await closeTab(tab); }`;
try {
	const aside = Bun.spawn(["aside", "repl", PAGE.replace("URL_", JSON.stringify(`http://127.0.0.1:${server.port}/`))], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [text, err] = await Promise.all([new Response(aside.stdout).text(), new Response(aside.stderr).text()]);
	await aside.exited;
	for (const line of text.split("\n")) {
		const [, name, data] = /^SHOT (\w+) (.+)$/.exec(line) ?? [];
		if (name) writeFileSync(join(import.meta.dir, `${name}.jpg`), Buffer.from(data!, "base64"));
		else if (line.startsWith("R ")) console.log(line.slice(2));
		else if (line.trim()) console.error(line.slice(0, 400));
	}
	if (err.trim()) console.log(`aside stderr: ${err.trim().slice(0, 400)}`);
} finally {
	server.stop(true);
}

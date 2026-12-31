// Improvement 996 (work f264ccd4): the bookmark on the real page against a real gateway in a home of its own, with 3,000 invented
// records in main's chat. The same steps run in one background tab of `aside repl`, or in an owned headless Chrome.
// Run: bun run heavy test --clean-env -- bun .omo/evidence/chat-bookmark-f264ccd4/web/bookmark-web.ts <aside | chrome>
// Writes checks-<engine>.json and the pictures beside this file. A relay in front of the gateway puts the look of each step into the page,
// takes the clipboard away from it, counts its requests for older messages and lets the invented agent answer.
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../../../../src/store.ts";
import { connectSocket, freePort, startQuestionGateway, startQuestionRpc, stopQuestionGateway } from "../../../../test/contract/question-notifications.harness.ts";

const engine = process.argv[2];
if (engine !== "aside" && engine !== "chrome") throw new Error("usage: bookmark-web.ts <aside | chrome>");
const temp = realpathSync(tmpdir());
const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-bookmark-f264ccd4-")));
process.env.ZIGMINI_LAUNCHD_PREFIX = "com.zigmini-f264ccd4";
process.env.BUN_INSTALL = join(root, "bun");
const port = freePort();
console.log(JSON.stringify({ home: root.startsWith(temp) ? "a temporary folder" : "WRONG", port, launchd: process.env.ZIGMINI_LAUNCHD_PREFIX, bun: "a folder in that home" }));
if (port === 8700 || !root.startsWith(temp)) throw new Error("not isolated");

/** The messages the steps go to. Every answer has two messages, and the later one has no heading of its own. */
const at = { old: 0, mine: 0, answer: 0, later: 0, nearMine: 0, near: 0, nearLater: 0, last: 0 };
{
	const store = new Store(join(root, "data"));
	for (let group = 0; group < 300; group++) {
		const mine = store.appendEvent("main", "message.user", { text: `${group + 1}번째 질문입니다. 이 폴더의 사진을 찍은 날짜별로 나눠 줄 수 있어요?`, src: { type: "web" }, trust: "owner" }).seq;
		for (let step = 0; step < 7; step++) store.appendEvent("main", "progress.update", { itemId: `p${group}-${step}`, kind: "read", status: "completed", summary: `사진 ${step + 1}의 날짜 확인` });
		const first = store.appendEvent("main", "message.final", { itemId: `a${group}`, text: `${group + 1}번째 답입니다. **폴더 ${group + 1}**의 사진을 날짜별로 나눴습니다.\n\n- 첫째 날: 48장\n- 둘째 날: 61장\n\n겹친 사진 3장은 그대로 두었습니다. 지우려면 말씀해 주세요.` }).seq;
		const second = store.appendEvent("main", "message.final", { itemId: `b${group}`, text: `폴더 ${group + 1}의 이름도 날짜로 바꿨습니다. 다음 폴더로 넘어가겠습니다.` }).seq;
		if (group === 20) at.old = first;
		if (group === 298) Object.assign(at, { mine, answer: first, later: second });
		if (group === 299) Object.assign(at, { nearMine: mine, near: first, nearLater: second });
	}
	store.close();
}

const gatewayUrl = `http://127.0.0.1:${port}`;
const rpc = startQuestionRpc();
let gateway: Awaited<ReturnType<typeof startQuestionGateway>> | null = null;
let control: Awaited<ReturnType<typeof connectSocket>> | null = null;
let answers = 0;
const look = { theme: "light", lite: "0" };
const asked: number[] = [];

const put = (path: string, body: object) => fetch(gatewayUrl + path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.status);
/** The agent writes one more answer, in pieces, and the gateway has stored it. */
async function answer(): Promise<void> {
	const text = `새로 온 답 ${++answers}입니다. 폴더 하나를 더 끝냈습니다.\n\n남은 폴더도 이어서 정리하겠습니다.`;
	const stored = control!.wait("the new answer", (event) => event.type === "message.final" && (event.data as { text: string }).text === text, control!.events.length);
	rpc.emitEvent({ type: "message_start", message: { role: "assistant" } });
	for (const piece of text.match(/.{1,12}/gs)!) rpc.emitEvent({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: piece } });
	rpc.emitEvent({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text }], stopReason: "stop" } });
	await stored;
}

const head = () => `<head><script>localStorage.setItem("zgw.tour.done", "1"); localStorage.setItem("zgw.clap.enabled", "0"); localStorage.setItem("zgw.theme", "${look.theme}"); localStorage.setItem("zgw.lite", "${look.lite}");
Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {}, readText: async () => "" } });
const run = document.execCommand.bind(document); document.execCommand = (name, ...rest) => /copy|cut|paste/i.test(name) ? true : run(name, ...rest);</script>`;

const relay = Bun.serve<{ up: WebSocket; wait: (string | Buffer)[] }>({
	hostname: "127.0.0.1", port: 0, idleTimeout: 120,
	async fetch(req, srv) {
		const url = new URL(req.url);
		if (url.pathname === "/ws") return srv.upgrade(req, { data: { up: new WebSocket(`ws://127.0.0.1:${port}/ws`), wait: [] } }) ? undefined : new Response("", { status: 426 });
		if (url.pathname.startsWith("/__ctl/")) {
			const value = url.searchParams.get("value") ?? "";
			switch (url.pathname.slice(7)) {
				case "answer": await answer(); break;
				case "mark": await put("/api/bookmark", { seq: value === "" ? null : Number(value) }); break;
				case "look": [look.theme, look.lite] = value.split(",") as [string, string]; break;
				case "language": await put("/api/settings/language", { language: value }); break;
				case "asked": return Response.json(asked.splice(0));
			}
			return Response.json(at);
		}
		const headers = new Headers(req.headers);
		for (const name of ["host", "accept-encoding"]) headers.delete(name);
		if (headers.has("origin")) headers.set("origin", gatewayUrl);
		if (headers.has("referer")) headers.set("referer", `${gatewayUrl}/`);
		const response = await fetch(gatewayUrl + url.pathname + url.search, { method: req.method, headers, body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(), redirect: "manual" });
		if (url.pathname === "/") return new Response((await response.text()).replace("<head>", head()), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
		const kept = new Headers(response.headers);
		for (const name of ["content-encoding", "content-length"]) kept.delete(name);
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
			const frame = JSON.parse(String(message)) as { type?: string; before?: number; limit?: number };
			if (frame.type === "history.get" && frame.before !== undefined) asked.push(frame.limit!);
			if (ws.data.up.readyState === WebSocket.OPEN) ws.data.up.send(message as string);
			else ws.data.wait.push(message);
		},
		close(ws) { ws.data.up.close(); },
	},
});
const pageUrl = `http://127.0.0.1:${relay.port}/`;

// Everything below runs with these names: ev(text of an expression), click(selector), hover(selector), size(width, height), shot(name),
// open(), ctl(command, value), until(text of an expression), say(record).
const STEPS = String.raw`
const row = (seq) => '.msg[data-ref-seq="' + seq + '"]';
const button = (seq) => row(seq) + ' .msg-mark-btn';
const PLACES = '(() => { const b = (s) => { const e = document.querySelector(s); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), Math.round(r.left), Math.round(r.right)]; }; return { mark: b("#nav-mark"), prev: b("#nav-prev"), next: b("#nav-next") }; })()';
const TOP = (seq) => '(() => { const l = document.getElementById("messages"), r = document.querySelector(\'' + row(seq) + '\'); return r ? Math.round(r.getBoundingClientRect().top - l.getBoundingClientRect().top) : null; })()';
const LIST = '(() => { const l = document.getElementById("messages"); return { top: Math.round(l.scrollTop), fromEnd: Math.round(l.scrollHeight - l.scrollTop - l.clientHeight), rows: l.querySelectorAll(".msg").length }; })()';
const MARKED = '[...document.querySelectorAll(".bookmarked")].map((r) => Number(r.dataset.refSeq))';
const END = '(() => { const l = document.getElementById("messages"); l.scrollTop = l.scrollHeight; })()';
const ROOM = '(() => { const rows = [...document.querySelectorAll("#messages .msg")].filter((r) => r.getClientRects().length); return Math.round(document.getElementById("nav-mark").getBoundingClientRect().top - rows.at(-1).getBoundingClientRect().bottom); })()';
const at = await ctl("look", "light,0");
const load = async (theme, lite) => { await ctl("look", theme + "," + lite); await open(); await until('document.querySelector(\'' + row(at.last) + '\') !== null && document.getElementById("messages").clientHeight > 0'); };
const BEHIND = '(() => { const l = document.getElementById("messages"), b = document.getElementById("nav-mark").getBoundingClientRect(), times = [...l.querySelectorAll(".msg.mine .msg-time")], t = times[Math.floor(times.length / 2)], middle = (r) => (r.top + r.bottom) / 2; l.scrollTop += middle(t.getBoundingClientRect()) - middle(b); const r = t.getBoundingClientRect(); return { off: Math.round(middle(r) - middle(b)), behind: r.right > b.left && r.left < b.right }; })()';
const COLOURS = '["#nav-mark > .i", ".bookmarked .msg-mark-btn > .i"].map((s) => getComputedStyle(document.querySelector(s)).backgroundColor)';
const sameColour = async (where) => { const colours = await ev(COLOURS); say({ step: where + ": the button to the bookmark has the colour of the mark on the message", pass: colours[0] === colours[1], colours }); };
const wordsBehind = async (name, theme) => { await load(theme, "0"); await shows(); await click("#nav-mark"); await until(TOP(at.old) + " !== null && Math.abs(" + TOP(at.old) + ") < 80"); await hover("#input"); const put = await ev(BEHIND); await pause(); say({ step: name + ", " + theme + ": the time of a message stands right behind the button to the bookmark, for the picture", pass: Math.abs(put.off) <= 1 && put.behind, put }); await shot("behind-" + name + "-" + theme); await sameColour(name + ", " + theme); };
const later = async (count) => { for (let i = 0; i < count; i++) await ctl("answer"); };

const shows = () => until('document.getElementById("nav-mark").getClientRects().length > 0 && document.getElementById("nav-mark").getAnimations().length === 0');

await size(1440, 900); await load("light", "0");
const near = [at.near, at.nearLater, at.nearMine, at.last], tops = async () => { const all = [(await ev(LIST)).top]; for (const seq of near) all.push(await ev(TOP(seq))); return all; };
const began = await tops(), atEnd = (await ev(LIST)).fromEnd, moves = [], covers = [];
for (const seq of near) { await hover(row(seq)); await click(button(seq)); await until(MARKED + "[0] === " + seq); await shows(); await pause(); moves.push(Math.max(...(await tops()).map((top, i) => Math.abs(top - began[i])))); covers.push(await ev(ROOM)); if (seq === at.near) { await hover("#input"); await shot("end-light-1-just-marked"); } }
say({ step: "at the very end of the chat no word moves when a message is marked: an answer, its later row, two of mine", pass: atEnd < 1 && moves.every((move) => move === 0), moves, roomOverTheButtons: covers });
await ev(END); await until(LIST + ".fromEnd < 1"); await pause(); await hover("#input");
say({ step: "scrolled to the end again, the last message ends above the three buttons", pass: await ev(ROOM) >= 0, room: await ev(ROOM) });
await shot("end-light-2-scrolled-down");
await ctl("mark", ""); await until('document.getElementById("nav-mark").getClientRects().length === 0'); await pause(); await ev(END); await pause();
await hover(row(at.near)); await click(button(at.near)); await shows(); await later(1); await until('document.querySelectorAll("#messages .msg").length > 0 && ' + LIST + ".fromEnd < 1"); await pause();
say({ step: "marked at the end, the chat still follows: the next answer comes above the three buttons", pass: await ev(ROOM) >= 0 && (await ev(LIST)).fromEnd < 1, room: await ev(ROOM) });
await ctl("mark", ""); await until('document.getElementById("nav-mark").getClientRects().length === 0');

await load("light", "0");
const before = await ev(PLACES);
await hover(row(at.answer)); await shot("wide-light-1-pointer");
await click(button(at.answer)); await until(MARKED + ".length === 1");
await shows();
const after = await ev(PLACES);
say({ step: "a press marks the message, and the button to it comes over the two others", pass: before.mark === null && after.mark !== null && after.mark[1] <= after.prev[0] && JSON.stringify([before.prev, before.next]) === JSON.stringify([after.prev, after.next]) && JSON.stringify(await ev(MARKED)) === JSON.stringify([at.answer]), before, after });
await shot("wide-light-2-marked");
await hover(row(at.mine)); await click(button(at.mine)); await until(MARKED + "[0] === " + at.mine);
say({ step: "another message takes the bookmark over", pass: (await ev(MARKED)).length === 1 });
await shot("wide-light-3-mine");
await hover(row(at.later)); await click(button(at.later)); await until(MARKED + "[0] === " + at.later); await hover("#input"); await shot("wide-light-4-later-row");
const apart = await ev('(() => { const r = document.querySelector(\'' + row(at.later) + '\'), b = r.querySelector(".msg-mark-btn").getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(r.querySelector(".msg-text")); const lines = [...range.getClientRects()], hidden = [...r.querySelectorAll(".msg-head > :not(.msg-mark-btn)")].every((e) => getComputedStyle(e).visibility === "hidden"); return { gap: Math.round(b.left - r.querySelector(".msg-text").getBoundingClientRect().right), over: lines.some((l) => l.right > b.left && l.bottom > b.top && l.top < b.bottom), hidden }; })()');
say({ step: "on a later row of an answer the mark stands alone beside the words", pass: !apart.over && apart.gap >= 0 && apart.hidden, apart });
await hover(row(at.later));
await click(button(at.later)); await until(MARKED + ".length === 0");
say({ step: "a second press removes it, and the button goes", pass: await until('document.getElementById("nav-mark").getClientRects().length === 0') === true });

await ctl("mark", at.old); await until('document.getElementById("nav-mark").getClientRects().length > 0');
await ctl("asked");
const loaded = await ev(LIST), start = Date.now();
await click("#nav-mark"); await until(TOP(at.old) + " !== null && Math.abs(" + TOP(at.old) + ") < 80");
const took = Date.now() - start, pages = await ctl("asked"), there = await ev(LIST);
say({ step: "a bookmark from another device, older than what is loaded: the jump loads back to it", pass: (await ev(MARKED))[0] === at.old && there.rows > loaded.rows && pages.length >= 3, tookMs: took, pages, rows: [loaded.rows, there.rows], fromTop: await ev(TOP(at.old)) });
await hover("#input"); await shot("wide-light-5-old");
const stood = await ev(TOP(at.old)); await later(3); await until('document.getElementById("nav-next").classList.contains("unread")');
say({ step: "three new answers leave the list there, and the button down says so", pass: Math.abs(await ev(TOP(at.old)) - stood) < 2 && (await ev(LIST)).fromEnd > 1000, moved: await ev(TOP(at.old)) - stood });

await ev(END); await until(LIST + ".fromEnd < 2"); await pause(); await later(2); await until(LIST + ".fromEnd < 2");
say({ step: "back at the end by hand, the chat follows new answers again", pass: (await ev(LIST)).fromEnd < 2 });
const newest = await ev('Number([...document.querySelectorAll("#messages .msg[data-ref-seq]")].at(-1).dataset.refSeq)');
await ctl("mark", newest); await until(MARKED + "[0] === " + newest);
say({ step: "with the third button the last message still ends above all of them", pass: await ev(ROOM) >= 0, room: await ev(ROOM) });
await click("#nav-mark"); await pause(); const low = await ev(TOP(newest)); await later(2);
await until('[...document.querySelectorAll("#messages .msg[data-ref-seq]")].at(-1).dataset.refSeq !== "' + newest + '"'); await pause();
say({ step: "a jump to the last message stays there too when new ones come", pass: Math.abs(await ev(TOP(newest)) - low) < 2, moved: await ev(TOP(newest)) - low });

await ctl("mark", at.old); await load("dark", "0"); await until('document.getElementById("nav-mark").getClientRects().length > 0');
say({ step: "after a reload the page still has the bookmark", pass: true });
await click("#nav-mark"); await until(TOP(at.old) + " !== null && Math.abs(" + TOP(at.old) + ") < 80"); await hover("#input"); await shot("wide-dark-1-old");
for (const theme of ["light", "dark"]) await wordsBehind("wide", theme);

await size(390, 844); await load("dark", "0"); await shows(); await shot("narrow-dark-1-end");
say({ step: "narrow: the last message ends above the three buttons, each 44px", pass: await ev(ROOM) >= 0 && await ev('["nav-mark","nav-prev","nav-next"].every((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.width >= 44 && r.height >= 44; })'), room: await ev(ROOM) });
await click("#nav-mark"); await until(TOP(at.old) + " !== null && Math.abs(" + TOP(at.old) + ") < 80"); await pause(); await shot("narrow-dark-2-old");
for (const theme of ["light", "dark"]) await wordsBehind("narrow", theme);
await ctl("mark", at.mine); await load("light", "0"); await until('document.getElementById("nav-mark").getClientRects().length > 0');
await click("#nav-mark"); await until(TOP(at.mine) + " !== null"); await pause(); await shot("narrow-light-1-mine");
const press = await ev('(() => { const r = document.querySelector(".bookmarked .msg-mark-btn").getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })()');
const wide = await ev('document.documentElement.scrollWidth <= innerWidth');
say({ step: "narrow: the bookmark of my own message is 44px and nothing is wider than the screen", pass: press[0] >= 44 && press[1] >= 44 && wide, press });
await ctl("mark", at.later); await until(MARKED + "[0] === " + at.later); await pause(); await shot("narrow-light-2-later-row");

const SPEED = 'getComputedStyle(document.getElementById("nav-mark")).transitionDuration.split(",").map(parseFloat)';
const glides = await ev(SPEED); await load("light", "1"); const still = await ev(SPEED);
say({ step: "the button glides in, and with low-spec it is there at once", pass: glides.some((s) => s > 0) && still.every((s) => s === 0), glides, still });
await until('document.getElementById("nav-mark").getClientRects().length > 0'); await size(1440, 900); await pause(); await shot("wide-light-6-lite"); await sameColour("low-spec");
await ctl("language", "en"); await load("light", "0"); await until('document.getElementById("nav-mark").getAttribute("aria-label") === "To the bookmarked message"');
await hover(row(at.answer)); await shot("wide-light-7-english");
say({ step: "English words", pass: await ev('(() => { const b = document.querySelector(\'' + button(at.answer) + '\'); return [b.getAttribute("aria-label"), b.getAttribute("aria-description")].join(" | "); })()') === "Bookmark | Bookmark this message. There's only one, so it takes the place of the last one.", said: await ev('document.querySelector(\'' + button(at.answer) + '\').outerHTML'), errors: await ev("window.__errors ?? null") });
`;

const results: { step?: string; pass?: boolean }[] = [];
const picture = (name: string, data: string) => writeFileSync(join(import.meta.dir, `${name}.jpg`), Buffer.from(data, "base64"));
const say = (record: { step?: string; pass?: boolean }) => { results.push(record); console.log(`${record.pass ? "PASS" : "FAIL"} ${JSON.stringify(record)}`); };

async function inAside(): Promise<void> {
	const code = `const tab = await openTab(${JSON.stringify(pageUrl)});
const say = (o) => console.log("R " + JSON.stringify(o)); const ev = (text) => tab.evaluate((text) => (0, eval)(text), text);
const until = async (text) => { const end = Date.now() + 20000; for (;;) { let v = null; try { v = await ev(text); } catch {} if (v) return v; if (Date.now() > end) throw new Error("never seen: " + text.slice(0, 160)); await sleep(50); } };
const ctl = (command, value = "") => tab.evaluate((path) => fetch(path).then((r) => r.json()), "/__ctl/" + command + "?value=" + encodeURIComponent(value));
const click = (selector) => tab.locator(selector).click(); const hover = (selector) => tab.locator(selector).hover();
const size = (width, height) => tab.setViewportSize({ width, height }); const open = async () => { await tab.goto(${JSON.stringify(pageUrl)}); };
const shot = async (name) => console.log("SHOT " + name + " " + Buffer.from(await tab.screenshot({ type: "jpeg", quality: 80 })).toString("base64"));
const pause = () => tab.evaluate(() => new Promise((ok) => { const over = setTimeout(() => ok(false), 1000); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(over); ok(true); })); })).then((drawn) => { if (!drawn) throw new Error("the background tab draws no frames"); });
try { ${STEPS} } catch (e) { say({ step: "stopped", pass: false, why: String(e.message ?? e) }); try { await shot("stopped"); } catch {} } finally { await tab.evaluate(() => localStorage.clear()); await tab.setViewportSize({ width: 1440, height: 900 }); await closeTab(tab); }`;
	const aside = Bun.spawn(["aside", "repl", code], { stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 130_000 });
	const [text, err] = await Promise.all([new Response(aside.stdout).text(), new Response(aside.stderr).text()]);
	await aside.exited;
	for (const line of text.split("\n")) {
		const [, name, data] = /^SHOT ([\w-]+) (.+)$/.exec(line) ?? [];
		if (name) picture(name, data!);
		else if (line.startsWith("R ")) say(JSON.parse(line.slice(2)));
	}
	if (err.trim()) console.error(`aside: ${err.trim().replaceAll(/\S+@\S+/g, "<account>").slice(0, 400)}`);
}

async function inChrome(): Promise<void> {
	const profile = join(root, "chrome");
	const chrome = Bun.spawn(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking",
		"--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdout: "ignore", stderr: "ignore" });
	try {
		const file = join(profile, "DevToolsActivePort");
		for (let i = 0; i < 200 && !existsSync(file); i++) await Bun.sleep(50);
		const [debug, path] = (await Bun.file(file).text()).trim().split("\n");
		const socket = new WebSocket(`ws://127.0.0.1:${debug}${path}`);
		await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
		let id = 0;
		const waiting = new Map<number, (message: any) => void>();
		socket.onmessage = (event) => { const message = JSON.parse(String(event.data)); waiting.get(message.id)?.(message); waiting.delete(message.id); };
		const call = (method: string, params: object = {}, sessionId?: string) => new Promise<any>((ok, no) => { waiting.set(++id, (m) => (m.error ? no(new Error(`${method}: ${m.error.message}`)) : ok(m.result))); socket.send(JSON.stringify({ id, method, params, sessionId })); });
		const { targetId } = await call("Target.createTarget", { url: "about:blank" });
		const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
		const page = (method: string, params: object = {}) => call(method, params, sessionId);
		const ev = async (expression: string) => { const r = await page("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
		const until = async (text: string) => { const seen = await ev(`new Promise((ok) => { const end = performance.now() + 20000; const look = () => { let v = null; try { v = (${text}); } catch {} if (v || performance.now() > end) ok(v || null); else setTimeout(look, 30); }; look(); })`); if (seen === null) throw new Error(`never seen: ${text.slice(0, 160)}`); return seen; };
		const move = async (selector: string) => {
			const spot = await until(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const b = e.getBoundingClientRect(), l = document.getElementById("messages").getBoundingClientRect(); if (document.getElementById("messages").contains(e) && (b.top < l.top || b.bottom > l.bottom)) { e.scrollIntoView({ block: "center" }); return null; } return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
			await page("Input.dispatchMouseEvent", { type: "mouseMoved", x: spot[0], y: spot[1] });
			return spot as [number, number];
		};
		const click = async (selector: string) => { const [x, y] = await move(selector); for (const type of ["mousePressed", "mouseReleased"]) await page("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
		await page("Page.enable");
		await page("Page.addScriptToEvaluateOnNewDocument", { source: `window.__errors = []; for (const type of ["error", "unhandledrejection"]) addEventListener(type, (ev) => window.__errors.push(String(ev.reason?.stack ?? ev.message)));` });
		const AsyncFunction = (async () => {}).constructor as new (...names: string[]) => (...values: unknown[]) => Promise<void>;
		const names = {
			ev, until, click, hover: move, say,
			ctl: (command: string, value: string | number = "") => fetch(`${pageUrl}__ctl/${command}?value=${encodeURIComponent(value)}`).then((r) => r.json()),
			size: (width: number, height: number) => page("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }),
			open: async () => { await page("Page.navigate", { url: pageUrl }); await until('document.readyState === "complete"'); },
			shot: async (name: string) => picture(name, (await page("Page.captureScreenshot", { format: "jpeg", quality: 80 })).data),
			pause: () => ev("new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))"),
		};
		await new AsyncFunction(...Object.keys(names), STEPS)(...Object.values(names)).catch(async (error: Error) => { say({ step: `stopped: ${error.message}`, pass: false }); await names.shot("stopped"); });
		socket.close();
	} finally {
		chrome.kill();
		await chrome.exited;
	}
}

try {
	gateway = await startQuestionGateway(root, port, freePort(), rpc.url);
	control = await connectSocket(`ws://127.0.0.1:${port}/ws`);
	control.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev" } }));
	await control.wait("the snapshot", (event) => event.type === "state.snapshot");
	await put("/api/settings/language", { language: "ko" });
	// The invented engine answers only in a session that is open, and the first text opens it.
	control.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "남은 폴더도 정리해 주세요." } }));
	await control.wait("the session", (event) => event.type === "conversation.thread");
	at.last = (await control.wait("my text", (event) => event.type === "message.user")).seq!;
	await (engine === "aside" ? inAside() : inChrome());
	writeFileSync(join(import.meta.dir, `checks-${engine}.json`), `${JSON.stringify(results, null, "\t")}\n`);
	console.log(`BOOKMARK_WEB ${engine} ${results.filter((record) => record.pass).length}/${results.length}`);
} finally {
	relay.stop(true);
	await control?.close();
	await stopQuestionGateway(gateway);
	rpc.stop();
	rmSync(root, { recursive: true, force: true });
	console.log("BOOKMARK_WEB_CLEANED");
}
process.exit(results.length > 0 && results.every((record) => record.pass) ? 0 : 1);

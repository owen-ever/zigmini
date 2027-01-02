// Bug 1105 (work 585951c5): every kind of message in main's chat on the real page, against a real gateway in a home of its own. For each
// one: is a bookmark button there and seen, does a press mark it, does the mark stay, does the button over ▲ lead back, does a press remove it.
// Run: bun run heavy test --clean-env -- bun .omo/evidence/bookmark-both-585951c5/web/kinds-web.ts <aside | chrome> <wide | narrow | phone | tablet> <label> <folder for the pictures>
// wide and narrow have a mouse, phone and tablet have only a finger (Chrome alone can play that). Writes <label>-<part>.json beside this file.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as StoreModule from "../../../../src/store.ts";
import type * as Harness from "../../../../test/contract/question-notifications.harness.ts";

const [engine, part, label, pictures] = process.argv.slice(2) as [string, string, string, string];
// "before" runs the code as it was, from a worktree of 7f45a1c98 beside this one.
const repo = join(import.meta.dir, "../../../..");
const tree = label === "before" ? join(repo, "..", "bookmark-both-base-585951c5") : repo;
const { Store } = await import(join(tree, "src/store.ts")) as typeof StoreModule;
const { connectSocket, freePort, startQuestionGateway, startQuestionRpc, stopQuestionGateway } = await import(join(tree, "test/contract/question-notifications.harness.ts")) as typeof Harness;
const VIEWS = { wide: [1440, 900, false], narrow: [390, 844, false], phone: [390, 844, true], tablet: [932, 927, true] } as const;
const view = VIEWS[part as keyof typeof VIEWS];
if ((engine !== "aside" && engine !== "chrome") || !view || !label || !pictures) throw new Error("usage: kinds-web.ts <aside | chrome> <wide | narrow | phone | tablet> <label> <folder>");
const [width, height, touch] = view;
if (touch && engine !== "chrome") throw new Error("only Chrome plays a finger");
mkdirSync(pictures, { recursive: true });
const temp = realpathSync(tmpdir());
const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-kinds-585951c5-")));
process.env.ZIGMINI_LAUNCHD_PREFIX = "com.zigmini-585951c5";
process.env.BUN_INSTALL = join(root, "bun");
const port = freePort();
console.log(JSON.stringify({ home: root.startsWith(temp) ? "a temporary folder" : "WRONG", port, launchd: process.env.ZIGMINI_LAUNCHD_PREFIX, bun: "a folder in that home" }));
if (port === 8700 || !root.startsWith(temp)) throw new Error("not isolated");

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC", "base64");
const TABLE = "| 폴더 | 사진 | 겹친 사진 | 첫 날짜 | 마지막 날짜 |\n|---|---|---|---|---|\n| 여름 여행 | 148 | 3 | 7월 2일 | 7월 9일 |\n| 가을 산 | 61 | 0 | 10월 4일 | 10월 5일 |";
const CODE = "```sh\nfor name in *.jpg; do echo \"$name\" | sed 's/IMG_//' | sort --unique --output=names-of-every-picture.txt; done\n```";

interface Kind { readonly id: string; readonly who: "운영자" | "지그"; readonly name: string; readonly find: string | number }
const kinds: Kind[] = [];
const at: Record<string, number> = {};
{
	const store = new Store(join(root, "data"));
	mkdirSync(join(root, "media"), { recursive: true });
	writeFileSync(join(root, "media", "picture-one.png"), PNG);
	const add = (id: string, who: Kind["who"], name: string, type: string, data: Record<string, unknown>, find?: string) => {
		const seq = store.appendEvent("main", type, data).seq;
		at[id] = seq;
		kinds.push({ id, who, name, find: find ?? seq });
		return seq;
	};
	const mine = (data: Record<string, unknown>) => ({ src: { type: "web" }, trust: "owner", ...data });
	add("old", "지그", "전에 있던 답(아직 불러오지 않음)", "message.final", { itemId: "old", text: "아주 전에 쓴 답입니다. 오래된 폴더를 정리했습니다." }, "아주 전에 쓴 답");
	for (let i = 0; i < 160; i++) {
		store.appendEvent("main", "message.user", mine({ text: `${i + 1}번째 지난 질문입니다.` }));
		store.appendEvent("main", "message.final", { itemId: `f${i}`, text: `${i + 1}번째 지난 답입니다. 폴더 하나를 정리했습니다.` });
	}
	const short = add("short", "운영자", "짧은 글", "message.user", mine({ text: "이번 여행 사진을 정리해 줘" }), "이번 여행 사진을");
	add("notice", "지그", "짧은 알림(답의 첫 줄)", "message.precomment", { text: "사진 폴더를 먼저 살펴보겠습니다." }, "사진 폴더를 먼저");
	add("noticeLater", "지그", "짧은 알림(머리말 없음)", "message.precomment", { text: "겹친 사진이 있는지 이어서 확인하겠습니다. 사진이 많아서 몇 분쯤 걸립니다." }, "겹친 사진이 있는지");
	store.appendEvent("main", "progress.update", { itemId: "p1", kind: "read", status: "completed", summary: "사진의 날짜 확인" });
	add("answer", "지그", "끝난 답(알림 뒤)", "message.final", { itemId: "a1", text: "사진 209장을 **날짜별로** 나눴습니다." }, "사진 209장을");
	add("later", "지그", "이어진 답(머리말 없음)", "message.final", { itemId: "a2", text: "폴더 이름도 날짜로 바꿨습니다. 다음 폴더로 넘어가겠습니다." }, "폴더 이름도 날짜로");
	add("long", "운영자", "긴 글", "message.user", mine({ text: `긴 부탁을 적습니다.\n\n${Array.from({ length: 24 }, (_, i) => `${i + 1}. 사진을 옮기기 전에 원본이 그대로 있는지 확인하고, 이름이 같은 사진은 지우지 말고 따로 모아 줘.`).join("\n")}` }), "긴 부탁을");
	add("big", "지그", "표와 코드가 든 긴 답", "message.final", { itemId: "a3", text: `정리한 결과를 표로 적습니다.\n\n${TABLE}\n\n이름은 이렇게 뽑았습니다.\n\n${CODE}\n\n${"지우지 않은 사진은 원래 폴더에 그대로 있습니다. ".repeat(12)}` }, "정리한 결과를 표로");
	add("voice", "운영자", "음성으로 보낸 글", "message.user", mine({ trust: "owner-voice", text: "가을 사진은 따로 모아 줘" }), "가을 사진은");
	add("report", "지그", "게시한 작업 보고", "message.final", { text: "맡긴 작업이 끝났습니다. 가을 사진 61장을 모았습니다.", work_update_ids: ["u-1"] }, "맡긴 작업이 끝났습니다");
	add("photo", "운영자", "사진만 있는 글", "message.user", mine({ text: "", images: ["picture-one.png"] }));
	add("document", "운영자", "문서만 있는 글", "message.user", mine({ text: "", attachmentFallback: true, attachments: [{ id: crypto.randomUUID(), grantId: crypto.randomUUID(), name: "trip-plan.pdf", format: "pdf", bytes: 48213, sha256: "a".repeat(64), readMode: "text" }] }));
	add("quoted", "운영자", "참조가 붙은 글", "message.user", mine({ text: "이 부탁은 내일 해도 돼", references: [{ seq: short, role: "user", text: "이번 여행 사진을 정리해 줘" }] }), "이 부탁은 내일");
	add("ultra", "운영자", "울트라로 보낸 글", "message.user", mine({ text: "겹친 사진을 찾는 방법을 찾아 줘", mode: "ultra" }), "겹친 사진을 찾는");
	add("swarm", "운영자", "스웜으로 보낸 글", "message.user", mine({ text: "폴더 열 개를 나눠서 정리해 줘", mode: "swarm" }), "폴더 열 개를");
	add("coded", "운영자", "표와 코드가 든 글", "message.user", mine({ text: `이 표대로 나눠 줘\n\n${TABLE}\n\n${CODE}` }), "이 표대로");
	store.close();
}
const live: Kind[] = [
	{ id: "typed", who: "운영자", name: "방금 보낸 글", find: "방금 적은 글" },
	{ id: "waited", who: "운영자", name: "전송 대기였다가 보내진 글", find: "확인이 늦은 글" },
	{ id: "liveNotice", who: "지그", name: "방금 온 짧은 알림", find: "방금 시작했습니다" },
	{ id: "liveAnswer", who: "지그", name: "방금 끝난 답", find: "방금 쓴 답입니다" },
];

const gatewayUrl = `http://127.0.0.1:${port}`;
const rpc = startQuestionRpc();
let gateway: Awaited<ReturnType<typeof startQuestionGateway>> | null = null;
let control: Awaited<ReturnType<typeof connectSocket>> | null = null;
let thread = "", holding = false;
const look = { theme: "light", language: "ko" };
/** What the page sent while the gateway doesn't get it, in order, each with its way on. */
const held: (() => void)[] = [];
const put = (path: string, body: object) => fetch(gatewayUrl + path, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.status);

/** The agent's note before longer work, over the gateway's own route for it. */
async function notice(text: string): Promise<number> {
	const token = readFileSync(join(root, "secrets", "omo-ws-token"), "utf8");
	const response = await fetch(`${gatewayUrl}/internal/work`, {
		method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
		body: JSON.stringify({ operation: "precomment", requestKey: JSON.stringify([thread, crypto.randomUUID()]), sourceSessionPath: thread, payload: { text } }),
	});
	const said = await response.json() as { message_id: number };
	if (!response.ok) throw new Error(`precomment ${response.status} ${JSON.stringify(said)}`);
	return said.message_id;
}
const ANSWER = "방금 쓴 답입니다. 폴더 하나를 더 끝냈습니다.";
function begin(): void {
	rpc.emitEvent({ type: "message_start", message: { role: "assistant" } });
	rpc.emitEvent({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: ANSWER } });
}
async function end(): Promise<void> {
	const stored = control!.wait("the answer", (event) => event.type === "message.final" && (event.data as { text: string }).text === ANSWER);
	rpc.emitEvent({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: ANSWER }], stopReason: "stop" } });
	await stored;
}

// What the steps ask of the page. A row is found by its words, or by its stored number where it has none; a text that still waits is no row yet.
const IN_PAGE = `
window.__kinds = ${JSON.stringify([...kinds, ...live].map(({ id, find }) => [id, find]))};
window.__row = (id) => {
	const find = window.__kinds.find(([k]) => k === id)[1];
	const row = [...document.querySelectorAll("#messages .msg")].find((r) => !r.closest(".outbox") && (typeof find === "number" ? r.dataset.refSeq === String(find) : [...r.querySelectorAll(".msg-text")].some((t) => t.textContent.includes(find))));
	if (row) row.dataset.k = id;
	return row ?? null;
};
window.__see = (id) => {
	const row = window.__row(id);
	if (!row) return { row: false };
	const button = row.querySelector(".msg-mark-btn"), shape = { row: true, offered: button !== null, reference: row.querySelector(".msg-ref-btn") !== null, later: row.classList.contains("follow") };
	if (!button) return shape;
	let opacity = 1;
	for (let e = button; e !== row.parentElement; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
	const box = button.getBoundingClientRect(), range = document.createRange();
	const lines = [...row.querySelectorAll(".msg-text")].flatMap((t) => { range.selectNodeContents(t); return [...range.getClientRects()]; });
	return { ...shape, seen: opacity > 0.95 && getComputedStyle(button).visibility === "visible" && box.width > 0, marked: row.classList.contains("bookmarked"), alone: [...row.querySelector(".msg-head").children].every((e) => e === button || getComputedStyle(e).visibility === "hidden" || getComputedStyle(e).display === "none"), pressed: button.getAttribute("aria-pressed"),
		covers: lines.some((l) => l.right > box.left + 1 && l.left < box.right - 1 && l.bottom > box.top + 1 && l.top < box.bottom - 1) };
};
window.__places = () => { const list = document.getElementById("messages"), from = list.getBoundingClientRect().top - list.scrollTop; return JSON.stringify([...list.querySelectorAll(".msg-text, .msg-images, .progress")].map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left * 2), Math.round((b.top - from) * 2), Math.round(b.width * 2)]; })); };
window.__inView = (id) => { const row = window.__row(id); if (!row) return false; const list = document.getElementById("messages").getBoundingClientRect(), r = row.getBoundingClientRect(); return r.top >= list.top - 2 && r.top < list.bottom - 20; };
window.__away = (id) => { const list = document.getElementById("messages"); list.scrollTop = list.scrollHeight; if (window.__inView(id)) list.scrollTop = Math.max(400, list.scrollHeight - 9 * list.clientHeight); return window.__inView(id); };
window.__bring = (id) => { const row = window.__row(id); (row.querySelector(".msg-mark-btn") ?? row).scrollIntoView({ block: "center" }); };
`;
const head = () => `<head><script>localStorage.setItem("zgw.tour.done", "1"); localStorage.setItem("zgw.clap.enabled", "0"); localStorage.setItem("zgw.theme", "${look.theme}"); localStorage.setItem("zgw.lite", "0");
Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => {}, readText: async () => "" } });
const run = document.execCommand.bind(document); document.execCommand = (name, ...rest) => /copy|cut|paste/i.test(name) ? true : run(name, ...rest);
${IN_PAGE}</script>`;

const relay = Bun.serve<{ up: WebSocket; wait: (string | Buffer)[] }>({
	hostname: "127.0.0.1", port: 0, idleTimeout: 120,
	async fetch(req, srv) {
		const url = new URL(req.url);
		if (url.pathname === "/ws") {
			return srv.upgrade(req, { data: { up: new WebSocket(`ws://127.0.0.1:${port}/ws`), wait: [] } }) ? undefined : new Response("", { status: 426 });
		}
		if (url.pathname.startsWith("/__ctl/")) {
			const value = url.searchParams.get("value") ?? "";
			let said: unknown = null;
			switch (url.pathname.slice(7)) {
				case "mark": said = await put("/api/bookmark", { seq: value === "" ? null : Number(value) }); break;
				case "look": [look.theme, look.language] = value.split(",") as [string, string]; await put("/api/settings/language", { language: look.language }); break;
				case "notice": said = await notice(value); break;
				case "begin": begin(); break;
				case "end": await end(); break;
				case "hold": holding = true; break;
				case "release": holding = false; for (const go of held.splice(0)) go(); break;
			}
			return Response.json({ said });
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
			if (holding) held.push(() => ws.data.up.send(message as string));
			else if (ws.data.up.readyState === WebSocket.OPEN) ws.data.up.send(message as string);
			else ws.data.wait.push(message);
		},
		close(ws) { ws.data.up.close(); },
	},
});
const pageUrl = `http://127.0.0.1:${relay.port}/`;

// The steps run with these names: ev, soon(expression), until(expression), press(selector), rest(), point(selector), size(), open(), type(text), ctl(command, value), shot(name), say(record).
const STEPS = String.raw`
const at = ${JSON.stringify(at)}, q = JSON.stringify, button = (id) => '[data-k="' + id + '"] .msg-mark-btn';
const see = (id) => ev("__see(" + q(id) + ")");
const load = async (theme, language) => { await ctl("look", theme + "," + language); await open(); await until('document.querySelectorAll("#messages .msg").length > 20 && __row("swarm") !== null'); await until('document.documentElement.lang === "' + language + '"'); await pause(); };
async function walk(id) {
	await ev("__bring(" + q(id) + ")"); await rest(); await pause();
	const still = await see(id);
	if (!still.offered) return { id, ...still };
	let pointed = null;
	if (!${touch}) { await point(button(id)); pointed = await soon("__see(" + q(id) + ").seen"); }
	const before = await ev("__places()");
	await press(button(id));
	const marked = await soon("__see(" + q(id) + ").marked"), pressed = await see(id);
	await rest(); await pause();
	const stays = await soon("(() => { const s = __see(" + q(id) + "); return s.marked && s.seen && s.pressed === 'true' && !s.covers; })()");
	const still2 = (await ev("__places()")) === before;
	const away = !(await ev("__away(" + q(id) + ")")); await pause();
	const back = marked && await soon('document.getElementById("nav-mark").getClientRects().length > 0') && (await press("#nav-mark"), await soon("__inView(" + q(id) + ")"));
	await ev("__bring(" + q(id) + ")"); await pause();
	let removed = false;
	if (marked) { await press(button(id)); removed = await soon("!__see(" + q(id) + ").marked") && await soon('document.getElementById("nav-mark").getClientRects().length === 0'); }
	return { id, ...still, pointed, marked, aloneAfterTouch: ${touch} && still.later ? pressed.alone : null, stays, nothingMoves: still2, away, back, removed };
}
const good = (r) => r.offered && (r.seen || r.pointed === true) && r.marked && r.aloneAfterTouch !== false && r.stays && r.nothingMoves && r.away && r.back && r.removed;
const check = async (id) => { const r = await walk(id); say({ ...r, pass: Boolean(good(r)) }); };
const sent = async (text) => { await type("#input", text); await press("#send"); };

await size(); await load("light", "ko");
for (const [id, name] of [["notice", "notice"], ["later", "later"]]) {
	await ev("__bring(" + q(id) + ")"); await rest(); await pause(); await shot(name + "-rest");
	if (await ev("__see(" + q(id) + ").offered")) { if (!${touch}) { await point(button(id)); await pause(); await shot(name + "-pointer"); } await press(button(id)); await soon("__see(" + q(id) + ").marked"); await rest(); await pause(); await shot(name + "-marked"); await ctl("mark", ""); await soon("!__see(" + q(id) + ").marked"); }
}
// The oldest answer is not on the page yet: another device marks it, and the button loads back to it.
say({ id: "old", offered: null, pass: false === await ev('__row("old") !== null') && (await ctl("mark", ${at.old})).said === 200 && await soon('document.getElementById("nav-mark").getClientRects().length > 0') && (await press("#nav-mark"), await until('__inView("old")')) && await soon('__see("old").marked') });
await ctl("mark", ""); await until('document.getElementById("nav-mark").getClientRects().length === 0');
await load("light", "ko");
for (const id of ${JSON.stringify(kinds.filter((kind) => kind.id !== "old").map((kind) => kind.id))}) await check(id);

// While a reference is picked, its button shows on a later row too, also on the marked one.
await ctl("mark", at.later); await soon('__see("later").marked'); await ev('__bring("later")'); await ev('document.querySelector(".app").classList.add("picking-ref")'); await pause();
say({ id: "page", step: "picking a reference", pass: await soon('["answer", "later"].every((k) => { const b = document.querySelector(\'[data-k="\' + k + \'"] .msg-ref-btn\'); return getComputedStyle(b).visibility === "visible" && getComputedStyle(b).opacity === "1" && getComputedStyle(b.closest(".msg-head")).opacity === "1"; })') });
await shot("picking-reference"); await ev('document.querySelector(".app").classList.remove("picking-ref")'); await ctl("mark", "");
await sent("방금 적은 글입니다"); await until('__row("typed") !== null'); await check("typed");
await until('!document.querySelector("#messages .outbox .msg")'); await ctl("hold"); await sent("확인이 늦은 글입니다");
const waits = await soon('document.querySelector("#messages .outbox .msg") !== null'), early = await ev('document.querySelector("#messages .outbox .msg-mark-btn") !== null');
await ctl("release"); await until('__row("waited") !== null'); say({ id: "waited", step: "while it waits", waits, offered: early, pass: true }); await check("waited");
await ctl("notice", "방금 시작했습니다. 남은 폴더를 보겠습니다."); await until('__row("liveNotice") !== null'); await check("liveNotice");
await ctl("begin"); await until('__row("liveAnswer") !== null'); say({ id: "liveAnswer", step: "while it is written", offered: (await see("liveAnswer")).offered, pass: (await see("liveAnswer")).offered === false });
await ctl("end"); await until('__row("liveAnswer") !== null && !document.querySelector("#messages .streaming")'); await check("liveAnswer");

for (const [theme, language] of [["dark", "ko"], ["dark", "en"], ["light", "en"]]) {
	await load(theme, language); await ev('__row("notice") && __bring("noticeLater")');
	if (await ev('__see("noticeLater").offered')) { await press(button("noticeLater")); await soon('__see("noticeLater").marked'); await ev('__bring("noticeLater")'); await rest(); if (!${touch}) { await point('[data-k="notice"] .msg-mark-btn'); } }
	await pause(); await shot("notices-" + theme + "-" + language);
	await ctl("mark", "");
}
say({ id: "page", step: "errors", errors: await ev("window.__errors ?? null"), pass: ((await ev("window.__errors ?? []")) || []).length === 0 });
`;

const results: Record<string, unknown>[] = [];
const picture = (name: string, data: string) => writeFileSync(join(pictures, `${label}-${part}-${name}.jpg`), Buffer.from(data, "base64"));
const names = new Map([...kinds, ...live].map((kind) => [kind.id, kind]));
const say = (record: Record<string, unknown>) => {
	const kind = names.get(String(record.id));
	results.push(kind ? { who: kind.who, name: kind.name, ...record } : record);
	console.log(`${record.pass ? "PASS" : "FAIL"} ${JSON.stringify(results.at(-1))}`);
};

async function inAside(): Promise<void> {
	const code = `const tab = await openTab(${JSON.stringify(pageUrl)});
const say = (o) => console.log("R " + JSON.stringify(o)); const ev = (text) => tab.evaluate((text) => (0, eval)(text), text);
const wait = async (text, ms) => { const end = Date.now() + ms; for (;;) { let v = null; try { v = await ev(text); } catch {} if (v) return v; if (Date.now() > end) return null; await sleep(40); } };
const until = async (text) => { const v = await wait(text, 15000); if (!v) throw new Error("never seen: " + text.slice(0, 160)); return v; }; const soon = async (text) => Boolean(await wait(text, 1500));
const ctl = (command, value = "") => tab.evaluate((path) => fetch(path).then((r) => r.json()), "/__ctl/" + command + "?value=" + encodeURIComponent(value));
const press = (selector) => tab.locator(selector).click(); const point = (selector) => tab.locator(selector).hover(); const rest = () => tab.locator("#input").hover();
const type = (selector, text) => tab.locator(selector).fill(text);
const size = () => tab.setViewportSize({ width: ${width}, height: ${height} }); const open = async () => { await tab.goto(${JSON.stringify(pageUrl)}); };
const shot = async (name) => console.log("SHOT " + name + " " + Buffer.from(await tab.screenshot({ type: "jpeg", quality: 82 })).toString("base64"));
const pause = () => tab.evaluate(() => new Promise((ok) => { const over = setTimeout(() => ok(false), 1000); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(over); ok(true); })); })).then((drawn) => { if (!drawn) throw new Error("the background tab draws no frames"); });
try { ${STEPS} } catch (e) { say({ id: "stopped", pass: false, why: String(e.message ?? e) }); try { await shot("stopped"); } catch {} } finally { await tab.evaluate(() => localStorage.clear()); await tab.setViewportSize({ width: 1440, height: 900 }); await closeTab(tab); }`;
	const aside = Bun.spawn(["aside", "repl", code], { stdin: "ignore", stdout: "pipe", stderr: "pipe", env: process.env, timeout: 240_000 });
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
		"--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdout: "ignore", stderr: "ignore", env: process.env });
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
		const wait = (text: string, ms: number) => ev(`new Promise((ok) => { const end = performance.now() + ${ms}; const look = () => { let v = null; try { v = (${text}); } catch {} if (v || performance.now() > end) ok(v || null); else setTimeout(look, 30); }; look(); })`);
		const until = async (text: string) => { const seen = await wait(text, 15_000); if (seen === null) throw new Error(`never seen: ${text.slice(0, 160)}`); return seen; };
		const spot = async (selector: string) => await until(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const b = e.getBoundingClientRect(), l = document.getElementById("messages").getBoundingClientRect(); if (document.getElementById("messages").contains(e) && (b.top < l.top || b.bottom > l.bottom)) { e.scrollIntoView({ block: "center" }); return null; } return b.width > 0 ? [b.left + b.width / 2, b.top + b.height / 2] : null; })()`) as [number, number];
		const point = async (selector: string) => { const [x, y] = await spot(selector); await page("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }); return [x, y] as const; };
		const press = async (selector: string) => {
			if (touch) {
				const [x, y] = await spot(selector);
				await page("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
				await page("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
				return;
			}
			const [x, y] = await point(selector);
			for (const type of ["mousePressed", "mouseReleased"]) await page("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
		};
		await page("Page.enable");
		await page("Page.addScriptToEvaluateOnNewDocument", { source: `window.__errors = []; for (const type of ["error", "unhandledrejection"]) addEventListener(type, (ev) => window.__errors.push(String(ev.reason?.stack ?? ev.message)));` });
		if (touch) {
			await page("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
			await page("Emulation.setEmulatedMedia", { features: [{ name: "hover", value: "none" }, { name: "pointer", value: "coarse" }] });
		}
		const AsyncFunction = (async () => {}).constructor as new (...names: string[]) => (...values: unknown[]) => Promise<void>;
		const given = {
			ev, until, press, point, say,
			soon: async (text: string) => Boolean(await wait(text, 1_500)),
			// A finger that is lifted leaves the row it touched as the one it points at: a touch of the empty edge beside the messages ends that.
			rest: async () => { if (touch) { await page("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [await ev('(() => { const b = document.getElementById("messages").getBoundingClientRect(); return { x: b.left + 4, y: b.top + b.height / 2 }; })()')] }); await page("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); } else await point("#input"); },
			type: async (selector: string, text: string) => { await ev(`document.querySelector(${JSON.stringify(selector)}).focus()`); await page("Input.insertText", { text }); },
			ctl: (command: string, value: string | number = "") => fetch(`${pageUrl}__ctl/${command}?value=${encodeURIComponent(value)}`).then((r) => r.json()),
			size: () => page("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: touch ? 2 : 1, mobile: touch }),
			open: async () => { await page("Page.navigate", { url: pageUrl }); await until('document.readyState === "complete"'); },
			shot: async (name: string) => picture(name, (await page("Page.captureScreenshot", { format: "jpeg", quality: 82 })).data),
			pause: () => ev("new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))))"),
		};
		await new AsyncFunction(...Object.keys(given), STEPS)(...Object.values(given)).catch(async (error: Error) => { say({ id: "stopped", why: error.message, pass: false }); await given.shot("stopped"); });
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
	thread = ((await control.wait("the session", (event) => event.type === "conversation.thread")).data as { threadId: string }).threadId;
	await (engine === "aside" ? inAside() : inChrome());
	writeFileSync(join(import.meta.dir, `${label}-${part}.json`), `${JSON.stringify({ engine, part, width, height, touch, results }, null, "\t")}\n`);
	console.log(`KINDS_WEB ${label} ${engine} ${part} ${results.filter((record) => record.pass).length}/${results.length}`);
} finally {
	relay.stop(true);
	await control?.close();
	await stopQuestionGateway(gateway);
	rpc.stop();
	rmSync(root, { recursive: true, force: true });
	console.log("KINDS_WEB_CLEANED");
}
process.exit(results.length > 0 && results.every((record) => record.pass) ? 0 : 1);

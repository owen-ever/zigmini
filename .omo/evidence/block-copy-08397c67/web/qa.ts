// Scratch QA of the copy buttons: the shipped web/ files, a stand-in for the gateway's frames, one owned headless Chrome.
// bun qa.ts <worktree> <old web dir> <out dir> <chrome>
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, normalize } from "node:path";

const [wt, oldWeb, out, chromeBin, lookWeb] = process.argv.slice(2) as [string, string, string, string, string];
mkdirSync(out, { recursive: true });
const { questionDecision } = await import(join(wt, "test/unit/question-card-markdown-web.guards.ts"));
const manual = await Bun.file(join(wt, "docs/manual.ko.md")).text();

const QUOTE = [
	"이 작업은 코드를 고칩니다. 웹과 안드로이드는 서로 다른 파일이므로 하위 작업으로 나눠 함께 해도 됩니다.",
	"", "1. **웹**: `web/app.js`를 봅니다.", "2. **안드로이드**: 채팅 글을 그리는 코드를 찾습니다.", "   - 버튼은 글을 가리지 않습니다.", "",
	"| 화면 | 상태 |", "| --- | --- |", "| 웹 | 완료 |", "", "> 앞선 답을 그대로 옮긴 글입니다.", "", "```sh", "bun test test/unit/blockcopy-web.test.ts", "```",
].join("\n");
const COMMAND = "bun run heavy check -- bun test test/unit";
const CODE = "export function pick(list: readonly string[]) {\n\tfor (const item of list) {\n\t\tif (item.length > 3 && item !== \"none\") return `${item} is the first one that is long enough to be taken here`;\n\t}\n\n\treturn null; // <없음>\n}";
const DIAGRAM = '```zigmini-diagram\n{"version":2,"nodes":[{"id":"a","label":"채팅"},{"id":"b","label":"클립보드"}],"edges":[{"from":"a","to":"b","label":"누름"}]}\n```';
const quoted = (text: string) => text.split("\n").map((line) => line === "" ? ">" : `> ${line}`).join("\n");
const ANSWER = `다른 에이전트에게 아래 글을 전달하세요.\n\n${quoted(QUOTE)}\n\n그다음 이 명령을 씁니다.\n\n\`\`\`sh\n${COMMAND}\n\`\`\`\n\n고친 코드입니다. 한 줄 안의 \`코드\`에는 버튼이 없습니다.\n\n\`\`\`ts\n${CODE}\n\`\`\`\n\n${DIAGRAM}\n\n끝입니다.`;
const EXPECTED = [QUOTE, "bun test test/unit/blockcopy-web.test.ts", COMMAND, CODE];
const USER = "> 짧은 인용\n\n이 글도 되나요?";

let seq = 0;
const frame = (type: string, data: unknown, stored = true) => ({ v: 1, id: `e${++seq}`, ...(stored ? { seq } : {}), ts: "2026-12-28T06:10:00.000Z", conv: "main", type, data });
const history = [frame("message.user", { text: USER, trust: "owner" }), frame("message.final", { itemId: "m1", text: ANSWER })];
const card = frame("action.request", { actionId: "a1", method: "question", title: "질문", detail: "> 카드 속 인용\n\n```\n카드 속 코드\n```", questions: [{ id: "q", question: "> 질문 속 인용\n\n어디까지 할까요?", options: [{ label: "전체", description: "> 선택지 속 인용" }, { label: "일부", description: "`코드`" }] }] });

const lang = { value: "ko" };
function gateway(dir: string) {
	const sockets = new Set<Bun.ServerWebSocket<unknown>>();
	const extra: unknown[] = [];
	const server = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		async fetch(req, self) {
			const { pathname } = new URL(req.url);
			if (pathname === "/ws") return self.upgrade(req) ? undefined : new Response("no", { status: 400 });
			if (pathname === "/api/settings/language") return Response.json({ language: lang.value });
			if (pathname === "/api/profile") return Response.json({ nickname: "운영자", agentName: "지그" });
			if (pathname.startsWith("/api/manual")) return new Response(manual);
			if (pathname === "/api/decisions") return Response.json({ decisions: [questionDecision()], nextCursor: null, unresolved: 1, total: 1 });
			if (pathname.startsWith("/api/")) return Response.json({}, { status: 404 });
			const full = normalize(join(dir, pathname === "/" ? "index.html" : pathname));
			const file = Bun.file(full);
			return full.startsWith(dir) && await file.exists() ? new Response(file, { headers: { "cache-control": "no-store" } }) : new Response("none", { status: 404 });
		},
		websocket: {
			open(ws) { sockets.add(ws); }, close(ws) { sockets.delete(ws); },
			message(ws, raw) {
				const msg = JSON.parse(String(raw));
				if (msg.type === "hello") ws.send(JSON.stringify({ type: "state.snapshot", data: { conversations: [{ id: "main", title: "main", kind: "main" }], approvals: [], omo: "ready", capabilities: {} } }));
				if (msg.type === "history.get") ws.send(JSON.stringify({ type: "history", data: { conv: "main", events: [...history, ...extra], hasMore: false } }));
			},
		},
	});
	return { server, extra, port: server.port, push: (e: unknown) => { for (const ws of sockets) ws.send(JSON.stringify(e)); } };
}

class Cdp {
	#id = 0; #wait = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
	readonly errors: string[] = [];
	private constructor(readonly ws: WebSocket) {
		ws.onmessage = (m) => {
			const msg = JSON.parse(String(m.data));
			if (msg.id) { const w = this.#wait.get(msg.id)!; this.#wait.delete(msg.id); if (msg.error) w.reject(new Error(JSON.stringify(msg.error))); else w.resolve(msg.result); }
			else if (msg.method === "Runtime.exceptionThrown") this.errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
		};
	}
	static async open(url: string): Promise<Cdp> { const ws = new WebSocket(url); await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; }); return new Cdp(ws); }
	send(method: string, params: object = {}): Promise<any> { const id = ++this.#id; this.ws.send(JSON.stringify({ id, method, params })); return new Promise((resolve, reject) => this.#wait.set(id, { resolve, reject })); }
	async eval(expression: string): Promise<any> {
		const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: false });
		if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
		return r.result.value;
	}
}

const profile = mkdtempSync(join("/tmp", "zgw-blockcopy-chrome-"));
const chrome = Bun.spawn([chromeBin, "--headless", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--mute-audio", "--no-first-run", "--no-default-browser-check", "--host-resolver-rules=MAP gateway.test 127.0.0.1", "about:blank"], { stderr: "pipe", stdout: "ignore" });
const now = gateway(join(wt, "web"));
const before = gateway(oldWeb);
const look = gateway(lookWeb);
const results: Record<string, unknown> = {};
const checks: [string, boolean, unknown?][] = [];
const check = (name: string, good: boolean, detail?: unknown) => { checks.push([name, good, ...(good ? [] : [detail])] as any); };
const clipHash = () => new Bun.CryptoHasher("sha256").update(Bun.spawnSync(["pbpaste"]).stdout).digest("hex");
const systemClipboard = clipHash();

try {
	let wsUrl = "";
	const reader = chrome.stderr.getReader();
	const decoder = new TextDecoder();
	for (let text = ""; !wsUrl;) { const { value, done } = await reader.read(); if (done) throw new Error("chrome_ended"); text += decoder.decode(value); wsUrl = /DevTools listening on (ws:\S+)/.exec(text)?.[1] ?? ""; }
	void (async () => { while (!(await reader.read()).done); })();
	const browser = await Cdp.open(wsUrl);
	const http = `http://${new URL(wsUrl).host}`;
	const origin = `http://127.0.0.1:${now.port}`;
	await browser.send("Browser.grantPermissions", { origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });

	const open = async (url: string, o: { width: number; height: number; phone?: boolean; scheme?: string }) => {
		const target = await (await fetch(`${http}/json/new?about:blank`, { method: "PUT" })).json() as { webSocketDebuggerUrl: string; id: string };
		const page = await Cdp.open(target.webSocketDebuggerUrl);
		await page.send("Runtime.enable"); await page.send("Page.enable");
		await page.send("Page.addScriptToEvaluateOnNewDocument", { source: "localStorage.setItem('zgw.tour.done', '1'); globalThis.missingUuid = typeof crypto.randomUUID !== 'function'; if (missingUuid) crypto.randomUUID = () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));" });
		await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
		await page.send("Emulation.setDeviceMetricsOverride", { width: o.width, height: o.height, deviceScaleFactor: o.phone ? 2 : 1, mobile: o.phone === true });
		if (o.phone) await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
		if (o.scheme) await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: o.scheme }] });
		await page.send("Page.navigate", { url });
		return Object.assign(page, { close: () => fetch(`${http}/json/close/${target.id}`) });
	};
	type Page = Awaited<ReturnType<typeof open>>;
	const until = async (page: Page, expression: string) => {
		for (let i = 0; i < 400; i++) { if (await page.eval(`Boolean(${expression})`).catch(() => false)) return; await Bun.sleep(25); }
		throw new Error(`not_reached: ${expression} errors=${page.errors.join(" | ")}`);
	};
	const shot = async (page: Page, name: string) => { const { data } = await page.send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(out, `${name}.png`), Buffer.from(data, "base64")); };
	const LAST = `[...document.querySelectorAll('#messages .msg-text')].at(-1)`;
	const ready = (page: Page) => until(page, `${LAST}?.textContent.includes('끝입니다.')`);
	const top = (page: Page) => page.eval(`document.querySelector('#messages').scrollTop = 0, new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
	const clipPage = await open(`${origin}/i18n.js`, { width: 300, height: 200 });
	const clipboard = () => clipPage.eval("navigator.clipboard.readText()") as Promise<string>;
	const box = (page: Page, index: number) => page.eval(`(() => { const b = document.querySelectorAll('#messages .block-copy')[${index}]; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; })()`);
	const press = async (page: Page, index: number, phone = false) => {
		const { x, y } = await box(page, index);
		if (phone) { await page.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await page.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); return; }
		await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
		for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
	};
	const TOAST = `[...document.querySelectorAll('.copy-toast:not(.ws-id-toast)')].find((el) => !el.hidden)`;
	const toast = async (page: Page) => { await until(page, TOAST); return page.eval(`(() => { const el = ${TOAST}; return { text: el.textContent, error: el.classList.contains('error') }; })()`); };
	const quiet = (page: Page) => until(page, `!(${TOAST})`);
	/** Text a button lies on: every painted line box of the messages, cut to the box that scrolls it. */
	const COVERED = `(() => { const hits = []; for (const b of document.querySelectorAll('#messages .block-copy')) { const r = b.getBoundingClientRect(); const walk = document.createTreeWalker(b.closest('.msg-text'), NodeFilter.SHOW_TEXT); for (let n; (n = walk.nextNode());) { if (!n.data.trim() || n.parentElement.closest('.block-copy, .sr-only, details')) continue; const range = document.createRange(); range.selectNodeContents(n); const clip = n.parentElement.closest('pre, table')?.getBoundingClientRect(); for (const t of range.getClientRects()) { const left = Math.max(t.left, clip?.left ?? -1e9), right = Math.min(t.right, clip?.right ?? 1e9); if (Math.min(right, r.right) - Math.max(left, r.left) > 0.5 && Math.min(t.bottom, r.bottom) - Math.max(t.top, r.top) > 0.5) hits.push(n.data.slice(0, 30)); } } } return hits; })()`;
	const SIZES = `[...document.querySelectorAll('#messages .block-copy')].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })`;

	const HIT = "(() => { const bad = []; const all = [...document.querySelectorAll('#messages .block-copy')]; all.forEach((b, i) => { const r = b.getBoundingClientRect(); const x = r.x + r.width / 2, y = r.y + r.height / 2; for (const [dx, dy] of [[0, 0], [-21, 0], [21, 0], [0, -21], [0, 21], [-21, -21], [21, 21]]) { const at = document.elementFromPoint(x + dx, y + dy); if (at !== b) bad.push([i, dx, dy, at && at.className]); } }); for (const b of document.querySelectorAll('#messages .msg-ref-btn')) { const r = b.getBoundingClientRect(); if (document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) !== b) bad.push('reference'); } return bad; })()";
	const phoneLook = async (page: Page, name: string) => {
		const bad = await page.eval(HIT); check(`${name}: 44px around each button take the press, and the 참조 button keeps its own`, bad.length === 0, bad);
		const code = await page.eval("[...document.querySelectorAll('#messages .code-block')].map((box) => { const pre = box.querySelector('pre'); return { box: box.clientWidth, code: pre.clientWidth, height: Math.round(box.offsetHeight), lines: pre.textContent.trimEnd().split('\\n').length }; })");
		results[`${name} code blocks`] = code;
		check(`${name}: the code has the whole width of its block`, code.length === 3 && code.every((c: any) => c.box === c.code), code);
		check(`${name}: a one-line block is low`, code.filter((c: any) => c.lines === 1).every((c: any) => c.height <= 58), code);
		const quotes = await page.eval("[...document.querySelectorAll('#messages blockquote:has(> .block-copy)')].map((q) => { const b = q.querySelector('.block-copy').getBoundingClientRect(); const p = q.querySelector('p').getBoundingClientRect(); return { under: Math.round((b.bottom - p.top) * 10) / 10, height: Math.round(q.offsetHeight) }; })");
		results[`${name} quotes`] = quotes;
		check(`${name}: only the first line of a quote is shorter`, quotes.every((q: any) => q.under <= 24.5) && quotes[0].height <= 34, quotes);
	};
	const section = async (name: string, run: () => Promise<void>) => { try { await run(); } catch (error) { check(`${name}: the section reached its end`, false, String((error as Error).message)); } };
	for (const [name, size] of [["desktop", { width: 1440, height: 1150 }], ["phone", { width: 390, height: 1500, phone: true }]] as const) await section(name, async () => {
		const old = await open(`http://127.0.0.1:${before.port}/`, size); await ready(old); await top(old); await shot(old, `before-${name}`); await old.close();
		const page = await open(`${origin}/`, size); await ready(page); await top(page); await shot(page, `after-${name}`);
		const phone = "phone" in size;
		check(`${name}: 5 buttons, all shown`, await page.eval(`(() => { const b = [...document.querySelectorAll('#messages .block-copy')]; return b.length === 5 && b.every((x) => getComputedStyle(x).visibility === 'visible' && getComputedStyle(x).opacity === '1'); })()`));
		check(`${name}: no button on a diagram`, await page.eval(`document.querySelectorAll('.chat-diagram').length === 1 && document.querySelectorAll('.chat-diagram .block-copy').length === 0`));
		check(`${name}: the sideways scroll bar of the code is at the bottom of its box`, await page.eval(`[...document.querySelectorAll('#messages .code-block')].every((box) => Math.abs(box.getBoundingClientRect().bottom - 1 - box.querySelector('pre').getBoundingClientRect().bottom) < 0.6)`));
		const covered = await page.eval(COVERED); check(`${name}: no button lies on text`, covered.length === 0, covered);
		const sizes = await page.eval(SIZES); results[`${name} sizes`] = sizes; check(`${name}: size`, sizes.every(([w, h]: number[]) => w >= 24 && h >= (phone ? 20 : 24)), sizes);
		if (phone) await phoneLook(page, name);
		else {
			const GEOMETRY = "JSON.stringify([...document.querySelectorAll('#messages :is(p, pre, code, blockquote, li, table, .code-block, .block-copy, figure)')].map((el) => { const r = el.getBoundingClientRect(); return [el.localName, el.className, ...[r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10)].join(); }).sort())";
			const same = await open(`http://127.0.0.1:${look.port}/`, size); await ready(same); await top(same);
			check("desktop: every block and button stands where it stood in the approved capture", await same.eval(GEOMETRY) === await page.eval(GEOMETRY)); await same.close();
		}
		check(`${name}: the message is not wider than the chat`, await page.eval(`document.querySelector('#messages').scrollWidth <= document.querySelector('#messages').clientWidth`));
		for (const [index, text] of ["짧은 인용", ...EXPECTED].entries()) {
			await press(page, index, phone);
			const said = await toast(page);
			const got = await clipboard();
			check(`${name}: button ${index} copies its block`, got === text, { got, text });
			check(`${name}: button ${index} says so`, said.text === "복사했습니다" && !said.error, said);
			if (index === 1) await shot(page, `toast-${name}`);
			await quiet(page);
		}
		check(`${name}: page errors`, page.errors.length === 0, page.errors);
		await page.close();
	});

	await section("http", async () => { // Plain http under another name: no navigator.clipboard.
		const page = await open(`http://gateway.test:${now.port}/`, { width: 1440, height: 900 }); await ready(page);
		check("http: navigator.clipboard is missing", await page.eval("navigator.clipboard === undefined && !isSecureContext"));
		results.httpPageMissesRandomUuid = await page.eval("missingUuid");
		for (const [index, text] of ["짧은 인용", ...EXPECTED].entries()) {
			await press(page, index); const said = await toast(page); const got = await clipboard();
			check(`http: button ${index} copies its block`, got === text, { got, text });
			check(`http: button ${index} says so`, said.text === "복사했습니다" && !said.error, said);
			check(`http: focus stays on button ${index}`, await page.eval(`document.activeElement === document.querySelectorAll('#messages .block-copy')[${index}]`));
			await quiet(page);
		}
		await page.eval("document.execCommand = () => false");
		const kept = await clipboard(); await press(page, 1); const said = await toast(page); await shot(page, "toast-failed");
		check("a refused copy says that it failed", said.text === "복사하지 못했습니다" && said.error, said);
		check("a refused copy leaves the clipboard", await clipboard() === kept);
		await page.close();
	});

	await section("keyboard and drag", async () => { // Keyboard, names, drag copy, an earlier selection.
		const page = await open(`${origin}/`, { width: 1440, height: 900 }); await ready(page);
		const { nodes } = await page.send("Accessibility.getFullAXTree");
		const names = nodes.filter((n: any) => n.role?.value === "button" && /^(코드|인용) 복사$/.test(n.name?.value ?? "")).map((n: any) => n.name.value);
		results.accessibleNames = names; check("screen reader names", JSON.stringify([...names].sort()) === JSON.stringify(["인용 복사", "인용 복사", "코드 복사", "코드 복사", "코드 복사"]), names);
		await page.eval(`document.querySelectorAll('#messages .block-copy')[1].scrollIntoView({ block: 'center' }), document.querySelectorAll('#messages .msg-ref-btn')[1].focus()`);
		const tab = async () => { for (const type of ["keyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 }); };
		await tab();
		check("Tab reaches the quote's button after the message's 참조 button", await page.eval(`document.activeElement === document.querySelectorAll('#messages .block-copy')[1]`), await page.eval("document.activeElement.outerHTML.slice(0, 200)"));
		check("the focus ring shows", await page.eval(`getComputedStyle(document.activeElement).outlineStyle === 'solid' && getComputedStyle(document.activeElement).outlineWidth === '2px'`));
		await shot(page, "focus-ring");
		await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }); await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
		await toast(page); check("Enter copies", await clipboard() === QUOTE); await quiet(page);
		// Drag from the line before the quote to its last line: the drag copy as before, without the button's word.
		const line = (at: string) => page.eval(`(() => { const r = ${at}; return { left: r.left + 2, right: r.right - 2, y: r.top + r.height / 2 }; })()`);
		const from = await line(`${LAST}.querySelector('p').getBoundingClientRect()`);
		const to = await line(`${LAST}.querySelector('blockquote .code-block').getBoundingClientRect()`);
		await page.send("Input.dispatchMouseEvent", { type: "mousePressed", x: from.left, y: from.y, button: "left", clickCount: 1 });
		for (let i = 1; i <= 8; i++) await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: from.left + (to.right - 200 - from.left) * i / 8, y: from.y + (to.y - from.y) * i / 8, button: "left", buttons: 1 });
		await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: to.right - 200, y: to.y, button: "left", clickCount: 1 });
		await toast(page); const dragged = await clipboard(); results.dragged = dragged;
		check("drag copy still copies the selection", dragged.includes("다른 에이전트에게") && dragged.includes("버튼은 글을 가리지 않습니다."), dragged);
		check("drag copy leaves the button's word out", !dragged.includes("복사"), dragged);
		await press(page, 3); await until(page, "true"); await toast(page); await Bun.sleep(100);
		check("a press with text still selected copies the block, not the selection", await clipboard() === COMMAND, await clipboard());
		check("keyboard page errors", page.errors.length === 0, page.errors);
		await page.close();
	});

	for (const phone of [false, true]) await section(`stream phone=${phone}`, async () => { // An answer while it is written.
		const page = await open(`${origin}/`, phone ? { width: 390, height: 844, phone } : { width: 1440, height: 900 }); await ready(page);
		const live = `앞 글입니다.\n\n> 인용의 첫 줄은 단추 옆에서 줄이 바뀔 만큼 깁니다. 그래서 자리가 미리 있어야 글이 움직이지 않습니다. 한 문장 더 적습니다.\n> 둘째 줄\n\n사이 글\n\n\`\`\`sh\n${COMMAND}\n\`\`\``;
		const itemId = phone ? "live-p" : "live-d";
		const MEASURE = `(() => { const el = ${LAST}; const at = el.getBoundingClientRect(); const rel = (n) => { const r = n.getBoundingClientRect(); return [r.left - at.left, r.top - at.top, r.width, r.height].map((v) => Math.round(v * 10) / 10); }; const b = [...el.querySelectorAll('.block-copy')]; return { raw: el.dataset.raw, shown: b.filter((x) => getComputedStyle(x).visibility !== 'hidden').length, buttons: b.map(rel), blocks: [...el.querySelectorAll('p, pre, blockquote')].map(rel) }; })()`;
		let sent = ""; let shown = 0; let moved = 0; let previous: any = null;
		const chunks = live.match(/[\s\S]{1,4}/g)!;
		for (const delta of chunks) {
			sent += delta; now.push(frame("message.delta", { itemId, delta }, false));
			await until(page, `${LAST}?.dataset.raw === ${JSON.stringify(sent)}`);
			const m = await page.eval(MEASURE); shown += m.shown;
			if (previous) for (const [i, r] of previous.buttons.entries()) if (JSON.stringify(m.buttons[i]?.slice(0, 2)) !== JSON.stringify(r.slice(0, 2))) moved++;
			previous = m;
			if (sent.length > live.length - 12 && sent.length <= live.length - 8) await shot(page, `streaming-${phone ? "phone" : "desktop"}`);
		}
		now.push(frame("message.final", { itemId, text: live }));
		await until(page, `!${LAST}.classList.contains('streaming')`);
		const done = await page.eval(MEASURE);
		const label = phone ? "phone" : "desktop";
		check(`${label} stream: no button shows in ${chunks.length} parts`, shown === 0, shown);
		check(`${label} stream: no place of a button moves`, moved === 0, moved);
		check(`${label} stream: both show at the end`, done.shown === 2, done);
		check(`${label} stream: nothing moves at the end`, JSON.stringify([done.buttons, done.blocks]) === JSON.stringify([previous.buttons, previous.blocks]), { done, previous });
		await shot(page, `streamed-${label}`);
		await page.close();
	});

	await section("scheme, width, language", async () => { // Other colour scheme, other language, narrow page.
		const dark = await open(`${origin}/`, { width: 390, height: 844, phone: true, scheme: "dark" }); await ready(dark);
		const light = await open(`${origin}/`, { width: 390, height: 844, phone: true, scheme: "light" }); await ready(light);
		const LOOK = `JSON.stringify([document.body, document.querySelector('#messages .code-block'), document.querySelector('#messages .block-copy')].map((el) => { const s = getComputedStyle(el); return [s.color, s.backgroundColor, s.borderColor]; }))`;
		check("the page has one theme: light and dark draw alike", await dark.eval(LOOK) === await light.eval(LOOK));
		await shot(light, "light-scheme-phone"); await dark.close(); await light.close();
		const narrow = await open(`${origin}/`, { width: 320, height: 1700, phone: true }); await ready(narrow); await top(narrow); await shot(narrow, "narrow-320"); await phoneLook(narrow, "320");
		check("320: no sideways scroll of the page", await narrow.eval("document.documentElement.scrollWidth <= innerWidth && document.querySelector('#messages').scrollWidth <= document.querySelector('#messages').clientWidth"));
		const covered = await narrow.eval(COVERED); check("320: no button lies on text", covered.length === 0, covered); await narrow.close();
		lang.value = "en";
		const english = await open(`${origin}/`, { width: 1440, height: 1150 }); await ready(english); await top(english); await shot(english, "after-desktop-en");
		check("English labels", await english.eval(`[...document.querySelectorAll('#messages .block-copy')].map((b) => b.textContent + '/' + b.getAttribute('aria-label')).join()`) === "Copy/Copy quote,Copy/Copy quote,Copy/Copy code,Copy/Copy code,Copy/Copy code");
		await press(english, 1); const said = await toast(english); check("English notice", said.text === "Copied", said);
		await english.close(); lang.value = "ko";
	});

	await section("other screens", async () => { // Screens that share the Markdown renderer.
		now.extra.push(card);
		const page = await open(`${origin}/`, { width: 1440, height: 1000 }); await until(page, "document.querySelector('.approval blockquote')");
		check("a question card has no copy button", await page.eval("document.querySelectorAll('.approval blockquote').length > 0 && document.querySelectorAll('.approval .block-copy').length === 0"));
		await shot(page, "question-card");
		await page.eval("document.querySelector('#manual-open').click()").catch(() => page.eval("document.querySelector('[aria-controls=manual], #manual-toggle, #open-manual')?.click()"));
		await until(page, "document.querySelectorAll('pre code').length > 5 || document.querySelector('#manual-body pre')").catch(() => {});
		results.manual = await page.eval("(() => { const el = [...document.querySelectorAll('[id*=manual]')].find((x) => x.querySelector('h2') && x.querySelector('p')); return el && { id: el.id, pre: el.querySelectorAll('pre').length, buttons: el.querySelectorAll('.block-copy').length }; })()");
		check("the manual opens and has no copy button", (results.manual as any)?.buttons === 0, results.manual);
		await shot(page, "manual");
		results.inboxQuestions = await page.eval("({ items: document.querySelectorAll('.inbox-item').length, buttons: document.querySelectorAll('.inbox-item .block-copy').length })");
		await page.close();
	});
	check("the operator's clipboard is unchanged", clipHash() === systemClipboard);
} catch (error) {
	check("the run reached its end", false, String((error as Error).stack ?? error));
} finally {
	chrome.kill(); await chrome.exited;
	await now.server.stop(true); await before.server.stop(true); await look.server.stop(true);
	rmSync(profile, { recursive: true, force: true });
}
const failed = checks.filter(([, good]) => !good);
writeFileSync(join(out, "web-result.json"), `${JSON.stringify({ browser: "owned headless Chrome (fresh temporary profile)", passed: checks.length - failed.length, failed: failed.length, checks: checks.map(([name, good, detail]) => ({ name, good, ...(good ? {} : { detail }) })), results }, null, 2)}\n`);
console.log(`QA_RESULT passed=${checks.length - failed.length} failed=${failed.length}`);
for (const [name, , detail] of failed) console.log(`QA_FAILED ${name}: ${JSON.stringify(detail)?.slice(0, 900)}`);
process.exit(failed.length ? 1 : 0);

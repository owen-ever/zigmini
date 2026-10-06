// Owned headless Chrome QA for improvements 18 (last sent strip) and 17 (ArrowUp recall), work 3b1a99ff.
// Disposable gateway from the contract harness, temp profile, fake/deny media. Run from the worktree root.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freePort, startQuestionGateway, startQuestionRpc, stopQuestionGateway } from "../../../test/contract/question-notifications.harness.ts";

const OUT = process.argv[2]!;
mkdirSync(OUT, { recursive: true });
const CHROME = `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-lastmsg-qa-")));
const rpc = startQuestionRpc();
const port = freePort();
const gateway = await startQuestionGateway(root, port, freePort(), rpc.url);
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "zgw-lastmsg-chrome-"));
const chrome = Bun.spawn([CHROME, "--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--no-first-run",
	"--no-default-browser-check", "--use-fake-device-for-media-stream", "--deny-permission-prompts", "--window-size=1440,900", "about:blank"],
	{ stdout: "ignore", stderr: "ignore" });

let ws: WebSocket | null = null;
const r: Record<string, unknown> = {};
try {
	const portFile = join(profile, "DevToolsActivePort");
	for (let i = 0; i < 100 && !existsSync(portFile); i++) await Bun.sleep(100);
	const dport = readFileSync(portFile, "utf8").split("\n")[0];
	const targets = await (await fetch(`http://127.0.0.1:${dport}/json/list`)).json() as { type: string; webSocketDebuggerUrl: string }[];
	ws = new WebSocket(targets.find((t) => t.type === "page")!.webSocketDebuggerUrl);
	await new Promise((res) => ws!.addEventListener("open", res, { once: true }));
	let id = 0;
	const pending = new Map<number, (v: any) => void>();
	ws.addEventListener("message", (m) => {
		const msg = JSON.parse(String(m.data));
		if (msg.id && pending.has(msg.id)) { pending.get(msg.id)!(msg); pending.delete(msg.id); }
	});
	const send = (method: string, params: object = {}) => new Promise<any>((resolve, reject) => {
		const n = ++id;
		pending.set(n, (msg) => msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result));
		ws!.send(JSON.stringify({ id: n, method, params }));
	});
	const evaluate = async (expression: string) => {
		const res = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
		if (res.exceptionDetails) throw new Error(`page: ${res.exceptionDetails.exception?.description ?? res.exceptionDetails.text}`);
		return res.result.value;
	};
	const until = (cond: string, limit = 300) => evaluate(`(async () => { for (let i = 0; i < ${limit}; i++) { if (${cond}) return true; await new Promise(r => setTimeout(r, 50)); } return false; })()`);
	const key = (k: string, code: string, vk: number, mods = 0) => send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers: mods })
		.then(() => send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers: mods }));
	const up = () => key("ArrowUp", "ArrowUp", 38);
	const down = () => key("ArrowDown", "ArrowDown", 40);
	const typeAndSend = async (text: string) => {
		await evaluate(`(() => { const i = document.getElementById('input'); i.focus(); i.value = ${JSON.stringify(text)}; })()`);
		const rows = await evaluate(`document.querySelectorAll('.msg.mine').length`);
		for (let attempt = 0; attempt < 20; attempt++) {
			await key("Enter", "Enter", 13);
			if (await until(`document.getElementById('input').value === '' && document.querySelectorAll('.msg.mine').length > ${rows}`, 20)) return;
		}
		const page = await evaluate(`({ v: document.getElementById('input').value, mine: document.querySelectorAll('.msg.mine').length, conn: document.getElementById('conn-status')?.textContent, omo: document.getElementById('omo-status')?.textContent, transition: !document.getElementById('session-transition').hidden, slash: !document.getElementById('slash-menu').hidden, msgs: document.getElementById('messages').innerText.slice(0, 300), dev: document.getElementById('dev-log').innerText.slice(-600) })`);
		throw new Error(`send did not complete: ${JSON.stringify(page)}`);
	};
	const value = () => evaluate(`document.getElementById('input').value`);
	const strip = () => evaluate(`(() => { const e = document.getElementById('last-sent'); const b = e.getBoundingClientRect(); const h = document.querySelector('.chat-head').getBoundingClientRect();
		return { hidden: e.hidden, text: e.textContent, title: e.title, truncated: e.scrollWidth > e.clientWidth, height: Math.round(b.height), belowHeader: Math.round(b.top) === Math.round(h.bottom), whiteSpace: getComputedStyle(e).whiteSpace, before: getComputedStyle(e, '::before').content }; })()`);
	const shot = async (name: string) => Bun.write(join(OUT, name), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));

	await send("Page.enable");
	await send("Runtime.enable");
	await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
	await send("Page.navigate", { url: origin });
	r.connected = await until(`document.getElementById('input') && !document.getElementById('model-select').disabled || document.querySelector('#conn-status')?.textContent?.includes('연결')`);
	r.historyLoaded = await until(`document.getElementById('dev-log').innerText.includes('기록')`);
	r.emptyHidden = (await strip()).hidden;

	const long = "아주 긴 메시지입니다. ".repeat(30) + "끝";
	await typeAndSend("첫째 메시지");
	await until(`!document.getElementById('last-sent').hidden`);
	await typeAndSend(long);
	await until(`document.getElementById('last-sent').title.endsWith('끝')`);
	r.desktop = await strip();
	await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 400, y: 70 });
	await shot("18-desktop-1440.png");

	await evaluate(`document.getElementById('input').focus()`);
	await send("Input.insertText", { text: "작성 중 초안" });
	await up();
	r.up1 = await value();
	await up();
	r.up2 = await value();
	await up();
	r.up3 = await value();
	await down();
	r.down1 = await value();
	await down();
	r.down2 = await value();
	await shot("17-desktop-1440-restored-draft.png");
	await evaluate(`(() => { const i = document.getElementById('input'); i.value = '한 줄\\n두 줄'; i.setSelectionRange(i.value.length, i.value.length); })()`);
	await up();
	r.multilineCaret = await evaluate(`(() => { const i = document.getElementById('input'); return { value: i.value, caret: i.selectionStart }; })()`);
	await evaluate(`(() => { const i = document.getElementById('input'); i.value = '/'; i.dispatchEvent(new Event('input')); })()`);
	r.slashOpen = await evaluate(`!document.getElementById('slash-menu').hidden`);
	await up();
	r.slashValue = await value();
	await evaluate(`(() => { const i = document.getElementById('input'); i.value = ''; i.dispatchEvent(new Event('input')); })()`);
	await key("e", "KeyE", 69, 2);
	r.ctrlE = await evaluate(`document.getElementById('toggle-dev').getAttribute('aria-expanded')`);
	await key("e", "KeyE", 69, 2);
	await up();
	r.upAfterCtrlE = await value();

	await send("Page.reload");
	await until(`!document.getElementById('last-sent').hidden && document.getElementById('last-sent').title.endsWith('끝')`);
	r.afterReload = (await strip()).title === long;
	await evaluate(`document.getElementById('input').focus()`);
	await up();
	r.upAfterReload = (await value()) === long;
	await evaluate(`(() => { const i = document.getElementById('input'); i.value = ''; })()`);

	await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
	await until(`true`, 2);
	r.mobile = await strip();
	await shot("18-mobile-390.png");
	await evaluate(`document.getElementById('last-sent').click()`);
	r.mobileOpen = await strip();
	await shot("18-mobile-390-open.png");
	await evaluate(`document.getElementById('last-sent').click()`);

	await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
		const Native = WebSocket; let first = true;
		window.WebSocket = class extends Native {
			constructor(...a) { super(...a); const out = this.send.bind(this); window.__sent = []; this.send = (d) => { const m = JSON.parse(d); if (m.type === 'history.get') window.__sent.push(m); return out(d); }; const add = this.addEventListener.bind(this);
				this.addEventListener = (type, fn, o) => add(type, type !== 'message' ? fn : (ev) => {
					const m = JSON.parse(ev.data);
					if (first && m.type === 'history' && m.data.mode !== 'before' && m.data.mode !== 'after') { first = false;
						const last = Math.max(...m.data.events.filter((e) => e.type === 'message.user').map((e) => e.seq));
						m.data.events = m.data.events.filter((e) => e.seq > last); m.data.hasMore = true; window.__trimmed = m.data.events.length;
						return fn(new MessageEvent('message', { data: JSON.stringify(m) })); }
					return fn(ev); }, o);
				Object.defineProperty(this, 'onmessage', { set: (fn) => this.addEventListener('message', fn) });
			} };
	})()` });
	await send("Page.reload");
	r.scanFound = await until(`document.getElementById('last-sent').title.endsWith('끝') && !document.getElementById('last-sent').hidden`);
	r.scanTrimmed = await evaluate(`window.__trimmed ?? null`);
	r.scanRequests = await evaluate(`window.__sent.map((m) => m.before ?? null)`);

	console.log(JSON.stringify(r, (_k, v) => typeof v === "string" && v.length > 40 ? v.slice(0, 20) + "…" + v.slice(-12) + ` (len ${v.length})` : v, 2));
	const d = r.desktop as any, m = r.mobile as any, mo = r.mobileOpen as any;
	const ok = r.emptyHidden === true && d.hidden === false && d.truncated && d.belowHeader && d.title === long && d.whiteSpace === "nowrap"
		&& r.up1 === long && r.up2 === "첫째 메시지" && r.up3 === "첫째 메시지" && r.down1 === long && r.down2 === "작성 중 초안"
		&& (r.multilineCaret as any).value === "한 줄\n두 줄" && r.slashOpen === true && r.slashValue === "/"
		&& r.ctrlE === "true" && r.upAfterCtrlE === long && r.afterReload === true && r.upAfterReload === true
		&& m.hidden === false && m.truncated && m.belowHeader && mo.whiteSpace === "pre-wrap" && mo.text === long
		&& r.scanFound === true && typeof r.scanTrimmed === "number" && (r.scanRequests as unknown[]).filter((b) => b !== null).length >= 1;
	console.log(ok ? "QA_PASS" : "QA_FAIL");
	process.exitCode = ok ? 0 : 1;
} finally {
	ws?.close();
	chrome.kill();
	await chrome.exited;
	await stopQuestionGateway(gateway);
	rpc.stop();
	rmSync(profile, { recursive: true, force: true });
	rmSync(root, { recursive: true, force: true });
	console.log(`cleanup: chrome exited=${chrome.exitCode ?? chrome.signalCode}, profile removed=${!existsSync(profile)}, gateway root removed=${!existsSync(root)}`);
}

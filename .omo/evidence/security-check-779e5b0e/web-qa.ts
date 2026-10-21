// Owned headless Chrome QA for improvement 165 (work 779e5b0e): the security check card, send / don't send, the settings
// toggle and its persistence across a gateway restart. Real gateway + native OMO with the fake provider (inbox fixture),
// temp Chrome profile, fake media. Every process and temp folder is removed on success, failure and interrupt.
// Run from the worktree root: bun .omo/evidence/security-check-779e5b0e/web-qa.ts <out dir>
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startInboxServer } from "../../../test/fixtures/inbox-server.ts";

const OUT = process.argv[2]!;
mkdirSync(OUT, { recursive: true });
const CHROME = `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const secret = ["gh", "p_", "Zq9".repeat(13)].join("");
const secret2 = ["gh", "p_", "Yw8".repeat(13)].join("");
const ip = ["10.20", ".30.40"].join("");
const r: Record<string, unknown> = {};
const server = await startInboxServer();
const profile = mkdtempSync(join(tmpdir(), "zgw-security-chrome-"));
const chrome = Bun.spawn([CHROME, "--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--no-first-run",
	"--no-default-browser-check", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--window-size=1280,900", "about:blank"],
	{ stdout: "ignore", stderr: "ignore" });
let ws: WebSocket | null = null;
let cleaned = false;
const cleanup = async () => {
	if (cleaned) return;
	cleaned = true;
	try { ws?.close(); } catch {}
	chrome.kill("SIGKILL");
	await chrome.exited.catch(() => {});
	rmSync(profile, { recursive: true, force: true });
	await server.stop().catch((error) => console.error("server stop:", error));
};
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => void cleanup().finally(() => process.exit(130)));

const prompts = () => server.rpcCommands.filter((c) => c.type === "prompt").map((c) => JSON.stringify(c));
const engineSaw = (value: string) => prompts().some((p) => p.includes(value));
const sessionHas = (value: string) => existsSync(server.mainPath) && readFileSync(server.mainPath, "utf8").includes(value);
const waitFor = async (label: string, cond: () => boolean, ms = 30_000) => {
	const end = Date.now() + ms;
	while (!cond()) {
		if (Date.now() > end) throw new Error(`timeout: ${label}`);
		await Bun.sleep(50);
	}
};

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
	const until = async (label: string, cond: string, limit = 400) => {
		const ok = await evaluate(`(async () => { for (let i = 0; i < ${limit}; i++) { if (${cond}) return true; await new Promise(r => setTimeout(r, 50)); } return false; })()`);
		if (!ok) throw new Error(`page timeout: ${label}`);
	};
	const shot = async (name: string) => Bun.write(join(OUT, name), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
	const typeAndEnter = async (text: string) => {
		await evaluate(`(() => { const i = document.getElementById('input'); i.focus(); i.value = ${JSON.stringify(text)}; })()`);
		await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
		await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
	};
	const openCards = `document.querySelectorAll('.security-card:not(.done)')`;
	const click = (selector: string) => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);

	await send("Page.enable");
	await send("Runtime.enable");
	await send("Page.navigate", { url: server.webUrl });
	await until("connected", `document.getElementById('dev-log')?.innerText.includes('기록')`);
	await until("security toggle read", `document.getElementById('toggle-security').textContent === '보안검사 켜짐'`);

	// (a) A message with findings is held: the card lists the values, nothing reaches the engine. Don't send drops it.
	const before = prompts().length;
	await typeAndEnter(`배포 토큰은 ${secret} 이고\n서버는 ${ip} 입니다`);
	await until("card shown", `${openCards}.length === 1`);
	r.a_cardValues = await evaluate(`[...document.querySelectorAll('.security-card:not(.done) li')].map(li => li.textContent.includes(${JSON.stringify(secret)}) || li.textContent.includes(${JSON.stringify(ip)}))`);
	r.a_cardPlaces = await evaluate(`[...document.querySelectorAll('.security-card:not(.done) .security-place')].map(e => e.textContent)`);
	r.a_question = await evaluate(`document.querySelector('.security-card:not(.done) .security-question').textContent`);
	await Bun.sleep(1000);
	r.a_engineSawWhileHeld = engineSaw(secret);
	await shot("a1-held-card.png");
	await click(".security-card:not(.done) .security-actions .neutral");
	await until("dropped", `document.querySelectorAll('.security-card.done').length === 1`);
	r.a_dropStatus = await evaluate(`document.querySelector('.security-card.done .security-status').textContent`);
	r.a_draftRestored = await evaluate(`document.getElementById('input').value.includes(${JSON.stringify(secret)})`);
	await Bun.sleep(1000);
	r.a_engineSawAfterDrop = engineSaw(secret);
	r.a_sessionFileHasValueAfterDrop = sessionHas(secret);
	r.a_promptsAfterDrop = prompts().length - before;
	await shot("a2-dropped.png");
	// Send again, then choose send: the original message reaches the engine.
	await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
	await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
	await until("second card", `${openCards}.length === 1`);
	await click(".security-card:not(.done) .security-actions .btn:not(.neutral)");
	await waitFor("engine got the sent message", () => engineSaw(secret));
	await until("sent status", `[...document.querySelectorAll('.security-card.done .security-status')].some(e => e.textContent === '보냈습니다.')`);
	r.a_engineSawAfterSend = engineSaw(secret);
	await shot("a3-sent.png");

	// (b) A clean message goes straight to the engine without a card.
	const cards = await evaluate(`document.querySelectorAll('.security-card').length`);
	await typeAndEnter("오늘 할 일을 정리해 주세요");
	await waitFor("clean message reached the engine", () => engineSaw("오늘 할 일을 정리해 주세요"));
	r.b_noNewCard = (await evaluate(`document.querySelectorAll('.security-card').length`)) === cards;
	await shot("b-clean-sent.png");

	// (c) Settings off: a message with findings goes to the engine with no card.
	await click("#toggle-settings");
	await until("settings open", `!document.getElementById('settings').hidden`);
	await click("#toggle-security");
	await until("toggle off", `document.getElementById('toggle-security').textContent === '보안검사 꺼짐'`);
	await evaluate(`document.getElementById('security-check').scrollIntoView()`);
	await shot("c1-settings-off.png");
	await click("#settings-close");
	await typeAndEnter(`꺼진 상태에서 ${secret2}`);
	await waitFor("unchecked message reached the engine", () => engineSaw(secret2));
	r.c_noNewCard = (await evaluate(`document.querySelectorAll('.security-card').length`)) === cards;
	r.c_engineSawWithCheckOff = engineSaw(secret2);
	await shot("c2-off-sent.png");

	// (d) A gateway restart keeps the setting off.
	await server.restart();
	await send("Page.reload");
	await until("reconnected", `document.getElementById('dev-log')?.innerText.includes('기록')`);
	await until("toggle read after restart", `document.getElementById('toggle-security').textContent !== '' && document.getElementById('toggle-security').getAttribute('aria-pressed') === 'false'`);
	r.d_toggleAfterRestart = await evaluate(`document.getElementById('toggle-security').textContent`);
	r.d_apiAfterRestart = await (await fetch(`${server.webUrl}/api/settings/security-check`)).json();
	await click("#toggle-settings");
	await until("settings open again", `!document.getElementById('settings').hidden`);
	await evaluate(`document.getElementById('security-check').scrollIntoView()`);
	await shot("d-after-restart-still-off.png");

	// Restart policy: a held message is dropped unsent by a restart, and the card says so.
	await click("#toggle-security");
	await until("toggle on", `document.getElementById('toggle-security').textContent === '보안검사 켜짐'`);
	await click("#settings-close");
	await typeAndEnter(`재시작 확인 ${ip}`);
	await until("held before restart", `${openCards}.length === 1`);
	await server.restart();
	await until("lost after restart", `[...document.querySelectorAll('.security-card.done .security-status')].some(e => e.textContent.includes('다시 시작'))`, 1200);
	r.e_lostAfterRestart = true;
	r.e_engineSawLost = engineSaw("재시작 확인");
	await shot("e-held-lost-after-restart.png");
	r.pass = r.a_engineSawWhileHeld === false && r.a_engineSawAfterDrop === false && r.a_sessionFileHasValueAfterDrop === false &&
		r.a_engineSawAfterSend === true && r.b_noNewCard === true && r.c_noNewCard === true && r.c_engineSawWithCheckOff === true &&
		r.d_toggleAfterRestart === "보안검사 꺼짐" && (r.d_apiAfterRestart as { enabled: boolean }).enabled === false && r.e_engineSawLost === false &&
		(r.a_cardValues as boolean[]).length === 2 && (r.a_cardValues as boolean[]).every(Boolean) && r.a_draftRestored === true;
} catch (error) {
	r.error = error instanceof Error ? error.message : String(error);
	r.pass = false;
} finally {
	await cleanup();
	r.cleanedUp = !existsSync(profile);
	writeFileSync(join(OUT, "web-qa-result.json"), `${JSON.stringify(r, null, 2)}\n`);
	console.log(JSON.stringify(r, null, 2));
}
process.exit(r.pass ? 0 : 1);

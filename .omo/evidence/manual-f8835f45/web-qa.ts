// Web QA for the 설정 "매뉴얼" button (work f8835f45): an isolated gateway from this worktree (contract harness, temp
// root, free ports, fake RPC) and an owned headless Chrome (fake microphone/camera) on the real web UI. Opens 설정 →
// 매뉴얼, checks the Korean manual renders with tables and code, switches to English with the button and back with the
// first-line link, closes with Esc, and captures desktop 1280 and mobile 390 screenshots. Run with the gateway variables unset.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freePort, type GatewayProcess, startQuestionGateway, startQuestionRpc, stopQuestionGateway } from "../../../test/contract/question-notifications.harness.ts";

const OUT = join(import.meta.dir, "shots");
mkdirSync(OUT, { recursive: true });
const CHROME = `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const result: Record<string, unknown> = {};
const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-manual-qa-")));
const port = freePort();
const rpc = startQuestionRpc();
let gateway: GatewayProcess | null = null;
let chrome: ReturnType<typeof Bun.spawn> | null = null;
let profile: string | null = null;
let cdp: WebSocket | null = null;
let ok = false;
try {
	gateway = await startQuestionGateway(root, port, freePort(), rpc.url);
	profile = mkdtempSync(join(tmpdir(), "zgw-manual-chrome-"));
	chrome = Bun.spawn([CHROME, "--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check",
		"--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--window-size=1280,900", "about:blank"], { stdout: "ignore", stderr: "ignore" });
	const portFile = join(profile, "DevToolsActivePort");
	for (let i = 0; i < 100 && !existsSync(portFile); i++) await Bun.sleep(100);
	const dport = readFileSync(portFile, "utf8").split("\n")[0];
	const targets = await (await fetch(`http://127.0.0.1:${dport}/json/list`)).json() as { type: string; webSocketDebuggerUrl: string }[];
	cdp = new WebSocket(targets.find((t) => t.type === "page")!.webSocketDebuggerUrl);
	await new Promise((res) => cdp!.addEventListener("open", res, { once: true }));
	let seq = 0;
	const pending = new Map<number, (v: any) => void>();
	cdp.addEventListener("message", (m) => {
		const msg = JSON.parse(String(m.data));
		if (msg.id && pending.has(msg.id)) { pending.get(msg.id)!(msg); pending.delete(msg.id); }
		if (msg.method === "Runtime.exceptionThrown") ((result.pageErrors ??= []) as string[]).push(msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text);
	});
	const send = (method: string, params: object = {}) => new Promise<any>((resolve, reject) => {
		const n = ++seq;
		pending.set(n, (msg) => msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result));
		cdp!.send(JSON.stringify({ id: n, method, params }));
	});
	const evaluate = async (expression: string) => {
		const res = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
		if (res.exceptionDetails) throw new Error(`page: ${res.exceptionDetails.exception?.description ?? res.exceptionDetails.text}`);
		return res.result.value;
	};
	const until = async (cond: string, label: string, seconds = 30) => {
		const hit = await evaluate(`(async () => { for (let i = 0; i < ${seconds * 20}; i++) { try { if (${cond}) return true; } catch {} await new Promise(r => setTimeout(r, 50)); } return false; })()`);
		if (hit !== true) throw new Error(`timeout: ${label}`);
	};
	const view = () => evaluate(`(() => { const b = document.getElementById('manual-body'); return { open: !document.getElementById('manual').hidden,
		lang: document.getElementById('manual').lang, button: document.getElementById('manual-lang').textContent, h1: b.querySelector('h1')?.textContent ?? null,
		tables: b.querySelectorAll('table').length, codes: b.querySelectorAll('code').length, status: document.getElementById('manual-status').textContent,
		focusInside: document.getElementById('manual').contains(document.activeElement) }; })()`);
	const desktop = { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false };
	const mobile = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };
	const shot = async (name: string) => Bun.write(join(OUT, name), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
	const both = async (name: string, scroll = 0) => {
		for (const [size, metrics] of [["desktop-1280", desktop], ["mobile-390", mobile]] as const) {
			await send("Emulation.setDeviceMetricsOverride", metrics);
			await evaluate(`document.getElementById('manual-body').scrollTop = ${scroll}`);
			await shot(`${name}-${size}.png`);
		}
		await send("Emulation.setDeviceMetricsOverride", desktop);
	};
	await send("Page.enable");
	await send("Runtime.enable");
	await send("Emulation.setDeviceMetricsOverride", desktop);
	await send("Page.navigate", { url: `http://127.0.0.1:${port}/` });
	await until(`document.getElementById('toggle-settings')?.onclick !== null && document.getElementById('manual-open')?.onclick !== null`, "app.js wired the buttons");
	await evaluate(`document.getElementById('toggle-settings').click()`);
	await until(`!document.getElementById('settings').hidden`, "settings open");
	await shot("0-settings-button-desktop-1280.png");
	await send("Emulation.setDeviceMetricsOverride", mobile);
	await shot("0-settings-button-mobile-390.png");
	await send("Emulation.setDeviceMetricsOverride", desktop);

	await evaluate(`document.getElementById('manual-open').click()`);
	await until(`document.querySelector('#manual-body h1') !== null`, "Korean manual rendered");
	result.korean = await view();
	await both("1-manual-ko-top");
	const shortcutsTop = await evaluate(`(() => { const h = [...document.querySelectorAll('#manual-body h2')].find((e) => e.textContent.includes('단축키')); return h ? h.offsetTop - document.getElementById('manual-body').offsetTop : 0; })()`);
	await both("2-manual-ko-shortcuts", shortcutsTop);

	await evaluate(`document.getElementById('manual-lang').click()`);
	await until(`document.getElementById('manual').lang === 'en' && document.querySelector('#manual-body h1')?.textContent.includes('manual')`, "English by the button");
	result.english = await view();
	await both("3-manual-en-top");

	await evaluate(`document.querySelector('#manual-body a[href="manual.ko.md"]').click()`);
	await until(`document.getElementById('manual').lang === 'ko' && document.querySelector('#manual-body h1')?.textContent.includes('설명서')`, "Korean by the first-line link");
	result.koreanByLink = await view();

	await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
	await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
	await until(`document.getElementById('manual').hidden`, "Esc closes the manual");
	result.afterEsc = { manualHidden: await evaluate(`document.getElementById('manual').hidden`), settingsOpen: await evaluate(`!document.getElementById('settings').hidden`),
		focus: await evaluate(`document.activeElement?.id ?? null`) };
	const k = result.korean as { tables: number; codes: number; focusInside: boolean; button: string };
	const e = result.english as { button: string };
	const after = result.afterEsc as { manualHidden: boolean; settingsOpen: boolean; focus: string | null };
	ok = k.tables >= 3 && k.codes > 0 && k.focusInside && k.button === "English" && e.button === "한국어" && after.manualHidden && after.settingsOpen && after.focus === "manual-open";
} catch (error) {
	result.error = error instanceof Error ? error.stack ?? error.message : String(error);
} finally {
	cdp?.close();
	if (chrome !== null) { chrome.kill(); await chrome.exited; }
	if (profile !== null) rmSync(profile, { recursive: true, force: true });
	await stopQuestionGateway(gateway);
	rpc.stop();
	rmSync(root, { recursive: true, force: true });
	result.cleanup = { chromeProfileRemoved: profile === null || !existsSync(profile), rootRemoved: !existsSync(root) };
	result.ok = ok;
	writeFileSync(join(import.meta.dir, "web-qa-result.json"), `${JSON.stringify(result, null, 2)}\n`);
	console.log(JSON.stringify(result, null, 2));
	console.log(ok ? "QA_PASS" : "QA_FAIL");
	process.exitCode = ok ? 0 : 1;
}

// Owned headless Chrome QA for bug 259 (work ff65ebf1): the web settings "Formal verification" group shows one row per
// tool with "Not installed" and an Install button, no overall switch, in English and Korean at desktop and phone width.
// Then Install without Homebrew (failed + cause), and Install with a fake brew that waits on a gate file (Installing…)
// and then fails (failed + brew cause). No real Homebrew runs and nothing is downloaded. Real gateway (isolated home,
// isolated ports) + pinned OMO with the fake provider, temp Chrome profile, --mute-audio, fake media. Every process and
// temp folder is removed on success, failure and interrupt.
// Run from the worktree root: bun .omo/evidence/formal-install-ff65ebf1/web-qa.ts <out dir>
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startInboxServer } from "../../../test/fixtures/inbox-server.ts";

const OUT = process.argv[2]!;
mkdirSync(OUT, { recursive: true });
const CHROME = `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const r: Record<string, unknown> = {};
const brewDir = mkdtempSync(join(tmpdir(), "zgw-formal-fake-brew-"));
const brew = join(brewDir, "brew");
const gate = join(brewDir, "GATE");
const server = await startInboxServer({ env: { ZGW_BREW_BIN: brew } });
const profile = mkdtempSync(join(tmpdir(), "zgw-formal-chrome-"));
const chrome = Bun.spawn([CHROME, "--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--no-first-run",
	"--no-default-browser-check", "--mute-audio", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
	"--window-size=1280,900", "about:blank"], { stdout: "ignore", stderr: "ignore" });
let ws: WebSocket | null = null;
let evaluateAtError: (expression: string) => Promise<unknown> = async () => null;
let cleaned = false;
const cleanup = async () => {
	if (cleaned) return;
	cleaned = true;
	try { ws?.close(); } catch {}
	chrome.kill("SIGKILL");
	await chrome.exited.catch(() => {});
	rmSync(profile, { recursive: true, force: true });
	rmSync(brewDir, { recursive: true, force: true });
	await server.stop().catch((error) => console.error("server stop:", error));
};
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => void cleanup().finally(() => process.exit(130)));

const api = (path: string, init?: RequestInit) => fetch(`${server.webUrl}${path}`, init);
const setLanguage = async (language: "en" | "ko") => {
	const res = await api("/api/settings/language", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language }) });
	if (!res.ok) throw new Error(`language ${language}: ${res.status}`);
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
	evaluateAtError = evaluate;
	const until = async (label: string, cond: string, limit = 400) => {
		const ok = await evaluate(`(async () => { for (let i = 0; i < ${limit}; i++) { if (${cond}) return true; await new Promise(r => setTimeout(r, 50)); } return false; })()`);
		if (!ok) throw new Error(`page timeout: ${label}`);
	};
	const shot = async (name: string) => {
		const rect = await evaluate(`(() => { const b = document.getElementById('formal-verification').getBoundingClientRect(); return { x: b.left, y: b.top, width: b.width, height: b.height }; })()`);
		const clip = { ...rect, scale: 1 };
		await Bun.write(join(OUT, name), Buffer.from((await send("Page.captureScreenshot", { format: "png", clip })).data, "base64"));
	};
	const row = `document.querySelector('#formal-tools li')`;
	const installButton = `[...document.querySelectorAll('#formal-tools li button')].find(b => !b.classList.contains('switch') && !b.classList.contains('info-tip') && !b.hidden && b.offsetParent !== null)`;
	const facts = () => evaluate(`(() => {
		const li = ${row};
		const button = ${installButton};
		const section = document.getElementById('formal-verification');
		const box = li?.getBoundingClientRect();
		return {
			title: section.querySelector('.section-label')?.textContent.trim(),
			overallSwitch: document.getElementById('toggle-formal') !== null,
			switchesInSection: section.querySelectorAll('button.switch').length,
			rowText: li?.innerText.replace(/\\s+/g, ' ').trim(),
			install: button ? { text: button.textContent.trim(), disabled: button.disabled } : null,
			rowFits: box ? box.right <= document.documentElement.clientWidth + 0.5 : null,
			sectionScrollOverflow: section.scrollWidth > section.clientWidth,
		};
	})()`);
	const openSettings = async () => {
		await until("settings toggle wired", `typeof document.getElementById('toggle-settings').onclick === 'function'`);
		await evaluate(`document.getElementById('settings').hidden || document.getElementById('settings-close').click()`);
		await evaluate(`document.getElementById('toggle-settings').click()`);
		await until("settings open", `!document.getElementById('settings').hidden`);
		await until("formal tools read", `${row} !== null`);
		await evaluate(`document.getElementById('formal-verification').scrollIntoView({ block: 'center' })`);
		await Bun.sleep(300);
	};
	const viewport = async (phone: boolean) => {
		if (phone) await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
		else await send("Emulation.clearDeviceMetricsOverride");
	};
	const load = async (language: "en" | "ko", phone: boolean) => {
		await setLanguage(language);
		await viewport(phone);
		await send("Page.navigate", { url: server.webUrl });
		await until("app loaded", `document.documentElement.lang === '${language}'`);
		await openSettings();
	};

	await send("Page.enable");
	await send("Runtime.enable");
	// (a) Not installed + Install button, four views.
	for (const language of ["en", "ko"] as const) {
		for (const phone of [false, true]) {
			await load(language, phone);
			const name = `a-${language}-${phone ? "phone" : "desktop"}-not-installed`;
			r[name] = await facts();
			await shot(`${name}.png`);
		}
	}
	// (b) Korean phone: Install without Homebrew -> failed with the Homebrew cause and the Install button again.
	await load("ko", true);
	await evaluate(`(${installButton}).click()`);
	await until("brew missing failure", `${row}.innerText.includes('Homebrew(brew)를 찾지 못했습니다')`);
	r.b_ko_phone_brew_missing = await facts();
	await shot("b-ko-phone-brew-missing.png");
	// (c) English desktop: a fake brew that waits on a gate shows Installing…, then fails.
	writeFileSync(brew, `#!/bin/sh\ncase "$1" in\n  list) exit 1 ;;\n  install) while [ ! -f "${gate}" ]; do sleep 0.1; done; echo "Error: fake brew for the QA refuses to install" >&2; exit 1 ;;\n  *) exit 1 ;;\nesac\n`);
	chmodSync(brew, 0o755);
	await load("en", false);
	await evaluate(`(${installButton}).click()`);
	await until("installing", `${row}.innerText.includes('Installing')`);
	r.c_en_desktop_installing = await facts();
	r.c_api_installing = await (await api("/api/settings/formal-verification")).json();
	await shot("c1-en-desktop-installing.png");
	writeFileSync(gate, "");
	await until("brew failure", `${row}.innerText.includes('brew install failed')`);
	r.c_en_desktop_failed = await facts();
	await shot("c2-en-desktop-install-failed.png");
	r.d_api_after = await (await api("/api/settings/formal-verification")).json();
	const views = ["a-en-desktop-not-installed", "a-en-phone-not-installed", "a-ko-desktop-not-installed", "a-ko-phone-not-installed"].map((k) => r[k] as any);
	r.pass = views.every((v) => v.overallSwitch === false && v.switchesInSection === 1 && v.install !== null && v.install.disabled === false && v.rowFits === true) &&
		views[0].install.text === "Install" && views[2].install.text === "설치" && views[0].rowText.includes("Not installed") && views[2].rowText.includes("설치 안 됨") &&
		views[0].title === "Formal verification" && views[2].title === "형식 검증" &&
		(r.b_ko_phone_brew_missing as any).install?.text === "설치" && (r.c_en_desktop_installing as any).install === null &&
		(r.c_api_installing as any).tools[0].status === "installing" && (r.c_en_desktop_failed as any).install?.text === "Install" &&
		(r.d_api_after as any).tools[0].status === "failed";
} catch (error) {
	r.error = error instanceof Error ? error.message : String(error);
	r.pass = false;
	try {
		const targets = await (await fetch(`http://127.0.0.1:${readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]}/json/list`)).json() as { type: string; url: string; title: string }[];
		r.pageAtError = targets.filter((t) => t.type === "page").map((t) => ({ url: t.url.replace(server.webUrl, "<web>"), title: t.title }));
		r.apiAtError = await (await api("/api/settings/formal-verification")).json();
		r.chatAtError = await evaluateAtError(`[...document.querySelectorAll('.system, .msg.system, .error')].slice(-3).map(e => e.textContent.trim().slice(0, 200))`);
		r.rowAtError = await evaluateAtError(`document.querySelector('#formal-tools li')?.innerText`);
	} catch (debugError) { r.debugError = String(debugError); }
} finally {
	await cleanup();
	r.cleanedUp = !existsSync(profile) && !existsSync(brewDir);
	writeFileSync(join(OUT, "web-qa-result.json"), `${JSON.stringify(r, null, 2)}\n`);
	console.log(JSON.stringify(r, null, 2));
}
process.exit(r.pass ? 0 : 1);

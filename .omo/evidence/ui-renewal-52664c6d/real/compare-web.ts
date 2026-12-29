// Work 52664c6d: the sixteen web screens of the approved mockups beside the page, light and dark, at the mockups' own 1440x960; the same
// screens at 1024 and 390, and in low-spec mode, for which there is no mockup of each. The data is invented (test/preview).
//   bun compare-web.ts <repository> <folder of the mockups' pictures> <folder for pictures> [a pattern of names, as 0[1-6]] [en]
// With "en" the screens are in English, at the three widths and without a mockup: for the count of texts that are cut.
// A pair is one JPEG: the mockup at the left, the page at the right. The pictures of the other widths are the page alone.
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [repo, mockups, out, only, english] = process.argv.slice(2);
if (!repo || !mockups || !out) throw new Error("usage: bun compare-web.ts <repo> <mockups> <out> [filter]");
const free = () => { const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() }); const port = probe.port!; void probe.stop(true); return port; };
const PAGES = free(), SETUP = 5481;
const wait = (ms: number) => `new Promise((r) => setTimeout(r, ${ms}))`;
const click = (selector: string) => `document.querySelector(${JSON.stringify(selector)}).click()`;
const pane = (name: string) => `${click("#toggle-settings")}; ${click(`[data-show-pane="${name}"]`)}`;
const setup = (steps: number) => `for (let i = 0; i < ${steps}; i++) { await ${wait(400)}; const skip = document.getElementById("setup-skip"); (skip.hidden ? document.getElementById("setup-next") : skip).click(); } await ${wait(400)}`;
/** The dots of the work drawing need about six seconds to make the face. */
const FACE = 6500;
interface Screen { readonly at: string; readonly name: string; readonly query?: string; readonly path?: string; readonly port?: number; readonly js?: string; readonly ms?: number }
const DRAFT = 'const i = document.getElementById("input"); i.value = "파일 첨부 검증 결과를 표로 정리해 줘."; i.focus(); i.dispatchEvent(new Event("input"))';
const SCREENS: readonly Screen[] = [
	{ at: "01", name: "chat", query: "&update=1&usage=signin", js: DRAFT, ms: FACE },
	{ at: "02", name: "chat-folded-clip", query: "&update=1&usage=signin", js: `if (document.querySelector("#insight .usage-fold")?.offsetParent) ${click("#insight .usage-fold")}; ${DRAFT}; await ${wait(400)}; ${click("#attach-open")}` },
	{ at: "03", name: "settings-display", js: pane("display") }, { at: "04", name: "settings-voice", js: pane("voice") }, { at: "05", name: "settings-notify", js: pane("notify") },
	{ at: "06", name: "settings-accounts", js: pane("accounts") }, { at: "07", name: "settings-phone", js: pane("phone") }, { at: "08", name: "settings-security", js: pane("security") },
	{ at: "09", name: "settings-auto", js: pane("auto") }, { at: "10", name: "settings-update", query: "&update=1", js: pane("update") },
	// What the same mockups show after a press: the QR codes, the question before a removal, the form of a scheduled run.
	{ at: "07", name: "settings-phone-codes", js: `${pane("phone")}; await ${wait(400)}; ${click("#enroll-renew")}; ${click("#apk-renew")}`, ms: 1500 },
	{ at: "08", name: "settings-security-remove", js: `${pane("security")}; await ${wait(400)}; ${click("#security-allowed-list .text-btn:not(.security-scope)")}; ${click("#security-baseline-list .text-btn")}` },
	{ at: "09", name: "settings-auto-form", js: `${pane("auto")}; await ${wait(400)}; ${click("#scheduled-runs-body [data-action='add']")}; await ${wait(200)}; const c = document.querySelector("form.schedule-form [data-field='cadence']"); c.value = "weekly"; c.dispatchEvent(new Event("change")); for (const day of [1, 4]) document.querySelector(\`form.schedule-form [data-day="\${day}"]\`).click()` },
	{ at: "11", name: "work-trouble", query: "&work=trouble", js: click("#toggle-status"), ms: FACE },
	// Offline: the page's own sign of a lost connection, its socket closed for good.
	{ at: "12", name: "work-offline", js: `${click("#toggle-status")}; const Real = WebSocket; window.WebSocket = class { constructor() { setTimeout(() => this.onclose?.({ code: 1006 }), 0); } close() {} send() {} }; Object.assign(window.WebSocket, { OPEN: 1, CONNECTING: 0, CLOSING: 2, CLOSED: 3 }); window.__sockets.forEach((s) => s.close())`, ms: FACE },
	{ at: "13", name: "setup-engine", path: "/", port: SETUP + 4 }, { at: "14", name: "setup-accounts", path: "/setup", query: "&accounts=none" }, { at: "15", name: "setup-phone", path: "/setup", js: setup(1) }, { at: "16", name: "setup-done", path: "/setup", js: setup(2) },
];
const servers = [Bun.spawn(["bun", join(repo, "test/preview/pages-server.ts"), String(PAGES)], { stdout: "pipe" }), Bun.spawn(["bun", join(repo, "test/preview/installer-server.ts"), String(SETUP), english === "en" ? "en" : "ko"], { stdout: "pipe" })];
for (const server of servers) await server.stdout.getReader().read();
const profile = mkdtempSync(join(tmpdir(), "zigmini-compare-"));
const chrome = Bun.spawn(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--hide-scrollbars",
	"--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdout: "ignore", stderr: "ignore" });
try {
	const portFile = join(profile, "DevToolsActivePort");
	for (let i = 0; i < 100 && !(await Bun.file(portFile).exists()); i++) await Bun.sleep(100);
	const [port, path] = (await Bun.file(portFile).text()).trim().split("\n");
	const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
	await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
	let id = 0;
	const waiting = new Map<number, (message: any) => void>();
	socket.onmessage = (event) => { const message = JSON.parse(String(event.data)); waiting.get(message.id)?.(message); waiting.delete(message.id); };
	const call = (method: string, params: object = {}, sessionId?: string) => new Promise<any>((ok, fail) => { waiting.set(++id, (m) => (m.error ? fail(new Error(`${method}: ${m.error.message}`)) : ok(m.result))); socket.send(JSON.stringify({ id, method, params, sessionId })); });
	const shoot = async (screen: Screen, theme: string, width: number, height: number, lite: boolean, file: string) => {
		const { targetId } = await call("Target.createTarget", { url: "about:blank" });
		const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
		const run = async (expression: string) => { const r = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId); if (r.exceptionDetails) throw new Error(`${screen.name}: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`); return r.result.value; };
		await call("Page.enable", {}, sessionId);
		await call("Page.addScriptToEvaluateOnNewDocument", { source: 'window.__sockets = []; const Own = window.WebSocket; window.WebSocket = class extends Own { constructor(...a) { super(...a); window.__sockets.push(this); } }; try { localStorage.setItem("zgw.tour.done", "1"); } catch {}' }, sessionId);
		await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
		await call("Page.navigate", { url: `http://127.0.0.1:${screen.port ?? PAGES}${screen.path ?? "/"}?lang=${english === "en" ? "en" : "ko"}&theme=${theme}${lite ? "&lite=1" : ""}${screen.query ?? ""}` }, sessionId);
		await run('new Promise((ok) => { const look = () => (document.readyState === "complete" && document.querySelector(".logo, .brand") ? ok() : setTimeout(look, 50)); look(); })');
		await Bun.sleep(500);
		if (screen.js) await run(`(async () => { ${screen.js}; })()`);
		await Bun.sleep(width === 1440 && english !== "en" ? screen.ms ?? 900 : 900);
		writeFileSync(file, Buffer.from((await call("Page.captureScreenshot", { format: "png" }, sessionId)).data, "base64"));
		// Text that is cut without an ellipsis of its own would be a fault: each box whose words are wider than it, and that hides them.
		const cut = await run(`[...document.querySelectorAll("button, a, span, p, h1, h2, h3, label, li")].filter((e) => { const s = getComputedStyle(e), b = e.getBoundingClientRect(); return b.width > 1 && b.height > 1 && b.left < innerWidth && s.visibility === "visible" && e.children.length === 0 && e.scrollWidth > e.clientWidth + 1 && s.overflowX !== "visible" && s.textOverflow !== "ellipsis"; }).map((e) => e.textContent.trim().slice(0, 40))`);
		const wide = await run("document.documentElement.scrollWidth > innerWidth");
		await call("Target.closeTarget", { targetId });
		console.log(`SHOT ${screen.at} ${screen.name} ${theme} ${width}${lite ? " lite" : ""} cut=${JSON.stringify(cut)} wider=${wide}`);
	};
	const magick = (args: string[]) => { const made = Bun.spawnSync(["ffmpeg", "-y", "-loglevel", "error", ...args]); if (made.exitCode !== 0) throw new Error(made.stderr.toString()); };
	const raw = join(profile, "raw"); mkdirSync(raw);
	for (const folder of ["1440", "1024", "390", "low-spec"]) mkdirSync(join(out, folder), { recursive: true });
	const names = readdirSync(mockups);
	const chosen = SCREENS.filter(({ at, name }) => !only || new RegExp(only).test(`${at}-${name}`));
	if (english === "en") {
		mkdirSync(join(out, "en"), { recursive: true });
		for (const screen of chosen) for (const [width, height] of [[1440, 960], [1024, 768], [390, 844]] as const) {
			await shoot(screen, "light", width, height, false, join(raw, "en.png"));
			magick(["-i", join(raw, "en.png"), "-q:v", "3", join(out, "en", `${screen.at}-${screen.name}-${width}.jpg`)]);
		}
	} else for (const screen of chosen) for (const theme of ["light", "dark"]) {
		const mockup = names.find((name) => name.normalize("NFC").startsWith(`${screen.at}-`) && name.normalize("NFC").includes(theme === "light" ? "밝은-화면" : "어두운-화면"));
		if (!mockup) throw new Error(`no mockup ${screen.at} ${theme}`);
		const at = (part: string) => join(raw, `${screen.at}-${theme}-${part}.png`);
		await shoot(screen, theme, 1440, 960, false, at("1440"));
		const [wide, high] = Bun.spawnSync(["ffprobe", "-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", join(mockups, mockup)]).stdout.toString().trim().split("x").map(Number);
		const tall = Math.max(960, Math.round((1440 * high!) / wide!));
		magick(["-i", join(mockups, mockup), "-i", at("1440"), "-filter_complex", `[0]scale=1440:-1,pad=1460:${tall}:0:0:gray[a];[1]pad=1440:${tall}:0:0:gray[b];[a][b]hstack`, "-q:v", "3", join(out, "1440", `${screen.at}-${screen.name}-${theme}.jpg`)]);
		for (const [folder, width, height, lite] of [["1024", 1024, 768, false], ["390", 390, 844, false], ["low-spec", 1440, 960, true]] as const) {
			await shoot(screen, theme, width, height, lite, at(folder));
			magick(["-i", at(folder), "-q:v", "3", join(out, folder, `${screen.at}-${screen.name}-${theme}.jpg`)]);
		}
	}
	console.log("COMPARE_DONE");
	socket.close();
} finally {
	chrome.kill();
	await chrome.exited;
	for (const server of servers) { server.kill(); await server.exited; }
	rmSync(profile, { recursive: true, force: true });
	console.log("COMPARE_CLEANED");
}

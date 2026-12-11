// Web onboarding todo 7: browser QA of the setup steps (/setup), the "Model accounts" settings section, the header notice and
// the Notion field against isolated gateways (bun src/main.ts over the contract harness with the fake sign-in providers), driven
// through the Aside CLI REPL (first in the browser order). Run it inside one heavy test slot from the worktree:
//   bun run heavy test --clean-env -- bun .omo/evidence/web-onboarding-login/task-7-web-onboarding-login/qa-accounts.ts
// World A: a fresh install without any account, the app port on. World B: a seeded Claude CLI login that must sign in again,
// the app port off. Every home, port and data folder is temporary; nothing of the production install is read or written.
// Each step is one `aside repl` call that opens its own tab, acts, prints `CHECK <json>` and `SHOT <name> <base64 png>` lines,
// puts the viewport back to the size of a fresh tab of the same window (Aside has no call that clears an override) and closes
// its tabs. Aside closes a call's tabs when the call ends, so a step that dies leaves none either.
// The fake code, the fake key and the Notion stand-in never enter a REPL command line or this script's output: a step reads them
// from a local vault server of this script. Screenshots: the QR codes are blurred on every page a step loads, and LAN addresses
// are replaced before a capture. A step's tab also switches the page's clap detection off before the app loads, so no QA tab
// asks for the microphone.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { Subprocess } from "bun";
import { type Harness, startHarness, waitForLine, within } from "../../../../test/contract/harness.ts";
import { FAKE_CODE, FAKE_KEY } from "../../../../test/fixtures/fake-oauth-provider.ts";
import { testTrashEnv } from "../../../../test/fixtures/owned-temp.ts";
import { PRODUCTION_INSTALL_ENV } from "../../../../test/fixtures/production-env.ts";
import { useTestCompileCache } from "../../../../test/fixtures/test-compile-cache.ts";

const ROOT = resolve(import.meta.dir, "../../../..");
const OUT = import.meta.dir;
const FRONT = "front.example.net";
const FRONT_CLIENT = "203.0.113.5";
const NOTION = ["zgw-test", "notion-token", "9c1e"].join("-");
const WRONG_KEY = ["zgw", "wrong", "key"].join("-");
const SECRETS = [FAKE_CODE, FAKE_KEY, NOTION, "zgw-fake-access-", "zgw-fake-refresh-"];
const STEP_LIMIT_MS = 170_000;
/** A Claude CLI slot as the engine stores it after an expired login (the seed of test/contract/accounts-attention-gateway.contract.test.ts). */
const SEEDED_AUTH = JSON.stringify({
	"anthropic-subscription": {
		type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed", expires: 4102444800000,
		accounts: [{ name: "default", store: "claude-cli", dirId: "0123456789abcdef0123456789abcdef", signInRequired: "login_expired" }],
	},
});

interface StepResult { readonly world: string; readonly name: string; readonly ok: boolean; readonly checks: Record<string, unknown>[]; readonly shots: string[]; readonly error: string | null; readonly ms: number }
interface WorldOptions { readonly appPort: boolean; readonly frontAccess: boolean; readonly agentFiles?: Readonly<Record<string, string>> }
interface FrontSocket { readonly path: string; readonly cookie: string | null; up: WebSocket | null; queue: (string | Buffer)[] | null }

const tilde = (text: string) => (process.env.HOME ? text.replaceAll(process.env.HOME, "~") : text).replace(/[^\s@"']+@[^\s@"']+/g, "<address>");
const freePort = (taken: number[] = []): number => {
	for (;;) {
		const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
		const port = server.port as number;
		server.stop(true);
		if (!taken.includes(port)) return port;
	}
};

/**
 * What a front (Tailscale Serve, the owner's domain) does before the web port: the request arrives with the front name as its Host
 * and Origin, and the proxy names the client. The page's WebSocket goes the same way.
 */
function startFront(webPort: number) {
	const upstream = `127.0.0.1:${webPort}`;
	const server = Bun.serve<FrontSocket>({
		hostname: "127.0.0.1", port: 0,
		async fetch(req, srv) {
			const url = new URL(req.url);
			const path = `${url.pathname}${url.search}`;
			if (req.headers.get("upgrade")?.toLowerCase() === "websocket") {
				return srv.upgrade(req, { data: { path, cookie: req.headers.get("cookie"), up: null, queue: [] } }) ? undefined : new Response("upgrade failed", { status: 400 });
			}
			const headers = new Headers(req.headers);
			headers.set("host", FRONT);
			headers.set("x-forwarded-for", FRONT_CLIENT);
			headers.set("accept-encoding", "identity");
			for (const name of ["origin", "referer"]) {
				const value = headers.get(name);
				if (value !== null) headers.set(name, value.replace(`http://127.0.0.1:${srv.port}`, `https://${FRONT}`));
			}
			const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer();
			const res = await fetch(`http://${upstream}${path}`, { method: req.method, headers, body, redirect: "manual" });
			const back = new Headers(res.headers);
			for (const name of ["content-encoding", "content-length", "transfer-encoding", "connection"]) back.delete(name);
			return new Response(res.body, { status: res.status, headers: back });
		},
		websocket: {
			open(ws) {
				const up = new WebSocket(`ws://${upstream}${ws.data.path}`, { headers: { Host: FRONT, "X-Forwarded-For": FRONT_CLIENT, ...(ws.data.cookie ? { Cookie: ws.data.cookie } : {}) } } as never);
				ws.data.up = up;
				up.onopen = () => {
					for (const message of ws.data.queue ?? []) up.send(message);
					ws.data.queue = null;
				};
				up.onmessage = (event) => { ws.send(event.data as string); };
				up.onclose = () => ws.close();
				up.onerror = () => ws.close();
			},
			message(ws, message) {
				if (ws.data.queue) ws.data.queue.push(message);
				else ws.data.up?.send(message);
			},
			close(ws) { ws.data.up?.close(); },
		},
	});
	return server;
}

async function startWorld(label: string, options: WorldOptions) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t7-qa-")));
	const h: Harness = await startHarness({ fakeAuth: true, ...(options.agentFiles ? { agentFiles: options.agentFiles } : {}) });
	let gateway: Subprocess<"ignore", "pipe", "pipe"> | undefined;
	let drained: Promise<void> | undefined;
	let socket: WebSocket | undefined;
	let front: ReturnType<typeof startFront> | undefined;
	let log = "";
	let stopped: Promise<void> | undefined;
	const stop = () => stopped ??= (async () => {
		const errors: string[] = [];
		socket?.close();
		front?.stop(true);
		if (gateway) {
			try {
				if (gateway.exitCode === null) gateway.kill("SIGTERM");
				await within(gateway.exited, `${label} gateway exit`, 30_000);
			} catch (error) {
				errors.push(String(error));
				gateway.kill("SIGKILL");
				await within(gateway.exited, `${label} gateway forced exit`, 10_000).catch((late: unknown) => { errors.push(String(late)); });
			}
			if (drained) await within(drained.catch(() => {}), `${label} gateway pipes`, 10_000).catch((late: unknown) => { errors.push(String(late)); });
		}
		try { await h.stop(); } catch (error) { errors.push(String(error)); }
		if (root.startsWith(realpathSync(tmpdir()))) rmSync(root, { recursive: true, force: true });
		console.log(`QA_WORLD ${label} stopped errors=${errors.length}${errors.length ? ` ${tilde(errors.join(" | ")).slice(0, 400)}` : ""} gateway_exit=${gateway?.exitCode ?? "none"} root_left=${existsSync(root)} harness_home_left=${existsSync(h.home)}`);
	})();
	try {
		mkdirSync(h.home, { recursive: true });
		if (options.frontAccess) writeFileSync(join(h.home, "access.json"), `${JSON.stringify({ choice: "domain", url: `https://${FRONT}` })}\n`);
		mkdirSync(join(root, "no-tailscale"), { recursive: true });
		const webPort = freePort();
		const appPort = freePort([webPort]);
		gateway = Bun.spawn(["bun", join(ROOT, "src/main.ts")], {
			cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe",
			env: {
				...process.env, PATH: [dirname(process.execPath), "/usr/bin", "/bin"].join(":"), ZGW_TAILSCALE_ROOT: join(root, "no-tailscale"), HOME: root,
				ZIGMINI_LAUNCHD_PREFIX: "com.zigmini.qa-wol7",
				ZIGMINI_HOME: h.home, ZGW_HOME: h.home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort),
				...(options.appPort ? { ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(appPort) } : {}),
				ZGW_DATA_DIR: join(root, "data"), ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
				ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_PERMISSION_PRESET: "read-only",
				ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"), ZGW_MEDIA_HOST_DIR: "",
				ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "", ZGW_SCHEDULE_FILE: join(root, "schedule.json"),
				...testTrashEnv(join(root, "test-trash")),
			},
		});
		const monitor = waitForLine(gateway, /zigmini-gateway listening/, `${label} gateway`, 60_000, (text) => { log += text; });
		drained = monitor.drained;
		await monitor.ready;
		const frames: string[] = [];
		const ready = Promise.withResolvers<void>();
		socket = new WebSocket(`ws://127.0.0.1:${webPort}/ws`);
		const opened = socket;
		opened.addEventListener("open", () => opened.send(JSON.stringify({ type: "hello" })));
		opened.addEventListener("error", () => ready.reject(new Error("gateway websocket failed")));
		opened.addEventListener("message", (message) => {
			const text = String(message.data);
			frames.push(text);
			const event = JSON.parse(text) as { type: string; data?: { omo?: string; status?: string } };
			if ((event.type === "state.snapshot" && event.data?.omo === "ready") || (event.type === "omo.status" && event.data?.status === "ready")) ready.resolve();
		});
		await within(ready.promise, `${label} engine ready`, 60_000);
		front = startFront(webPort);
		const web = `http://127.0.0.1:${webPort}`;
		const listing = await fetch(`${web}/api/accounts`, { signal: AbortSignal.timeout(30_000) }).then((res) => res.json()) as { providers?: { id: string; authType: string; deviceCodeOnly: boolean; configured: boolean }[] };
		const providers = listing.providers ?? [];
		console.log(`QA_WORLD ${label} ready web=${webPort} app=${options.appPort ? appPort : "off"} front=${front.port} providers=${providers.length} deviceCodeOnly=${providers.filter((row) => row.deviceCodeOnly).map((row) => row.id).join(",")} configured=${providers.filter((row) => row.configured).map((row) => row.id).join(",")}`);
		return {
			label, root, h, web, front: `http://127.0.0.1:${front.port}`, log: () => log, frames, dataDir: join(root, "data"), stop,
			listed: { providers: providers.length, first: providers.slice(0, 2).map((row) => row.id), deviceCodeOnly: providers.filter((row) => row.deviceCodeOnly).map((row) => row.id) },
		};
	} catch (error) {
		console.log(`QA_WORLD ${label} failed to start: ${tilde(String(error)).slice(0, 600)}`);
		console.log(`QA_WORLD ${label} gateway output tail: ${tilde(log).split("\n").slice(-12).join(" | ").slice(0, 1500)}`);
		await stop();
		throw error;
	}
}
type World = Awaited<ReturnType<typeof startWorld>>;

async function repl(code: string, cwd: string): Promise<{ stdout: string; stderr: string; exit: number }> {
	const child = Bun.spawn(["aside", "repl", code], { cwd, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const guard = setTimeout(() => child.kill(), STEP_LIMIT_MS);
	const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	const exit = await child.exited;
	clearTimeout(guard);
	return { stdout, stderr, exit };
}

async function runStep(world: World, name: string, vault: string, body: string): Promise<StepResult> {
	const started = performance.now();
	const { stdout, stderr, exit } = await repl(stepCode(world.web, world.front, vault, body), world.root);
	const checks: Record<string, unknown>[] = [];
	const shots: string[] = [];
	let error: string | null = exit === 0 ? null : `exit ${exit}: ${tilde(stderr.trim().split("\n").at(-1) ?? "").slice(0, 300)}`;
	for (const line of stdout.split("\n")) {
		if (line.startsWith("CHECK ")) {
			try { checks.push(JSON.parse(line.slice(6)) as Record<string, unknown>); } catch { checks.push({ name: "unreadable check line", pass: false }); }
		} else if (line.startsWith("SHOT ")) {
			const [, shot, data] = line.split(" ", 3);
			if (shot && data) {
				writeFileSync(join(OUT, `${shot}.png`), Buffer.from(data, "base64"));
				shots.push(`${shot}.png`);
			}
		} else if (line.startsWith("STEP_ERROR ")) error = tilde(line.slice(11)).slice(0, 600);
	}
	const ok = error === null && checks.length > 2 && checks.every((check) => check.pass !== false);
	console.log(`QA_STEP ${world.label}/${name} ok=${ok} shots=${shots.length} checks=${checks.length}${error ? ` error=${error}` : ""}`);
	for (const check of checks) console.log(`QA_CHECK ${world.label}/${name} ${tilde(JSON.stringify(check))}`);
	return { world: world.label, name, ok, checks, shots, error, ms: Math.round(performance.now() - started) };
}

/** Tabs of this QA still open after its last step, counted by the worlds' own addresses (their ports exist only in this run). */
async function tabsLeft(origins: string[]): Promise<number | string> {
	const { stdout, exit } = await repl(`console.log("LEFT " + (await listBrowserTabs()).filter((entry) => ${JSON.stringify(origins)}.some((origin) => String(entry.url).startsWith(origin))).length);`, tmpdir());
	const found = /^LEFT (\d+)$/m.exec(stdout);
	return found ? Number(found[1]) : `unreadable (exit ${exit})`;
}

// The code of one step. Inside the REPL only basic Playwright calls are relied on (openTab, goto, locator click/fill/hover,
// screenshot, evaluate, setViewportSize, waitForTimeout); reading and waiting go through page.evaluate. Page expressions are
// written with single quotes only, and selectors go through q(), so no text here needs a backslash.
const PRELUDE = (web: string, front: string, vault: string) => `
const WEB = ${JSON.stringify(web)};
const FRONTWEB = ${JSON.stringify(front)};
const VAULT = ${JSON.stringify(vault)};
const HINT = ${JSON.stringify(FAKE_KEY.slice(-4))};
const ACCESS_BEFORE = ${JSON.stringify(`Now: Your own domain · https://${FRONT}`)};
const PRIMARY = '#accounts [data-part="primary"]';
const OAUTH = '#accounts [data-provider="zgw-fake-oauth"]';
const KEY = '#accounts [data-provider="zgw-fake-key"]';
const CLAUDE = '#accounts [data-provider="anthropic-subscription"]';
const LOGIN = '#accounts [data-part="login"]';
const PROMPT = '#accounts [data-part="prompt-form"]';
const TITLE = '#accounts [data-part="prompt-title"]';
const KEYFORM = '#accounts [data-part="key-form"]';
const CONFIRM = '#accounts [data-part="confirm"]';
const PASTE = "Paste code login (headless)";
const PING = "ZGW_TEST_MAIN_PING ";
const ANSWER = "the setup QA turn is answered";
const mine = [];
const check = (name, pass, detail) => console.log("CHECK " + JSON.stringify({ name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }));
const q = (value) => JSON.stringify(value);
const ev = (expr) => page.evaluate(expr);
const shot = async (name) => { const buf = await page.screenshot(); const bytes = buf instanceof Uint8Array ? buf : (buf?.buffer instanceof Uint8Array ? buf.buffer : Buffer.from(buf)); console.log("SHOT " + name + " " + Buffer.from(bytes).toString("base64")); };
const one = (selector) => "document.querySelector(" + q(selector) + ")";
const all = (selector) => "[...document.querySelectorAll(" + q(selector) + ")]";
const text = (selector) => ev("(" + one(selector) + "?.textContent ?? '')");
const shown = (selector) => "(() => { const el = " + one(selector) + "; return Boolean(el) && !el.hidden && el.getClientRects().length > 0; })()";
const until = async (name, expr, timeout = 20000) => { await ev("new Promise((resolve, reject) => { const ready = () => Boolean(" + expr + "); if (ready()) return resolve(true); const observer = new MutationObserver(() => { if (ready()) { observer.disconnect(); clearTimeout(timer); resolve(true); } }); observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); const timer = setTimeout(() => { observer.disconnect(); reject(new Error(" + q("timeout waiting for " + name) + ")); }, " + timeout + "); })"); };
const visible = (selector, timeout) => until("visible " + selector, shown(selector), timeout);
const settle = async (name, expr, timeout = 30000) => { const end = Date.now() + timeout; for (;;) { if (await ev(expr).catch(() => false)) return; if (Date.now() > end) throw new Error("timeout waiting for " + name); await page.waitForTimeout(250); } };
const click = (selector) => page.locator(selector).first().click();
const fill = (selector, value) => page.locator(selector).first().fill(value);
const hover = (selector) => page.locator(selector).first().hover();
const choose = (selector, value) => ev("(() => { const el = " + one(selector) + "; el.value = " + q(value) + "; el.dispatchEvent(new Event('change', { bubbles: true })); return el.value; })()");
const calm = () => ev("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
const into = async (selector) => { await ev("(() => { " + one(selector) + ".scrollIntoView({ block: 'center' }); return true; })()"); await calm(); };
const toTop = async (selector) => { await ev("(() => { " + one(selector) + ".scrollIntoView({ block: 'start' }); return true; })()"); await calm(); };
const veil = () => ev("(() => { if (!document.getElementById('qa-veil')) { const style = document.createElement('style'); style.id = 'qa-veil'; style.textContent = '#enroll-qr svg, #apk-qr svg { filter: blur(10px); }'; document.head.append(style); } return true; })()");
const go = async (url) => { await page.goto(url); await veil(); };
const secret = async (name) => (await fetch(VAULT + "/" + name)).text();
const leaks = async (names) => { const values = []; for (const name of names) values.push(await secret(name)); return ev("(() => { const html = document.documentElement.outerHTML; const store = JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]); const typed = [...document.querySelectorAll('input, textarea')].map((el) => el.value).join(' '); return " + q(values) + ".filter((value) => html.includes(value) || store.includes(value) || typed.includes(value)).length; })()"); };
const overflow = () => ev("document.documentElement.scrollWidth > innerWidth + 1 || [...document.querySelectorAll('#settings .settings-card, #settings .settings-body, #setup-intro, #setup-foot, #accounts, #notion-settings, #enroll, #app-download, #setup-done')].some((el) => el.getClientRects().length > 0 && el.scrollWidth > el.clientWidth + 1)");
const sections = () => ev("[...document.querySelectorAll('#settings .settings-body > .settings-section')].filter((el) => el.getClientRects().length > 0).map((el) => el.id)");
const sectionTop = "(() => { const body = document.querySelector('#settings .settings-body').getBoundingClientRect(); const section = document.getElementById('accounts').getBoundingClientRect(); return Math.round(section.top - body.top); })()";
const headFit = "(() => { const rect = (el) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) }; }; const notice = document.getElementById('accounts-attention'); const tops = new Set([...document.querySelectorAll('.chat-actions > *')].filter((el) => el.getClientRects().length > 0).map((el) => Math.round(el.getBoundingClientRect().top))); return { button: rect(document.getElementById('accounts-open')), notice: notice.hidden ? null : rect(notice), noticeCut: notice.hidden ? false : notice.scrollWidth > notice.clientWidth + 1, noticeText: notice.textContent, head: rect(document.querySelector('.chat-head')), actions: rect(document.querySelector('.chat-actions')), actionRows: tops.size, viewport: innerWidth, page: document.documentElement.scrollWidth }; })()";
const inside = (box, fit) => box.right > box.left && box.bottom > box.top && box.left >= 0 && box.right <= fit.viewport && box.top >= fit.head.top && box.bottom <= fit.head.bottom;
const apart = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
const fits = (fit) => fit.page <= fit.viewport + 1 && inside(fit.button, fit) && apart(fit.button, fit.actions) && (fit.notice === null || (inside(fit.notice, fit) && !fit.noticeCut && apart(fit.notice, fit.button) && apart(fit.notice, fit.actions)));
const ownRow = (fit) => fit.actions.right - fit.actions.left > fit.viewport * 0.7 && fit.actions.top >= fit.button.bottom;
const tip = () => until("the tooltip", "(() => { const el = document.getElementById('zgw-tip'); return Boolean(el) && !el.hidden && el.textContent.length > 10; })()", 5000);
const qrMark = () => ev("(() => { const svg = document.querySelector('#enroll-qr svg'); if (!svg || document.getElementById('enroll-qr').hidden) return null; const s = svg.outerHTML; let h = 0; for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) | 0; return s.length + ':' + h; })()");
const redact = () => ev("(() => { const pattern = new RegExp('(?<![0-9.])(?!127[.])[0-9]{1,3}[.][0-9]{1,3}[.][0-9]{1,3}[.][0-9]{1,3}(?![0-9.])', 'g'); const walker = document.createTreeWalker(document.getElementById('settings'), NodeFilter.SHOW_TEXT); let changed = 0; for (let node = walker.nextNode(); node; node = walker.nextNode()) { const next = node.nodeValue.replace(pattern, '<lan-ip>'); if (next !== node.nodeValue) { node.nodeValue = next; changed += 1; } } return changed; })()");
let natural = null;
const phone = () => page.setViewportSize({ width: 390, height: 844 });
const desktop = () => page.setViewportSize({ width: natural[0], height: natural[1] });
let tab = null;
try {
	tab = await openTab(WEB + "/api/health");
	mine.push(tab.targetId);
	await ev("localStorage.setItem('zgw.clap.enabled', '0')");
	natural = await ev("[innerWidth, innerHeight]");
	check("desktop width is the tab's own size, at least 1280 wide", natural[0] >= 1280, { natural });
`;

const FINISH = `
} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify({ name: error?.name ?? null, message: String(error?.message ?? error).slice(0, 400) }));
} finally {
	let restored = null;
	try {
		if (tab) {
			const fresh = await openTab("about:blank");
			mine.push(fresh.targetId);
			const reference = await fresh.evaluate("[innerWidth, innerHeight]");
			await tab.setViewportSize({ width: reference[0], height: reference[1] });
			const size = await tab.evaluate("[innerWidth, innerHeight]");
			const listed = await listBrowserTabs();
			const windows = [tab.targetId, fresh.targetId].map((id) => listed.find((entry) => entry.targetId === id)?.windowId ?? null);
			restored = { reference, size, equal: size[0] === reference[0] && size[1] === reference[1], sameWindow: windows[0] !== null && windows[0] === windows[1] };
			await closeTab(fresh).catch(() => {});
		}
	} catch (error) { restored = { error: String(error?.message ?? error).slice(0, 200) }; }
	console.log("CHECK " + JSON.stringify({ name: "before the tab closes its viewport is back at the size of a fresh tab of the same window (width and height equal)", pass: Boolean(restored && restored.equal && restored.sameWindow), detail: restored }));
	if (tab) await closeTab(tab).catch(() => {});
	const left = (await listBrowserTabs()).filter((entry) => mine.includes(entry.targetId)).length;
	console.log("CHECK " + JSON.stringify({ name: "every tab this step opened is closed (by its recorded id)", pass: left === 0, detail: { opened: mine.length, left } }));
}
`;

export const stepCode = (web: string, front: string, vault: string, body: string) => `${PRELUDE(web, front, vault)}${body}${FINISH}`;

const headerAndSettings = `
	await ev("localStorage.setItem('zgw.tour.done', '1')");
	await go(WEB + "/");
	await visible("#composer");
	await visible("#accounts-open", 30000);
	const head = await ev("({ button: document.getElementById('accounts-open').textContent, notice: " + shown("#accounts-attention") + ", sendable: !document.getElementById('input').disabled && !document.getElementById('send').disabled })");
	check("before any account the header shows the sign-in button and no notice", head.button === "Sign in to a model account" && !head.notice, head);
	check("sending is not blocked: the message field and Send are enabled", head.sendable);
	await shot("01-desktop-header-sign-in");
	await click("#accounts-open");
	await visible("#settings");
	await visible(PRIMARY, 30000);
	const place = await ev("({ top: " + sectionTop + ", focused: document.activeElement?.id ?? null, onboarding: document.getElementById('settings').classList.contains('onboarding') })");
	check("the button opens the settings at the Model accounts section", place.top >= 0 && place.top <= 1 && place.focused === "accounts" && !place.onboarding, place);
	const primary = await ev(all(PRIMARY + " > li") + ".map((li) => [li.dataset.provider, li.querySelector(" + q('[data-action="sign-in"]') + ")?.textContent ?? null])");
	check("Claude and ChatGPT come first, each with Sign in", JSON.stringify(primary) === JSON.stringify([["anthropic-subscription", "Sign in"], ["chatgpt-subscription", "Sign in"]]), primary);
	const other = await ev("(() => { const d = document.querySelector('#accounts details.accounts-other'); return { open: d.open, rows: d.querySelectorAll('[data-provider]').length, summary: d.querySelector('summary').textContent }; })()");
	check("every other provider is under a closed Other providers list", !other.open && other.rows >= 2 && other.summary === "Other providers (" + other.rows + ")", other);
	await shot("02-desktop-settings-accounts");
	await click("#accounts .accounts-other summary");
	await until("the other providers open", "document.querySelector('#accounts details.accounts-other').open");
	const off = await ev("(() => { const b = " + one('#accounts [data-action="terminal-only"]') + "; const li = b?.closest('[data-provider]'); return b ? { provider: li.dataset.provider, disabled: b.disabled, text: b.textContent, tip: li.querySelector('.info-tip')?.getAttribute('data-tip') ?? '' } : null; })()");
	check("a device-code provider is off as Terminal only (planned), with a tooltip that names omo and /login", Boolean(off) && off.disabled && off.text === "Terminal only (planned)" && off.tip.includes("omo") && off.tip.includes("/login"), off);
	const offRow = '#accounts [data-provider="' + off.provider + '"]';
	await into(offRow);
	await hover(offRow + " .info-tip");
	await tip();
	check("the tooltip is drawn on hover", (await text("#zgw-tip")).includes("/login"));
	await shot("03-desktop-terminal-only-tooltip");
	await phone();
	await toTop("#accounts");
	check("phone width: the Model accounts section does not overflow sideways", !(await overflow()), { size: await ev("[innerWidth, innerHeight]") });
	await shot("04-phone-settings-accounts");
	await into(offRow);
	const group = await ev("(() => { const b = " + one(offRow + ' [data-action="terminal-only"]') + ".getBoundingClientRect(); const i = " + one(offRow + " .info-tip") + ".getBoundingClientRect(); return { sameRow: i.top >= b.top && i.bottom <= b.bottom, gap: Math.round(i.left - b.right), buttonHeight: Math.round(b.height) }; })()");
	check("phone width: the terminal-only button and its icon stay together on one row, and the button is 44px high", group.sameRow && group.gap >= 0 && group.gap <= 12 && group.buttonHeight >= 44, group);
	await shot("05-phone-other-providers");
	await click("#settings-close");
	await visible("#accounts-open");
	const narrow = await ev(headFit);
	check("phone width: the sign-in button has the row beside the avatar, the header's buttons follow below at full width, and the page does not scroll sideways", fits(narrow) && ownRow(narrow), narrow);
	await shot("06-phone-header-sign-in");
`;

const frontHost = `
	await page.goto(FRONTWEB + "/api/health");
	await ev("localStorage.setItem('zgw.clap.enabled', '0')");
	await go(FRONTWEB + "/setup");
	await visible("#settings.onboarding", 30000);
	await visible('#accounts [data-part="front-host"]', 30000);
	const front = await ev("({ line: " + one('#accounts [data-part="front-host"] span') + "?.textContent ?? null, tip: " + one('#accounts [data-part="front-host"] .info-tip') + "?.getAttribute('data-tip') ?? '', actions: document.querySelectorAll('#accounts-body [data-action]').length, fields: document.querySelectorAll('#accounts-body input, #accounts-body form, #accounts-body a').length, rows: " + all('#accounts [data-part="status-list"] > li') + ".map((li) => [li.dataset.provider, li.dataset.state]), connection: document.getElementById('conn-status').textContent })");
	check("a page opened with a front Host shows the status only: the Mac-or-phone line with its tooltip, no sign-in button, no field, no link", front.line === "Sign in on the Mac or in the phone app" && front.tip.includes("http://127.0.0.1") && front.actions === 0 && front.fields === 0 && JSON.stringify(front.rows) === JSON.stringify([["anthropic-subscription", "none"], ["chatgpt-subscription", "none"]]), front);
	check("front host: the accounts step offers Skip for now and no Next", await ev("!document.getElementById('setup-skip').hidden && document.getElementById('setup-next').disabled"));
	await hover('#accounts [data-part="front-host"] .info-tip');
	await tip();
	check("front host: the tooltip says why sign-in is not offered here", (await text("#zgw-tip")).includes("remote address"));
	await shot("07-desktop-front-host-status-only");
	await click("#setup-skip");
	await until("the Notion step", "document.getElementById('notion-settings').classList.contains('setup-current')");
	await until("the Notion state", "document.getElementById('notion-status').textContent !== ''", 20000);
	const notion = await ev("({ status: document.getElementById('notion-status').textContent, formHidden: document.getElementById('notion-form').hidden, formShown: " + shown("#notion-form") + " })");
	check("front host: the Notion token has no field, only where to set it", notion.formHidden && !notion.formShown && notion.status === "The Notion token can only be set in the gateway web page on the Mac itself.", notion);
	await shot("08-desktop-front-host-notion");
	await click("#setup-back");
	await until("the accounts step", "document.getElementById('accounts').classList.contains('setup-current')");
	await phone();
	check("phone width: the front-host view does not overflow sideways", !(await overflow()));
	await shot("09-phone-front-host-status-only");
`;

const setupOAuth = `
	await ev("localStorage.removeItem('zgw.tour.done')");
	await go(WEB + "/setup");
	await visible("#settings.onboarding", 30000);
	await visible(PRIMARY, 30000);
	const first = await ev("({ title: document.getElementById('settings-title').textContent, count: document.getElementById('setup-count').textContent, intro: document.getElementById('setup-intro').textContent, nextDisabled: document.getElementById('setup-next').disabled, skip: " + shown("#setup-skip") + ", back: " + shown("#setup-back") + ", tour: " + shown("#zgw-tour") + " })");
	const firstSections = await sections();
	check("/setup opens the setup at step 1 of 4: only Model accounts, Next off, Skip for now offered, and no tour over it", first.title === "Set up zigmini" && first.count === "Step 1 of 4" && first.intro.startsWith("First, sign in to a model account.") && first.nextDisabled && first.skip && !first.back && !first.tour && JSON.stringify(firstSections) === JSON.stringify(["accounts"]), { ...first, sections: firstSections });
	await shot("10-desktop-setup-step1");
	await click("#accounts .accounts-other summary");
	await into(OAUTH);
	await click(OAUTH + ' [data-action="sign-in"]');
	await visible(LOGIN + " [data-option]", 30000);
	const login = await ev("(() => { const p = " + one(LOGIN) + "; const a = p.querySelector(" + q('[data-part="login-link"]') + "); return { under: p.closest('[data-provider]').dataset.provider, href: a.getAttribute('href'), linkText: a.textContent, target: a.target, rel: a.rel, linkShown: !a.hidden && a.getClientRects().length > 0, progress: p.querySelector(" + q('[data-part="login-progress"]') + ").textContent, title: " + one(TITLE) + ".textContent, options: [...p.querySelectorAll('[data-option]')].map((b) => [b.textContent, b.disabled]), helpers: p.querySelectorAll(" + q('[data-part="prompt-helper"]') + ").length }; })()");
	check("the sign-in shows its address as a visible https link, the progress and the engine's question as written, with no helper line for this provider", login.under === "zgw-fake-oauth" && login.href.startsWith("https://example.com/fake-login?state=") && login.linkText === login.href && login.linkShown && login.target === "_blank" && login.rel.includes("noopener") && login.progress === "Waiting for the fake sign-in to finish" && login.title === "Select ZGW fake login method:" && JSON.stringify(login.options) === JSON.stringify([["Browser login (default)", false], [PASTE, false]]) && login.helpers === 0, login);
	await into(LOGIN);
	await shot("11-desktop-oauth-method-select");
	await click('#accounts [data-option="' + PASTE + '"]');
	await visible(PROMPT + " input", 30000);
	const field = await ev("(() => { const i = " + one(PROMPT + " input") + "; return { type: i.type, autocomplete: i.getAttribute('autocomplete'), title: " + one(TITLE) + ".textContent }; })()");
	check("the pasted code goes into a password field under the engine's own question", field.type === "password" && field.autocomplete === "off" && field.title === "Paste the code shown after you sign in:", field);
	await fill(PROMPT + " input", await secret("code"));
	await into(LOGIN);
	await shot("12-desktop-oauth-paste-code");
	await click(PROMPT + ' button[type="submit"]');
	await visible(OAUTH + ' [data-account="default"]', 60000);
	const done = await ev("({ note: " + one(OAUTH + ' [data-part="note"]') + "?.textContent ?? null, panels: document.querySelectorAll(" + q(LOGIN) + ").length, nextDisabled: document.getElementById('setup-next').disabled, skip: " + shown("#setup-skip") + ", summary: " + one('#accounts [data-part="summary"]') + ".textContent, headHidden: document.getElementById('accounts-open').hidden })");
	check("after the fake OAuth sign-in the account is listed, the step may go on and the header button is gone", done.note === "Signed in." && done.panels === 0 && !done.nextDisabled && !done.skip && done.summary === "A model account is ready." && done.headHidden, done);
	check("the pasted code is nowhere in the page, in a field or in browser storage", (await leaks(["code"])) === 0);
	await into(OAUTH);
	await shot("13-desktop-setup-signed-in");
`;

const setupKeyAndSecondAccount = `
	await go(WEB + "/setup");
	await visible(PRIMARY, 30000);
	await click("#accounts .accounts-other summary");
	await into(KEY);
	await click(KEY + ' [data-action="key"]');
	await visible(KEYFORM + " input");
	await fill(KEYFORM + " input", await secret("wrong-key"));
	await click(KEYFORM + ' [data-action="save-key"]');
	await visible(KEY + ' [data-part="note"]', 30000);
	const wrong = await ev("(() => { const li = " + one(KEY) + "; const note = li.querySelector(" + q('[data-part="note"]') + "); const input = li.querySelector(" + q('[data-part="key-form"] input') + "); return { note: note.textContent, error: note.classList.contains('error'), field: input ? input.value : null, type: input ? input.type : null }; })()");
	check("a wrong key shows the error and the field is empty", wrong.error && wrong.note === "The provider rejected this key. Check it and enter it again." && wrong.field === "" && wrong.type === "password", wrong);
	await into(KEY);
	await shot("14-desktop-key-rejected");
	await fill(KEYFORM + " input", await secret("key"));
	await click(KEYFORM + ' [data-action="save-key"]');
	await until("the key is saved", "(" + one(KEY + ' [data-part="note"]') + "?.textContent ?? '').startsWith('Saved.')", 30000);
	const saved = await ev("(() => { const li = " + one(KEY) + "; return { note: li.querySelector(" + q('[data-part="note"]') + ").textContent, fields: li.querySelectorAll('form, input').length, sub: li.querySelector('.device-sub').textContent, actions: [...li.querySelectorAll('[data-action]')].map((b) => b.dataset.action) }; })()");
	check("the right key is saved: only its last four characters show, the field is gone, and the key can be replaced or removed", saved.note === "Saved. The key ends in " + HINT + "." && saved.fields === 0 && saved.sub === "Signed in · key ending in " + HINT && JSON.stringify(saved.actions) === JSON.stringify(["key", "remove-key"]), saved);
	check("no key is in the page, in a field or in browser storage", (await leaks(["key", "wrong-key"])) === 0);
	await into(KEY);
	await shot("15-desktop-key-saved");
	await into(OAUTH);
	await click(OAUTH + ' [data-action="sign-in"]');
	await visible(LOGIN + " [data-option]", 30000);
	await click('#accounts [data-option="' + PASTE + '"]');
	await visible(PROMPT + " input", 30000);
	await fill(PROMPT + " input", await secret("code"));
	await click(PROMPT + ' button[type="submit"]');
	await until("the name question", "(" + one(TITLE) + "?.textContent ?? '').startsWith('Name for this account')", 30000);
	const name = await ev("(() => { const i = " + one(PROMPT + " input") + "; return { title: " + one(TITLE) + ".textContent, value: i.value, placeholder: i.placeholder, helpers: document.querySelectorAll(" + q('#accounts [data-part="prompt-helper"]') + ").length }; })()");
	check("a second sign-in shows the engine's name question as written, with a new, empty field", name.title.startsWith("Name for this account (existing: default") && name.value === "" && name.placeholder !== "" && name.helpers === 0, name);
	await into(LOGIN);
	await shot("16-desktop-oauth-name-prompt");
	await click(PROMPT + ' button[type="submit"]');
	await until("two accounts", all(OAUTH + " [data-account]") + ".length === 2", 60000);
	const two = await ev(all(OAUTH + " [data-account]") + ".map((row) => [row.dataset.account, [...row.querySelectorAll('[data-action]')].map((b) => b.dataset.action)])");
	check("each account offers sign in again, pin, order and remove, and no Test outside Claude", two.length === 2 && two.every((row) => ["relogin", "pin", "remove"].every((action) => row[1].includes(action)) && !row[1].includes("test")) && two[0][1].includes("down") && !two[0][1].includes("up") && two[1][1].includes("up") && !two[1][1].includes("down"), two);
	check("no code or key is in the page after the second sign-in", (await leaks(["code", "key", "wrong-key"])) === 0);
	await into(OAUTH);
	await shot("17-desktop-two-accounts");
	await phone();
	await into(OAUTH);
	check("phone width: the account rows do not overflow sideways", !(await overflow()));
	await shot("18-phone-two-accounts");
`;

const setupNotion = `
	await go(WEB + "/setup");
	await visible(PRIMARY, 30000);
	await until("Next is on", "!document.getElementById('setup-next').disabled", 30000);
	check("with a usable account step 1 goes on with Next and no longer offers the skip", !(await ev(shown("#setup-skip"))));
	await click("#setup-next");
	await until("the Notion step", "document.getElementById('notion-settings').classList.contains('setup-current')");
	await until("the Notion state", "document.getElementById('notion-status').textContent !== ''", 20000);
	const before = await ev("({ count: document.getElementById('setup-count').textContent, intro: document.getElementById('setup-intro').textContent, status: document.getElementById('notion-status').textContent, focused: document.activeElement?.id ?? null, back: " + shown("#setup-back") + ", formShown: " + shown("#notion-form") + " })");
	const notionSections = await sections();
	check("step 2 shows the Notion section alone, with no token set, its field, and Back", before.count === "Step 2 of 4" && before.intro.startsWith("Optional:") && before.status === "No token is set." && before.focused === "settings-title" && before.back && before.formShown && JSON.stringify(notionSections) === JSON.stringify(["notion-settings"]), { ...before, sections: notionSections });
	await shot("19-desktop-setup-notion-unset");
	await fill("#notion-token", await secret("notion"));
	await click("#notion-save");
	await until("the token is saved", "document.getElementById('notion-message').textContent === 'Saved.'", 20000);
	const after = await ev("({ status: document.getElementById('notion-status').textContent, field: document.getElementById('notion-token').value, type: document.getElementById('notion-token').type })");
	check("the Notion token is saved: the state says set, the field is empty and the value is shown nowhere", after.status === "A token is set. Enter a new one to replace it." && after.field === "" && after.type === "password" && (await leaks(["notion"])) === 0, after);
	await shot("20-desktop-setup-notion-set");
	await phone();
	check("phone width: the Notion step does not overflow sideways", !(await overflow()));
	await shot("21-phone-setup-notion-set");
`;

const setupPhoneAndDone = `
	await go(WEB + "/setup");
	await visible(PRIMARY, 30000);
	await until("Next is on", "!document.getElementById('setup-next').disabled", 30000);
	await click("#setup-next");
	await until("the Notion step", "document.getElementById('notion-settings').classList.contains('setup-current')");
	await click("#setup-next");
	await until("the phone step", "document.getElementById('enroll').classList.contains('setup-current')");
	await until("the access state", "document.getElementById('access-current').textContent !== ''", 20000);
	const order = await ev("(() => { const kids = [...document.getElementById('enroll').children]; const at = (id) => kids.findIndex((kid) => kid.id === id || Boolean(kid.querySelector('#' + id))); return { title: at('access-title'), current: at('access-current'), form: at('access-form'), message: at('access-message'), enrollTitle: at('enroll-title'), qr: at('enroll-qr'), count: document.getElementById('setup-count').textContent, intro: document.getElementById('setup-intro').textContent, enabled: !document.getElementById('access-choice').disabled && !document.getElementById('access-save').disabled, currentText: document.getElementById('access-current').textContent }; })()");
	const phoneSections = await sections();
	check("step 3 shows device enrollment and the app download, with the external access choice ahead of the enrollment QR", order.count === "Step 3 of 4" && order.intro.startsWith("Optional: use zigmini from your phone.") && order.title === 0 && order.current === 1 && order.form === 2 && order.message === 3 && order.enrollTitle === 4 && order.qr === 5 && order.enabled && order.currentText === ACCESS_BEFORE && JSON.stringify(phoneSections) === JSON.stringify(["enroll", "app-download"]), { ...order, sections: phoneSections });
	await redact();
	await shot("22-desktop-setup-phone-access");
	await phone();
	await redact();
	check("phone width: the access choice and the QR area do not overflow sideways", !(await overflow()));
	const touch = await ev("({ change: Math.round(document.getElementById('access-save').getBoundingClientRect().height), next: Math.round(document.getElementById('setup-next').getBoundingClientRect().height) })");
	check("phone width: Change and Next are 44px high", touch.change >= 44 && touch.next >= 44, touch);
	await shot("23-phone-setup-phone-access");
	const qrBefore = await qrMark();
	await choose("#access-choice", "lan");
	await click("#access-save");
	await until("the access change", "document.getElementById('access-message').textContent.startsWith('Changed.') || document.getElementById('access-message').classList.contains('error')", 60000);
	await until("a new enrollment QR", "(() => { const svg = document.querySelector('#enroll-qr svg'); return Boolean(svg) && !document.getElementById('enroll-qr').hidden; })()", 30000);
	await settle("the remade enrollment QR", "(" + q(qrBefore) + " !== (() => { const svg = document.querySelector('#enroll-qr svg'); if (!svg) return " + q(qrBefore) + "; const s = svg.outerHTML; let h = 0; for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) | 0; return s.length + ':' + h; })())", 30000);
	await redact();
	const access = await ev("({ current: document.getElementById('access-current').textContent, message: document.getElementById('access-message').textContent, error: document.getElementById('access-message').classList.contains('error'), qr: " + shown("#enroll-qr svg") + " })");
	check("phone width: the access choice changes to home Wi-Fi (no restart: the app port is on) and the enrollment QR is made again", access.current.startsWith("Now: Home Wi-Fi only · http://<lan-ip>:") && access.message === "Changed. The enrollment QR is remade for the new address." && !access.error && access.qr && qrBefore !== (await qrMark()), { ...access, qrWasShownBefore: qrBefore !== null });
	check("phone width: still no sideways overflow after the change", !(await overflow()));
	await toTop("#enroll");
	await shot("24-phone-setup-phone-changed");
	await ev("(() => { const body = document.querySelector('#settings .settings-body'); body.scrollTop = body.scrollHeight; return true; })()");
	await calm();
	await shot("25-phone-setup-phone-bottom");
	await desktop();
	await toTop("#enroll");
	await shot("26-desktop-setup-phone-changed");
	await click("#setup-next");
	await until("the last step", "document.getElementById('setup-done').classList.contains('setup-current')");
	const done = await ev("({ count: document.getElementById('setup-count').textContent, line: document.getElementById('setup-done-line').textContent, next: document.getElementById('setup-next').textContent, skip: " + shown("#setup-skip") + " })");
	const doneSections = await sections();
	check("step 4 says zigmini is ready and offers Start chatting", done.count === "Step 4 of 4" && done.line === "zigmini is ready. Press Start chatting." && done.next === "Start chatting" && !done.skip && JSON.stringify(doneSections) === JSON.stringify(["setup-done"]), { ...done, sections: doneSections });
	await shot("27-desktop-setup-done");
	await phone();
	check("phone width: the last step does not overflow sideways", !(await overflow()));
	await shot("28-phone-setup-done");
	await desktop();
	await click("#setup-next");
	await settle("the normal page after setup", "location.pathname === '/' && " + shown("#composer") + " && " + shown("#zgw-tour"), 30000);
	const left = await ev("({ path: location.pathname, onboarding: document.getElementById('settings').classList.contains('onboarding'), settingsHidden: document.getElementById('settings').hidden, tour: " + shown("#zgw-tour") + " })");
	check("Start chatting leaves setup: the normal page loads at / and the first-run tour starts there, not over the setup", left.path === "/" && !left.onboarding && left.settingsHidden && left.tour, left);
	await shot("29-desktop-after-setup-tour");
`;

const removeAndChat = `
	await ev("localStorage.setItem('zgw.tour.done', '1')");
	await go(WEB + "/");
	await visible("#composer");
	await click("#toggle-settings");
	await visible(PRIMARY, 30000);
	check("with a usable account the header shows neither the sign-in button nor the notice", await ev("document.getElementById('accounts-open').hidden && document.getElementById('accounts-attention').hidden"));
	await click("#accounts .accounts-other summary");
	await visible(OAUTH + " [data-account]", 30000);
	const names = await ev(all(OAUTH + " [data-account]") + ".map((row) => row.dataset.account)");
	const victim = names[1];
	const victimRow = OAUTH + ' [data-account="' + victim + '"]';
	await into(victimRow);
	await click(victimRow + ' [data-action="remove"]');
	await visible(CONFIRM);
	const confirm = await ev("(() => { const box = " + one(CONFIRM) + "; return { text: box.querySelector('.inbox-dismiss-text').textContent, focus: document.activeElement?.dataset.action ?? null, buttons: [...box.querySelectorAll('button')].map((b) => b.textContent), under: box.closest('[data-provider]').dataset.provider, rightUnder: box.previousElementSibling?.dataset.account ?? null }; })()");
	check("removing asks first, right under the account it removes, and names the shared effect (OMO in the terminal that uses the same folder loses the sign-in too); Keep has the focus", names.length === 2 && confirm.text === "This removes the sign-in from the engine's agent folder. OMO in the terminal that uses the same folder loses it too." && confirm.focus === "keep" && JSON.stringify(confirm.buttons) === JSON.stringify(["Remove", "Keep"]) && confirm.under === "zgw-fake-oauth" && confirm.rightUnder === victim, { names, ...confirm });
	await into(CONFIRM);
	await shot("30-desktop-remove-confirmation");
	await phone();
	await into(CONFIRM);
	check("phone width: the confirmation does not overflow sideways", !(await overflow()));
	await shot("31-phone-remove-confirmation");
	await desktop();
	await into(CONFIRM);
	await click(CONFIRM + ' [data-action="confirm-remove"]');
	await until("the removal", all(OAUTH + " [data-account]") + ".length === 1", 30000);
	const removed = await ev("({ note: " + one(OAUTH + ' [data-part="note"]') + "?.textContent ?? null, left: " + all(OAUTH + " [data-account]") + ".map((row) => row.dataset.account), boxes: document.querySelectorAll(" + q(CONFIRM) + ").length })");
	check("the account is removed and the list says so", removed.note === victim + " was removed." && JSON.stringify(removed.left) === JSON.stringify([names[0]]) && removed.boxes === 0, removed);
	await into(OAUTH);
	await shot("32-desktop-account-removed");
	await click("#settings-close");
	await fill("#input", PING + ANSWER);
	await click("#send");
	await until("the answer", all(".msg-text") + ".some((el) => el.textContent.trim() === " + q(ANSWER) + ")", 90000);
	check("a chat turn is answered after the account changes", true);
	await shot("33-desktop-chat-answered");
	await phone();
	await shot("34-phone-chat-answered");
`;

const attention = `
	await ev("localStorage.setItem('zgw.tour.done', '1')");
	await go(WEB + "/");
	await visible("#composer");
	await visible("#accounts-attention", 60000);
	const provider = await ev("fetch('/api/accounts/status', { cache: 'no-store' }).then((res) => res.json()).then((body) => body.providers.find((row) => row.id === 'anthropic-subscription')?.name ?? null)");
	const head = await ev("({ notice: document.getElementById('accounts-attention').textContent, button: document.getElementById('accounts-open').textContent, buttonShown: " + shown("#accounts-open") + ", sendable: !document.getElementById('input').disabled && !document.getElementById('send').disabled })");
	check("with a provider that must sign in again the header shows the notice with its re-login button, and sending stays possible", typeof provider === "string" && provider !== "" && head.notice === "Needs a new sign-in: " + provider && head.button === "Sign in again" && head.buttonShown && head.sendable, { ...head, provider });
	const wide = await ev(headFit);
	check("desktop width: the notice shows the provider's name in full, beside its button and clear of the header's buttons", fits(wide) && wide.notice !== null && wide.noticeText === head.notice, wide);
	await shot("35-desktop-header-attention");
	await click("#accounts-open");
	await visible(CLAUDE + " [data-account]", 30000);
	const claude = await ev("(() => { const li = " + one(CLAUDE) + "; const row = li.querySelector('[data-account]'); return { top: " + sectionTop + ", focused: document.activeElement?.id ?? null, state: li.dataset.state, sub: row.querySelector('.device-sub').textContent, actions: [...row.querySelectorAll('[data-action]')].map((b) => [b.dataset.action, b.textContent]), summary: " + one('#accounts [data-part="summary"]') + ".textContent, tests: document.querySelectorAll(" + q('#accounts [data-action="test"]') + ").length }; })()");
	check("its button opens Model accounts; the Claude account needs a new sign-in and is the only one with Test, labelled with its cost", claude.top >= 0 && claude.top <= 1 && claude.focused === "accounts" && claude.state === "needs_attention" && claude.sub.includes("Needs a new sign-in") && claude.summary === "An account needs a new sign-in. Press Sign in again on it." && claude.tests === 1 && claude.actions.some((action) => action[0] === "test" && action[1] === "Test (uses one short request)") && claude.actions.some((action) => action[0] === "relogin" && action[1] === "Sign in again"), claude);
	await shot("36-desktop-accounts-attention");
	await phone();
	await toTop("#accounts");
	check("phone width: the account with its buttons does not overflow sideways", !(await overflow()));
	await shot("37-phone-accounts-attention");
	await click("#settings-close");
	await visible("#accounts-open");
	const narrow = await ev(headFit);
	check("phone width: the notice has the row beside the avatar in full, its button and the header's buttons follow below, and the page does not scroll sideways", fits(narrow) && narrow.notice !== null && ownRow(narrow), narrow);
	await shot("38-phone-header-attention");
`;

const accessPortOff = `
	await ev("localStorage.setItem('zgw.tour.done', '1')");
	await go(WEB + "/");
	await visible("#composer");
	await click("#toggle-settings");
	await visible("#settings");
	await until("the access state", "document.getElementById('access-current').textContent !== ''", 20000);
	await into("#access-form");
	const off = await ev("({ current: document.getElementById('access-current').textContent, choiceDisabled: document.getElementById('access-choice').disabled, saveDisabled: document.getElementById('access-save').disabled, qr: " + shown("#enroll-qr svg") + " })");
	check("with the app port off the access block says how to turn it on, and its choice and button stay usable (the turn-on itself restarts the gateway through launchd: todo 12's own QA, not run here)", off.current === "The app port is off. Choose how the phone connects to turn it on; the gateway restarts for a few seconds." && !off.choiceDisabled && !off.saveDisabled, off);
	await shot("39-desktop-access-port-off");
	await phone();
	await into("#access-form");
	check("phone width: the access block with the app port off does not overflow sideways", !(await overflow()));
	const touch = await ev("({ change: Math.round(document.getElementById('access-save').getBoundingClientRect().height), renew: Math.round(document.getElementById('enroll-renew').getBoundingClientRect().height) })");
	check("phone width: Change and Make a new one are 44px high", touch.change >= 44 && touch.renew >= 44, touch);
	await shot("40-phone-access-port-off");
`;

const korean = `
	await ev("localStorage.setItem('zgw.tour.done', '1')");
	await go(WEB + "/");
	await visible("#composer");
	await visible("#accounts-attention", 60000);
	await click("#accounts-open");
	await visible(CLAUDE + " [data-account]", 30000);
	await choose("#ui-language", "ko");
	await until("Korean", "document.documentElement.lang === 'ko' && document.getElementById('accounts-open').textContent !== 'Sign in again'", 20000);
	const ko = await ev("({ notice: document.getElementById('accounts-attention').textContent, button: document.getElementById('accounts-open').textContent, title: document.getElementById('accounts-title').textContent, relogin: " + one(CLAUDE + ' [data-action="relogin"]') + "?.textContent ?? null, test: " + one(CLAUDE + ' [data-action="test"]') + "?.textContent ?? null, summary: " + one('#accounts [data-part="summary"]') + ".textContent })");
	check("in Korean the notice, its button and the Model accounts section are drawn again in Korean", ko.notice.startsWith("다시 로그인 필요: ") && ko.button === "다시 로그인" && ko.title === "모델 계정" && ko.relogin === "다시 로그인" && ko.test === "시험 (짧은 요청 1회 사용)" && ko.summary === "다시 로그인해야 하는 계정이 있습니다. 그 계정의 다시 로그인을 누르세요.", ko);
	await toTop("#accounts");
	await shot("41-desktop-accounts-attention-ko");
	await phone();
	await toTop("#accounts");
	check("phone width, Korean: the section does not overflow sideways", !(await overflow()));
	await shot("42-phone-accounts-attention-ko");
	await click("#settings-close");
	await visible("#accounts-open");
	const narrow = await ev(headFit);
	check("phone width, Korean: the notice has the row beside the avatar in full, its button and the header's buttons follow below", fits(narrow) && narrow.notice !== null && narrow.noticeText === ko.notice && ownRow(narrow), narrow);
	await shot("43-phone-header-attention-ko");
	await desktop();
	const wide = await ev(headFit);
	check("desktop width, Korean: the notice shows the provider's name in full, beside its button and clear of the header's buttons", fits(wide) && wide.notice !== null && wide.noticeText === ko.notice, wide);
	await shot("44-desktop-header-attention-ko");
`;

export const STEPS = { headerAndSettings, frontHost, setupOAuth, setupKeyAndSecondAccount, setupNotion, setupPhoneAndDone, removeAndChat, attention, accessPortOff, korean };

function everyFile(dir: string): string[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? everyFile(join(dir, entry.name)) : [join(dir, entry.name)]);
}

/**
 * Where the stand-ins may not be: the gateway's output, the harness process log, the events of a web socket, the isolated data
 * folder and what the routes answer after the run. The engine's own auth.json and the Notion token file hold them by design.
 */
async function secretSinks(world: World): Promise<Record<string, string[]>> {
	const sinks: [string, string][] = [["gateway log", world.log()], ["harness process log", world.h.processLog()], ["published events", world.frames.join("\n")]];
	for (const file of everyFile(world.dataDir)) sinks.push([`data${file.slice(world.dataDir.length)}`, readFileSync(file).toString("latin1")]);
	for (const path of ["/api/accounts", "/api/accounts/status", "/api/accounts/login", "/api/health", "/api/settings/notion-token", "/api/access"]) {
		sinks.push([`GET ${path}`, await fetch(`${world.web}${path}`, { signal: AbortSignal.timeout(30_000) }).then((res) => res.text())]);
	}
	const found: Record<string, string[]> = {};
	for (const [name, text] of sinks) {
		const hits = SECRETS.filter((secret) => text.includes(secret));
		if (hits.length > 0) found[name] = hits.map((hit) => `${hit.slice(0, 8)}...`);
	}
	return found;
}

/**
 * What test/preload.ts gives a `bun test` process, for this script's children (the harness's engine and bridge, the gateways): none of
 * the installed gateway's slot and file variables, a trash program that refuses (a gateway gets a test trash inside its own temp root),
 * an empty folder where the product looks for the Tailscale CLI, and a compile cache folder that is removed at the end.
 */
function testProcessEnvironment(): () => void {
	const atEnd: (() => void)[] = [];
	for (const key of PRODUCTION_INSTALL_ENV) delete process.env[key];
	process.env.ZGW_TRASH_BIN = join(ROOT, "test/fixtures/refuse-real-trash.sh");
	const noTailscale = mkdtempSync(join(tmpdir(), "zgw-t7-qa-no-tailscale-"));
	process.env.ZGW_TAILSCALE_ROOT = noTailscale;
	atEnd.push(() => rmSync(noTailscale, { recursive: true, force: true }));
	useTestCompileCache((cleanup) => { atEnd.push(cleanup); });
	return () => { for (const cleanup of atEnd) cleanup(); };
}

async function main(): Promise<number> {
	const restoreEnvironment = testProcessEnvironment();
	const vaultValues: Record<string, string> = { code: FAKE_CODE, key: FAKE_KEY, "wrong-key": WRONG_KEY, notion: NOTION };
	const vault = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => {
		const value = vaultValues[new URL(req.url).pathname.slice(1)];
		return value === undefined ? new Response("unknown", { status: 404 }) : new Response(value);
	} });
	const VAULT = `http://127.0.0.1:${vault.port}`;
	const results: StepResult[] = [];
	const facts: Record<string, unknown> = {};
	const origins: string[] = [];
	let current: World | null = null;
	let pass = false;
	const interrupted = async (signal: string) => {
		console.log(`QA_INTERRUPTED ${signal}`);
		await current?.stop();
		vault.stop(true);
		restoreEnvironment();
		process.exit(130);
	};
	process.on("SIGTERM", () => void interrupted("SIGTERM"));
	process.on("SIGINT", () => void interrupted("SIGINT"));
	try {
		const a = current = await startWorld("A", { appPort: true, frontAccess: true });
		origins.push(a.web, a.front);
		try {
			results.push(await runStep(a, "header-and-settings", VAULT, headerAndSettings));
			results.push(await runStep(a, "front-host", VAULT, frontHost));
			results.push(await runStep(a, "setup-oauth", VAULT, setupOAuth));
			results.push(await runStep(a, "setup-key-and-second-account", VAULT, setupKeyAndSecondAccount));
			results.push(await runStep(a, "setup-notion", VAULT, setupNotion));
			results.push(await runStep(a, "setup-phone-and-done", VAULT, setupPhoneAndDone));
			results.push(await runStep(a, "remove-and-chat", VAULT, removeAndChat));
			const tokenFile = join(a.h.home, "secrets", "notion-token");
			const notion = await fetch(`${a.web}/api/settings/notion-token`, { signal: AbortSignal.timeout(10_000) }).then((res) => res.json()).catch((error: unknown) => ({ error: String(error) })) as { set?: boolean };
			const status = await fetch(`${a.web}/api/accounts/status`, { signal: AbortSignal.timeout(30_000) }).then((res) => res.json()).catch((error: unknown) => ({ error: String(error) })) as { ready?: boolean; providers?: { id: string; state: string }[] };
			const gate = a.h.fakeAuthRequests();
			const worldA = {
				listed: a.listed, notionRoute: notion,
				notionFile: existsSync(tokenFile) ? { mode: (statSync(tokenFile).mode & 0o777).toString(8), holdsTheStandIn: readFileSync(tokenFile, "utf8") === NOTION } : null,
				accountsReady: status.ready ?? null, signedIn: (status.providers ?? []).filter((provider) => provider.state !== "none"),
				accountLines: a.log().split("\n").filter((line) => /^(accounts_change|notion_token_change|accounts_model_set) /.test(line)),
				gateCredentials: gate.map((entry) => entry.credential).filter((label, index, all) => all.indexOf(label) === index),
				chatThroughTheGate: gate.filter((entry) => entry.path.endsWith("/chat/completions") && entry.credential !== "rejected").map((entry) => entry.credential).filter((label, index, all) => all.indexOf(label) === index),
				secretsFoundIn: await secretSinks(a), events: a.frames.length,
			};
			facts.worldA = worldA;
			facts.worldAOk = notion.set === true && worldA.notionFile?.mode === "600" && worldA.notionFile.holdsTheStandIn && status.ready === true
				&& worldA.chatThroughTheGate.length > 0 && Object.keys(worldA.secretsFoundIn).length === 0;
		} finally {
			await a.stop();
			current = null;
		}
		const b = current = await startWorld("B", { appPort: false, frontAccess: false, agentFiles: { "auth.json": SEEDED_AUTH } });
		origins.push(b.web, b.front);
		try {
			results.push(await runStep(b, "attention", VAULT, attention));
			results.push(await runStep(b, "access-port-off", VAULT, accessPortOff));
			results.push(await runStep(b, "korean", VAULT, korean));
			const worldB = {
				listed: b.listed, attentionEvents: b.frames.filter((frame) => frame.includes('"accounts.attention"')).length,
				snapshotCarriesTheNotice: b.frames.some((frame) => frame.includes('"state.snapshot"') && frame.includes('"accountsAttention"') && frame.includes("anthropic-subscription")),
				gateRequests: b.h.fakeAuthRequests().length, secretsFoundIn: await secretSinks(b),
			};
			facts.worldB = worldB;
			facts.worldBOk = (worldB.attentionEvents > 0 || worldB.snapshotCarriesTheNotice) && Object.keys(worldB.secretsFoundIn).length === 0;
		} finally {
			await b.stop();
			current = null;
		}
		facts.tabsLeft = await tabsLeft(origins);
		pass = results.length === 10 && results.every((step) => step.ok) && facts.worldAOk === true && facts.worldBOk === true && facts.tabsLeft === 0;
	} catch (error) {
		console.log(`QA_ERROR ${tilde(String(error instanceof Error ? error.stack ?? error.message : error)).slice(0, 1500)}`);
	} finally {
		vault.stop(true);
		restoreEnvironment();
		const report = {
			task: "web-onboarding-login todo 7 browser QA", engine: "Aside CLI repl (browser order 1; own tabs, closed by each step)",
			widths: { desktop: "the tab's own size (recorded by each step's first check, at least 1280)", phone: "390x844" },
			redaction: "the QR codes are blurred on every page a step loads; before a capture of the phone step every LAN address in the settings is replaced by <lan-ip>; no screenshot shows a code, a key or a token",
			pass, steps: results, facts, at: new Date().toISOString(),
		};
		writeFileSync(join(OUT, "qa-report.json"), `${tilde(JSON.stringify(report, null, 2))}\n`);
		console.log(`QA_FACTS ${tilde(JSON.stringify(facts))}`);
		console.log(`QA_RESULT pass=${pass} steps=${results.map((step) => `${step.world}/${step.name}:${step.ok}`).join(",")}`);
	}
	return pass ? 0 : 1;
}

if (import.meta.main) process.exit(await main());

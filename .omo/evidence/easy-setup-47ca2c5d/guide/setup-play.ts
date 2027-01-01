// Work 47ca2c5d: /setup from the first look to the end, pressed as a person presses it, with the guide on. In each state of GUIDE.setup the
// page is measured (does the guide name this state, does the ring stand on its target, does the bubble stay off it, off every control and on the screen) and
// pictured at 1440 and 390, light and dark. The gateway, the page and Chrome are those of the sign-in captures (../login); the accounts, the
// access method, the QR codes and the phone answer from here, so that each state can be held. Run from the repository, in one test slot:
//   bun run heavy test --clean-env -- bun .omo/evidence/easy-setup-47ca2c5d/guide/setup-play.ts
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tildeHome } from "../../../../src/security/terms.ts";
import { GUIDE } from "../../../../web/setup-guide.js";
import { DESKTOP, LINK, LOGIN, option, PHONE, row } from "../login/cases.ts";
import { type Answer, type Paused, startChrome } from "../login/chrome.ts";
import { CHATGPT, CLAUDE, type Login, scriptedAccounts, VIEWS } from "../login/stub.ts";
import { startWorld } from "../login/world.ts";

const OUT = join(import.meta.dir, "shots");
const NARROW = { width: 320, height: 800, dpr: 2, mobile: true };
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const cleanups: (() => Promise<string>)[] = [];
let cleaning: Promise<void> | undefined;
const cleanup = () => cleaning ??= (async () => { for (const step of cleanups.splice(0).reverse()) console.log(`PLAY_CLEANUP ${await step().catch((error: unknown) => `failed: ${String(error).slice(0, 200)}`)}`); })();
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.on(signal, () => { void cleanup().then(() => process.exit(130)); });

const { state: script, answer: accounts } = scriptedAccounts();
const ok = (body: unknown): Answer => ({ status: 200, body });
const soon = () => new Date(Date.now() + 590_000).toISOString();
const LAN = { appPort: 8701, access: { choice: "lan", url: "https://192.0.2.10:8702" } };
const CLOSED = { appPort: 0, access: null };
const wall = (state: string, held: boolean, text: string) => ({ ...LAN, firewall: { state, held, text } });
const phone = { accounts: null as Answer | null, lost: null as "hold" | "lost" | null, access: CLOSED as unknown, change: null as Answer | null, devices: [] as unknown[], apk: true };
const answer = (request: Paused): Answer => {
	const { method, path } = request;
	if (phone.accounts !== null && method === "GET" && path === "/api/accounts") return phone.accounts;
	if (path.startsWith("/api/accounts") || path.startsWith("/api/settings/language")) return accounts(request);
	if (path.startsWith("/api/access") && phone.lost !== null) return phone.lost;
	if (path.startsWith("/api/access")) return method === "GET" ? ok(phone.access) : phone.change ?? "pass";
	if (path.startsWith("/api/app/download-link")) return phone.apk ? ok({ url: "https://github.com/owen-ever/zigmini/releases/download/v4.2.1-beta/zigmini.apk", versionName: "4.2.1-beta", expiresAt: soon() }) : { status: 404, body: { error: "apk_unavailable" } };
	if (path.startsWith("/api/enroll/tokens")) return ok({ payload: "zigmini://enroll?v=2&u=https%3A%2F%2F192.0.2.10%3A8702&t=play", expiresAt: soon(), enrollmentId: "play" });
	return method === "GET" ? ok(phone.devices) : ok({});
};

const failures: string[] = [];
const seen: Record<string, unknown>[] = [];
try {
	const world = await startWorld();
	cleanups.push(world.stop);
	const chrome = await startChrome();
	cleanups.push(chrome.close);
	const page = await chrome.open();
	await page.view(DESKTOP);
	await page.goto(`${world.web}/api/health`);
	await page.js("localStorage.setItem('zgw.tour.done', '1'); true");
	// The gateway of this run has no phone and says so on the socket too; the list of phones is this script's alone.
	await page.before(`window.WebSocket = class extends WebSocket { constructor(...args) { super(...args); this.addEventListener("message", (event) => { if (/"type":"devices?\\./.test(String(event.data))) event.stopImmediatePropagation(); }); } };`);
	await page.hold(["/api/accounts", "/api/settings/language", "/api/access", "/api/app/download-link", "/api/enroll/tokens", "/api/devices"], answer);

	const named = (id: string) => `document.documentElement.getAttribute("data-guide") === ${JSON.stringify(id)}`;
	/** What the guide draws now, and whether it is where it belongs. */
	const measure = (target: string) => page.js<Record<string, unknown>>(`(() => {
		const box = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
		const root = document.getElementById("zgw-guide");
		if (!root || root.hidden) return { drawn: false };
		const ring = box(root.querySelector(".guide-ring")), bubble = box(root.querySelector(".guide-bubble"));
		const lit = [...document.querySelectorAll(${JSON.stringify(target)})].filter((el) => el.getClientRects().length > 0).map(box);
		const apart = bubble[0] >= ring[2] || bubble[2] <= ring[0] || bubble[1] >= ring[3] || bubble[3] <= ring[1];
		const on = lit.some((r) => ring[0] <= r[0] + 1 && ring[2] >= r[2] - 1 && ring[1] <= r[1] + 1);
		// What a person could press or fill in, or has to read, and cannot because the bubble stands on it.
		const hidden = [...document.querySelectorAll("button, a[href], input, select, textarea, summary, #access-message:not(:empty), #access-problem:not(:empty), [data-part=login-end][data-stage=failed] [data-part=login-end-line], #accounts-body [data-part=failure]")].filter((el) => !root.contains(el) && !el.disabled && el.getClientRects().length > 0)
			.filter((el) => { const r = box(el); return r[0] < bubble[2] && r[2] > bubble[0] && r[1] < bubble[3] && r[3] > bubble[1]; }).map((el) => (el.textContent || el.id || el.tagName).trim().slice(0, 40));
		return { drawn: true, hidden, lit: lit.length, on, apart, inside: bubble[0] >= 0 && bubble[1] >= 0 && bubble[2] <= innerWidth && bubble[3] <= innerHeight, ring, bubble,
			wide: document.documentElement.scrollWidth > innerWidth + 1, says: [...root.querySelectorAll(".guide-label, .guide-text, .guide-hint")].filter((el) => !el.hidden).map((el) => el.textContent) };
	})()`);
	const settle = () => page.js("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
	const look = async (id: string) => {
		const entry = GUIDE["setup"]!.find((item) => item.id === id)!;
		try { await page.until(`the guide of ${id}`, named(id), 15_000); } catch (error) { failures.push(`${id}: the page says ${await page.js<string>('String(document.documentElement.getAttribute("data-guide"))')} (${String(error).slice(0, 90)})`); return; }
		// 320 wide is the narrowest a page is read at (WCAG 1.4.10): it is measured and not pictured.
		for (const view of [DESKTOP, PHONE, NARROW]) for (const scheme of view === NARROW ? ["light"] as const : ["light", "dark"] as const) {
			await page.view(view);
			await page.scheme(scheme);
			await page.js(`document.querySelector(${JSON.stringify(entry.target!.split(",")[0])})?.scrollIntoView({ block: "center" }); true`);
			await settle();
			await settle();
			const facts = await measure(entry.target!);
			const name = `${String(seen.length).padStart(3, "0")}-${id}-${view.width}-${scheme}-${script.language}`;
			if (view !== NARROW) await page.shot(join(OUT, `${name}.png`));
			seen.push({ name, ...facts });
			for (const [what, good] of Object.entries({ drawn: facts["drawn"] === true, on: facts["on"] === true, apart: facts["apart"] === true, inside: facts["inside"] === true, clear: (facts["hidden"] as string[] | undefined)?.length === 0, fits: facts["wide"] === false })) if (!good) failures.push(`${name}: not ${what} ${JSON.stringify(facts).slice(0, 260)}`);
		}
		await page.view(DESKTOP);
		await page.scheme("light");
		await settle();
	};
	const visit = async () => { await page.goto(`${world.web}/setup`); await page.until("the setup page", 'document.querySelector("#setup-next") !== null && document.querySelector("#settings")?.hasAttribute("data-step")', 30_000); };
	const next = () => page.press("#setup-next");
	const start = async (provider: string, view: Login) => { script.next = view; await page.press(`${row(provider)} [data-action="sign-in"]`); };

	for (const language of ["ko", "en"] as const) {
		Object.assign(script, { language, login: null, next: null, signedIn: [] });
		Object.assign(phone, { access: CLOSED, change: null, devices: [], apk: true });
		// A sign-in with the browser, all the way, and the ends it can have.
		phone.accounts = "hold";
		await visit();
		await look("accounts.reading");
		phone.accounts = { status: 503, body: { error: "engine_not_ready" } };
		await visit();
		await look("accounts.unread");
		phone.accounts = null;
		await page.press('#accounts-body [data-action="retry"]');
		await look("accounts.provider");
		await start(CLAUDE, VIEWS.starting(CLAUDE));
		await look("accounts.starting");
		script.login = VIEWS.claudeMethods;
		await look("accounts.method");
		script.next = VIEWS.claudeBrowser;
		await page.press(option("Browser login (default)"));
		await look("accounts.open");
		await page.press(LINK);
		await page.opened();
		await look("accounts.waiting");
		// The page is loaded again while it waits: the guide says to wait, not to start over.
		await visit();
		await look("accounts.waiting");
		await page.press(`${LOGIN} [data-action="cancel-login"]`);
		await look("accounts.failed");
		await start(CLAUDE, VIEWS.confirm);
		await look("accounts.other");
		script.login = VIEWS.claudeCode;
		await look("accounts.ask");
		script.login = { provider: CHATGPT, phase: "prompt", prompt: { dialogId: "play-methods", method: "select", title: "How do you want to sign in?", options: ["One way", "Another way"], secret: false } };
		await look("accounts.methods");
		script.signedIn = [CLAUDE];
		script.login = VIEWS.done;
		await look("accounts.ready");
		// The phone: how it connects, the app, the enrollment.
		await next();
		await look("phone.access");
		phone.change = "hold";
		await page.press("#access-save");
		await look("phone.saving");
		const again = async () => { await visit(); await page.until("a usable account", named("accounts.ready"), 15_000); await next(); };
		for (const [lost, state] of [["hold", "phone.reading"], ["lost", "phone.unread"]] as const) {
			phone.lost = lost;
			await again();
			await look(state);
		}
		phone.lost = null;
		phone.change = { status: 400, body: { message: language === "ko" ? "이 컴퓨터가 Wi-Fi에 연결되어 있지 않습니다." : "This computer isn't connected to a Wi-Fi network." } };
		phone.access = CLOSED;
		await again();
		await page.press("#access-save");
		await look("phone.problem");
		phone.access = wall("asking", true, language === "ko" ? "윈도우가 허가를 기다립니다." : "Windows waits for your approval.");
		await again();
		await look("phone.approval");
		phone.access = wall("needed", true, language === "ko" ? "폰이 접속하려면 허가가 필요합니다." : "Your phone needs an approval to connect.");
		await again();
		await look("phone.denied");
		phone.access = LAN;
		await again();
		await look("phone.app");
		await page.press("#apk-renew");
		await look("phone.scan");
		await page.press("#enroll-renew");
		await look("phone.enroll");
		const device = { id: "play-phone", name: "Galaxy", model: "Galaxy S26", lastSeen: null };
		phone.devices = [{ ...device, status: "pending", code: "4821", expiresAt: soon(), enrollmentId: "play" }];
		await again();
		await look("phone.request");
		phone.devices = [{ ...device, status: "accepted", code: "4821", expiresAt: soon(), enrollmentId: "play" }];
		await again();
		await look("phone.allowed");
		phone.devices = [];
		phone.apk = false;
		await again();
		await page.press("#apk-renew");
		await look("phone.code");
		phone.devices = [{ ...device, status: "approved" }];
		await again();
		await look("phone.ready");
		await next();
		await look("done.ready");
		script.signedIn = [];
		script.login = null;
		await visit();
		await page.press("#setup-skip");
		await next();
		await look("done.skipped");
		// The guide can be closed, stays closed for the same kind of thing, and the page goes on.
		await visit();
		await page.until("the first guide", named("accounts.provider"));
		await page.key("Escape");
		await settle();
		if (await page.js<boolean>('!document.getElementById("zgw-guide").hidden')) failures.push(`${language}: Escape did not close the guide`);
		await start(CLAUDE, VIEWS.starting(CLAUDE));
		await page.until("the guide of the next thing", `${named("accounts.starting")} && !document.getElementById("zgw-guide").hidden`);
		await page.js("sessionStorage.clear(); true");
		script.login = null;
	}
	// Who adds an account later, in the settings, gets no guide.
	await page.goto(`${world.web}/`);
	await page.until("the settings button", 'document.querySelector("#toggle-settings")?.onclick != null', 30_000);
	await page.js('document.querySelector("#toggle-settings").click(); true');
	await page.until("the open settings", 'document.querySelector("#settings")?.hidden === false', 30_000);
	await settle();
	if (await page.js<boolean>('document.getElementById("zgw-guide") !== null')) failures.push("the settings show the guide of the first setup");

	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => {
		const path = decodeURIComponent(new URL(req.url).pathname).slice(1);
		if (/^[\w.-]+\.png$/.test(path)) return new Response(Bun.file(join(OUT, path)));
		const [width, scheme, language] = path.split("-");
		const names = seen.map((item) => String(item["name"])).filter((name) => name.endsWith(`-${width}-${scheme}-${language}`));
		return new Response(`<body style="margin:8px;background:#888;display:grid;gap:8px;grid-template-columns:repeat(${width === "390" ? 9 : 5},1fr);font:12px sans-serif">${names.map((name) => `<div>${name}<img src="/${name}.png" style="width:100%;display:block"></div>`).join("")}`, { headers: { "content-type": "text/html" } });
	} });
	await page.release();
	for (const sheet of ["1440-light-ko", "390-light-ko", "390-dark-ko", "1440-dark-en", "390-light-en"]) {
		await page.view({ width: 1900, height: sheet.startsWith("390") ? 1500 : 1400, dpr: 1, mobile: false });
		await page.goto(`http://127.0.0.1:${server.port}/${sheet}`);
		await page.until("the pictures", "[...document.images].length > 0 && [...document.images].every((image) => image.complete && image.naturalWidth > 0)", 30_000);
		await page.shot(join(OUT, `sheet-${sheet}.png`));
	}
	await server.stop(true);
} catch (error) {
	failures.push(`stopped: ${String(error instanceof Error ? error.stack : error).slice(0, 600)}`);
} finally {
	await cleanup();
}
// An error names the files it came from.
const told = failures.map((failure) => tildeHome(failure).replace(/file:\/\/\S*\/|\/(?:private\/)?var\/folders\/\S*\//g, ""));
const pictures = seen.filter((item) => !String(item["name"]).includes(`-${NARROW.width}-`));
const states = new Set(seen.map((item) => String(item["name"]).split("-")[1]));
const missing = GUIDE["setup"]!.filter((entry) => entry.kind !== "none" && !states.has(entry.id)).map((entry) => entry.id);
writeFileSync(join(import.meta.dir, "setup-play.json"), `${JSON.stringify({ at: new Date().toISOString(), pictures: pictures.length, states: states.size, missing, failures: told, seen }, null, "\t")}\n`);
for (const failure of told) console.log(`PLAY_FAIL ${failure}`);
console.log(`PLAY_RESULT pictures=${pictures.length} measured=${seen.length} states=${states.size} missing=${missing.join(",") || "none"} failures=${failures.length}`);
process.exit(failures.length === 0 && missing.length === 0 ? 0 : 1);

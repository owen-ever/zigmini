// Work da756f76: what happens to a press right after a cancelled ChatGPT sign-in. In two runs of sign-in-screens.ts the press on
// "Sign in once more" after a cancel led to no new sign-in. This repeats only that step and writes down, for every press, what the
// page saw: the pointer and mouse events, whether the button was off, whether it was replaced while it was held, and the requests.
// Run it only in a heavy slot:
//   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env --limit 15 -- bun .omo/evidence/integration-da756f76/sign-in-cancel.ts
// It takes some minutes: every press needs a sign-in that runs, and the page reads a running sign-in once a second.
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../../..");
const BEFORE_MERGE = "7ebfb0f48";
const TEMP = realpathSync(mkdtempSync("/private/tmp/zda756f76-"));
process.env.TMPDIR = TEMP;
const cache = Bun.spawnSync(["/usr/bin/getconf", "DARWIN_USER_CACHE_DIR"]).stdout.toString().trim();
const ENGINE = join(cache, "zgw-contract-engine/5.1.188-2c85f4fde85bf6d1.gen-IxY2Dd/omo/0.0.7-beta/node_modules/.bin/omo");

// A person holds a button for a moment. chrome.ts releases at once, so the release is sent later here.
let hold = 0;
const send = WebSocket.prototype.send;
WebSocket.prototype.send = function (this: WebSocket, data: Parameters<typeof send>[0]) {
	if (hold > 0 && typeof data === "string" && data.includes('"mouseReleased"')) setTimeout(() => send.call(this, data), hold);
	else send.call(this, data);
};

const { CHATGPT, newerAccount, startChatgptWorld } = await import("../../../test/contract/chatgpt-sign-in.harness.ts");
const { startChrome } = await import("../easy-setup-47ca2c5d/login/chrome.ts");
const { DESKTOP, LINK, PHONE, row, shown } = await import("../easy-setup-47ca2c5d/login/cases.ts");
const { tildeHome } = await import("../../../src/security/terms.ts");
process.env.ZGW_OMO_BIN = ENGINE;

const TARGETS = {
	"one-more": '#accounts [data-action="one-more"]',
	"sign-in-again": '#accounts [data-part="login-end"] [data-action="sign-in-again"]',
	relogin: `${row(CHATGPT)} [data-account] [data-action="relogin"]`,
} as const;
type Target = keyof typeof TARGETS;
const CANCEL = '#accounts [data-action="cancel-login"]';
/** "early": pressed as soon as the button stands on the page. "early-held": the same, held for 80 ms. "on-held": once it is on, held for 80 ms. */
const MODES = ["early", "early-held", "on-held"] as const;

const WATCH = `(() => {
	// chrome.ts brings a button to the middle before each press, which moves the page and the guide under the pointer. A person scrolls only when it is out of sight.
	const scroll = Element.prototype.scrollIntoView;
	Element.prototype.scrollIntoView = function (how) { return scroll.call(this, how?.block === "center" ? { block: "nearest" } : how); };
	const ids = new WeakMap(); let last = 0;
	const id = (el) => { if (el === null) return null; if (!ids.has(el)) ids.set(el, ++last); return ids.get(el); };
	const p = window.__press = { target: null, events: [], posts: [], gets: [], states: [], down: null, polled: null, reset(target) { this.target = target; this.events = []; this.posts = []; this.gets = []; this.states = []; this.down = null; look(); } };
	const look = () => {
		if (p.target === null) return;
		const el = document.querySelector(p.target);
		const now = el === null ? "gone" : id(el) + (el.disabled ? " off" : " on");
		if (p.states.at(-1)?.[1] !== now) p.states.push([performance.now(), now]);
	};
	new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled", "hidden"] });
	for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) window.addEventListener(type, (event) => {
		const under = document.elementFromPoint(event.clientX, event.clientY)?.closest("button, a") ?? null;
		if (type === "pointerdown") p.down = under;
		p.events.push({ type, t: performance.now(), action: under?.getAttribute("data-action") ?? null, off: under?.disabled ?? null, under: id(under), sameAsDown: under === p.down, downStillThere: p.down?.isConnected ?? null });
	}, true);
	const real = window.fetch;
	window.fetch = async (input, init) => {
		const path = new URL(typeof input === "string" ? input : input.url ?? String(input), location.href).pathname;
		if (!path.startsWith("/api/accounts")) return real(input, init);
		if ((init?.method ?? "GET") !== "POST") {
			const get = { path, sent: performance.now(), answered: null };
			p.gets.push(get);
			if (path === "/api/accounts/login") p.polled?.();
			const res = await real(input, init);
			get.answered = performance.now();
			return res;
		}
		const post = { path, sent: performance.now(), body: path === "/api/accounts/login" ? JSON.parse(init.body) : null, answered: null, status: null, phase: null, error: null };
		p.posts.push(post);
		const res = await real(input, init);
		const body = await res.clone().json().catch(() => null);
		Object.assign(post, { answered: performance.now(), status: res.status, phase: body?.login?.phase ?? null, error: body?.error ?? body?.login?.error ?? null });
		return res;
	};
})()`;

interface Seen { readonly events: { type: string; t: number; action: string | null; off: boolean | null; under: number | null; sameAsDown: boolean; downStillThere: boolean | null }[]; readonly posts: { path: string; sent: number; answered: number | null; status: number | null; phase: string | null; error: string | null }[]; readonly gets: { path: string; sent: number; answered: number | null }[]; readonly states: [number, string][] }
/** `edge`: only the moment at which the page's next reading meets the answer to the cancel, and only presses at once. */
const EDGE = process.argv[2] === "edge";
const OUT = join(import.meta.dir, EDGE ? "sign-in-cancel-edge.json" : "sign-in-cancel.json");
const presses: Record<string, unknown>[] = [];
const failures: string[] = [];
const save = () => writeFileSync(OUT, `${JSON.stringify({ engine: "0.0.7-beta", failures, presses }, null, "\t")}\n`);
const ends: (() => Promise<unknown>)[] = [];
let cleaned: Promise<void> | undefined;
const cleanup = () => cleaned ??= (async () => {
	for (const end of ends.splice(0).reverse()) console.log(`CANCEL_CLEANUP ${await end().then((said) => said ?? "stopped", (error: unknown) => `failed: ${tildeHome(String(error))}`)}`);
	rmSync(TEMP, { recursive: true, force: true });
	console.log(`CANCEL_CLEANUP temp folder removed=${!existsSync(TEMP)}`);
})();
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.on(signal, () => { void cleanup().then(() => process.exit(130)); });

try {
	const chrome = await startChrome();
	ends.push(chrome.close);
	const old = mkdtempSync(join(TEMP, "web-"));
	const packed = Bun.spawnSync(["git", "-C", ROOT, "archive", BEFORE_MERGE, "web"]);
	if (packed.exitCode !== 0 || Bun.spawnSync(["tar", "-x", "-C", old], { stdin: packed.stdout }).exitCode !== 0) throw new Error("the old web folder could not be taken out of git");
	const builds = EDGE ? [
		{ build: "merged", web: null, plan: [["one-more", 390, 10], ["one-more", 1440, 8], ["sign-in-again", 390, 8]] },
		{ build: BEFORE_MERGE, web: join(old, "web"), plan: [["one-more", 390, 10]] },
	] as const : [
		{ build: "merged", web: null, plan: [["one-more", 390, 15], ["one-more", 1440, 15], ["sign-in-again", 390, 6], ["sign-in-again", 1440, 6]] }, // about 30 presses of the button that failed, fewer of the others
		{ build: BEFORE_MERGE, web: join(old, "web"), plan: [["one-more", 390, 8], ["one-more", 1440, 8], ["relogin", 390, 4], ["relogin", 1440, 4]] },
	] as const;
	for (const { build, web, plan } of builds) {
		if (web === null) delete process.env.ZGW_WEB_DIR;
		else process.env.ZGW_WEB_DIR = web;
		const world = await startChatgptWorld(newerAccount("mina"));
		ends.push(world.stop);
		for (const { name } of await world.mac.accounts()) await world.mac.call("POST", "/remove", { provider: CHATGPT, name });
		const first = await world.mac.press();
		await fetch(world.approved(first, "sora", "free").replace("localhost", "127.0.0.1"));
		await world.mac.ended();
		await world.mac.call("POST", "/login/seen");
		const page = await chrome.open();
		await page.before(WATCH);
		await page.hold(["/api/settings/language"], ({ method }) => method === "GET" ? { status: 200, body: { language: "ko" } } : "pass");
		for (const [target, width, count] of plan) {
			const selector = TARGETS[target as Target];
			const on = (what: string) => `${shown(what)} && document.querySelector(${JSON.stringify(what)}).disabled === false`;
			const running = `${shown(LINK)} && (document.querySelector(${JSON.stringify(LINK)}).getAttribute("href") ?? "").startsWith("https://") && ${on(CANCEL)}`;
			await page.view(width === 1440 ? DESKTOP : PHONE);
			await page.goto(`${world.web}/setup`);
			let inRow = 0;
			/** Scrolls no further than a person has to, and waits until the button stands still: the guide and the list may still move it. */
			const still = async (what: string) => page.js(`new Promise((done) => {
				const find = () => document.querySelector(${JSON.stringify(what)});
				find()?.scrollIntoView({ block: "nearest" });
				let last = ""; let same = 0; let frames = 0;
				const look = () => {
					const el = find(); const r = el?.getBoundingClientRect(); const now = r ? r.left + " " + r.top : "";
					same = now === last ? same + 1 : 0; last = now;
					if (same >= 2 || ++frames > 120) done(true); else requestAnimationFrame(look);
				};
				look();
			})`);
			/** A sign-in that runs, which the next cancel ends. */
			const prime = async () => {
				await page.until("a running sign-in or the button that starts one", `(${running}) || (${on(TARGETS["one-more"])})`, 15_000);
				if (await page.js<boolean>(running)) return;
				hold = 0;
				await still(TARGETS["one-more"]);
				await page.press(TARGETS["one-more"]);
				await page.until("a running sign-in", running, 15_000);
			};
			for (let i = 0; i < count; i++) {
				const mode = MODES[i % (EDGE ? 2 : MODES.length)]!;
				try {
					await prime();
					hold = 0;
					// As in the runs that failed: the sign-in page was opened, the person came back and cancelled at any moment between two readings.
					await still(LINK);
					await page.press(LINK);
					await page.opened();
					await still(CANCEL);
					const wait = EDGE ? 915 + Math.round((i * 45) / count) : Math.round((i * 1_000) / count);
					await page.js(`new Promise((done) => { window.__press.polled = () => { window.__press.polled = null; setTimeout(() => done(true), ${wait}); }; })`);
					await page.js(`window.__press.reset(${JSON.stringify(selector)}); true`);
					await page.press(CANCEL);
					await page.until("the cancel to be sent", `window.__press.posts.some((post) => post.path === "/api/accounts/login/cancel")`, 5_000);
					// The row's own "Sign in again" also stands there while the sign-in runs, so the end of the sign-in is waited for first.
					await page.until("the button after the cancel", `!${shown(CANCEL)} && ${mode === "on-held" ? on(selector) : shown(selector)}`, 15_000);
					const before = await page.js<{ t: number; events: number }>("({ t: performance.now(), events: window.__press.events.length })");
					hold = mode === "early" ? 0 : 80;
					await page.press(selector);
					const sent = await page.until("the new sign-in", `window.__press.posts.some((post) => post.path === "/api/accounts/login" && post.answered !== null)`, 1_500).then(() => true, () => false);
					const seen = await page.js<Seen>("(({ events, posts, gets, states }) => ({ events, posts, gets, states }))(window.__press)");
					const mine = seen.events.slice(before.events);
					const at = (type: string) => mine.find((event) => event.type === type) ?? null;
					const login = seen.posts.find(({ path }) => path === "/api/accounts/login") ?? null;
					const cancelled = seen.posts.find(({ path }) => path === "/api/accounts/login/cancel")!;
					const since = (t: number | null | undefined) => t === null || t === undefined ? null : Math.round(t - cancelled.sent);
					const down = at("pointerdown");
					const up = at("pointerup");
					presses.push({
						build, target, width, mode, wait, sent, pointerdown: since(down?.t), mousedown: since(at("mousedown")?.t), mouseup: since(at("mouseup")?.t), pointerup: since(up?.t), click: since(at("click")?.t),
						hit: down?.action ?? null, offAtDown: down?.off ?? null, offAtUp: up?.off ?? null, replaced: up === null ? null : !up.sameAsDown || up.downStillThere === false,
						cancelAnswered: since(cancelled.answered), cancelPhase: cancelled.phase, postSent: since(login?.sent), postStatus: login?.status ?? null, postPhase: login?.phase ?? null, postError: login?.error ?? null,
						gets: seen.gets.map(({ path, sent: asked, answered }) => [path.replace("/api/accounts", "") || "/", since(asked), since(answered)]), states: seen.states.map(([t, state]) => [since(t), state]),
					});
					console.log(`CANCEL_PRESS ${build} ${target} ${width} ${mode} wait=${wait} sent=${sent} off=${down?.off ?? null} click=${at("click") !== null}`);
					save();
					if (sent) await page.until("the started sign-in", running, 8_000);
					inRow = 0;
				} catch (error) {
					const under = await page.js<string>(`JSON.stringify(window.__press.events.map(({ type, action, off }) => [type, action, off]))`).catch(() => "unread");
					failures.push(`${build} ${target} ${width} ${i} ${mode}: ${String(error).slice(0, 200)} events=${under.slice(0, 300)}`);
					console.log(`CANCEL_FAILED ${failures.at(-1)}`);
					save();
					if (++inRow === 3) break;
					await page.goto(`${world.web}/setup`);
				}
			}
			console.log(`CANCEL_PART ${build} ${target} ${width} presses=${presses.filter((press) => press.build === build && press.target === target && press.width === width).length} failures=${failures.length}`);
		}
		await page.release();
		await page.leave();
		await ends.pop()!();
	}
} catch (error) {
	failures.push(tildeHome(String(error instanceof Error ? error.stack ?? error.message : error)).slice(0, 1_200));
} finally {
	await cleanup();
}
save();
const groups = Map.groupBy(presses, ({ build, target, width, mode }) => `${build} ${target} ${width} ${mode}`);
for (const [name, rows] of groups) {
	const count = (holds: (press: Record<string, unknown>) => boolean) => rows.filter(holds).length;
	console.log(`CANCEL_GROUP ${name}: presses=${rows.length} sent=${count(({ sent }) => sent === true)} offAtDown=${count(({ offAtDown }) => offAtDown === true)} replaced=${count(({ replaced }) => replaced === true)} click=${count(({ click }) => click !== null)} clickWithoutPost=${count(({ click, sent }) => click !== null && sent !== true)} refused=${count(({ postStatus }) => postStatus !== null && postStatus !== 200)}`);
}
for (const failure of failures) console.log(`CANCEL_FAILURE ${failure}`);
console.log(`CANCEL_RESULT presses=${presses.length} failures=${failures.length}`);
process.exit(failures.length === 0 ? 0 : 1);

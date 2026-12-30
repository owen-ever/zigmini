// Work 59b72d0d: the switches for the lines of the steps (Settings, Display and language, Chat details), pressed on the real gateway, bridge and
// engine of an isolated home (test/fixtures/work-chat-rig.ts) with a fake model and invented conversations (talk.ts, model.ts).
//   bun run heavy test --clean-env -- bun <this file> <ko|en> <folder for the pictures>
// "en" takes the pictures alone; "ko" also presses everything. A part that fails is told and the others go on.
import { Database } from "bun:sqlite";
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { bootWorkChat, until } from "../../../test/fixtures/work-chat-rig.ts";
import { browser } from "../ui-renewal-52664c6d/motion/cdp.ts";
import { mainEvents, TALK, type Lang } from "./talk.ts";

const lang: Lang = process.argv[2] === "en" ? "en" : "ko", talk = TALK[lang], full = lang === "ko";
const out = resolve(process.argv[3] ?? "."), each = join(out, "each");
mkdirSync(each, { recursive: true });
const ROOT = resolve(import.meta.dir, "../../.."), BASE = "8735b5c40";
const checks: { name: string; pass: boolean; seen?: unknown }[] = [];
const check = (name: string, pass: boolean, seen?: unknown) => { checks.push({ name, pass, ...(seen === undefined ? {} : { seen }) }); console.log(`${pass ? "PASS" : "FAIL"} ${name}${seen === undefined ? "" : ` ${JSON.stringify(seen)}`}`); };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ---- what runs beside the page ----
const dates = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("The clock of the camera is right.") });
const gates = realpathSync(mkdtempSync(join(tmpdir(), "zgw-detail-gates-")));
process.env.DETAIL_PAGE_PORT = String(dates.port);
process.env.DETAIL_GATES = gates;
const hold = (gate: string) => writeFileSync(join(gates, gate), "");
const free = (gate: string) => rmSync(join(gates, gate), { force: true });

// The four things a test gateway must not share with the installed one, read from what it is started with, right before that.
const spawn = Bun.spawn;
Bun.spawn = ((command: string[], options: { env?: Record<string, string> }) => {
	if (Array.isArray(command) && command[1] === "src/main.ts") {
		const mine = options.env!, installed = { ZIGMINI_HOME: join(homedir(), ".zigmini"), ZGW_PORT: "8700", ZIGMINI_LAUNCHD_PREFIX: "com.zigmini", BUN_INSTALL: join(homedir(), ".bun") };
		for (const [name, value] of Object.entries(installed)) {
			console.log(`ISOLATED ${name}=${mine[name]}`);
			if (!mine[name] || mine[name] === value) throw new Error(`not isolated: ${name}`);
		}
	}
	return spawn(command, options as never);
}) as typeof Bun.spawn;

// ---- what the checks ask the page ----
const TOOLS = String.raw`(() => {
	window.__errors = [];
	for (const type of ["error", "unhandledrejection"]) addEventListener(type, (ev) => window.__errors.push(String(ev.reason?.stack ?? ev.error?.stack ?? ev.message)));
	try { localStorage.setItem("zgw.tour.done", "1"); localStorage.setItem("zgw.clap.enabled", "0"); } catch { return; }
	window.__sent = 0;
	const ask = window.fetch; window.fetch = (...a) => { window.__sent++; return ask(...a); };
	const say = WebSocket.prototype.send; WebSocket.prototype.send = function (...a) { window.__sent++; return say.apply(this, a); };
	if (localStorage.getItem("qa.nowork") === "1") {
		const Own = WebSocket;
		window.WebSocket = class extends Own { set onmessage(fn) { super.onmessage = (m) => { const e = JSON.parse(m.data); if (e.type === "state.snapshot") delete e.data.workChat; fn(new MessageEvent("message", { data: JSON.stringify(e) })); }; } };
	}
	const box = { main: () => document.querySelector("#messages"), work: () => document.querySelector(".wc-scroll") };
	const rect = (e) => e.getBoundingClientRect();
	const shown = (e) => e.getClientRects().length > 0 && rect(e).height > 0;
	const all = (chat) => { const list = box[chat](); if (!list) return []; return [...(chat === "main" ? list : list.firstElementChild).children].flatMap((e) => (e.matches(".msg, .progress, .day-line, .system, p") ? [e] : [...e.children])); };
	const rows = (chat) => all(chat).filter(shown);
	const steps = (chat) => rows(chat).filter((e) => e.matches(".progress")).length;
	const paint = { main: 0, work: 0, frames: 0 };
	const channel = new MessageChannel();
	const tick = () => channel.port2.postMessage(0);
	// A message that a frame posts is read right after that frame is painted, so what it sees is what the user saw.
	channel.port1.onmessage = () => { paint.frames++; for (const chat of ["main", "work"]) paint[chat] = Math.max(paint[chat], steps(chat)); requestAnimationFrame(tick); };
	requestAnimationFrame(tick);
	const at = (chat) => ({ text: window.__read.textContent.slice(0, 24), y: Math.round((rect(window.__read).bottom - rect(box[chat]()).top) * 10) / 10, there: window.__read.isConnected });
	window.qa = {
		box, shown, rows, steps, paint, at,
		frames: (k) => new Promise((ok) => { const next = () => (k-- > 0 ? requestAnimationFrame(next) : ok()); next(); }),
		/** What is left over where a step was hidden: a day or a name with nothing under it, a gap, a line beside the text that breaks off. */
		left(chat) {
			const seen = rows(chat), found = [];
			seen.forEach((e, i) => {
				const next = seen[i + 1], before = seen[i - 1], what = e.textContent.slice(0, 40);
				if (e.matches(".day-line") && (!next || next.matches(".day-line"))) found.push(["a day with nothing under it", what]);
				if (e.matches(".msg:not(.mine):not(.follow)") && ![...e.querySelector(".msg-body").children].some((c) => !c.matches(".msg-head") && shown(c)) && !next?.matches(".progress, .wc-question")) found.push(["a name with nothing under it", what]);
				if (before && rect(e).top - rect(before).bottom > 14) found.push(["a gap", Math.round(rect(e).top - rect(before).bottom), what]);
			});
			return found;
		},
		/** The first row on screen that is no step and shows a line or more, by its text. */
		read(chat) { const top = rect(box[chat]()).top, row = rows(chat).find((e) => !e.matches(".progress, .day-line") && rect(e).bottom > top + 30); window.__read = [...row.querySelectorAll(".msg-text")].at(-1) ?? row; return at(chat); },
		fromEnd: (chat) => { const list = box[chat](); return Math.round(list.scrollHeight - list.scrollTop - list.clientHeight); },
		geometry: (chat) => rows(chat).flatMap((row) => [row, ...row.querySelectorAll("*")]).filter(shown).map((e) => { const r = rect(e); return [e.tagName, e.className, r.x, r.y, r.width, r.height, e.children.length ? "" : e.textContent].join("|"); }),
		kinds: (chat) => rows(chat).map((e) => (e.matches(".progress") ? "step" : e.matches(".day-line") ? "day" : e.matches(".mine") ? "me" : e.matches(".wc-named") ? "name" : e.matches(".follow") ? "goes on" : e.matches(".msg") ? "agent" : "line")),
	};
})()`;

let rig: Awaited<ReturnType<typeof bootWorkChat>> | undefined, tab: Awaited<ReturnType<typeof browser>> | undefined;
const pictures: Record<string, string> = {};

async function all(): Promise<void> {
	rig = await bootWorkChat({ modelFixture: join(import.meta.dir, "model.ts") });
	const r = rig, database = join(r.root, "gateway-home/data/gateway.sqlite");
	if (!realpathSync(database).startsWith(realpathSync(tmpdir()))) throw new Error("not the database of this check");
	// The chat with main is written while no gateway has the database open.
	await r.restart(async () => {
		const db = new Database(database);
		db.run("DELETE FROM events WHERE conv = 'main'");
		const put = db.prepare("INSERT INTO events (conv, type, data, ts) VALUES ('main', ?, ?, ?)");
		for (const { type, at, data } of mainEvents(lang, full)) put.run(type, JSON.stringify(data), at.toISOString());
		db.close();
	});
	for (const [folder, name, text] of [["여행", "메모.txt", "카메라 시계는 맞습니다."], ["trip", "notes.txt", "The clock of the camera is right."]] as const) {
		mkdirSync(join(r.h.workDir, folder), { recursive: true });
		writeFileSync(join(r.h.workDir, folder, name), `${text}\n`);
	}
	await fetch(`${r.base}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: lang }) });
	console.log("BOOTED");

	// The first choice of a browser is Aside (the rules of this installation), so what the user does is done there as well.
	if (full) {
		const code = `const tab59 = await openTab("${r.base}/");
const out59 = {};
try {
	await tab59.setViewportSize({ width: 1440, height: 900 });
	await tab59.evaluate(() => { localStorage.setItem("zgw.tour.done", "1"); localStorage.setItem("zgw.clap.enabled", "0"); });
	const ready59 = async () => { for (let i = 0; i < 100; i++) { if (await tab59.evaluate(() => document.querySelector("#conn")?.dataset.state === "connected" && document.querySelectorAll("#messages .msg").length > 3)) return; await sleep(100); } throw new Error("never ready"); };
	const steps59 = () => tab59.evaluate(() => [...document.querySelectorAll("#messages .progress")].filter((e) => e.getClientRects().length).length);
	const press59 = async (s) => { await tab59.locator(s).click(); };
	await tab59.reload(); await ready59();
	out59.on = await steps59();
	await press59("#toggle-settings"); await press59('[data-show-pane="display"]'); await press59("#toggle-steps");
	out59.word = await tab59.locator("#toggle-steps-state").textContent();
	await press59("#conv-list .nav-item"); out59.off = await steps59();
	await tab59.reload(); await ready59(); out59.afterReload = await steps59();
	await press59("#toggle-settings"); await press59('[data-show-pane="display"]'); await press59("#toggle-steps"); await press59("#conv-list .nav-item");
	out59.onAgain = await steps59();
	out59.can = { route: typeof tab59.route, beforeLoad: typeof tab59.addInitScript };
	await tab59.evaluate(() => localStorage.clear());
} catch (e) { out59.failed = String(e.message ?? e).slice(0, 300); } finally { console.log("ASIDE " + JSON.stringify(out59)); await closeTab(tab59); }`;
		const aside = spawn(["aside", "repl", code], { stdout: "pipe", stderr: "pipe", stdin: "ignore" }), timer = setTimeout(() => aside.kill(), 45_000);
		const said = await new Response(aside.stdout).text() + await new Response(aside.stderr).text();
		clearTimeout(timer);
		const seen = JSON.parse(/^.*?ASIDE (\{.*\})/m.exec(said)?.[1] ?? "null") as { on: number; word: string; off: number; afterReload: number; onAgain: number } | null;
		check("in Aside: a press hides the steps, a reload keeps that, and a second press brings them back", seen !== null && seen.on > 0 && seen.word === "꺼짐" && seen.off === 0 && seen.afterReload === 0 && seen.onAgain === seen.on, seen ?? said.slice(0, 400));
	}

	const b = tab = await browser(), { page } = b;
	/** Without its frames a page never answers some of the questions below, so each has an end. */
	const run = (expression: string): Promise<any> => { let over: Timer; return Promise.race([b.run(expression), new Promise((_, no) => { over = setTimeout(() => no(new Error(`no answer: ${expression.slice(0, 80)}`)), 20_000); })]).finally(() => clearTimeout(over)); };
	await page("Page.addScriptToEvaluateOnNewDocument", { source: TOOLS });
	await page("Network.enable");
	await page("Network.setCacheDisabled", { cacheDisabled: true });
	const sees = (what: string, expression: string) => until(what, () => run(`(() => { try { return ${expression}; } catch { return null; } })()`), 15_000);
	const mouse = (type: string, x: number, y: number, more = {}) => page("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: 1, ...more });
	/** A press with the mouse, where the user would press. */
	const press = async (selector: string) => {
		const [x, y] = await sees(selector, `(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return r.width > 0 ? [r.x + r.width / 2, r.y + r.height / 2] : null; })()`) as [number, number];
		for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await mouse(type, x, y);
		await mouse("mouseMoved", 2, 2);
	};
	const enter = async () => { for (const type of ["keyDown", "keyUp"]) await page("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) }); };
	const type = async (field: string, text: string) => { await run(`document.querySelector(${JSON.stringify(field)}).focus()`); await page("Input.insertText", { text }); await enter(); };
	const errors: string[] = [];
	const open = async (kept: Record<string, string | null> = {}) => {
		errors.push(...(await run("window.__other?.close(), window.__errors ?? []") as string[]));
		await run(`(() => { for (const [k, v] of Object.entries(${JSON.stringify(kept)})) v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); })()`).catch(() => {});
		await page("Page.navigate", { url: `${r.base}/` });
		await sees("the connected page", `window.qa && document.querySelector("#conn").dataset.state === "connected" && qa.rows("main").length > 3 && document.documentElement.lang === "${lang}"`);
		await run("document.fonts.ready.then(() => qa.frames(3))");
	};
	const STEPS = { main: "zgw.steps.main", work: "zgw.steps.work" } as const, SWITCH = { main: "#toggle-steps", work: "#toggle-work-steps" } as const;
	type Chat = keyof typeof STEPS;
	const settings = async () => { await press("#toggle-settings"); await press('[data-show-pane="display"]'); };
	const chat = async () => { await press("#conv-list .nav-item"); await run("qa.frames(3)"); };
	const work = async (id: string) => {
		await press("#toggle-status");
		await sees("the card", `document.querySelector('.ws-node[data-key*="${id}"]')`);
		await run(`document.querySelector('.ws-node[data-key*="${id}"]').dispatchEvent(new MouseEvent("click", { bubbles: true }))`);
		await sees("the conversation", `qa.rows("work").some((e) => e.matches(".mine, .msg"))`);
		await run("qa.frames(4)");
	};
	/** The switch pressed in a second tab of this browser, while this one shows the chat. */
	let tabs = 0;
	const other = async (name: Chat, on: boolean) => {
		if (!await run("Boolean(window.__other && !window.__other.closed)")) {
			await page("Runtime.evaluate", { expression: `window.__other = window.open(${JSON.stringify(`${r.base}/`)}, "qa-${++tabs}"); 1`, userGesture: true });
			await sees("the second tab", `__other.document.querySelector("#conn").dataset.state === "connected" && !__other.document.querySelector("#toggle-work-steps-row").hidden`);
			await page("Page.bringToFront");
			await sees("the frames of this tab", `document.visibilityState === "visible"`);
		}
		await run(`(() => { const s = __other.document.querySelector("${SWITCH[name]}"); if (s.getAttribute("aria-checked") !== "${on}") s.click(); })()`);
		await sees("the choice of the other tab", `document.querySelector("${SWITCH[name]}").getAttribute("aria-checked") === "${on}"`);
		await run("qa.frames(3)");
	};
	/** Presses the switch in the other tab again and again: how far what was read right before a press has moved after it. */
	const moves = async (name: Chat, choices: readonly boolean[]) => {
		const seen: [boolean, string, number, number][] = [];
		for (const on of choices) { const read = await run(`qa.read('${name}')`); await other(name, on); seen.push([on, read.text, read.y, (await run(`qa.at('${name}')`)).y]); }
		return seen;
	};
	const still = (seen: readonly (readonly [boolean, string, number, number])[]) => seen.every(([, , before, after]) => Math.abs(before - after) <= 1);
	const wheel = async (name: Chat, delta: number) => {
		const [x, y] = await run(`(() => { const r = qa.box.${name}().getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
		await page("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: delta });
		await run("qa.frames(12)");
	};
	const shot = async (name: string) => { const file = join(each, `${name}-${lang}.png`); writeFileSync(file, Buffer.from((await page("Page.captureScreenshot", { format: "png" })).data, "base64")); pictures[name] = file; };
	const stage = async (name: string, run: () => Promise<void>) => {
		const from = performance.now();
		try { await run(); } catch (error) { check(`${name}: went through`, false, String(error).slice(0, 400)); await shot(`failed-${name.replaceAll(" ", "-")}`).catch(() => {}); }
		// A part that broke off can have left the model waiting.
		for (const gate of ["tool", "answer"]) free(gate);
		console.log(`STAGE ${name} ${Math.round(performance.now() - from)}ms`);
	};
	const WIDTHS = [["wide", 1440, 900, 1], ["phone", 390, 844, 2]] as const, THEMES = ["light", "dark"] as const;
	/** The files of the version before this work. */
	const old = async () => new Map<string, string | Uint8Array>((await new Response(spawn(["git", "-C", ROOT, "diff", "--name-only", BASE, "--", "web"], { stdout: "pipe" }).stdout).text()).trim().split("\n").filter((file) => /\.(js|css)$/.test(file)).map((file) => [file.slice(3), Bun.spawnSync(["git", "-C", ROOT, "show", `${BASE}:${file}`]).stdout]));
	/** The page with these files in the place of its own. */
	const instead = async (files: ReadonlyMap<string, string | Uint8Array>, get: () => Promise<unknown>) => {
		let on = true;
		b.on("Fetch.requestPaused", ({ requestId, request }) => {
			// An earlier turn of this has its own listener, which leaves the requests of this one alone.
			if (!on) return;
			const path = new URL(request.url).pathname, body = files.get(path);
			void (on && body ? page("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: path.endsWith(".css") ? "text/css" : "text/javascript" }], body: Buffer.from(body).toString("base64") }) : page("Fetch.continueRequest", { requestId })).catch(() => {});
		});
		await page("Fetch.enable", { patterns: [...files.keys()].map((path) => ({ urlPattern: `${r.base}${path}` })) });
		try { return await get(); } finally { on = false; await page("Fetch.disable"); }
	};

	/** Only the code of this work writes the word beside its switch. */
	const OLD = `document.querySelector("#toggle-steps-state").textContent === ""`;
	await b.size(1440, 900);
	await open();

	if (full) await stage("as before", async () => {
		check("both switches are on in a browser that chose nothing", same(await run(`[${Object.values(SWITCH).map((s) => `document.querySelector("${s}").getAttribute("aria-checked")`)}, localStorage.getItem("zgw.steps.main"), document.querySelector("#toggle-work-steps-row").hidden]`), ["true", "true", null, false]));
		const now = await run("qa.geometry('main')") as string[];
		const then = await instead(await old(), async () => { await open(); return [await run(OLD), await run("qa.geometry('main')")]; }) as [boolean, string[]];
		check("with the switch on every part of the main chat stands where it stood before this work", then[0] && same(now, then[1]), { old: then[0], parts: now.length, before: then[1].length, first: now.find((part, i) => part !== then[1][i]) });
		await open();
	});

	await stage("pictures of the main chat", async () => {
		for (const [width, w, h, scale] of WIDTHS) for (const theme of THEMES) for (const on of [true, false]) {
			await b.size(w, h, scale);
			await open({ "zgw.theme": theme, [STEPS.main]: on ? "1" : "0" });
			await shot(`main-${on ? "on" : "off"}-${width}-${theme}`);
			if (width === "wide" && theme === "light") check(`the main chat with the switch ${on ? "on" : "off"}`, (await run("qa.steps('main')") > 0) === on && same(await run("qa.left('main')"), []), { rows: await run("qa.kinds('main').slice(-12)"), left: await run("qa.left('main')"), paintedAtMost: await run("qa.paint.main") });
			if (!on) check(`no step was painted while the page opened, ${width} ${theme}`, await run("qa.paint.main") === 0, await run("qa.paint.frames"));
		}
	});
	await stage("pictures of the settings", async () => {
		for (const [width, w, h, scale] of WIDTHS) for (const theme of THEMES) {
			await b.size(w, h, scale);
			await open({ "zgw.theme": theme, [STEPS.main]: theme === "light" ? null : "0", [STEPS.work]: null });
			await settings();
			await run(`document.querySelector("#chat-detail-settings").scrollIntoView({ block: "center" })`);
			await run("qa.frames(20)");
			await shot(`settings-${width}-${theme}`);
			const wide = await run("document.documentElement.scrollWidth - innerWidth");
			if (wide > 0) check(`the settings fit ${width}`, false, wide);
		}
	});
	await b.size(1440, 900);

	if (full) {
		await stage("pressing the switch in the settings", async () => {
			await open({ "zgw.theme": "light", [STEPS.main]: null, [STEPS.work]: null });
			await wheel("main", -900);
			const read = await run("qa.read('main')");
			await settings();
			check("a press tells the gateway nothing", await run(`(() => { const sent = window.__sent; for (const id of ["steps", "work-steps"]) for (let i = 0; i < 2; i++) document.querySelector("#toggle-" + id).click(); return window.__sent - sent; })()`) === 0);
			await press(SWITCH.main);
			const kept = await run(`[document.querySelector("#toggle-steps").getAttribute("aria-checked"), document.querySelector("#toggle-steps-state").textContent, localStorage.getItem("${STEPS.main}"), localStorage.getItem("${STEPS.work}")]`);
			check("a press turns the switch off and keeps that in this browser", same(kept, ["false", "꺼짐", "0", "1"]), kept);
			await run("qa.paint.main = 0; qa.paint.frames = 0");
			await chat();
			check("back in the chat no step was painted, not even once", same(await run("[qa.paint.main, qa.steps('main'), qa.paint.frames > 0]"), [0, 0, true]));
			check("what was read higher up stands where it stood, after the way over the settings", Math.abs((await run("qa.at('main')")).y - read.y) <= 1, [read, await run("qa.at('main')")]);
			const again = await run("qa.read('main')");
			await settings();
			await press(SWITCH.main);
			await chat();
			check("and the same when the steps come back", Math.abs((await run("qa.at('main')")).y - again.y) <= 1 && await run("qa.steps('main')") > 0, [again, await run("qa.at('main')")]);
			await press("#nav-next"); await press("#nav-next"); await press("#nav-next"); await press("#nav-next");
			await run("qa.box.main().scrollTop = qa.box.main().scrollHeight; qa.frames(5)");
			for (const on of [false, true]) {
				await settings(); await press(SWITCH.main); await chat();
				check(`a chat at its end is at its end with the steps ${on ? "back" : "hidden"}`, await run("qa.fromEnd('main')") < 2, await run("qa.fromEnd('main')"));
			}
			await settings(); await press(SWITCH.main);
			await open();
			check("the choice is there after a reload, and no step was painted on the way", same(await run(`[document.querySelector("#toggle-steps").getAttribute("aria-checked"), qa.paint.main]`), ["false", 0]));
		});
		await stage("older rows and days with the steps hidden", async () => {
			const mine = (text: string) => `[...document.querySelectorAll("#messages .msg.mine .msg-text")].some((e) => e.textContent.trim() === "${text}")`, BEFORE_THE_STEPS = mine("사진 이름을 모두 바꿔 줘요.");
			const app = readFileSync(join(ROOT, "web/app.js"), "utf8"), without = app.replace("\tif (m.scrollHeight === height) loadOlder();\n\telse fillViewport();", "\tfillViewport();");
			if (without === app) throw new Error("the line is not there");
			await instead(new Map([["/app.js", without]]), async () => {
				await open({ [STEPS.main]: "0" });
				await run("qa.box.main().scrollTop = 0; qa.frames(150)");
				check("without the line that asks on, a page of hidden steps ends the way to the older rows", !await run(BEFORE_THE_STEPS), await run("document.querySelectorAll('#messages .progress').length"));
			});
			await open({ [STEPS.main]: "0" });
			await run("qa.box.main().scrollTop = 0; qa.frames(150)");
			check("with it one scroll to the top reaches the text before more than 200 hidden steps", await run(BEFORE_THE_STEPS), await run("document.querySelectorAll('#messages .progress').length"));
			await sees("the first question of all", `(qa.box.main().scrollTop = 0, ${mine("질문 1")})`);
			await run("qa.frames(5)");
			const days = () => run(`qa.rows("main").filter((e) => e.matches(".day-line")).map((e) => e.textContent)`);
			const hidden = await days();
			check("two pages of nothing but hidden steps do not stop the older rows, and nothing is left over", same(await run("qa.left('main')"), []) && hidden.length === 3, { days: hidden, left: await run("qa.left('main')"), rows: await run("qa.rows('main').length") });
			await other("main", true);
			const shown = await days();
			check("the day that has only steps gets its line back with them", shown.length === 4 && same(await run("qa.left('main')"), []), { days: shown, left: await run("qa.left('main')") });
			await other("main", false);
			check("and loses it again", same(await days(), hidden));
			await run("document.querySelector('#toggle-dev').click()");
			await run("qa.frames(10)");
			const panel = await run(`({ steps: qa.steps("main"), thinking: [...document.querySelectorAll("#messages .thinking")].filter(qa.shown).length, days: qa.rows("main").filter((e) => e.matches(".day-line")).length, left: qa.left("main") })`);
			check("with the event panel open the chat hides its steps and shows the thinking, with the line of its day", panel.steps === 0 && panel.thinking === 1 && panel.days === 4 && panel.left.length === 0, panel);
			await other("main", true);
			check("with the event panel open and the switch on every step shows", await run("qa.steps('main')") > 200, await run("qa.steps('main')"));
			await run(`(() => { const row = [...document.querySelectorAll("#messages .msg.mine")].find((e) => e.textContent.includes("오늘의 질문 3")); qa.box.main().scrollTop = row.offsetTop - 40; })()`);
			await run("qa.frames(5)");
			const moved = await moves("main", [false, true, false]);
			check("what is read under more than 200 steps does not move when they go and come", still(moved), moved);
			await run("document.querySelector('#toggle-dev').click()");
			await run("qa.frames(10)");
			check("nothing is left over once the panel is closed", same(await run("qa.left('main')"), []), await run("qa.left('main')"));
			await other("main", true);
		});
		await stage("while main writes", async () => {
			await open({ [STEPS.main]: null });
			hold("tool"); hold("answer");
			await type("#input", talk.main.ask);
			await sees("the step that runs", `[...document.querySelectorAll("#messages .progress[data-state=inProgress]")].some(qa.shown)`);
			await other("main", false);
			check("a step that runs is hidden, and the page still says that main is at work", same(await run(`[qa.steps("main"), !document.querySelector("#interrupt").hidden]`), [0, true]), { rows: await run("qa.kinds('main').slice(-4)"), lines: await run(`[...document.querySelectorAll("#messages .system")].filter(qa.shown).map((e) => e.textContent).slice(-1)`), left: await run("qa.left('main')") });
			await shot("busy-main-off-wide-light");
			await other("main", true);
			await shot("busy-main-on-wide-light");
			free("tool");
			await sees("the half of the answer", `document.querySelector("#messages .msg-text.streaming")?.textContent.length > 60`);
			await run("qa.frames(5)");
			for (const on of [false, true, false]) { await other("main", on); check(`while the answer is written the chat stays at its end, steps ${on ? "on" : "off"}`, await run("qa.fromEnd('main')") < 2 && (await run("qa.steps('main')") > 0) === on, await run("[qa.fromEnd('main'), qa.steps('main')]")); }
			await wheel("main", -400);
			const moved = await moves("main", [true, false]), read = await run("qa.read('main')");
			free("answer");
			await sees("the end of the answer", `document.querySelector("#interrupt").hidden && !document.querySelector("#messages .msg-text.streaming")`);
			await run("qa.frames(5)");
			check("what is read higher up does not move while the steps go and come and the answer grows", still(moved) && Math.abs((await run("qa.at('main')")).y - read.y) <= 1, [moved, read, await run("qa.at('main')")]);
			check("the finished answer has its line with the times, and nothing is left over", await run(`[...document.querySelectorAll("#messages .turn-stats")].some(qa.shown)`) && same(await run("qa.left('main')"), []), await run("qa.left('main')"));
			await other("main", true);
		});
	}

	// ---- the conversation of a work ----
	let serial = 0;
	const start = async (title: string, instructions: string): Promise<string> => {
		const main = join(r.h.sessionDir, "zgw-main.jsonl");
		const response = await fetch(`${r.base}/internal/work`, { method: "POST", headers: { authorization: `Bearer ${r.h.token}`, "content-type": "application/json" },
			body: JSON.stringify({ operation: "start", sourceSessionPath: main, requestKey: JSON.stringify([main, `detail_${++serial}`]), payload: { title, goal: title, cwd: r.h.workDir, instructions } }) });
		if (!response.ok) throw new Error(`start: ${response.status} ${await response.text()}`);
		return ((await response.json()) as { work: { id: string } }).work.id;
	};
	const answered = (id: string, end: string) => until("the answer of the work", async () => r.answers(id, end.split("\n")[0]!) > 0 && !["running", "queued"].includes(await r.state(id) ?? ""), 40_000);
	let first = "";
	await stage("a work", async () => { first = await start(talk.title, talk.work.ask); await answered(first, talk.work.end); });
	await stage("pictures of the chat with a work", async () => {
		for (const [width, w, h, scale] of WIDTHS) for (const theme of THEMES) for (const on of [true, false]) {
			await b.size(w, h, scale);
			await open({ "zgw.theme": theme, [STEPS.work]: on ? "1" : "0" });
			await work(first);
			await shot(`work-${on ? "on" : "off"}-${width}-${theme}`);
			if (width === "wide" && theme === "light") check(`the chat with a work with the switch ${on ? "on" : "off"}`, (await run("qa.steps('work')") > 0) === on && same(await run("qa.left('work')"), []), { rows: await run("qa.kinds('work')"), left: await run("qa.left('work')"), small: await run(`document.querySelectorAll(".wc-scroll .precomment").length`) });
			if (!on) check(`no step was painted while the chat with a work opened, ${width} ${theme}`, await run("qa.paint.work") === 0);
		}
	});
	await b.size(1440, 900);
	if (full) {
		await stage("the chat with a work as before", async () => {
			await open({ "zgw.theme": "light", [STEPS.work]: null });
			await work(first);
			const now = await run("qa.geometry('work')") as string[];
			const then = await instead(await old(), async () => { await open(); await work(first); return [await run(OLD), await run("qa.geometry('work')")]; }) as [boolean, string[]];
			check("with the switch on every part of the chat with a work stands where it stood before this work", then[0] && same(now, then[1]), { old: then[0], parts: now.length, before: then[1].length, first: now.find((part, i) => part !== then[1][i]) });
		});
		await stage("while a work writes", async () => {
			await open({ [STEPS.work]: null });
			await work(first);
			hold("tool"); hold("answer");
			await type(".wc-input", talk.more.ask);
			await sees("the step that runs", `[...document.querySelectorAll(".wc-scroll .progress[data-state=inProgress]")].some(qa.shown)`);
			await other("work", false);
			check("a reply of steps alone leaves no name behind, and the bar still says that the work writes", same(await run(`[qa.steps("work"), qa.left("work"), qa.shown(document.querySelector(".wc-answering"))]`), [0, [], true]), { rows: await run("qa.kinds('work')"), left: await run("qa.left('work')"), bar: await run(`document.querySelector(".wc-answering-text").textContent`) });
			await shot("busy-work-off-wide-light");
			check("the switch of the work leaves the main chat alone", same(await run(`[localStorage.getItem("${STEPS.main}"), document.querySelector("#messages").classList.contains("no-steps")]`), ["1", false]), await run(`localStorage.getItem("${STEPS.main}")`));
			await other("work", true);
			await shot("busy-work-on-wide-light");
			free("tool");
			await sees("the half of the answer", `document.querySelector(".wc-scroll .msg-text.streaming")?.textContent.length > 40`);
			await b.size(1440, 560);
			await run("qa.frames(5)");
			for (const on of [false, true, false]) { await other("work", on); check(`while the work writes its chat stays at its end, steps ${on ? "on" : "off"}`, await run("qa.fromEnd('work')") < 2 && (await run("qa.steps('work')") > 0) === on, await run("[qa.fromEnd('work'), qa.steps('work'), qa.kinds('work')]")); }
			await other("work", true);
			await wheel("work", -260);
			const moved = await moves("work", [false, true]), read = await run("qa.read('work')");
			free("answer");
			await answered(first, talk.more.end);
			await sees("the end of the answer", `!qa.shown(document.querySelector(".wc-answering"))`);
			await run("qa.frames(5)");
			check("what is read higher up in the chat with a work does not move", still(moved) && Math.abs((await run("qa.at('work')")).y - read.y) <= 1, [moved, read, await run("qa.at('work')")]);
			await other("work", false);
			check("nothing is left over in the finished chat with a work", same(await run("qa.left('work')"), []), { rows: await run("qa.kinds('work')"), left: await run("qa.left('work')") });
			await b.size(1440, 900);
		});
		await stage("older rows of a work with the steps hidden", async () => {
			const id = await start(talk.longTitle, talk.short.ask);
			await answered(id, talk.short.end);
			const file = readdirSync(r.h.sessionDir).filter((name) => name.startsWith("zgw-work-") && name.endsWith(".jsonl")).map((name) => join(r.h.sessionDir, name)).find((path) => readFileSync(path, "utf8").includes(`\\"work_id\\":\\"${id}\\"`))!;
			let parentId = (JSON.parse(readFileSync(file, "utf8").trim().split("\n").at(-1)!) as { id: string }).id;
			const put = (n: string, message: object) => { appendFileSync(file, `${JSON.stringify({ type: "message", id: `qa${n}`, parentId, timestamp: new Date().toISOString(), message })}\n`); parentId = `qa${n}`; };
			for (let i = 0; i < 130; i++) {
				put(`c${i}`, { role: "assistant", content: [{ type: "toolCall", id: `qa-call-${i}`, name: "eval", arguments: { summary: `${i + 1}번째 책 확인하기` } }], stopReason: "toolUse" });
				put(`r${i}`, { role: "toolResult", toolCallId: `qa-call-${i}`, toolName: "eval", content: [{ type: "text", text: "확인함" }], isError: false });
			}
			put("end", { role: "assistant", content: [{ type: "text", text: "책 130권을 모두 확인했습니다." }], stopReason: "stop" });
			await open({ [STEPS.work]: "0" });
			await work(id);
			await sees("the instruction at the start of the work", `document.querySelector(".wc-scroll").textContent.includes(${JSON.stringify(talk.short.ask)})`);
			await run("qa.frames(5)");
			check("pages of nothing but hidden steps do not stop the older rows of a work", await run("qa.steps('work')") === 0 && same(await run("qa.left('work')"), []), { rows: await run("qa.kinds('work')"), left: await run("qa.left('work')") });
			await other("work", true);
			check("and they are all there when the steps come back", await run("qa.steps('work')") >= 130, await run("qa.steps('work')"));
		});
		await stage("a gateway without the chat with a work", async () => {
			await open({ "qa.nowork": "1", [STEPS.work]: null });
			await settings();
			check("its switch is not there", same(await run(`[qa.shown(document.querySelector("#toggle-steps-row")), qa.shown(document.querySelector("#toggle-work-steps-row"))]`), [true, false]));
			await run(`document.querySelector("#chat-detail-settings").scrollIntoView({ block: "center" })`);
			await run("qa.frames(20)");
			await shot("settings-without-work-wide-light");
			await run(`localStorage.removeItem("qa.nowork")`);
		});
	}
	errors.push(...(await run("window.__errors ?? []") as string[]));
	check("the page had no error", errors.length === 0, errors);

	// ---- what is easier to look at: the pictures side by side ----
	await stage("sheets", async () => {
		const ko = full, label = { on: ko ? "켰을 때" : "On", off: ko ? "껐을 때" : "Off", light: ko ? "라이트" : "Light", dark: ko ? "다크" : "Dark" };
		const sheet = async (name: string, columns: number, width: number, names: readonly (readonly [string, string])[]) => {
			const cells = names.filter(([picture]) => pictures[picture]).map(([picture, text]) => `<figure><figcaption>${text}</figcaption><img src="data:image/png;base64,${readFileSync(pictures[picture]!).toString("base64")}"></figure>`).join("");
			const { frameTree } = await page("Page.getFrameTree");
			await page("Page.setDocumentContent", { frameId: frameTree.frame.id, html: `<!doctype html><style>body{margin:0;padding:24px;background:#d8dbe0;display:grid;grid-template-columns:repeat(${columns},${width}px);gap:20px;font:700 20px "Apple SD Gothic Neo",sans-serif;color:#1c1e22;width:max-content}figure{margin:0}figcaption{padding:0 0 8px}img{display:block;width:100%;border-radius:8px}</style>${cells}` });
			await run("Promise.all([...document.images].map((image) => image.decode()))");
			const [w, h] = await run("[document.body.offsetWidth, document.body.offsetHeight]");
			writeFileSync(join(out, `${name}-${lang}.png`), Buffer.from((await page("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: h, scale: 1 } })).data, "base64"));
		};
		await b.size(1440, 900);
		await page("Page.navigate", { url: "about:blank" });
		await sheet("1-settings", 2, 1000, [["settings-wide-light", label.light], ["settings-wide-dark", label.dark]]);
		await sheet("2-settings-phone", 2, 390, [["settings-phone-light", label.light], ["settings-phone-dark", label.dark]]);
		for (const [n, name] of [[3, "main"], [5, "work"]] as const) {
			await sheet(`${n}-${name}`, 2, 1000, THEMES.flatMap((theme) => (["on", "off"] as const).map((on) => [`${name}-${on}-wide-${theme}`, `${label[on]} · ${label[theme]}`] as const)));
			await sheet(`${n + 1}-${name}-phone`, 4, 390, THEMES.flatMap((theme) => (["on", "off"] as const).map((on) => [`${name}-${on}-phone-${theme}`, `${label[on]} · ${label[theme]}`] as const)));
		}
		if (full) await sheet("7-busy", 2, 1000, (["main", "work"] as const).flatMap((name) => (["on", "off"] as const).map((on) => [`busy-${name}-${on}-wide-light`, label[on]] as const)));
	});
}

const started = performance.now();
let late: Timer | undefined;
try {
	await Promise.race([all(), new Promise((_, no) => { late = setTimeout(() => no(new Error("the check took too long")), 240_000); })]);
} catch (error) {
	check("the check went through", false, String(error instanceof Error ? error.stack : error).slice(0, 900));
} finally {
	clearTimeout(late);
	for (const gate of ["tool", "answer"]) free(gate);
	await tab?.close().catch((error: unknown) => console.log(`CLOSE ${error}`));
	await rig?.close().catch((error: unknown) => console.log(`CLOSE ${error}`));
	await dates.stop(true);
	rmSync(gates, { recursive: true, force: true });
	writeFileSync(join(out, `checks-${lang}.json`), `${JSON.stringify(checks, null, "\t").replaceAll(homedir(), "~")}\n`);
	console.log(`RESULT ${lang} ${checks.filter(({ pass }) => pass).length}/${checks.length} in ${Math.round((performance.now() - started) / 1000)}s root=${dirname(gates).length > 0 && rig ? "removed" : "none"}`);
}
process.exit(checks.every(({ pass }) => pass) ? 0 : 1);

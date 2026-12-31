// Work 54601804 (improvement 954): the lines of the steps are off by default, and once in every browser of 4.0.0-beta. Seen on the real
// gateway, bridge and engine of an isolated home (test/fixtures/work-chat-rig.ts) with the fake model and the invented conversations of
// ../chat-detail-59b72d0d.
//   bun run heavy test --clean-env -- bun <this file> <folder for the pictures>
// Aside does what the user does. A headless Chrome of its own does the two things Aside can't: count the steps in every painted frame from
// the first one (that needs a script before the page's own), and keep a tab of 4.0.0-beta open (that needs its files in the place of ours).
import { Database } from "bun:sqlite";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { bootWorkChat, until } from "../../../test/fixtures/work-chat-rig.ts";
import { browser } from "../ui-renewal-52664c6d/motion/cdp.ts";
import { mainEvents, TALK } from "../chat-detail-59b72d0d/talk.ts";

const out = resolve(process.argv[2] ?? "."), talk = TALK.ko, ROOT = resolve(import.meta.dir, "../../..");
mkdirSync(out, { recursive: true });
const checks: { name: string; pass: boolean; seen: unknown }[] = [];
const check = (name: string, seen: unknown, wanted: unknown) => {
	const pass = JSON.stringify(seen) === JSON.stringify(wanted);
	checks.push({ name, pass, seen });
	console.log(`${pass ? "PASS" : "FAIL"} ${name} ${JSON.stringify(seen)}`);
};

const dates = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("The clock of the camera is right.") });
const gates = realpathSync(mkdtempSync(join(tmpdir(), "zgw-steps-off-")));
process.env.DETAIL_PAGE_PORT = String(dates.port);
process.env.DETAIL_GATES = gates;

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

let rig: Awaited<ReturnType<typeof bootWorkChat>> | undefined, chrome: Awaited<ReturnType<typeof browser>> | undefined;

async function all(): Promise<void> {
	const r = rig = await bootWorkChat({ modelFixture: join(import.meta.dir, "../chat-detail-59b72d0d/model.ts") });
	const database = join(r.root, "gateway-home/data/gateway.sqlite");
	if (!realpathSync(database).startsWith(realpathSync(tmpdir()))) throw new Error("not the database of this check");
	// The chat with main is written while no gateway has the database open.
	await r.restart(async () => {
		const db = new Database(database);
		db.run("DELETE FROM events WHERE conv = 'main'");
		const put = db.prepare("INSERT INTO events (conv, type, data, ts) VALUES ('main', ?, ?, ?)");
		for (const { type, at, data } of mainEvents("ko", false)) put.run(type, JSON.stringify(data), at.toISOString());
		db.close();
	});
	mkdirSync(join(r.h.workDir, "여행"), { recursive: true });
	writeFileSync(join(r.h.workDir, "여행/메모.txt"), "카메라 시계는 맞습니다.\n");
	await fetch(`${r.base}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: "ko" }) });
	const main = join(r.h.sessionDir, "zgw-main.jsonl");
	const response = await fetch(`${r.base}/internal/work`, { method: "POST", headers: { authorization: `Bearer ${r.h.token}`, "content-type": "application/json" },
		body: JSON.stringify({ operation: "start", sourceSessionPath: main, requestKey: JSON.stringify([main, "steps_off"]), payload: { title: talk.title, goal: talk.title, cwd: r.h.workDir, instructions: talk.work.ask } }) });
	if (!response.ok) throw new Error(`start: ${response.status} ${await response.text()}`);
	const { id } = ((await response.json()) as { work: { id: string } }).work;
	await until("the answer of the work", async () => r.answers(id, talk.work.end.split("\n")[0]!) > 0 && !["running", "queued"].includes(await r.state(id) ?? ""), 40_000);
	console.log("BOOTED");

	// ---- in Aside, as the user ----
	const talk954 = "시간이 없는 사진은 어디에";
	const code = `const one954 = await openTab("${r.base}/"); let two954;
const say954 = (name, seen) => console.log("SEEN " + JSON.stringify([name, seen]));
const shot954 = async (tab, name) => { const raw = await tab.screenshot({ type: "png" }); console.log("SHOT " + name + " " + Buffer.from(raw).toString("base64")); };
const when954 = async (tab, what, test, arg) => { for (let i = 0; i < 150; i++) { if (await tab.evaluate(test, arg)) return; await sleep(100); } throw new Error("never: " + what); };
const ready954 = (tab) => when954(tab, "ready", () => document.querySelector("#conn")?.dataset.state === "connected" && document.querySelectorAll("#messages .msg").length > 3 && !document.querySelector("#toggle-work-steps-row").hidden);
const state954 = (tab) => tab.evaluate(() => { const shown = (all) => [...document.querySelectorAll(all)].filter((e) => e.getClientRects().length).length; return {
	switches: ["toggle-steps", "toggle-work-steps"].map((id) => document.getElementById(id).getAttribute("aria-checked")), kept: ["zgw.steps.main", "zgw.steps.work"].map((key) => localStorage.getItem(key)),
	main: shown("#messages .progress") > 0, work: shown(".wc-scroll .progress") > 0 }; });
// The engine's first turn stands below the invented conversation, so the pictures show the place where a step is.
const seeded954 = (tab) => tab.evaluate(() => [...document.querySelectorAll("#messages .msg.mine")].find((e) => e.textContent.includes("${talk954}")).scrollIntoView({ block: "center" }));
const press954 = (tab, selector) => tab.locator(selector).click();
const chat954 = (tab) => press954(tab, "#conv-list .nav-item");
const settings954 = async (tab) => { await press954(tab, "#toggle-settings"); await press954(tab, '[data-show-pane="display"]'); };
const work954 = async (tab) => {
	await press954(tab, "#toggle-status");
	await when954(tab, "the card", (id) => document.querySelector('.ws-node[data-key*="' + id + '"]') !== null, "${id}");
	await tab.evaluate((id) => document.querySelector('.ws-node[data-key*="' + id + '"]').dispatchEvent(new MouseEvent("click", { bubbles: true })), "${id}");
	await when954(tab, "the conversation", () => document.querySelectorAll(".wc-scroll .msg").length > 1);
};
try {
	await one954.setViewportSize({ width: 1440, height: 900 });
	await one954.evaluate(() => { localStorage.setItem("zgw.tour.done", "1"); localStorage.setItem("zgw.clap.enabled", "0"); });
	await one954.reload(); await ready954(one954);
	say954("new", await state954(one954));
	await one954.evaluate(() => { localStorage.setItem("zgw.steps.main", "1"); localStorage.setItem("zgw.steps.work", "1"); });
	await one954.reload(); await ready954(one954);
	say954("updated", await state954(one954));
	await seeded954(one954); await shot954(one954, "main-off");
	await work954(one954); say954("updated-work", await state954(one954)); await shot954(one954, "work-off");
	await settings954(one954); await shot954(one954, "settings-off");
	await press954(one954, "#toggle-steps"); await press954(one954, "#toggle-work-steps"); await shot954(one954, "settings-on");
	await one954.reload(); await ready954(one954);
	say954("on-reloaded", await state954(one954));
	await chat954(one954); await seeded954(one954); await shot954(one954, "main-on");
	await work954(one954); say954("on-work", await state954(one954)); await shot954(one954, "work-on");
	two954 = await openTab("${r.base}/");
	await two954.setViewportSize({ width: 1440, height: 900 }); await ready954(two954);
	say954("second", [(await state954(one954)).switches, (await state954(two954)).switches]);
	await settings954(two954); await press954(two954, "#toggle-steps");
	await when954(one954, "the first tab follows", () => document.querySelector("#toggle-steps").getAttribute("aria-checked") === "false");
	say954("followed", [await state954(one954), (await state954(two954)).switches]);
	await one954.evaluate(() => localStorage.clear());
} catch (e) { console.log("FAILED " + String(e.message ?? e).slice(0, 400)); } finally { if (two954) await closeTab(two954); await closeTab(one954); console.log("CLOSED"); }`;
	const aside = spawn(["aside", "repl", code], { stdout: "pipe", stderr: "pipe", stdin: "ignore" }), timer = setTimeout(() => aside.kill(), 110_000);
	const [text, wrong] = await Promise.all([new Response(aside.stdout).text(), new Response(aside.stderr).text()]);
	clearTimeout(timer);
	for (const [, name, picture] of text.matchAll(/SHOT (\S+) ([\w+/=]+)/g)) writeFileSync(join(out, `${name}.png`), Buffer.from(picture!, "base64"));
	const seen = Object.fromEntries([...text.matchAll(/^.*?SEEN (\[.*\])$/gm)].map((match) => JSON.parse(match[1]!) as [string, any]));
	const ended = /FAILED .*/.exec(text)?.[0] ?? (text.includes("CLOSED") ? "closed" : `${text.replace(/SHOT \S+ \S+/g, "").slice(0, 300)} ${wrong.slice(0, 300)}`);
	check("Aside went through and closed its tabs", ended, "closed");
	const OFF = ["false", "false"], ON = ["true", "true"];
	check("a new browser: both switches off, no step, nothing stored", seen.new, { switches: OFF, kept: [null, null], main: false, work: false });
	check("a browser of 4.0.0-beta with both on: off, and the old words are gone", seen.updated, { switches: OFF, kept: ["0", "0"], main: false, work: false });
	check("the conversation of a work shows no step either", seen["updated-work"]?.work, false);
	check("both turned on, then reloaded: still on, and the main chat shows its steps", seen["on-reloaded"], { switches: ON, kept: ["on", "on"], main: true, work: false });
	check("the conversation of a work shows its steps", seen["on-work"]?.work, true);
	check("a second tab turns nothing off", seen.second, [ON, ON]);
	check("off in the second tab: the first follows at once, for that chat alone", seen.followed, [{ switches: ["false", "true"], kept: ["0", "on"], main: false, work: true }, ["false", "true"]]);

	// ---- in a Chrome of its own: every painted frame, and a tab of 4.0.0-beta ----
	const b = chrome = await browser(), { page, run } = b;
	await b.size(1440, 900);
	await page("Page.addScriptToEvaluateOnNewDocument", { source: String.raw`(() => {
		try { localStorage.setItem("zgw.tour.done", "1"); localStorage.setItem("zgw.clap.enabled", "0"); } catch { return; }
		window.__errors = [];
		for (const type of ["error", "unhandledrejection"]) addEventListener(type, (ev) => window.__errors.push(String(ev.reason?.message ?? ev.message)));
		window.steps = () => [...document.querySelectorAll("#messages .progress")].filter((e) => e.getClientRects().length).length;
		window.paint = { frames: 0, most: 0 };
		const channel = new MessageChannel(), tick = () => channel.port2.postMessage(0);
		// A message that a frame posts is read right after that frame is painted, so what it sees is what the user saw.
		channel.port1.onmessage = () => { paint.frames++; paint.most = Math.max(paint.most, steps()); requestAnimationFrame(tick); };
		requestAnimationFrame(tick);
	})()` });
	const sees = (what: string, expression: string) => until(what, () => run(`(() => { try { return ${expression}; } catch { return null; } })()`), 15_000);
	const READY = `document.querySelector("#conn").dataset.state === "connected" && document.querySelectorAll("#messages .msg").length > 3 && window.paint?.frames > 5`;
	const open = async (kept: string | null) => {
		await run(kept === null ? "localStorage.clear()" : `for (const key of ["zgw.steps.main", "zgw.steps.work"]) localStorage.setItem(key, "${kept}")`).catch(() => {});
		await page("Page.navigate", { url: `${r.base}/` });
		await sees("the connected page", READY);
		await run("new Promise((ok) => { let k = 20; const next = () => (k-- > 0 ? requestAnimationFrame(next) : ok()); next(); })");
		return await run("[paint.most, steps() > 0, __errors.length, ...['zgw.steps.main', 'zgw.steps.work'].map((key) => localStorage.getItem(key))]");
	};
	await open(null);
	check("no frame shows a step while a new browser opens", await open(null), [0, false, 0, null, null]);
	check("nor while a browser of 4.0.0-beta with them on opens", await open("1"), [0, false, 0, "0", "0"]);
	check("nor while one with them off opens", await open("0"), [0, false, 0, "0", "0"]);
	check("a browser that turned them on here shows them", (await open("on") as unknown[]).slice(1), [true, 0, "on", "on"]);

	const before = new Map(["app.js", "look.js"].map((file) => [`/${file}`, Bun.spawnSync(["git", "-C", ROOT, "show", `v4.0.0-beta:web/${file}`]).stdout]));
	b.on("Fetch.requestPaused", ({ requestId, request }) => {
		void page("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "text/javascript" }], body: Buffer.from(before.get(new URL(request.url).pathname)!).toString("base64") }).catch(() => {});
	});
	await page("Network.enable");
	await page("Network.setCacheDisabled", { cacheDisabled: true });
	await page("Fetch.enable", { patterns: [...before.keys()].map((path) => ({ urlPattern: `${r.base}${path}` })) });
	const old = await open("1");
	check("the page of 4.0.0-beta shows them, as it did", old.slice(1), [true, 0, "1", "1"]);
	await page("Runtime.evaluate", { expression: `window.__other = window.open(${JSON.stringify(`${r.base}/`)}, "new954"); 1`, userGesture: true });
	await sees("the tab of this version", `__other.document.querySelector("#conn").dataset.state === "connected" && __other.document.querySelector("#toggle-steps").getAttribute("aria-checked")`);
	await sees("the old tab follows", `steps() === 0`);
	check("a tab of this version beside it: both are off", await run(`[document, __other.document].map((d) => ["toggle-steps", "toggle-work-steps"].map((id) => d.getElementById(id).getAttribute("aria-checked")))`), [OFF, OFF]);
	await run("__other.document.getElementById('toggle-steps').click()");
	await sees("the old tab follows again", `steps() > 0`);
	check("on in the tab of this version: the old tab shows them too", await run(`document.getElementById("toggle-steps").getAttribute("aria-checked")`), "true");
	await run("__other.close(), localStorage.clear()");
}

const started = performance.now();
let late: Timer | undefined;
try {
	await Promise.race([all(), new Promise((_, no) => { late = setTimeout(() => no(new Error("the check took too long")), 240_000); })]);
} catch (error) {
	check("the check went through", String(error instanceof Error ? error.stack : error).slice(0, 900), "");
} finally {
	clearTimeout(late);
	await chrome?.close().catch((error: unknown) => console.log(`CLOSE ${error}`));
	await rig?.close().catch((error: unknown) => console.log(`CLOSE ${error}`));
	await dates.stop(true);
	rmSync(gates, { recursive: true, force: true });
	writeFileSync(join(import.meta.dir, "checks.json"), `${JSON.stringify(checks, null, "\t").replaceAll(homedir(), "~")}\n`);
	console.log(`RESULT ${checks.filter(({ pass }) => pass).length}/${checks.length} in ${Math.round((performance.now() - started) / 1000)}s`);
}
process.exit(checks.every(({ pass }) => pass) ? 0 : 1);

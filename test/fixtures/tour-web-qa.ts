import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import mainStrings from "../../web/i18n/main.js";
import tourStrings from "../../web/i18n/tour.js";
import { lineKeys, TOUR_STEPS } from "../../web/tour.js";
import { startInboxServer } from "./inbox-server.ts";

/**
 * Browser QA of the first-run tour (plan agent-ux todo 23) against an isolated gateway with the fake model, driven
 * through the Aside CLI REPL (first in the browser order): each run is one `aside repl` call that opens its own tab,
 * acts, prints `CHECK <json>` and `SHOT <name> <base64 png>` lines and closes the tab. The gateway keeps agents locked, as the
 * product ships (improvement 592), so the tour has no step about agents. Run it inside the heavy test slot:
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun test/fixtures/tour-web-qa.ts <evidence-dir> [run,...]
 * A comma-separated list of run names runs only those.
 */
const evidenceDir = resolve(process.argv[2] ?? ".omo/evidence/tour-web-qa");
const only = process.argv[3]?.split(",");
mkdirSync(evidenceDir, { recursive: true });

type Lang = "en" | "ko";
interface RunResult { readonly name: string; readonly ok: boolean; readonly checks: Record<string, unknown>[]; readonly shots: string[]; readonly error: string | null; readonly ms: number }

function tilde(text: string): string {
	const home = process.env.HOME;
	return home ? text.replaceAll(home, "~") : text;
}

async function runRepl(name: string, code: string): Promise<RunResult> {
	const started = performance.now();
	const child = Bun.spawn(["aside", "repl", code], { cwd: evidenceDir, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	const exit = await child.exited;
	const checks: Record<string, unknown>[] = [];
	const shots: string[] = [];
	let error: string | null = exit === 0 ? null : `exit ${exit}: ${tilde(stderr.trim().split("\n").at(-1) ?? "")}`;
	for (const line of stdout.split("\n")) {
		if (line.startsWith("CHECK ")) {
			try { checks.push(JSON.parse(line.slice(6))); } catch { checks.push({ raw: line.slice(6, 300) }); }
		} else if (line.startsWith("SHOT ")) {
			const [, shot, data] = line.split(" ", 3);
			if (shot && data) {
				writeFileSync(join(evidenceDir, `${shot}.png`), Buffer.from(data, "base64"));
				shots.push(`${shot}.png`);
			}
		} else if (line.startsWith("RUN_ERROR ")) error = tilde(line.slice(10));
	}
	if (!error && /\[error/.test(stdout)) error = tilde(stdout.split("\n").filter((line) => /error/i.test(line)).join(" | ").slice(0, 500));
	const ok = error === null && checks.length > 0 && checks.every((check) => check.pass !== false);
	console.log(`QA_RUN ${name} ok=${ok} shots=${shots.length} checks=${checks.length}${error ? ` error=${error}` : ""}`);
	for (const check of checks) if (check.pass === false || check.raw) console.log(`QA_CHECK ${name} ${JSON.stringify(check)}`);
	return { name, ok, checks, shots, error, ms: Math.round(performance.now() - started) };
}

/** The steps of a gateway that keeps agents locked, with the texts each shows. */
const STEPS = TOUR_STEPS.filter((step) => !step.needs).map((step) => ({ id: step.id, target: step.target, or: step.or ?? null, keys: lineKeys(step), advance: step.advance, next: step.next === true }));
const words = (lang: Lang) => ({ ...mainStrings[lang], ...tourStrings[lang] });

// Inside the REPL only basic Playwright calls are relied on (openTab, locator click/fill, keyboard, mouse, screenshot,
// evaluate); reading and waiting go through page.evaluate so a run does not depend on locator options Aside may not offer.
const common = (webUrl: string, lang: Lang, width: number, height: number) => `
const WEB = ${JSON.stringify(webUrl)};
const W = ${JSON.stringify(Object.fromEntries(Object.entries(words(lang)).filter(([key]) => key.startsWith("tour.") || key.startsWith("settings.") || key.startsWith("manual."))))};
const STEPS = ${JSON.stringify(STEPS)};
const PHONE = ${width <= 640};
const check = (name, pass, detail) => console.log("CHECK " + JSON.stringify({ name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }));
const shot = async (name) => { const buf = await page.screenshot(); const bytes = buf instanceof Uint8Array ? buf : (buf?.buffer instanceof Uint8Array ? buf.buffer : Buffer.from(buf)); console.log("SHOT " + name + " " + Buffer.from(bytes).toString("base64")); };
const q = (value) => JSON.stringify(value);
const ev = (expr) => page.evaluate(expr);
const text = (selector) => ev("(document.querySelector(" + q(selector) + ")?.textContent ?? '')");
const count = (selector) => ev("document.querySelectorAll(" + q(selector) + ").length");
const shown = (selector) => "(() => { const el = document.querySelector(" + q(selector) + "); return Boolean(el) && !el.hidden && el.getClientRects().length > 0; })()";
const isShown = (selector) => ev(shown(selector));
const until = async (name, expr, timeout = 20000) => { await ev("new Promise((resolve, reject) => { const ready = () => Boolean(" + expr + "); if (ready()) return resolve(true); const observer = new MutationObserver(() => { if (ready()) { observer.disconnect(); clearTimeout(timer); resolve(true); } }); observer.observe(document.documentElement, {subtree:true, childList:true, attributes:true, characterData:true}); const timer = setTimeout(() => { observer.disconnect(); reject(new Error(" + JSON.stringify("timeout waiting for " + name) + ")); }, " + timeout + "); })"); };
const visible = (selector, timeout) => until("visible " + selector, shown(selector), timeout);
const hidden = (selector, timeout) => until("hidden " + selector, "!" + shown(selector), timeout);
const at = () => ev("document.body.getAttribute('data-tour-step')");
const label = (id) => (STEPS.findIndex((step) => step.id === id) + 1) + "/" + STEPS.length;
const step = (id) => until("step " + id, "document.body.getAttribute('data-tour-step') === " + q(id) + " && document.querySelector('#zgw-tour .tour-count')?.textContent === " + q(label(id)));
/** Resolves once no transition runs on the page and two frames have passed. */
const calm = () => ev("Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => {}))).then(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))");
const box = (selector) => ev("(() => { const list = [...document.querySelectorAll(" + q(selector) + ")].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0); return list.length === 0 ? null : { left: Math.min(...list.map((r) => r.left)), top: Math.min(...list.map((r) => r.top)), right: Math.max(...list.map((r) => r.right)), bottom: Math.max(...list.map((r) => r.bottom)) }; })()");
const contains = (outer, inner) => Boolean(outer && inner) && outer.left <= inner.left + 1 && outer.top <= inner.top + 1 && outer.right >= inner.right - 1 && outer.bottom >= inner.bottom - 1;
const inView = async (selector) => { const r = await box(selector); const size = await ev("[innerWidth, innerHeight]"); return Boolean(r) && r.left >= 0 && r.top >= 0 && r.right <= size[0] && r.bottom <= size[1]; };
/** How much of the framed element the bubble covers, in percent. */
const covered = (a, b) => { const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); return w <= 0 || h <= 0 ? 0 : Math.round(100 * w * h / ((b.right - b.left) * (b.bottom - b.top))); };
const flag = () => ev("localStorage.getItem('zgw.tour.done')");
const click = (selector) => page.locator(selector).first().click();
const fill = (selector, value) => page.locator(selector).first().fill(value);
const active = () => ev("(() => { const el = document.activeElement; return el ? (el.id || el.className || el.tagName.toLowerCase()) : 'none'; })()");
const ready = async () => { await visible("#composer"); await until("conversation list", "document.querySelectorAll('#conv-list li').length >= 1", 25000); await until("the locked agent line", "document.querySelector('#agent-list .agent-locked') !== null", 25000); };
/** Each step's own way on. */
const goOn = async (id) => click(id === "inbox" ? "#toggle-inbox" : id === "settings" ? "#toggle-settings" : "#zgw-tour .tour-next");
const goTo = async (id) => { for (const each of STEPS) { await step(each.id); if (each.id === id) return calm(); await goOn(each.id); } };
let tab = null;
try {
	tab = await openTab(WEB);
	await page.setViewportSize({ width: ${width}, height: ${height} });
	await ev("localStorage.removeItem('zgw.tour.done')");
	await page.goto(WEB);
	const size = await ev("[innerWidth, innerHeight]");
	check("viewport", Math.abs(size[0] - ${width}) <= 20, { size });
	await ready();
	await until("the page language", "document.documentElement.lang === '${lang}'");
`;

const finish = `
} catch (error) {
	console.log("RUN_ERROR " + JSON.stringify({ message: error?.message ?? String(error), stack: String(error?.stack ?? "").split("\\n").slice(0, 4) }));
} finally {
	if (tab) await closeTab(tab).catch(() => {});
}
`;

/**
 * The whole tour as a user walks it, with a capture of each step. `typed`: the user types a character at the composer step, so the
 * two send buttons are on the page; without it the composer stays empty and the tour frames the composer instead.
 */
const walk = (tag: string, typed: boolean) => `
	check("the tour starts by itself on the first visit", await isShown("#zgw-tour") && (await at()) === "input");
	const rows = await count(".msg");
	const name = await text(".agent-name");
	for (const [i, each] of STEPS.entries()) {
		await step(each.id);
		await calm();
		const framed = (await box(each.target)) === null ? each.or : each.target;
		const ring = await box("#zgw-tour .tour-ring"), bubble = await box("#zgw-tour .tour-bubble"), target = await box(framed);
		const lines = [await text("#zgw-tour .tour-text"), ...(await ev("[...document.querySelectorAll('#zgw-tour .tour-more p')].map((p) => p.textContent)"))];
		check(each.id + ": frames its element, the bubble is on the screen, and every line is the dictionary's", contains(ring, target) && await inView("#zgw-tour .tour-bubble") && lines.length === each.keys.length && each.keys.every((key, n) => n === 0 && W[key].includes("{name}") ? lines[0].includes(name) : lines[n] === W[key]),
			{ framed, coveredPercent: covered(bubble, target), lines });
		if (each.id === "sendModes") check(${JSON.stringify(typed ? "sendModes: the text in the composer opened the two buttons and the hole is as wide as they are" : "sendModes: with an empty composer there are no buttons and the hole frames the composer")}, ${typed ? `framed === each.target && ring.right - ring.left <= target.right - target.left + 14` : `framed === "#composer"`}, { ring, target });
		if (each.id === "workStatus") check("workStatus: frames " + (PHONE ? "the face button" : "the panel in the sidebar"), framed === (PHONE ? "#toggle-status" : "#work-status"));
		await shot("${tag}-" + String(i + 1).padStart(2, "0") + "-" + each.id);
		if (each.id === "input") { ${typed ? `await fill("#input", "안녕");` : `await click("#zgw-tour .tour-next");`} continue; }
		if (each.id === "sendModes" || each.id === "newSession") {
			await page.mouse.click((target.left + target.right) / 2, target.top + 20);
			check(each.id + ": a click on the shielded element does nothing", (await at()) === each.id && (await count(".msg")) === rows && !(await isShown("#session-transition")));
		}
		if (each.id === "profile") {
			const before = await text("#owner-profile .me-name");
			await page.mouse.dblclick((target.left + target.right) / 2, (target.top + target.bottom) / 2);
			await visible("#owner-profile .me-name-input");
			await page.keyboard.press("Escape");
			await hidden("#owner-profile .me-name-input");
			check("profile: a double-click opens the nickname field; Esc keeps the name and the tour", (await text("#owner-profile .me-name")) === before && (await at()) === "profile");
		}
		await goOn(each.id);
	}
	await hidden("#zgw-tour");
	check("다음 on the last step ends the tour, writes the done flag and leaves the settings open", await isShown("#settings") && (await flag()) === "1" && (await active()) === "settings-title");
	check("nothing was sent and the draft stays", (await count(".msg")) === rows && (await ev("document.getElementById('input').value")) === ${JSON.stringify(typed ? "안녕" : "")});
	check("the page does not overflow sideways", !(await ev("document.documentElement.scrollWidth > innerWidth + 1")));
`;

const links = `
	for (const [id, heading] of [["aside", /5\\.5/], ["sendModes", ${JSON.stringify(tourStrings.en["tour.link.manual"])} === W["tour.link.manual"] ? /^Ultra send and Swarm send/ : /^울트라 전송과 스웜 전송/], ["accounts", /^(Model accounts|모델 계정)/], ["manual", /1\\.1/]]) {
		await goTo(id);
		if (id === "aside") {
			const site = await ev("(() => { const a = document.querySelector('#zgw-tour a.tour-link'); return { href: a.href, target: a.target, rel: a.rel, text: a.textContent }; })()");
			check("the Aside link opens the download page in a new tab", site.href === "https://aside.com/download" && site.target === "_blank" && site.rel === "noopener noreferrer" && site.text === W["tour.link.aside"], site);
		}
		await click("#zgw-tour button.tour-link");
		await visible("#manual");
		await until("the manual's text", "document.querySelectorAll('#manual-body h3').length > 5");
		const top = await ev("(() => { const body = document.querySelector('#manual-body').getBoundingClientRect(); const head = [...document.querySelectorAll('#manual-body h2, #manual-body h3, #manual-body h4')].find((h) => h.getBoundingClientRect().top >= body.top - 2); return { text: head?.textContent ?? '', offset: Math.round((head?.getBoundingClientRect().top ?? 0) - body.top) }; })()");
		check(id + ": the manual button ends the tour and opens the manual at its section", !(await isShown("#zgw-tour")) && heading.test(top.text) && top.offset < 60, top);
		await shot("links-" + id);
		await click("#manual-close");
		if (!(await isShown("#settings"))) await click("#toggle-settings");
		await visible("#tour-replay");
		await click("#tour-replay");
		await visible("#zgw-tour");
	}
	await page.keyboard.press("Escape");
	await hidden("#zgw-tour");
	await page.goto(WEB);
	await ready();
	check("with the done flag a reload does not start the tour", !(await isShown("#zgw-tour")) && (await flag()) === "1");
	await ev("(() => { document.getElementById('toggle-inbox').hidden = true; return true; })()");
	await click("#toggle-settings");
	await visible("#tour-replay");
	await click("#tour-replay");
	for (const id of ["input", "aside", "sendModes", "workStatus", "profile", "newSession"]) { await step(id); await goOn(id); }
	await step("settings");
	check("a step whose element is missing (the inbox button hidden) is skipped", true);
`;

/** The whole tour with page.keyboard only: no click anywhere, the real elements reached by Tab and done with Enter. */
const keyboard = `
	const press = (name) => page.keyboard.press(name);
	const ring = async () => { const start = await active(); const seen = []; for (let i = 0; i < 8; i++) { await press("Tab"); const now = await active(); seen.push(now); if (now === start) break; } return seen; };
	await step("input");
	check("keyboard: the composer has the focus with its outline", (await active()) === "input" && (await ev("getComputedStyle(document.getElementById('input')).outlineStyle")) === "solid");
	check("keyboard: the cycle at the composer", JSON.stringify(await ring()) === JSON.stringify(["text-btn tour-next", "text-btn tour-skip", "input"]));
	await press("Enter");
	check("keyboard: Enter in the composer sends nothing", (await at()) === "input" && (await count(".msg")) === 0);
	await page.keyboard.type("a");
	const plain = ["text-btn tour-skip", "text-btn tour-next"], linked = ["text-btn tour-skip", "text-btn tour-link", "text-btn tour-next"];
	const stops = { aside: ["text-btn tour-skip", "text-btn tour-link", "text-btn tour-link", "text-btn tour-next"], sendModes: linked, workStatus: plain, profile: plain, newSession: plain, inbox: ["text-btn tour-skip", "toggle-inbox"], settings: ["text-btn tour-skip", "toggle-settings"], accounts: linked, heavySlots: linked, scheduledRuns: plain, manual: linked };
	for (const [id, wanted] of Object.entries(stops)) {
		await step(id);
		const seen = await ring();
		check("keyboard: " + id + " cycles its own stops only", JSON.stringify(seen) === JSON.stringify(wanted), { seen });
		if (id === "sendModes") await shot("keyboard-sendModes");
		await press("Enter");
	}
	await hidden("#zgw-tour");
	check("keyboard: the last Enter ends the tour, leaves no mark behind and focuses the settings title", (await flag()) === "1" && (await active()) === "settings-title" && (await count("[data-tour-focus], [data-tour-inert], [inert]")) === 0);
`;

const DESKTOP = [1440, 900] as const, PHONE = [390, 844] as const;
const run = (lang: Lang, [width, height]: readonly [number, number], body: string) => ({ lang, code: (webUrl: string) => `${common(webUrl, lang, width, height)}${body}${finish}` });
const light = `
	await page.emulateMedia({ colorScheme: "light" });
	check("the Mac asks for a light screen", await ev("matchMedia('(prefers-color-scheme: light)').matches"));
	check("the web keeps its one dark theme", (await ev("getComputedStyle(document.body).backgroundColor")) === "rgb(49, 51, 56)");
`;
const RUNS: Readonly<Record<string, ReturnType<typeof run>>> = {
	"desktop-ko": run("ko", DESKTOP, walk("desktop-ko", true)),
	"phone-ko": run("ko", PHONE, walk("phone-ko", true)),
	"desktop-en-empty": run("en", DESKTOP, walk("desktop-en-empty", false)),
	"phone-en-empty": run("en", PHONE, walk("phone-en-empty", false)),
	"desktop-ko-light": run("ko", DESKTOP, light + walk("desktop-ko-light", true)),
	"phone-en-light": run("en", PHONE, light + walk("phone-en-light", true)),
	"links-ko": run("ko", DESKTOP, links),
	"keyboard-en": run("en", DESKTOP, keyboard),
};

const server = await startInboxServer({});
console.log(`TOUR_QA_READY ${JSON.stringify({ webUrl: server.webUrl })}`);
const results: RunResult[] = [];
try {
	for (const [name, { lang, code }] of Object.entries(RUNS)) {
		if (only && !only.includes(name)) continue;
		const res = await fetch(`${server.webUrl}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: lang }), signal: AbortSignal.timeout(10_000) });
		if (!res.ok) throw new Error(`language_put_failed:${res.status}`);
		results.push(await runRepl(name, code(server.webUrl)));
	}
	const pass = results.length > 0 && results.every((result) => result.ok);
	writeFileSync(join(evidenceDir, "tour-qa.txt"), [
		"# first-run tour browser QA",
		"# engine: Aside CLI repl (browser order 1); isolated gateway (temp home, fake model, agents locked) started by test/fixtures/tour-web-qa.ts",
		`# result: pass=${pass} at ${new Date().toISOString()}`,
		"# captures: png files beside this file; .omo/**/*.png is git-ignored, so they stay on disk only",
		...results.flatMap((result) => ["", `## ${result.name}: ok=${result.ok} ms=${result.ms} captures=${result.shots.length}${result.error ? ` error=${result.error}` : ""}`,
			...result.checks.map((check) => `- [${check.pass === false ? "FAIL" : "pass"}] ${check.name}${check.detail === undefined ? "" : ` ${tilde(JSON.stringify(check.detail))}`}`)]),
		"",
	].join("\n"));
	console.log(`TOUR_QA_RESULT pass=${pass} runs=${results.map((result) => `${result.name}:${result.ok}`).join(",")}`);
} finally {
	await server.stop();
	console.log("TOUR_QA_STOPPED");
}
process.exit(results.length > 0 && results.every((result) => result.ok) ? 0 : 1);

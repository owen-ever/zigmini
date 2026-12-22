/**
 * Improvement 514, todos 14 (settings switch) and 20 (tour step): the browser check of the 헤비슬롯 settings section and of
 * the tour's 헤비슬롯 step, for the orchestrator's heavy slot (kind test). It starts the isolated gateway of
 * test/fixtures/inbox-server.ts (temp home, own ports, the test engine, the fake model) and drives the page through the
 * Aside CLI REPL, first in the browser order: each step is one `aside repl` call that opens its own tab, acts, prints
 * `CHECK <json>` and `SHOT <name> <base64 png>` lines and closes that tab. Bun.WebView and WebKit are never used.
 *
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun ~/Developer/zigmini-gateway-wt/heavy-known-good-a094f6da/host/heavy-slot.ts run test --clean-env --limit 30 -- \
 *     bun .omo/evidence/heavy-slots-514/task-14a-heavy.ts [output-folder]
 *   bun .omo/evidence/heavy-slots-514/task-14a-heavy.ts --dry-run     builds and parses every step; starts nothing
 *
 * The captures and the full report go to the output folder, which must be outside the repository (default: a new folder
 * under the temp directory). stdout is one JSON line with the result; progress goes to stderr. The exit code is 0 only
 * when every step passed, every opened tab was closed and the gateway and its temp home are gone.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import type { Subprocess } from "bun";
import mainStrings from "../../../web/i18n/main.js";
import tourStrings from "../../../web/i18n/tour.js";

const ROOT = resolve(import.meta.dir, "../../..");
const SETTING = "/api/settings/heavy-slots";
/** The manual anchors the plan fixes for the 헤비슬롯 section; the page must name exactly these. */
const ANCHORS = { en: "heavy-slots", ko: "헤비슬롯" } as const;
type Lang = keyof typeof ANCHORS;
const SIZES = { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } } as const;
type SizeName = keyof typeof SIZES;
type Scheme = "dark" | "light";
const STEP_LIMIT_MS = 180_000;

const tilde = (text: string) => text.replaceAll(homedir(), "~");
/** The anchor of a manual heading, worked out as the page does (web/app.js manualSection). */
const anchorOf = (heading: string) => heading.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");

/** Whether this tree's manual has the 헤비슬롯 section (the documents are a separate todo): decides what the link step expects. */
function manualHasSection(lang: Lang): boolean {
	const file = join(ROOT, lang === "en" ? "docs/manual.md" : "docs/manual.ko.md");
	if (!existsSync(file)) return false;
	return readFileSync(file, "utf8").split("\n").some((line) => /^#{1,6}\s/.test(line) && anchorOf(line.replace(/^#{1,6}\s+/, "")) === ANCHORS[lang]);
}

function words(lang: Lang): Record<string, string> {
	const main = mainStrings[lang];
	const tour = tourStrings[lang];
	const picked: Record<string, string | undefined> = {
		section: main["settings.heavySlots.section"], label: main["settings.heavySlots.title"], explain: main["settings.heavySlots.explain"],
		details: main["common.details"], failed: main["settings.switchFailed"], mutation: tour["tour.step.heavySlots.mutation"],
		half: tour["tour.step.heavySlots.half"], link: tour["tour.link.manual"], next: tour["tour.next"], anchor: ANCHORS[lang],
	};
	const missing = Object.entries(picked).filter(([, value]) => !value).map(([key]) => key);
	if (missing.length > 0) throw new Error(`dictionary_text_missing:${lang}:${missing.join(",")}`);
	return picked as Record<string, string>;
}

interface View { readonly lang: Lang; readonly scheme: Scheme; readonly size: SizeName }

// Inside the REPL only basic Playwright calls are relied on (openTab, locator click/fill/hover, keyboard, mouse,
// screenshot, evaluate); reading and waiting go through page.evaluate. Every wait ends on a DOM change or its own limit.
const open = (webUrl: string, view: View) => `
const WEB = ${JSON.stringify(webUrl)};
const SETTING = ${JSON.stringify(SETTING)};
const W = ${JSON.stringify(words(view.lang))};
const VIEW = ${JSON.stringify({ ...view, ...SIZES[view.size] })};
const checks = [];
const check = (name, pass, detail) => { const row = { name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }; checks.push(row); console.log("CHECK " + JSON.stringify(row)); };
const shot = async (name) => { const buf = await page.screenshot(); const bytes = buf instanceof Uint8Array ? buf : (buf?.buffer instanceof Uint8Array ? buf.buffer : Buffer.from(buf)); console.log("SHOT " + name + " " + Buffer.from(bytes).toString("base64")); };
const q = (value) => JSON.stringify(value);
const js = (expr) => page.evaluate(expr);
const text = (selector) => js("(document.querySelector(" + q(selector) + ")?.textContent ?? '')");
const attr = (selector, name) => js("(document.querySelector(" + q(selector) + ")?.getAttribute(" + q(name) + ") ?? null)");
const shown = (selector) => "(() => { const el = document.querySelector(" + q(selector) + "); return Boolean(el) && !el.hidden && el.getClientRects().length > 0; })()";
const isShown = (selector) => js(shown(selector));
const until = (name, expr, timeout = 20000) => js("new Promise((resolve, reject) => { const ready = () => Boolean(" + expr + "); if (ready()) return resolve(true); const observer = new MutationObserver(() => { if (ready()) { observer.disconnect(); clearTimeout(timer); resolve(true); } }); observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); const timer = setTimeout(() => { observer.disconnect(); reject(new Error(" + q("timeout waiting for " + name) + ")); }, " + timeout + "); })");
const visible = (selector, timeout) => until("visible " + selector, shown(selector), timeout);
const hidden = (selector, timeout) => until("hidden " + selector, "!" + shown(selector), timeout);
const rect = (selector) => js("(() => { const el = document.querySelector(" + q(selector) + "); if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; })()");
const contains = (outer, inner) => Boolean(outer && inner) && outer.left <= inner.left + 1 && outer.top <= inner.top + 1 && outer.right >= inner.right - 1 && outer.bottom >= inner.bottom - 1;
const apart = (a, b) => Boolean(a && b) && (a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
const inView = async (selector) => { const r = await rect(selector); const size = await js("[innerWidth, innerHeight]"); return Boolean(r) && r.left >= 0 && r.top >= 0 && r.right <= size[0] && r.bottom <= size[1]; };
const noSideScroll = async () => !(await js("document.documentElement.scrollWidth > innerWidth + 1"));
const click = (selector) => page.locator(selector).first().click();
const step = (n) => until("step " + n + "/10", "document.querySelector('#zgw-tour .tour-count')?.textContent === '" + n + "/10'");
const api = () => js("fetch(" + q(SETTING) + ", { cache: 'no-store' }).then((res) => res.json()).then((body) => body.enabled)");
const openSettings = async () => { await click("#toggle-settings"); await visible("#settings"); await js("document.getElementById('heavy-slots-settings')?.scrollIntoView({ block: 'center' })"); };
const toSettingsStep = async () => {
	await js("document.getElementById('tour-replay').scrollIntoView({ block: 'center' })");
	await click("#tour-replay");
	await visible("#zgw-tour");
	await page.locator("#input").first().fill("ㄱ");
	await step(2);
	for (const n of [3, 4, 5]) { await click("#zgw-tour .tour-next"); await step(n); }
	await click("#toggle-inbox");
	await step(6);
	await click("#toggle-agents");
	await step(7);
	await click("#pe-new");
	await step(8);
	await click("#toggle-settings");
};
let tab = null;
try {
	tab = await openTab(WEB);
	console.log("TAB opened " + (tab?.id ?? "unknown"));
	let viewport = "set";
	try { await page.setViewportSize({ width: VIEW.width, height: VIEW.height }); } catch (error) { viewport = "unsupported: " + (error?.message ?? error); }
	let scheme = "set";
	try { await page.emulateMedia({ colorScheme: VIEW.scheme }); } catch (error) { scheme = "unsupported: " + (error?.message ?? error); }
	await js("localStorage.setItem('zgw.tour.done', '1')");
	await page.goto(WEB);
	await visible("#composer");
	await until("conversation list", "document.querySelectorAll('#conv-list li').length >= 1", 60000);
	const size = await js("[innerWidth, innerHeight]");
	const lang = await js("document.documentElement.lang");
	const light = await js("matchMedia('(prefers-color-scheme: light)').matches");
	check("the page is at the asked size, colour scheme and language, and the tour does not start by itself", Math.abs(size[0] - VIEW.width) <= 20 && lang === VIEW.lang && light === (VIEW.scheme === "light") && !(await isShown("#zgw-tour")), { size, viewport, scheme, light, lang });
`;

const close = `
} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify({ message: error?.message ?? String(error), stack: String(error?.stack ?? "").split("\\n").slice(0, 4) }));
} finally {
	if (tab) await closeTab(tab).then(() => console.log("TAB closed " + (tab?.id ?? "unknown")), (error) => console.log("TAB close-failed " + (error?.message ?? error)));
}
console.log("CHECKS " + checks.length);
`;

/** The settings section with its tooltip open, then the tour's 헤비슬롯 step: one capture of each. */
const look = (webUrl: string, view: View) => `${open(webUrl, view)}
	await openSettings();
	const order = await js("[document.getElementById('heavy-slots-settings')?.previousElementSibling?.id ?? null, document.getElementById('heavy-slots-settings')?.nextElementSibling?.id ?? null]");
	check("the 헤비슬롯 section is shown right after the main conversation section and before the scheduled runs", await isShown("#heavy-slots-settings") && await inView("#heavy-slots-settings") && order[0] === "main-goal-settings" && order[1] === "scheduled-runs-settings", { order });
	check("the section title and the switch label are the dictionary texts of the page language", (await text("#heavy-slots-title")) === W.section && (await text("#toggle-heavy-slots-label")) === W.label, { title: await text("#heavy-slots-title"), label: await text("#toggle-heavy-slots-label") });
	const state = await api();
	check("the switch is a role=switch button that shows the gateway's state", (await attr("#toggle-heavy-slots", "role")) === "switch" && (await attr("#toggle-heavy-slots", "aria-checked")) === String(state), { api: state, shown: await attr("#toggle-heavy-slots", "aria-checked") });
	const drawn = await js("(() => { const pick = (id) => { const s = getComputedStyle(document.getElementById(id)); return { box: [s.width, s.height, s.borderRadius], type: [s.fontSize, s.fontWeight, s.lineHeight, s.color] }; }; return { heavy: [pick('toggle-heavy-slots').box, pick('toggle-heavy-slots-label').type, pick('heavy-slots-title').type], main: [pick('toggle-main-goal').box, pick('toggle-main-goal-label').type, pick('main-goal-title').type] }; })()");
	check("the switch, its label and the section title are drawn like the main conversation switch: same size, radius, type and colour", JSON.stringify(drawn.heavy) === JSON.stringify(drawn.main), drawn);
	const icon = "#heavy-slots-settings .info-tip";
	check("the info icon is named and keeps the one explanation as its tip", (await attr(icon, "aria-label")) === W.details && (await attr(icon, "data-tip")) === W.explain, { label: await attr(icon, "aria-label") });
	const ways = [
		["locator hover", () => page.locator(icon).first().hover()],
		["mouse move", async () => { const box = await rect(icon); await page.mouse.move(box.left + box.width / 2, box.top + box.height / 2); }],
		["pointer event", () => js("document.querySelector(" + q(icon) + ").dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }))")],
	];
	// The settings load their lists after they open, and the page hides a tooltip on any scroll. A capture counts only when
	// the tooltip was shown before and after it; otherwise the icon is hovered again, three times at most.
	const seen = { hover: "none", attempts: 0, tip: null, said: "", clear: false };
	while (seen.attempts < 3 && seen.hover === "none") {
		seen.attempts += 1;
		let way = "none";
		for (const [name, act] of ways) {
			try { await act(); await visible("#zgw-tip", 3000); way = name; break; } catch (error) { console.log("NOTE tooltip not shown by " + name + ": " + (error?.message ?? error)); }
		}
		if (way === "none") break;
		seen.tip = await rect("#zgw-tip");
		seen.said = await text("#zgw-tip");
		seen.clear = await inView("#zgw-tip") && apart(seen.tip, await rect("#toggle-heavy-slots"));
		await shot("settings-${view.lang}-${view.scheme}-${view.size}");
		if (await isShown("#zgw-tip")) seen.hover = way;
		else { console.log("NOTE the tooltip was hidden during the capture (the settings were still loading); hovering again"); await page.mouse.move(1, 1); }
	}
	check("hovering the icon shows the explanation in the page tooltip, inside the screen and not over the switch, and it stays for the capture", seen.hover !== "none" && seen.said === W.explain && seen.clear, seen);
	check("the settings do not scroll sideways", await noSideScroll());
	await toSettingsStep();
	await step(9);
	const hole = await rect("#zgw-tour .tour-ring");
	const bubble = await rect("#zgw-tour .tour-bubble");
	const lines = await js("[...document.querySelectorAll('#zgw-tour .tour-more p')].map((line) => line.textContent)");
	check("step 9 of 10 frames the 헤비슬롯 section of the open settings behind a shield, with 다음 focused", (await js("document.body.getAttribute('data-tour-step')")) === "heavySlots" && await isShown("#settings") && contains(hole, await rect("#heavy-slots-settings")) && await inView("#heavy-slots-settings") && await isShown("#zgw-tour .tour-shield") && (await js("document.activeElement?.className ?? ''")) === "text-btn tour-next" && (await text("#zgw-tour .tour-next")) === W.next, { hole });
	check("the bubble says the settings explanation, then the two mutation lines, then the manual button with the section anchor of this language", (await text("#zgw-tour .tour-text")) === W.explain && JSON.stringify(lines) === JSON.stringify([W.mutation, W.half]) && (await text("#zgw-tour .tour-link")) === W.link && (await attr("#zgw-tour .tour-link", "data-manual-anchor")) === W.anchor, { lines, anchor: await attr("#zgw-tour .tour-link", "data-manual-anchor") });
	check("the bubble is inside the screen and does not cover the framed section", await inView("#zgw-tour .tour-bubble") && apart(bubble, hole), { bubble, hole });
	const buttons = { link: await rect("#zgw-tour .tour-link"), skip: await rect("#zgw-tour .tour-skip") };
	check("the manual button is as tall as the tour's other buttons, and 44 px on the phone", Math.abs(buttons.link.height - buttons.skip.height) <= 1 && (VIEW.size !== "phone" || buttons.link.height >= 44), buttons);
	check("the page does not scroll sideways with the tour open", await noSideScroll());
	await shot("tour-${view.lang}-${view.scheme}-${view.size}");
	await page.keyboard.press("Escape");
	await hidden("#zgw-tour");
${close}`;

/** The switch against the real API: a click, a change from outside the switch, a refused PUT and the keyboard. */
const toggle = (webUrl: string, view: View) => `${open(webUrl, view)}
	await openSettings();
	const sw = "#toggle-heavy-slots";
	const waitChecked = (value) => until("switch " + value, "document.querySelector(" + q(sw) + ")?.getAttribute('aria-checked') === '" + value + "'");
	const checked = () => attr(sw, "aria-checked");
	// The switch ignores a press while its own PUT is on the wire, and the page shows no sign of that. So the page's fetch
	// is wrapped for this step: it counts each PUT of the switch once the switch has read the answer (one task later, when
	// the switch's handler has ended), and it can refuse the next PUT without the gateway.
	await js("(() => { const real = window.fetch; window.__qaReal = real; window.__qaRefuse = false; let done = 0; const mark = () => { done += 1; document.documentElement.setAttribute('data-qa-put', String(done)); }; window.fetch = async (url, init) => { if (!(String(url).endsWith(" + q(SETTING) + ") && init?.method === 'PUT')) return real(url, init); let res; try { res = window.__qaRefuse ? new Response(JSON.stringify({ error: 'qa_refused' }), { status: 500, headers: { 'content-type': 'application/json' } }) : await real(url, init); } catch (error) { setTimeout(mark, 0); throw error; } const json = res.json.bind(res); res.json = () => json().finally(() => setTimeout(mark, 0)); return res; }; return true; })()");
	const handled = (n) => until("PUT " + n + " of the switch handled", "document.documentElement.getAttribute('data-qa-put') === '" + n + "'");
	const before = await api();
	check("a fresh isolated gateway has no slot folder, so the API says off and the switch shows off", before === false && (await checked()) === "false", { before });
	await click(sw);
	await handled(1);
	check("a click turns the switch on, and the gateway's API says on", (await checked()) === "true" && (await api()) === true);
	const put = await js("window.__qaReal(" + q(SETTING) + ", { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: false }) }).then((res) => res.status)");
	await waitChecked("false");
	check("a PUT made outside the switch reaches the page as an event, and the switch follows without a click", put === 200 && (await api()) === false, { put });
	await js("(() => { window.__qaRefuse = true; return true; })()");
	await click(sw);
	await handled(2);
	const line = await js("[...document.querySelectorAll('.system.error')].map((el) => el.textContent).filter((said) => said.includes('qa_refused')).at(-1) ?? null");
	await js("(() => { window.__qaRefuse = false; return true; })()");
	check("a refused PUT leaves the switch off, changes nothing on the gateway and prints the failure line with the switch's name and the reason", (await checked()) === "false" && (await api()) === false && line === W.failed.replace("{name}", W.label).replace("{error}", "qa_refused"), { line });
	await js("document.querySelector(" + q(sw) + ").focus()");
	await page.keyboard.press("Space");
	await handled(3);
	check("Space on the focused switch turns it on", (await checked()) === "true" && (await api()) === true);
	await page.keyboard.press("Space");
	await handled(4);
	check("Space again turns it off; the gateway ends off, as it started", (await checked()) === "false" && (await api()) === false);
	await js("(() => { window.fetch = window.__qaReal; delete window.__qaReal; delete window.__qaRefuse; document.documentElement.removeAttribute('data-qa-put'); return true; })()");
	await shot("switch-${view.lang}-${view.scheme}-${view.size}");
${close}`;

/** The manual button of the tour step. `section` says whether this tree's manual has the section the button names. */
const manual = (webUrl: string, view: View, section: boolean) => `${open(webUrl, view)}
	await openSettings();
	await toSettingsStep();
	await step(9);
	await click("#zgw-tour .tour-link");
	await hidden("#zgw-tour");
	await visible("#manual");
	check("the manual button ends the tour, writes the done flag and opens the manual of the page language with its title focused", (await js("localStorage.getItem('zgw.tour.done')")) === "1" && !(await js("document.body.hasAttribute('data-tour-step')")) && (await attr("#manual", "lang")) === VIEW.lang && (await js("document.activeElement?.id ?? ''")) === "manual-title", { focus: await js("document.activeElement?.id ?? ''") });
	await until("the manual drawn or its failure shown", "document.getElementById('manual-body').children.length > 0 || (document.getElementById('manual-status').classList.contains('error'))", 30000);
	const headings = await js("[...document.querySelectorAll('#manual-body h1, #manual-body h2, #manual-body h3, #manual-body h4, #manual-body h5, #manual-body h6')].map((heading) => heading.textContent)");
	const anchorOf = (heading) => heading.trim().toLowerCase().replace(/[^\\p{L}\\p{N}\\s_-]/gu, "").replace(/\\s/g, "-");
	const at = headings.findIndex((heading) => anchorOf(heading) === W.anchor);
	const place = await js("(() => { const body = document.getElementById('manual-body'); const heading = body.querySelectorAll('h1, h2, h3, h4, h5, h6')[" + at + "]; return { top: body.scrollTop, offset: heading ? Math.round(heading.getBoundingClientRect().top - body.getBoundingClientRect().top) : null }; })()");
	${section
		? `check("the manual is drawn and shows the section the button names at the top of its body", headings.length > 0 && at >= 0 && place.offset !== null && place.offset >= 0 && place.offset <= 48, { anchor: W.anchor, at, place });`
		: `console.log("NOTE this tree's manual has no section with the anchor " + W.anchor + " yet (the documents are another todo)");
	check("the manual is drawn; it has no section with this anchor in this tree, so it opens at its top", headings.length > 0 && at === -1 && place.top === 0, { anchor: W.anchor, at, place });`}
	await shot("manual-${view.lang}-${view.scheme}-${view.size}");
	await click("#manual-close");
	await hidden("#manual");
	check("closing the manual returns to the open settings", await isShown("#settings") && (await js("document.activeElement?.id ?? ''")) === "manual-open");
${close}`;

/** The step's section is hidden: the tour must skip it as it skips any missing target. */
const hiddenTarget = (webUrl: string, view: View) => `${open(webUrl, view)}
	await js("(() => { document.getElementById('heavy-slots-settings').hidden = true; return true; })()");
	await click("#toggle-settings");
	await visible("#settings");
	await toSettingsStep();
	await step(10);
	check("with the 헤비슬롯 section hidden the settings click skips step 9 and frames the scheduled runs as 10/10", (await js("document.body.getAttribute('data-tour-step')")) === "scheduledRuns" && contains(await rect("#zgw-tour .tour-ring"), await rect("#scheduled-runs-settings")) && !(await isShown("#zgw-tour .tour-more")), { count: await text("#zgw-tour .tour-count") });
	await shot("tour-hidden-target-${view.lang}-${view.scheme}-${view.size}");
	await page.keyboard.press("Escape");
	await hidden("#zgw-tour");
${close}`;

interface Step { readonly name: string; readonly lang: Lang; readonly code: string }

export function plan(webUrl: string, sections: Readonly<Record<Lang, boolean>>): Step[] {
	const steps: Step[] = [];
	for (const lang of ["ko", "en"] as const) {
		for (const scheme of ["dark", "light"] as const) {
			for (const size of ["desktop", "phone"] as const) steps.push({ name: `look-${lang}-${scheme}-${size}`, lang, code: look(webUrl, { lang, scheme, size }) });
		}
	}
	steps.push({ name: "switch-ko-dark-desktop", lang: "ko", code: toggle(webUrl, { lang: "ko", scheme: "dark", size: "desktop" }) });
	for (const lang of ["ko", "en"] as const) steps.push({ name: `manual-${lang}-dark-desktop`, lang, code: manual(webUrl, { lang, scheme: "dark", size: "desktop" }, sections[lang]) });
	steps.push({ name: "hidden-target-ko-dark-desktop", lang: "ko", code: hiddenTarget(webUrl, { lang: "ko", scheme: "dark", size: "desktop" }) });
	return steps;
}

interface Check { readonly name: string; readonly pass: boolean; readonly detail?: unknown }
interface StepResult { readonly name: string; readonly ok: boolean; readonly checks: Check[]; readonly shots: string[]; readonly notes: string[]; readonly tabs: { opened: number; closed: number }; readonly error: string | null; readonly ms: number }

/** What one `aside repl` call printed, as a step result. A step is ok only with checks, all passed, no error and every opened tab closed. */
export function readStep(name: string, exit: number | null, stdout: string, stderr: string, ms: number, saveShot: (file: string, data: Buffer) => void): StepResult {
	const checks: Check[] = [];
	const shots: string[] = [];
	const notes: string[] = [];
	const tabs = { opened: 0, closed: 0 };
	let error: string | null = exit === 0 ? null : `exit ${exit}: ${tilde(stderr.trim().split("\n").at(-1) ?? "")}`;
	for (const line of stdout.split("\n")) {
		if (line.startsWith("CHECK ")) {
			try { checks.push(JSON.parse(line.slice(6)) as Check); } catch { checks.push({ name: `unreadable check line: ${line.slice(6, 200)}`, pass: false }); }
		} else if (line.startsWith("SHOT ")) {
			const [, shot, data] = line.split(" ", 3);
			if (shot && data) {
				saveShot(`${shot}.png`, Buffer.from(data, "base64"));
				shots.push(`${shot}.png`);
			}
		} else if (line.startsWith("STEP_ERROR ")) error = tilde(line.slice(11));
		else if (line.startsWith("NOTE ")) notes.push(tilde(line.slice(5)));
		else if (line.startsWith("TAB opened ")) tabs.opened += 1;
		else if (line.startsWith("TAB closed ")) tabs.closed += 1;
	}
	const ok = error === null && checks.length > 0 && checks.every((check) => check.pass === true) && tabs.opened === 1 && tabs.closed === 1;
	return { name, ok, checks, shots, notes, tabs, error, ms };
}

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (...args: string[]) => unknown;

/** Builds every step for a URL nobody serves and parses it; starts no gateway, engine or browser. */
function dryRun(): number {
	const problems: string[] = [];
	const steps = plan("http://127.0.0.1:9", { en: true, ko: false }).concat(plan("http://127.0.0.1:9", { en: false, ko: true }).filter((step) => step.name.startsWith("manual-")));
	const parsed = steps.map((step) => {
		try { new AsyncFunction("page", "openTab", "closeTab", step.code); } catch (error) { problems.push(`${step.name}: ${String(error)}`); }
		return { name: step.name, chars: step.code.length };
	});
	const sample = readStep("sample", 0, ['CHECK {"name":"a","pass":true}', "SHOT one aGk=", "TAB opened x", "TAB closed x", "NOTE n"].join("\n"), "", 1, () => {});
	const refused = [
		readStep("failed check", 0, 'CHECK {"name":"a","pass":false}\nTAB opened x\nTAB closed x', "", 1, () => {}),
		readStep("no checks", 0, "TAB opened x\nTAB closed x", "", 1, () => {}),
		readStep("tab left open", 0, 'CHECK {"name":"a","pass":true}\nTAB opened x', "", 1, () => {}),
		readStep("step error", 0, 'CHECK {"name":"a","pass":true}\nSTEP_ERROR {"message":"x"}\nTAB opened x\nTAB closed x', "", 1, () => {}),
		readStep("bad exit", 1, 'CHECK {"name":"a","pass":true}\nTAB opened x\nTAB closed x', "boom", 1, () => {}),
	];
	if (!sample.ok || sample.shots[0] !== "one.png" || sample.notes[0] !== "n") problems.push("a clean step is not read as ok");
	for (const step of refused) if (step.ok) problems.push(`${step.name} is read as ok`);
	for (const dir of [ROOT, join(ROOT, ".omo/evidence/x")]) {
		try { outputFolder(dir, false); problems.push(`an output folder inside the repository is accepted: ${tilde(dir)}`); } catch { /* refused, as it must be */ }
	}
	console.log(JSON.stringify({ task: "heavy-slots-514 todo 14a and 20 web QA", dryRun: true, pass: problems.length === 0, steps: parsed, problems,
		manualSectionInThisTree: { en: manualHasSection("en"), ko: manualHasSection("ko") } }));
	return problems.length === 0 ? 0 : 1;
}

function outputFolder(arg: string | undefined, create = true): string {
	const dir = arg === undefined ? mkdtempSync(join(tmpdir(), "hs514-task-14a-")) : resolve(arg);
	if (dir === ROOT || dir.startsWith(ROOT + sep)) throw new Error("output_folder_inside_repository");
	if (create) mkdirSync(dir, { recursive: true });
	return dir;
}

async function main(): Promise<number> {
	const out = outputFolder(process.argv.slice(2).find((arg) => !arg.startsWith("--")));
	if (!Bun.which("aside")) {
		console.log(JSON.stringify({ task: "heavy-slots-514 todo 14a and 20 web QA", pass: false, error: "aside_cli_missing", out: tilde(out) }));
		return 1;
	}
	const sections = { en: manualHasSection("en"), ko: manualHasSection("ko") };
	const { startInboxServer } = await import("../../../test/fixtures/inbox-server.ts");
	const server = await startInboxServer({});
	const home = server.harness.home;
	console.error(`QA_READY ${JSON.stringify({ webUrl: server.webUrl, out: tilde(out) })}`);
	let running: Subprocess | null = null;
	let stopping: Promise<void> | null = null;
	const stop = () => (stopping ??= server.stop());
	for (const signal of ["SIGINT", "SIGTERM"] as const) {
		process.once(signal, () => {
			running?.kill("SIGKILL");
			void stop().finally(() => process.exit(130));
		});
	}
	const results: StepResult[] = [];
	const host: Check[] = [];
	let failure: string | null = null;
	try {
		for (const step of plan(server.webUrl, sections)) {
			const language = await fetch(`${server.webUrl}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: step.lang }), signal: AbortSignal.timeout(10_000) });
			if (!language.ok) throw new Error(`language_put_failed:${language.status}`);
			const started = performance.now();
			const child = Bun.spawn(["aside", "repl", step.code], { cwd: out, stdout: "pipe", stderr: "pipe", stdin: "ignore", timeout: STEP_LIMIT_MS, killSignal: "SIGKILL" });
			running = child;
			const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
			running = null;
			const result = readStep(step.name, exit, stdout, stderr, Math.round(performance.now() - started), (file, data) => writeFileSync(join(out, file), data));
			results.push(result);
			console.error(`QA_STEP ${step.name} ok=${result.ok} checks=${result.checks.length} shots=${result.shots.length}${result.error ? ` error=${result.error}` : ""}`);
			if (step.name.startsWith("switch-")) {
				const file = join(home, "heavy-slots", ".switch");
				const value = existsSync(file) ? readFileSync(file, "utf8").trim() : null;
				host.push({ name: "the switch file is in the gateway's isolated home and says off after the switch step", pass: value === "off", detail: { file: tilde(file), value } });
			}
		}
	} catch (error) {
		failure = tilde(String(error instanceof Error ? error.message : error));
	} finally {
		await stop().catch((error) => { failure = `${failure ?? ""} cleanup: ${tilde(String(error))}`.trim(); });
	}
	const cleanup = { gatewayStopped: server.gatewayPid === null, tempHomeRemoved: !existsSync(home) };
	const tabs = { opened: results.reduce((sum, step) => sum + step.tabs.opened, 0), closed: results.reduce((sum, step) => sum + step.tabs.closed, 0) };
	const expected = plan(server.webUrl, sections).length;
	const pass = failure === null && results.length === expected && results.every((step) => step.ok) && host.every((check) => check.pass) && cleanup.gatewayStopped && cleanup.tempHomeRemoved;
	const open = (["en", "ko"] as const).filter((lang) => !sections[lang]).map((lang) => `the ${lang} manual of this tree has no section with the anchor ${ANCHORS[lang]}: the manual button was checked to open the manual at its top, not at the section`);
	const report = { task: "heavy-slots-514 todo 14a and 20 web QA", pass, engine: "Aside CLI repl (browser order 1)", sizes: SIZES, failure, steps: results, host, tabs, cleanup, open, at: new Date().toISOString() };
	writeFileSync(join(out, "task-14a-qa.json"), `${JSON.stringify(report, null, 2)}\n`);
	writeFileSync(join(out, "task-14a-qa.txt"), [
		`# ${report.task}: pass=${pass} at ${report.at}`,
		`# engine: ${report.engine}; isolated gateway (temp home, fake model) from test/fixtures/inbox-server.ts`,
		...(failure ? [`# failure: ${failure}`] : []),
		...open.map((line) => `# open: ${line}`),
		`# tabs opened ${tabs.opened}, closed ${tabs.closed}; gateway stopped ${cleanup.gatewayStopped}; temp home removed ${cleanup.tempHomeRemoved}`,
		"",
		...results.flatMap((step) => [`## ${step.name}: ok=${step.ok} ms=${step.ms}${step.error ? ` error=${step.error}` : ""}`,
			...step.shots.map((shot) => `- capture ${shot}`), ...step.notes.map((note) => `- note ${note}`),
			...step.checks.map((check) => `- [${check.pass ? "pass" : "FAIL"}] ${check.name}${check.detail === undefined ? "" : ` ${tilde(JSON.stringify(check.detail))}`}`), ""]),
		"## host", ...host.map((check) => `- [${check.pass ? "pass" : "FAIL"}] ${check.name} ${tilde(JSON.stringify(check.detail))}`), "",
	].join("\n"));
	console.log(JSON.stringify({ task: report.task, pass, engine: report.engine, out: tilde(out), failure,
		steps: results.map((step) => ({ name: step.name, ok: step.ok, checks: step.checks.length, failed: step.checks.filter((check) => !check.pass).map((check) => check.name), shots: step.shots, error: step.error })),
		host, tabs, cleanup, open }));
	return pass ? 0 : 1;
}

if (import.meta.main) process.exit(process.argv.includes("--dry-run") ? dryRun() : await main());

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import mainStrings from "../../web/i18n/main.js";
import tourStrings from "../../web/i18n/tour.js";
import { startInboxServer } from "./inbox-server.ts";

/**
 * Browser QA of the first-run tour (plan agent-ux todo 23) against an isolated gateway with the fake model, driven
 * through the Aside CLI REPL (first in the browser order): each step is one `aside repl` call that opens its own tab,
 * acts, prints `CHECK <json>` and `SHOT <name> <base64 png>` lines and closes the tab. Run it inside the heavy test slot:
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun test/fixtures/tour-web-qa.ts [evidence-dir] [keyboard]
 * `keyboard` runs only the keyboard-only desktop walk (gate review T23-B1/T23-B2) and appends its section to task-23-qa.txt.
 */
const evidenceDir = resolve(process.argv[2] ?? ".omo/evidence/agent-ux-ae654616");
const keyboardOnly = process.argv[3] === "keyboard";
mkdirSync(evidenceDir, { recursive: true });

interface StepResult { readonly name: string; readonly ok: boolean; readonly checks: Record<string, unknown>[]; readonly shots: string[]; readonly error: string | null; readonly ms: number }

function tilde(text: string): string {
	const home = process.env.HOME;
	return home ? text.replaceAll(home, "~") : text;
}

async function runStep(name: string, code: string): Promise<StepResult> {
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
		} else if (line.startsWith("STEP_ERROR ")) error = tilde(line.slice(11));
	}
	if (!error && /\[error/.test(stdout)) error = tilde(stdout.split("\n").filter((line) => /error/i.test(line)).join(" | ").slice(0, 500));
	const ok = error === null && checks.length > 0 && checks.every((check) => check.pass !== false);
	console.log(`QA_STEP ${name} ok=${ok} shots=${shots.length} checks=${checks.length}${error ? ` error=${error}` : ""}`);
	for (const check of checks) console.log(`QA_CHECK ${name} ${JSON.stringify(check)}`);
	return { name, ok, checks, shots, error, ms: Math.round(performance.now() - started) };
}

// Inside the REPL only basic Playwright calls are relied on (openTab, locator click/fill, keyboard, mouse, screenshot,
// evaluate); reading and waiting go through page.evaluate so the step does not depend on locator options Aside may not offer.
const WORDS = JSON.stringify(Object.fromEntries((['en', 'ko'] as const).map((lang) => [lang, {
	input: tourStrings[lang]['tour.step.input'], skip: tourStrings[lang]['tour.skip'], next: tourStrings[lang]['tour.next'],
	hintInput: tourStrings[lang]['tour.hint.input'], hintClick: tourStrings[lang]['tour.hint.click'], hintNext: tourStrings[lang]['tour.hint.next'],
	hintClickNext: tourStrings[lang]['tour.hint.clickNext'], hintEdit: tourStrings[lang]['tour.hint.edit'],
	newAgent: mainStrings[lang]['side.newAgent'], replay: mainStrings[lang]['settings.tour.replay'],
	heavyExplain: mainStrings[lang]['settings.heavySlots.explain'], manualLink: tourStrings[lang]['tour.link.manual'],
}])));

const common = (webUrl: string, width: number, height: number, clearFlag: boolean) => `
const WEB = ${JSON.stringify(webUrl)};
const WORDS = ${WORDS};
const words = async () => WORDS[await page.evaluate("document.documentElement.lang")] ?? WORDS.en;
const particle = (name) => { const last = name.codePointAt(name.length - 1); return last >= 0xac00 && last <= 0xd7a3 && (last - 0xac00) % 28 !== 0 ? "이" : "가"; };
const profileName = async () => page.evaluate("fetch('/api/profile').then((res) => res.json()).then((body) => body.agentName)");
const inputSentence = async () => { const w = await words(); const lang = await page.evaluate("document.documentElement.lang"); const name = await profileName(); await until("the gateway's agent name in the sidebar and the bubble", "document.querySelector('.agent-name')?.textContent?.trim() === " + q(name) + " && (document.querySelector('#zgw-tour .tour-text')?.textContent ?? '').includes(" + q(name) + ")"); return w.input.replace("{name}", lang === "ko" ? name + particle(name) : name); };
const checks = [];
const check = (name, pass, detail) => { const row = { name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }; checks.push(row); console.log("CHECK " + JSON.stringify(row)); };
const shot = async (name) => { const buf = await page.screenshot(); const bytes = buf instanceof Uint8Array ? buf : (buf?.buffer instanceof Uint8Array ? buf.buffer : Buffer.from(buf)); console.log("SHOT " + name + " " + Buffer.from(bytes).toString("base64")); };
const q = (selector) => JSON.stringify(selector);
const text = async (selector) => page.evaluate("(document.querySelector(" + q(selector) + ")?.textContent ?? '')");
const count = async (selector) => page.evaluate("document.querySelectorAll(" + q(selector) + ").length");
const shown = (selector) => "(() => { const el = document.querySelector(" + q(selector) + "); return Boolean(el) && !el.hidden && el.getClientRects().length > 0; })()";
const isShown = async (selector) => page.evaluate(shown(selector));
const until = async (name, expr, timeout = 20000) => { await page.evaluate("new Promise((resolve, reject) => { const ready = () => Boolean(" + expr + "); if (ready()) return resolve(true); const observer = new MutationObserver(() => { if (ready()) { observer.disconnect(); clearTimeout(timer); resolve(true); } }); observer.observe(document.documentElement, {subtree:true, childList:true, attributes:true, characterData:true}); const timer = setTimeout(() => { observer.disconnect(); reject(new Error(" + JSON.stringify("timeout waiting for " + name) + ")); }, " + timeout + "); })") };
const visible = (selector, timeout) => until("visible " + selector, shown(selector), timeout);
const hidden = (selector, timeout) => until("hidden " + selector, "!" + shown(selector), timeout);
const step = (n) => until("step " + n + "/10", "document.querySelector('#zgw-tour .tour-count')?.textContent === '" + n + "/10'");
const stepShown = () => page.evaluate("document.body.getAttribute('data-tour-step')");
const stepAfter = (id) => until("the step after " + id, "document.body.getAttribute('data-tour-step') !== " + q(id));
const agentsLocked = () => page.evaluate("fetch('/api/agents', { cache: 'no-store' }).then((res) => res.status === 423)");
const rect = async (selector) => page.evaluate("(() => { const el = document.querySelector(" + q(selector) + "); if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; })()");
const contains = (outer, inner) => Boolean(outer && inner) && outer.left <= inner.left + 1 && outer.top <= inner.top + 1 && outer.right >= inner.right - 1 && outer.bottom >= inner.bottom - 1;
const ringAround = async (selector) => contains(await rect("#zgw-tour .tour-ring"), await rect(selector));
const inView = async (selector) => { const r = await rect(selector); const size = await page.evaluate("[innerWidth, innerHeight]"); return Boolean(r) && r.left >= 0 && r.top >= 0 && r.right <= size[0] && r.bottom <= size[1]; };
const flag = () => page.evaluate("localStorage.getItem('zgw.tour.done')");
const click = async (selector) => page.locator(selector).first().click();
const dbl = async (selector) => { const r = await rect(selector); try { await page.mouse.dblclick(r.left + r.width / 2, r.top + r.height / 2); } catch { await page.locator(selector).first().dblclick(); } };
const fill = async (selector, value) => page.locator(selector).first().fill(value);
const ready = async () => { await visible("#composer"); await until("conversation list", "document.querySelectorAll('#conv-list li').length >= 1", 60000); };
let tab = null;
try {
	tab = await openTab(WEB);
	let viewport = "unsupported";
	try { await page.setViewportSize({ width: ${width}, height: ${height} }); viewport = "set"; } catch (error) { viewport = "unsupported: " + (error?.message ?? error); }
	const size = await page.evaluate("[innerWidth, innerHeight]").catch(() => null);
	check("viewport", size && Math.abs(size[0] - ${width}) <= 20, { requested: [${width}, ${height}], viewport, size });
	const flagAtOpen = await flag();
	if (${clearFlag}) { await page.evaluate("localStorage.removeItem('zgw.tour.done')"); await page.goto(WEB); }
	await ready();
`;

const finish = `
} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify({ name: error?.name ?? null, message: error?.message ?? String(error), stack: String(error?.stack ?? "").split("\\n").slice(0, 4) }));
} finally {
	if (tab) await closeTab(tab).catch(() => {});
}
console.log("CHECKS " + checks.length);
`;

/**
 * The ten steps as the user walks them, with a capture of each; `tag` names the captures. The desktop walk leaves the
 * sidebar step with 다음 and saves a nickname at the profile step; the phone walk picks a row and keeps the old name.
 * A gateway that keeps agents locked (improvement 592, the state the product ships) draws no + 에이전트 and the tour leaves
 * that step out. So after the Agents click the walk reads the step the page shows, and checks step 7 only when the page
 * shows it; the keyboard walk does the same.
 */
const walk = (tag: string, phone: boolean) => `
	check("tour starts by itself on the first visit", await isShown("#zgw-tour") && (await text("#zgw-tour .tour-count")) === "1/10", { flagAtOpen, count: await text("#zgw-tour .tour-count") });
	const w = await words();
	const expectedSentence = await inputSentence();
	check("step 1 frames the composer, names the agent with one particle and asks for one character (text from the dictionary of the page language)", await ringAround("#input") && (await text("#zgw-tour .tour-text")) === expectedSentence && (await text("#zgw-tour .tour-hint")) === w.hintInput, { lang: await page.evaluate("document.documentElement.lang"), text: await text("#zgw-tour .tour-text"), hint: await text("#zgw-tour .tour-hint") });
	check("step 1 shows 건너뛰기 and 다음, and the composer has the focus with its outline", (await text("#zgw-tour .tour-skip")) === w.skip && await isShown("#zgw-tour .tour-next") && (await text("#zgw-tour .tour-next")) === w.next && (await page.evaluate("document.activeElement?.id")) === "input" && (await page.evaluate("getComputedStyle(document.getElementById('input')).outlineStyle")) === "solid", { skip: await text("#zgw-tour .tour-skip"), next: await text("#zgw-tour .tour-next"), outline: await page.evaluate("getComputedStyle(document.getElementById('input')).outlineStyle") });
	check("the bubble stays inside the screen", await inView("#zgw-tour .tour-bubble"));
	await shot("task-23-${tag}-1-input");
	const userRowsBefore = await count(".msg");
	await fill("#input", "안녕");
	await step(2);
	check("typing one character goes on to step 2 and sends nothing: the draft stays, no new message row", (await page.evaluate("document.getElementById('input').value")) === "안녕" && (await count(".msg")) === userRowsBefore, { rows: await count(".msg") });
	${phone
		? `check("phone: the hidden sidebar opens as a drawer for the sidebar step", (await count(".app.tour-drawer")) === 1 && await isShown(".sidebar") && await isShown("#conv-list"));`
		: `check("desktop: the sidebar step needs no drawer", (await count(".app.tour-drawer")) === 0 && await isShown("#conv-list"));`}
	check("step 2 frames the main list and the agent group together, shows 다음 and a hint that names both ways on", await ringAround("#conv-list") && await ringAround("#agent-group") && await isShown("#zgw-tour .tour-next") && (await text("#zgw-tour .tour-next")) === w.next && (await text("#zgw-tour .tour-hint")) === w.hintClickNext, { next: await text("#zgw-tour .tour-next"), hint: await text("#zgw-tour .tour-hint") });
	check("the bubble stays inside the screen at step 2", await inView("#zgw-tour .tour-bubble"));
	await shot("task-23-${tag}-2-sidebar");
	${phone
		? `await click("#conv-list li");
	await step(3);
	check("phone: a row click still goes on from step 2", (await text("#zgw-tour .tour-count")) === "3/10");`
		: `const activeRow = await text("#conv-list li.active, #agent-list li.active");
	await click("#zgw-tour .tour-next");
	await step(3);
	check("desktop: 다음 goes on from step 2 without choosing a conversation", (await text("#conv-list li.active, #agent-list li.active")) === activeRow, { activeRow });`}
	${phone ? `check("phone: the drawer opens again for the profile step with the user's name shown", (await count(".app.tour-drawer")) === 1 && await isShown("#owner-profile"));` : ""}
	check("step 3 frames the user's name with 다음, no shield and the edit hint", await ringAround("#owner-profile") && await isShown("#zgw-tour .tour-next") && !(await isShown("#zgw-tour .tour-shield")) && (await text("#zgw-tour .tour-hint")) === w.hintEdit, { hint: await text("#zgw-tour .tour-hint") });
	check("the bubble stays inside the screen at step 3", await inView("#zgw-tour .tour-bubble"));
	await shot("task-23-${tag}-3-profile");
	const nameBefore = await text("#owner-profile .me-name");
	await dbl("#owner-profile");
	await visible("#owner-profile .me-name-input");
	check("a double-click inside the hole opens the nickname field and the tour stays on step 3", (await page.evaluate("document.activeElement?.className")) === "me-name-input" && (await text("#zgw-tour .tour-count")) === "3/10");
	await shot("task-23-${tag}-3b-profile-edit");
	${phone
		? `await page.keyboard.press("Escape");
	await hidden("#owner-profile .me-name-input");
	check("phone: Esc in the field keeps the old name and does not end the tour", (await text("#owner-profile .me-name")) === nameBefore && await isShown("#zgw-tour") && (await text("#zgw-tour .tour-count")) === "3/10", { nameBefore });`
		: `await fill("#owner-profile .me-name-input", "투어닉");
	await page.keyboard.press("Enter");
	await hidden("#owner-profile .me-name-input");
	await until("saved nickname", "fetch('/api/profile').then((res) => res.json()).then((body) => body.nickname === '투어닉')");
	check("desktop: Enter saves the nickname through the page (the gateway profile changes) and the tour stays on step 3", (await text("#owner-profile .me-name")) === "투어닉" && (await text("#zgw-tour .tour-count")) === "3/10", { nameBefore });
	await shot("task-23-${tag}-3c-profile-saved");`}
	await click("#zgw-tour .tour-next");
	await step(4);
	${phone ? `check("phone: the drawer is put back after the profile step", (await count(".app.tour-drawer")) === 0 && !(await isShown(".sidebar")));` : ""}
	check("step 4 frames 새 세션 with a 다음 button and a shield over the real button", await ringAround("#rotate-session") && await isShown("#zgw-tour .tour-next") && (await text("#zgw-tour .tour-next")) === w.next && await isShown("#zgw-tour .tour-shield") && (await text("#zgw-tour .tour-hint")) === w.hintNext, { next: await text("#zgw-tour .tour-next"), hint: await text("#zgw-tour .tour-hint") });
	const rotateBox = await rect("#rotate-session");
	await page.mouse.click(rotateBox.left + rotateBox.width / 2, rotateBox.top + rotateBox.height / 2);
	check("a click on the shielded 새 세션 button does nothing: still step 4, no session switch", (await text("#zgw-tour .tour-count")) === "4/10" && !(await isShown("#session-transition")));
	await shot("task-23-${tag}-4-new-session");
	await click("#zgw-tour .tour-next");
	await step(5);
	check("step 5 frames the inbox button", await ringAround("#toggle-inbox"));
	await shot("task-23-${tag}-5-inbox");
	await click("#toggle-inbox");
	await step(6);
	${phone
		? `check("phone: the full-screen inbox the click opened is closed again so the agents button is reachable", (await page.evaluate("document.getElementById('toggle-inbox').getAttribute('aria-expanded')")) === "false" && await ringAround("#toggle-agents"));`
		: `check("desktop: the inbox the click opened stays open beside the chat and the agents button is framed", (await page.evaluate("document.getElementById('toggle-inbox').getAttribute('aria-expanded')")) === "true" && await isShown("#inbox") && await ringAround("#toggle-agents"));`}
	await shot("task-23-${tag}-6-agents");
	await click("#toggle-agents");
	await stepAfter("agents");
	if ((await stepShown()) === "agentCreate") {
		await step(7);
		check("step 7 opens the agents window and frames + 에이전트", await isShown("#agents") && await isShown("#pe-new") && await ringAround("#pe-new") && (await text("#pe-new")) === w.newAgent, { button: await text("#pe-new") });
		check("the bubble stays inside the screen at step 7", await inView("#zgw-tour .tour-bubble"));
		await shot("task-23-${tag}-7-agent-create");
		await click("#pe-new");
	} else check("this gateway keeps agents locked (improvement 592: its agent API answers 423), so the page draws no + 에이전트 and the tour goes from 6/10 straight to the settings step", await agentsLocked() && !(await isShown("#pe-new")) && (await stepShown()) === "settings", { step: await stepShown(), count: await text("#zgw-tour .tour-count") });
	await step(8);
	check("step 8 closes the agents window and frames the settings button", !(await isShown("#agents")) && await ringAround("#toggle-settings"));
	await shot("task-23-${tag}-8-settings");
	await click("#toggle-settings");
	await step(9);
	check("step 9 (improvement 514) keeps the opened settings and frames the 헤비슬롯 section with 다음 and a shield; its sentence is the settings explanation, with two lines and the manual button under it", await isShown("#settings") && await ringAround("#heavy-slots-settings") && await inView("#heavy-slots-settings") && await isShown("#zgw-tour .tour-next") && await isShown("#zgw-tour .tour-shield") && (await text("#zgw-tour .tour-text")) === w.heavyExplain && (await count("#zgw-tour .tour-more p")) === 2 && (await text("#zgw-tour .tour-link")) === w.manualLink && (await text("#zgw-tour .tour-hint")) === w.hintNext, { sentence: await text("#zgw-tour .tour-text"), link: await text("#zgw-tour .tour-link"), anchor: await page.evaluate("document.querySelector('#zgw-tour .tour-link')?.getAttribute('data-manual-anchor')") });
	check("the bubble stays inside the screen at step 9", await inView("#zgw-tour .tour-bubble"));
	await shot("task-23-${tag}-9-heavy-slots");
	await click("#zgw-tour .tour-next");
	await step(10);
	check("step 10 (improvement 477) keeps the opened settings and frames the scheduled runs section with 다음 and a shield", await isShown("#settings") && await ringAround("#scheduled-runs-settings") && await inView("#scheduled-runs-settings") && await isShown("#zgw-tour .tour-next") && await isShown("#zgw-tour .tour-shield") && (await text("#zgw-tour .tour-hint")) === w.hintNext, { hint: await text("#zgw-tour .tour-hint"), section: await rect("#scheduled-runs-settings") });
	check("the bubble stays inside the screen at step 10", await inView("#zgw-tour .tour-bubble"));
	await shot("task-23-${tag}-10-scheduled-runs");
	await click("#zgw-tour .tour-next");
	await hidden("#zgw-tour");
	check("다음 on the last step ends the tour, writes the done flag and leaves the settings open; the settings show 안내 투어 다시 보기", await isShown("#settings") && await isShown("#tour-replay") && (await flag()) === "1" && (await text("#tour-replay")) === w.replay, { flag: await flag(), replay: await text("#tour-replay") });
	await shot("task-23-${tag}-10b-done-settings");
`;

const desktop = (webUrl: string) => `${common(webUrl, 1440, 900, false)}
${walk("desktop", false)}
	await click("#tour-replay");
	await visible("#zgw-tour");
	check("안내 투어 다시 보기 closes the settings and starts the tour again at 1/10", !(await isShown("#settings")) && (await text("#zgw-tour .tour-count")) === "1/10" && (await page.evaluate("document.activeElement?.id")) === "input");
	await shot("task-23-desktop-11-replay");
	await page.keyboard.press("Tab");
	const afterTab = await page.evaluate("document.activeElement?.className ?? ''");
	await page.keyboard.press("Tab");
	const afterTab2 = await page.evaluate("document.activeElement?.className ?? ''");
	await page.keyboard.press("Tab");
	const afterTab3 = await page.evaluate("document.activeElement?.id ?? ''");
	check("Tab cycles through the composer, 다음 and 건너뛰기 only (focus trap)", afterTab.includes("tour-next") && afterTab2.includes("tour-skip") && afterTab3 === "input", { afterTab, afterTab2, afterTab3 });
	await page.keyboard.press("Escape");
	await hidden("#zgw-tour");
	check("Esc skips the tour; the done flag stays", (await flag()) === "1" && (await page.evaluate("document.getElementById('input').value")) === "안녕");
	const rowsBeforeReload = await count(".msg");
	await page.goto(WEB);
	await ready();
	check("with zgw.tour.done=1 a reload does not start the tour", !(await isShown("#zgw-tour")) && (await flag()) === "1", { rows: await count(".msg"), rowsBeforeReload });
	await page.keyboard.press("Escape");
	await page.evaluate("document.getElementById('input').focus()");
	check("without the tour the focused composer draws no outline", (await page.evaluate("document.activeElement?.id")) === "input" && (await page.evaluate("getComputedStyle(document.getElementById('input')).outlineStyle")) === "none", { outline: await page.evaluate("getComputedStyle(document.getElementById('input')).outlineStyle") });
	await shot("task-23-desktop-12-no-autostart");
${finish}`;

const light = (webUrl: string) => `${common(webUrl, 1440, 900, true)}
	let emulated = "unsupported";
	try { await page.emulateMedia({ colorScheme: "light" }); emulated = "set"; } catch (error) { emulated = "unsupported: " + (error?.message ?? error); }
	const prefersLight = await page.evaluate("matchMedia('(prefers-color-scheme: light)').matches");
	await visible("#zgw-tour");
	const colors = await page.evaluate("(() => { const css = getComputedStyle(document.documentElement); return { body: getComputedStyle(document.body).backgroundColor, bubble: getComputedStyle(document.querySelector('.tour-bubble')).backgroundColor, side: css.getPropertyValue('--bg-side').trim(), chat: css.getPropertyValue('--bg-chat').trim() }; })()");
	check("under prefers-color-scheme: light the app keeps its single dark theme and the bubble uses the --bg-side token", colors.body === "rgb(49, 51, 56)" && colors.bubble === "rgb(43, 45, 49)" && colors.side === "#2b2d31" && colors.chat === "#313338", { emulated, prefersLight, colors });
	await shot("task-23-desktop-light-1-input");
	await page.keyboard.press("Escape");
	await hidden("#zgw-tour");
${finish}`;

const mobile = (webUrl: string) => `${common(webUrl, 390, 844, true)}
	check("sidebar hidden on the phone width before the tour touches it", !(await isShown(".sidebar")));
${walk("mobile", true)}
	const overflow = await page.evaluate("document.documentElement.scrollWidth > innerWidth + 1");
	check("the phone page does not overflow sideways after the tour", !overflow);
${finish}`;

const missingTarget = (webUrl: string) => `${common(webUrl, 1440, 900, false)}
	check("the done flag from the earlier runs keeps the tour off at open", !(await isShown("#zgw-tour")) && (await flag()) === "1");
	await page.evaluate("(() => { document.getElementById('toggle-inbox').hidden = true; return true; })()");
	await click("#toggle-settings");
	await visible("#tour-replay");
	await click("#tour-replay");
	await visible("#zgw-tour");
	await fill("#input", "ㄱ");
	await step(2);
	await click("#conv-list li");
	await step(3);
	await click("#zgw-tour .tour-next");
	await step(4);
	await click("#zgw-tour .tour-next");
	await step(6);
	check("a step whose target is missing (the inbox button hidden) is skipped: 4/10 goes straight to 6/10", (await text("#zgw-tour .tour-count")) === "6/10" && await ringAround("#toggle-agents"));
	await shot("task-23-desktop-13-missing-target-skipped");
	await page.keyboard.press("Escape");
	await hidden("#zgw-tour");
	await page.evaluate("(() => { document.getElementById('toggle-inbox').hidden = false; return true; })()");
	await click("#toggle-settings");
	await visible("#tour-replay");
	await click("#tour-replay");
	await visible("#zgw-tour");
	await page.keyboard.press("Escape");
	await hidden("#zgw-tour");
	await click("#toggle-settings");
	await visible("#tour-replay");
	await click("#tour-replay");
	await visible("#zgw-tour");
	check("the tour can be skipped and replayed repeatedly; each replay starts at 1/10", (await text("#zgw-tour .tour-count")) === "1/10");
	await page.keyboard.press("Escape");
	await hidden("#zgw-tour");
${finish}`;

/** The whole tour with page.keyboard only: no click anywhere, the real elements reached by Tab and done with Enter. */
const keyboard = (webUrl: string) => `${common(webUrl, 1440, 900, true)}
	const active = () => page.evaluate("(() => { const el = document.activeElement; return el ? (el.id || el.className || el.tagName.toLowerCase() + ':' + (el.textContent || '').trim()) : 'none'; })()");
	const pressKey = async (name) => { await page.keyboard.press(name); };
	const tabRing = async () => { const start = await active(); const seen = []; for (let i = 0; i < 12; i++) { await pressKey("Tab"); const now = await active(); seen.push(now); if (now === start) break; } return seen; };
	const rowsTabbable = () => page.evaluate("[...document.querySelectorAll('#conv-list li, #agent-list li[data-conv]')].map((li) => li.getAttribute('tabindex'))");
	const noTourMarks = () => page.evaluate("document.querySelectorAll('[data-tour-focus], [data-tour-inert], [inert]').length === 0");
	const threadBefore = await text("#conv-thread");
	check("keyboard: the tour starts with the focus in the composer", (await text("#zgw-tour .tour-count")) === "1/10" && (await active()) === "input", { active: await active() });
	const ring1 = await tabRing();
	check("keyboard: step 1 cycle is the composer, 다음 and 건너뛰기", JSON.stringify(ring1) === JSON.stringify(["text-btn tour-next", "text-btn tour-skip", "input"]), { ring: ring1 });
	await shot("task-23-fix-1-input-focus");
	await pressKey("Enter");
	check("keyboard: Enter in the composer sends nothing and stays on step 1", (await text("#zgw-tour .tour-count")) === "1/10" && (await count(".msg")) === 0);
	await page.keyboard.type("안");
	await step(2);
	const rowsAt2 = await rowsTabbable();
	check("keyboard: step 2 focuses the first sidebar row and every row has a tab stop", (await active()).includes("active") && rowsAt2.length >= 1 && rowsAt2.every((v) => v === "0"), { active: await active(), rows: rowsAt2 });
	const ring2 = await tabRing();
	check("keyboard: step 2 cycle holds the rows, then 다음 and 건너뛰기, and comes back to the row", ring2.indexOf("text-btn tour-next") === ring2.length - 3 && ring2.indexOf("text-btn tour-skip") === ring2.length - 2 && ring2[ring2.length - 1].includes("active"), { ring: ring2 });
	await shot("task-23-fix-2-row-focus");
	await pressKey("Enter");
	await step(3);
	check("keyboard: Enter on the row does the row's click and goes on; the tab stops are gone", (await rowsTabbable()).every((v) => v === null), { rows: await rowsTabbable() });
	const ring3 = await tabRing();
	check("keyboard: step 3 (profile) focuses 다음, the cycle is 다음 and 건너뛰기, and the name is not made inert", JSON.stringify(ring3) === JSON.stringify(["text-btn tour-skip", "text-btn tour-next"]) && !(await page.evaluate("document.getElementById('owner-profile').hasAttribute('inert')")), { ring: ring3 });
	await pressKey("Enter");
	await step(4);
	const inert = await page.evaluate("document.getElementById('rotate-session').hasAttribute('inert')");
	check("keyboard: step 4 focuses 다음 and makes the real 새 세션 button inert", (await active()) === "text-btn tour-next" && inert, { active: await active(), inert });
	await pressKey("Shift+Tab");
	const afterShiftTab = await active();
	await pressKey("Shift+Tab");
	const afterShiftTab2 = await active();
	check("keyboard: Shift+Tab from 다음 lands on 건너뛰기, never on the real button (T23-B1)", afterShiftTab === "text-btn tour-skip" && afterShiftTab2 === "text-btn tour-next", { afterShiftTab, afterShiftTab2 });
	await page.evaluate("(() => { document.getElementById('rotate-session').focus(); return true; })()");
	check("keyboard: a script focus on the real button does not take the focus from 다음", (await active()) === "text-btn tour-next", { active: await active() });
	await shot("task-23-fix-3-shield-focus");
	await pressKey("Enter");
	await step(5);
	check("keyboard: Enter on 다음 goes on without a session switch; the inert mark is gone", (await text("#conv-thread")) === threadBefore && !(await isShown("#session-transition")) && !(await page.evaluate("document.getElementById('rotate-session').hasAttribute('inert')")) && (await active()) === "toggle-inbox", { active: await active() });
	await pressKey("Enter");
	await step(6);
	check("keyboard: Enter on the inbox button opens the inbox and goes on; the agents button has the focus", (await page.evaluate("document.getElementById('toggle-inbox').getAttribute('aria-expanded')")) === "true" && (await active()) === "toggle-agents", { active: await active() });
	await shot("task-23-fix-5-agents-focus");
	await pressKey("Enter");
	await stepAfter("agents");
	if ((await stepShown()) === "agentCreate") {
		await step(7);
		check("keyboard: Enter on the agents button opens the window; + 에이전트 has the focus and the cycle is it and 건너뛰기", (await active()) === "pe-new" && JSON.stringify(await tabRing()) === JSON.stringify(["text-btn tour-skip", "pe-new"]), { active: await active() });
		await shot("task-23-fix-6-agent-create-focus");
		await pressKey("Enter");
	} else check("keyboard: this gateway keeps agents locked (improvement 592: its agent API answers 423), so the page draws no + 에이전트 and Enter on the agents button goes straight to the settings step", await agentsLocked() && !(await isShown("#pe-new")) && (await stepShown()) === "settings", { step: await stepShown() });
	await step(8);
	check("keyboard: the tour is at the settings step: the agents window is closed and the settings button has the focus", !(await isShown("#agents")) && (await active()) === "toggle-settings", { active: await active() });
	await pressKey("Enter");
	await step(9);
	check("keyboard: Enter on the settings button opens the settings and goes on; 다음 has the focus, the real 헤비슬롯 section is inert and the cycle is 건너뛰기, the manual button and 다음", await isShown("#settings") && (await active()) === "text-btn tour-next" && (await page.evaluate("document.getElementById('heavy-slots-settings').hasAttribute('inert')")) && JSON.stringify(await tabRing()) === JSON.stringify(["text-btn tour-skip", "text-btn tour-link", "text-btn tour-next"]), { active: await active() });
	await pressKey("Enter");
	await step(10);
	check("keyboard: Enter on 다음 goes on to the scheduled runs step; 다음 has the focus, the real scheduled runs section is inert and the 헤비슬롯 section is free again", (await active()) === "text-btn tour-next" && (await page.evaluate("document.getElementById('scheduled-runs-settings').hasAttribute('inert')")) && !(await page.evaluate("document.getElementById('heavy-slots-settings').hasAttribute('inert')")), { active: await active() });
	await pressKey("Enter");
	await hidden("#zgw-tour");
	check("keyboard: Enter on the last 다음 ends the tour, writes the flag, leaves no tour attribute behind and puts the focus on the title of the open settings", await isShown("#settings") && (await flag()) === "1" && await noTourMarks() && (await active()) === "settings-title", { flag: await flag(), active: await active() });
	await shot("task-23-fix-7-done");
	let reached = false;
	for (let i = 0; i < 60 && !reached; i++) { await pressKey("Tab"); reached = (await active()) === "tour-replay"; }
	check("keyboard: Tab inside the settings reaches 안내 투어 다시 보기", reached);
	await pressKey("Enter");
	await visible("#zgw-tour");
	check("keyboard: Enter on the replay button starts the tour again at 1/10 with the composer focused", (await text("#zgw-tour .tour-count")) === "1/10" && (await active()) === "input", { active: await active() });
	await pressKey("Escape");
	await hidden("#zgw-tour");
	check("keyboard: Escape skips; the page is clean and the real 새 세션 button is a normal tab stop again", await noTourMarks() && (await page.evaluate("(() => { const b = document.getElementById('rotate-session'); b.focus(); return document.activeElement === b; })()")), { rotated: await text("#conv-thread") === threadBefore });
	await shot("task-23-fix-8-after-escape");
${finish}`;

const server = await startInboxServer({});
console.log(`TOUR_QA_READY ${JSON.stringify({ webUrl: server.webUrl })}`);
/** The gateway-wide UI language: Korean for the operator's walks, English for the light-scheme capture. */
async function setLanguage(language: "en" | "ko"): Promise<void> {
	const res = await fetch(`${server.webUrl}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language }), signal: AbortSignal.timeout(10_000) });
	if (!res.ok) throw new Error(`language_put_failed:${res.status}`);
	console.log(`TOUR_QA_LANGUAGE ${language}`);
}
const results: StepResult[] = [];
if (keyboardOnly) {
	try {
		await setLanguage("ko");
		results.push(await runStep("desktop-keyboard-only", keyboard(server.webUrl)));
		const pass = results.every((step) => step.ok);
		writeFileSync(join(evidenceDir, "task-23-qa-keyboard.json"), `${JSON.stringify({ task: "agent-ux todo 23 fix (T23-B1, T23-B2) keyboard-only browser QA", engine: "Aside CLI repl (browser order 1)", webUrl: server.webUrl, width: [1440, 900], pass, steps: results, at: new Date().toISOString() }, null, 2)}\n`);
		const lines = [
			"",
			"## fix pass (gate review T23-B1, T23-B2): keyboard-only walk, desktop 1440x900, page.keyboard only (no click)",
			`# engine: Aside CLI repl (browser order 1); isolated gateway ${server.webUrl} (temp home, fake model); language ko`,
			"# command: env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun test/fixtures/tour-web-qa.ts .omo/evidence/agent-ux-ae654616 keyboard",
			`# result: pass=${pass} at ${new Date().toISOString()}`,
			...results.flatMap((step) => [`### ${step.name}: ok=${step.ok} ms=${step.ms}${step.error ? ` error=${step.error}` : ""}`,
				...step.shots.map((shot) => `- capture ${shot}`),
				...step.checks.map((check) => `- [${check.pass === false ? "FAIL" : "pass"}] ${check.name}${check.detail === undefined ? "" : ` ${tilde(JSON.stringify(check.detail))}`}`)]),
			"",
		];
		writeFileSync(join(evidenceDir, "task-23-qa.txt"), lines.join("\n"), { flag: "a" });
		console.log(`TOUR_QA_RESULT pass=${pass} steps=${results.map((step) => `${step.name}:${step.ok}`).join(",")}`);
	} finally {
		await server.stop();
		console.log("TOUR_QA_STOPPED");
	}
	process.exit(results.length === 1 && results[0]!.ok ? 0 : 1);
}
try {
	await setLanguage("ko");
	results.push(await runStep("desktop-1440", desktop(server.webUrl)));
	await setLanguage("en");
	results.push(await runStep("desktop-light-scheme", light(server.webUrl)));
	await setLanguage("ko");
	results.push(await runStep("mobile-390", mobile(server.webUrl)));
	results.push(await runStep("desktop-missing-target", missingTarget(server.webUrl)));
	const pass = results.every((step) => step.ok);
	const report = {
		task: "agent-ux todo 23 first-run tour browser QA", engine: "Aside CLI repl (browser order 1)", webUrl: server.webUrl, widths: { desktop: [1440, 900], mobile: [390, 844] },
		pass, steps: results, at: new Date().toISOString(),
	};
	writeFileSync(join(evidenceDir, "task-23-qa.json"), `${JSON.stringify(report, null, 2)}\n`);
	const lines = [
		`# task 23 screen QA: ${report.task}`,
		`# engine: ${report.engine}; isolated gateway ${server.webUrl} (temp home, fake model) started by test/fixtures/tour-web-qa.ts`,
		`# command: env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun test/fixtures/tour-web-qa.ts .omo/evidence/agent-ux-ae654616`,
		`# result: pass=${pass} at ${report.at}`,
		"",
		"## captures (png files beside this file; .omo/**/*.png is git-ignored, so they stay on disk only)",
		...results.flatMap((step) => step.shots.map((shot) => `- ${shot} (${step.name})`)),
		"",
		"## checks",
		...results.flatMap((step) => [`### ${step.name}: ok=${step.ok} ms=${step.ms}${step.error ? ` error=${step.error}` : ""}`,
			...step.checks.map((check) => `- [${check.pass === false ? "FAIL" : "pass"}] ${check.name}${check.detail === undefined ? "" : ` ${tilde(JSON.stringify(check.detail))}`}`)]),
		"",
	];
	writeFileSync(join(evidenceDir, "task-23-qa.txt"), lines.join("\n"));
	console.log(`TOUR_QA_RESULT pass=${pass} steps=${results.map((step) => `${step.name}:${step.ok}`).join(",")}`);
} finally {
	await server.stop();
	console.log("TOUR_QA_STOPPED");
}
process.exit(results.length === 4 && results.every((step) => step.ok) ? 0 : 1);

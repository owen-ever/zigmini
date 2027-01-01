// Work 47ca2c5d, lane "login": the fixed cases of the captures, each with the way a user reaches it. The list was fixed before
// the change and is the same for the build before it and the build after it; only the sign that says "the state is drawn"
// differs, because the build before the change has no mark for a state. A ChatGPT sign-in goes straight to its address: the
// choice between its two routes is taken out by another work, so no case shows it.
import type { Page, View } from "./chrome.ts";
import { CHATGPT, CLAUDE, type Login, type Script, VIEWS } from "./stub.ts";

export interface Tools {
	readonly page: Page;
	readonly script: Script;
	readonly web: string;
	readonly surface: "setup" | "settings";
	readonly after: boolean;
	readonly tabs: string[];
}
export type Step = (t: Tools) => Promise<void>;
export interface Case {
	readonly id: string;
	readonly provider: string;
	readonly settings?: true;
	readonly reach: Step;
}

const q = (value: string) => JSON.stringify(value);
export const one = (selector: string) => `document.querySelector(${q(selector)})`;
export const shown = (selector: string) => `(() => { const el = ${one(selector)}; return el !== null && !el.hidden && el.getClientRects().length > 0; })()`;
export const row = (provider: string) => `#accounts [data-provider="${provider}"]`;
export const LOGIN = '#accounts [data-part="login"]';
export const LINK = `${LOGIN} [data-part="login-link"]`;
export const END = '#accounts [data-part="login-end"]';
const NOTE = '#accounts [data-part="note"]';
const PRIMARY = '#accounts [data-part="primary"]';
export const option = (label: string) => `${LOGIN} [data-option=${q(label)}]`;
export const DESKTOP: View = { width: 1440, height: 900, dpr: 1, mobile: false };
export const PHONE: View = { width: 390, height: 844, dpr: 2, mobile: true };

/** What a capture shows, read from the page: the state's mark, the buttons that look like the main one, and what does not fit. */
export const FACTS = `(() => {
	const visible = (el) => !el.hidden && el.getClientRects().length > 0;
	const panel = ${one(END)} ?? ${one(LOGIN)};
	const inside = [...document.getElementById("accounts-body").querySelectorAll("*")].filter(visible);
	const name = (el) => el.getAttribute("data-part") ?? el.getAttribute("data-action") ?? el.className;
	const next = document.getElementById("setup-next");
	return {
		lang: document.documentElement.lang,
		stage: panel?.getAttribute("data-stage") ?? null,
		text: panel ? panel.innerText.replace(/\\s+/g, " ").trim().slice(0, 300) : null,
		mains: [...document.querySelectorAll("#accounts-body .update-run, #accounts-body .text-btn.primary, #setup-foot .update-run")].filter((el) => visible(el) && !el.disabled).map((el) => el.textContent.trim()),
		pageOverflow: document.documentElement.scrollWidth > innerWidth + 1,
		cut: inside.filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible").map(name),
		beyond: inside.filter((el) => { const r = el.getBoundingClientRect(); return r.right > innerWidth + 0.5 || r.left < -0.5; }).map(name),
		next: next && visible(next) ? !next.disabled : null,
	};
})()`;
/** Brings the provider's card into view: the whole card where it fits the window, else the start of its sign-in panel. */
export const focus = (provider: string) => `(() => { const card = ${one(row(provider))}; const panel = ${one(END)} ?? ${one(LOGIN)} ?? card; const fits = card.getBoundingClientRect().height <= innerHeight - 40; (fits ? card : panel).scrollIntoView({ block: fits ? "center" : "start" }); return true; })()`;
const stage = (name: string) => shown(`${LOGIN}[data-stage="${name}"]`);

export const open: Step = async (t) => {
	if (t.surface === "setup") await t.page.goto(`${t.web}/setup`);
	else {
		await t.page.goto(`${t.web}/`);
		// The page draws the button before it has read its language, and gives it its press only after that (web/app.js).
		await t.page.until("the settings button", `document.querySelector("#toggle-settings")?.onclick != null`, 30_000);
		// The way into the settings is not what these pictures are about. At 1440 the button moves while the lists of the menu arrive, so a
		// press at the place it had can miss; a click on the button itself cannot.
		await t.page.js(`document.querySelector("#toggle-settings").click(); true`);
		await t.page.until("the open settings", `document.querySelector("#settings")?.hidden === false`, 30_000);
		await t.page.js(`document.querySelector('#settings-nav [data-show-pane="accounts"]').click(); true`);
	}
	await t.page.until("the accounts section", shown(PRIMARY), 30_000);
};
const chain = (...steps: readonly Step[]): Step => async (t) => { for (const step of steps) await step(t); };
const having = (signedIn: readonly string[], login: Login | null = null): Step => async (t) => { t.script.signedIn = [...signedIn]; t.script.login = login; };
const until = (what: string, before: string, after: string): Step => async (t) => { await t.page.until(what, t.after ? after : before); };
/** A press on the provider's own button; the gateway then answers with `view`. */
const started = (provider: string, view: Login = VIEWS.starting(provider)): Step => async (t) => {
	t.script.next = view;
	await t.page.press(`${row(provider)} [data-action="sign-in"]`);
	await t.page.until("the sign-in panel", shown(LOGIN));
};
/** The gateway's view changes by itself; the page's next poll brings it. */
const brought = (view: Login | null): Step => async (t) => { t.script.login = view; };
const chosen = (label: string, view: Login): Step => async (t) => {
	t.script.next = view;
	await t.page.press(option(label));
};
const address = until("the sign-in address", `${shown(LINK)} && ${one(LINK)}.getAttribute("href") !== ""`, stage("open"));
/** A press on what opens the address. The build before the change shows nothing new after it. */
export const pressed: Step = async (t) => {
	await t.page.press(LINK);
	t.tabs.push(...await t.page.opened());
	if (t.after) await t.page.until("the waiting state", stage("waiting"));
};
const options = (label: string) => until(`the method ${label}`, shown(option(label)), shown(option(label)));
const ended = (kind: "done" | "failed") => until(`the end (${kind})`, shown(NOTE), shown(`${END}[data-stage="${kind}"]`));
const field = until("the field", shown(`${LOGIN} input`), shown(`${LOGIN} input`));

const claudeChoose = chain(open, started(CLAUDE), brought(VIEWS.claudeMethods), options("Browser login (default)"));
const claudeOpen = chain(claudeChoose, chosen("Browser login (default)", VIEWS.claudeBrowser), address);
const claudeWaiting = chain(claudeOpen, pressed);
const chatgptOpen = chain(open, started(CHATGPT), brought(VIEWS.chatgptBrowser), address);
const fails = (view: Login) => chain(claudeWaiting, brought(view), ended("failed"));

export const CASES: readonly Case[] = [
	{ id: "idle", provider: CLAUDE, settings: true, reach: open },
	{ id: "starting", provider: CLAUDE, reach: chain(open, started(CLAUDE)) },
	{ id: "choose-claude", provider: CLAUDE, settings: true, reach: claudeChoose },
	{ id: "open-claude", provider: CLAUDE, settings: true, reach: claudeOpen },
	{ id: "waiting-claude", provider: CLAUDE, settings: true, reach: claudeWaiting },
	{ id: "waiting-claude-reloaded", provider: CLAUDE, reach: chain(claudeWaiting, open, until("the panel after a reload", shown(LOGIN), stage("waiting"))) },
	{ id: "open-chatgpt", provider: CHATGPT, reach: chatgptOpen },
	{ id: "waiting-chatgpt", provider: CHATGPT, reach: chain(chatgptOpen, pressed) },
	{ id: "ask-code", provider: CLAUDE, reach: chain(claudeChoose, chosen("Copy code login (headless)", VIEWS.claudeCode), field) },
	{ id: "ask-name", provider: CLAUDE, reach: chain(having([CLAUDE]), open, started(CLAUDE, VIEWS.claudeName), field) },
	{ id: "ask-other", provider: CLAUDE, reach: chain(open, started(CLAUDE, VIEWS.confirm), until("the question", shown(`${LOGIN} [data-part="prompt-unsupported"]`), shown(`${LOGIN} [data-part="prompt-unsupported"]`))) },
	{ id: "done", provider: CLAUDE, settings: true, reach: chain(claudeWaiting, async (t) => { t.script.signedIn = [CLAUDE]; }, brought(VIEWS.done), ended("done")) },
	{ id: "done-returned", provider: CLAUDE, reach: chain(having([CLAUDE], VIEWS.done), open, until("the end after coming back", shown(`${row(CLAUDE)} [data-account]`), shown(`${END}[data-stage="done"]`))) },
	{ id: "failed-cancelled", provider: CLAUDE, settings: true, reach: chain(claudeWaiting, async (t) => { await t.page.press(`${LOGIN} [data-action="cancel-login"]`); }, ended("failed")) },
	{ id: "failed-deadline", provider: CLAUDE, reach: fails(VIEWS.deadline) },
	{ id: "failed-refused", provider: CLAUDE, reach: fails(VIEWS.refused) },
	{ id: "failed-interrupted", provider: CLAUDE, reach: fails(VIEWS.interrupted) },
	{ id: "failed-lost", provider: CLAUDE, reach: chain(claudeWaiting, brought(null), until("the panel to close", `!${shown(LOGIN)}`, shown(`${END}[data-stage="failed"]`))) },
	{ id: "failed-returned", provider: CLAUDE, reach: chain(having([], VIEWS.deadline), open, until("the end after coming back", shown(PRIMARY), shown(`${END}[data-stage="failed"]`))) },
];

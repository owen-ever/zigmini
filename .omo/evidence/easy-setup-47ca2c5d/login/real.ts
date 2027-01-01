// Work 47ca2c5d, lane "login": sign-ins through the gateway's own accounts service, the real bridge and engine, with the fake
// provider of test/fixtures/fake-oauth-provider.ts. Nothing of the accounts routes is scripted here: only the language setting
// still answers from the script. It shows what a scripted answer cannot: that the gateway keeps "opened" over a reload, that an
// end which came while the page was away is told once and not again, and that a sign-in ends as "Signed in" with the account
// listed. The fake provider's sign-in always ends with a pasted code, so waiting that turns to "Signed in" by itself is not
// shown here; it is shown with the scripted routes, and with a real account it was not run (no real sign-in in this work).
import { join } from "node:path";
import { FAKE_CODE, FAKE_OAUTH_PROVIDER } from "../../../../test/fixtures/fake-oauth-provider.ts";
import { DESKTOP, END, LINK, LOGIN, one, option, row, shown, type Tools } from "./cases.ts";
import type { World } from "./world.ts";

const OAUTH = row(FAKE_OAUTH_PROVIDER);
const PASTE = "Paste code login (headless)";
const LIST = "#accounts .accounts-other";
const stage = `${one(LOGIN)}?.getAttribute("data-stage") ?? null`;

async function until<T>(what: string, ms: number, probe: () => Promise<T | null | false | undefined>): Promise<T> {
	const end = Date.now() + ms;
	for (;;) {
		const value = await probe();
		if (value) return value;
		if (Date.now() > end) throw new Error(`timeout waiting for ${what}`);
		await Bun.sleep(100);
	}
}

export async function realSignIn(t: Tools, world: World, out: string): Promise<Record<string, unknown>> {
	const { page } = t;
	const checks: { name: string; pass: boolean; detail?: unknown }[] = [];
	const check = (name: string, pass: boolean, detail?: unknown) => {
		checks.push({ name, pass, ...(detail === undefined ? {} : { detail }) });
		console.log(`REAL_CHECK ${pass ? "pass" : "FAIL"} ${name}`);
	};
	const shot = (name: string) => page.shot(join(out, `real-${name}-1440-light-ko-after.png`));
	const setup = async () => {
		await page.goto(`${t.web}/setup`);
		await page.until("the accounts section", shown('#accounts [data-part="primary"]'), 30_000);
	};
	const toPaste = async () => {
		if (!(await page.js<boolean>(`${one(LIST)}.open`))) await page.press(`${LIST} > summary`);
		await page.press(`${OAUTH} [data-action="sign-in"]`);
		await page.until("the method question", shown(`${LOGIN} [data-option]`), 30_000);
		await page.press(option(PASTE));
		await page.until("the field for the code", shown(`${LOGIN} input`), 30_000);
	};
	const typed = async (text: string) => {
		await page.press(`${LOGIN} input`);
		await page.type(text);
	};
	await page.release();
	await page.hold(["/api/settings/language"], (request) => (request.method === "GET" ? { status: 200, body: { language: "ko" } } : "pass"));
	await page.view(DESKTOP);
	await page.scheme("light");
	let tabs: string[] = [];
	try {
	await setup();
	await page.press(`${LIST} > summary`);
	await page.press(`${OAUTH} [data-action="sign-in"]`);
	await page.until("the method question", shown(`${LOGIN} [data-option]`), 30_000);
	const asked = await page.js<Record<string, unknown>>(`({ stage: ${stage}, title: ${one(`${LOGIN} [data-part="prompt-title"]`)}?.textContent ?? null, options: [...document.querySelectorAll(${JSON.stringify(`${LOGIN} [data-option]`)})].map((el) => [el.textContent, el.className, el.getAttribute("data-recommended")]), linkShown: ${shown(LINK)} })`);
	check("a provider the page does not know asks the engine's own question with the engine's labels, recommends none, and shows no way to the address yet",
		asked.stage === "choose" && asked.title === "Select ZGW fake login method:" && JSON.stringify(asked.options) === JSON.stringify([["Browser login (default)", "text-btn", null], [PASTE, "text-btn", null]]) && asked.linkShown === false, asked);
	await page.js(`${one(LOGIN)}.scrollIntoView({ block: "center" }); true`);
	await shot("choose-unknown-provider");

	await page.press(option(PASTE));
	await page.until("the field for the code", shown(`${LOGIN} input`), 30_000);
	const open = await page.js<Record<string, unknown>>(`({ stage: ${stage}, link: ${one(LINK)}.className, href: ${one(LINK)}.getAttribute("href"), steps: ${one(`${LOGIN} [data-part="login-steps"]`)}.children.length, submit: ${one(`${LOGIN} [data-action="answer"]`)}.className })`);
	check("a code to paste beside an address: three steps, the link as the one main button, Submit plain", open.stage === "ask" && open.link === "update-run account-open" && String(open.href).startsWith("https://example.com/fake-login?state=") && open.steps === 3 && open.submit === "text-btn", open);
	await shot("ask-address-not-opened");

	await page.press(LINK);
	tabs = await page.opened();
	await page.until("the quiet link", `${one(LINK)}.getAttribute("data-i18n") === "accounts.login.openAgain"`);
	const marked = await until("the gateway's mark", 10_000, async () => ((await world.login())?.opened === true ? world.login() : null));
	const pressed = await page.js<Record<string, unknown>>(`({ stage: ${stage}, link: ${one(LINK)}.className, stepsHidden: ${one(`${LOGIN} [data-part="login-steps"]`)}.hidden, submit: ${one(`${LOGIN} [data-action="answer"]`)}.className })`);
	check("the press opens the address in one new tab, the gateway's own view says opened, and Submit becomes the way on", tabs.length === 1 && marked?.phase === "prompt" && pressed.link === "text-btn account-open" && pressed.stepsHidden === true && pressed.submit === "text-btn primary", { tabs, pressed });
	await shot("ask-address-opened");

	await setup();
	await page.until("the panel after a reload", shown(LOGIN), 30_000);
	const reloaded = await page.js<Record<string, unknown>>(`({ stage: ${stage}, listOpen: ${one(LIST)}.open, link: ${one(LINK)}.className, label: ${one(LINK)}.getAttribute("data-i18n"), stepsHidden: ${one(`${LOGIN} [data-part="login-steps"]`)}.hidden })`);
	check("after a reload the running sign-in is there again with its list open, and it still knows that the address was opened", reloaded.stage === "ask" && reloaded.listOpen === true && reloaded.link === "text-btn account-open" && reloaded.label === "accounts.login.openAgain" && reloaded.stepsHidden === true, reloaded);
	await page.js(`${one(LOGIN)}.scrollIntoView({ block: "center" }); true`);
	await shot("ask-after-reload");

	// No page is open when this sign-in ends: the page is left first, and the wrong code reaches the gateway from this script, as a
	// request of the Mac itself (the page's own answer could bring the end back with its reply, and the page would then show it).
	const question = (await world.login())?.prompt as { dialogId: string } | undefined;
	await page.leave();
	const sent = await fetch(`${t.web}/api/accounts/login/answer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ dialogId: question?.dialogId, value: "not-the-code" }), signal: AbortSignal.timeout(10_000) });
	const failed = await until("the gateway to end the sign-in", 30_000, async () => { const view = await world.login(); return view?.phase === "failed" ? view : null; });
	check("a wrong code ends the sign-in while no page is open, and no page has shown that end", sent.status === 200 && failed.error === "login_failed" && failed.seen === undefined, { answer: sent.status, phase: failed.phase, error: failed.error, message: failed.message, seen: failed.seen ?? null });
	await setup();
	await page.until("the end after coming back", shown(`${END}[data-stage="failed"]`), 30_000);
	const told = await page.js<Record<string, unknown>>(`({ line: ${one(`${END} [data-part="login-end-line"]`)}.textContent, buttons: [...${one(END)}.querySelectorAll("button")].map((el) => [el.getAttribute("data-action"), el.className]), listOpen: ${one(LIST)}.open, panels: document.querySelectorAll(${JSON.stringify(LOGIN)}).length })`);
	const seen = await until("the gateway to hear that the end was shown", 10_000, async () => ((await world.login())?.seen === true ? world.login() : null));
	check("the page that comes back tells the failure in one sentence with the engine's message and one button, and the gateway marks it seen",
		String(told.line).startsWith("로그인에 실패했습니다.") && String(told.line).includes("The pasted code was not accepted") && JSON.stringify(told.buttons) === JSON.stringify([["sign-in-again", "text-btn primary"]]) && told.listOpen === true && told.panels === 0 && seen?.seen === true, told);
	await page.js(`${one(END)}.scrollIntoView({ block: "center" }); true`);
	await shot("failed-told-after-coming-back");

	await setup();
	const again = await page.js<Record<string, unknown>>(`({ ends: document.querySelectorAll(${JSON.stringify(END)}).length, panels: document.querySelectorAll(${JSON.stringify(LOGIN)}).length })`);
	check("a second reload does not tell the same end again", again.ends === 0 && again.panels === 0, again);

	await toPaste();
	await typed(FAKE_CODE);
	await page.press(`${LOGIN} [data-action="answer"]`);
	await page.until("the end of the sign-in", shown(`${END}[data-stage="done"]`), 60_000);
	const done = await page.js<Record<string, unknown>>(`({ line: ${one(`${END} [data-part="login-end-line"]`)}.textContent, buttons: ${one(END)}.querySelectorAll("button").length, accounts: [...document.querySelectorAll(${JSON.stringify(`${OAUTH} [data-account]`)})].map((el) => el.getAttribute("data-account")), next: !document.getElementById("setup-next").disabled, skipHidden: document.getElementById("setup-skip").hidden, leaked: [document.documentElement.outerHTML, JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]), ...[...document.querySelectorAll("input, textarea")].map((el) => el.value)].some((text) => text.includes(${JSON.stringify(FAKE_CODE)})) })`);
	const finished = await until("the gateway's view of the end", 10_000, async () => { const view = await world.login(); return view?.phase === "done" && view.seen === true ? view : null; });
	check("the right code ends as Signed in with nothing to press, the account is listed, Next is the way on, and the code is nowhere in the page",
		done.line === "로그인됨" && done.buttons === 0 && JSON.stringify(done.accounts) === JSON.stringify(["default"]) && done.next === true && done.skipHidden === true && done.leaked === false && finished.phase === "done", { ...done, view: { phase: finished.phase, seen: finished.seen } });
	await page.js(`${one(END)}.scrollIntoView({ block: "center" }); true`);
	await shot("done-signed-in");

	await setup();
	const after = await page.js<Record<string, unknown>>(`({ ends: document.querySelectorAll(${JSON.stringify(END)}).length, accounts: document.querySelectorAll(${JSON.stringify(`${OAUTH} [data-account]`)}).length, next: !document.getElementById("setup-next").disabled })`);
	check("after a reload the end is not told again, the account stays listed and Next stays on", after.ends === 0 && after.accounts === 1 && after.next === true, after);

	await toPaste();
	await page.press(`${LOGIN} [data-action="cancel-login"]`);
	await page.until("the end of the cancelled sign-in", shown(`${END}[data-stage="failed"]`), 30_000);
	const cancelled = await page.js<Record<string, unknown>>(`({ line: ${one(`${END} [data-part="login-end-line"]`)}.textContent, buttons: [...${one(END)}.querySelectorAll("button")].map((el) => el.textContent) })`);
	check("Cancel ends the sign-in with one sentence and the one button to sign in again", cancelled.line === "로그인을 취소했습니다." && JSON.stringify(cancelled.buttons) === JSON.stringify(["다시 로그인"]), cancelled);
	await page.js(`${one(END)}.scrollIntoView({ block: "center" }); true`);
	await shot("cancelled");
	await page.press(`${END} [data-action="sign-in-again"]`);
	await page.until("the method question again", shown(`${LOGIN} [data-option]`), 30_000);
	check("Sign in again starts the sign-in anew", (await page.js(stage)) === "choose" && (await world.login())?.phase === "prompt");
	await page.press(`${LOGIN} [data-action="cancel-login"]`);
	await until("the gateway to end the last sign-in", 30_000, async () => ((await world.login())?.phase === "failed" ? true : null));
	} catch (error) {
		// The checks made so far stay in the record; what stopped the run is one more, failed.
		check(`the run went to its end (it stopped: ${String(error).slice(0, 200)})`, false);
	}
	return { pass: checks.every((entry) => entry.pass), checks, openedTabs: tabs };
}

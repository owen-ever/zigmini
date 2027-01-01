// Web onboarding todo 7 (plan web-onboarding-login): the "Model accounts" settings section of the web UI, over the
// gateway's accounts routes (src/accounts/api.ts). The rules are pure functions (which provider comes first, what an
// account may offer, what a running sign-in shows, which line a refusal gets); mountAccounts binds them to the page
// with the document, the fetches and the timer app.js hands in, so
// test/unit/accounts-web.test.ts and the mutation run drive everything without a browser.
// Work 47ca2c5d: a sign-in reads as a sequence a first-time user can follow. Its states (loginStage) are a method to choose, an
// address to open with one button, waiting with nothing to press, a question to answer, and an end that says "Signed in" or what
// happened. What the page did with the login (it opened the address, it showed the end) is kept by the gateway, not here.
// Hooks for a later guide (data attributes, stable): the button of each provider [data-provider] [data-action="sign-in"]; the
// recommended method [data-option][data-recommended]; the button that opens the provider's page [data-part="login-link"] (main in
// [data-part="login"][data-stage="open"], quiet in [data-stage="waiting"]); the waiting line [data-stage="waiting"]
// [data-part="login-line"]; the done line [data-part="login-end"][data-stage="done"] [data-part="login-end-line"]; the button to
// try again [data-action="sign-in-again"].
// Secrets: an API key or a pasted code lives only in its password field until it is sent; the field is emptied before the
// request leaves, and nothing here writes a value to browser storage, to an attribute or to a text node.
import { applyI18n, onLanguageChange, registerStrings, t } from "./i18n.js";
import strings from "./i18n/accounts.js";

registerStrings(strings);

export const ACCOUNTS_PATH = "/api/accounts";
export const ACCOUNTS_STATUS_PATH = "/api/accounts/status";
// The engine facts below repeat src/accounts/engine-methods.ts, which the page cannot import; the guards hold them equal.
export const CLAUDE_PROVIDER = "anthropic-subscription";
export const CHATGPT_PROVIDER = "chatgpt-subscription";
/** Plan IS-4: shown first, in this order; every other provider follows in the engine's own order under "Other providers". */
export const PRIMARY_PROVIDERS = Object.freeze([CLAUDE_PROVIDER, CHATGPT_PROVIDER]);
/** Plan D5: the ChatGPT method that ends in a device user code, which the engine does not send to the gateway. */
export const DEVICE_CODE_LABEL = "Device code login (headless)";
/** The start of the engine's question for the name of another Claude account. */
export const ACCOUNT_NAME_PROMPT_PREFIX = "Name for this account (existing: ";
/** Bug 620: the gateway's name for the Claude Browser login method in a login view (`method`). */
export const CLAUDE_BROWSER_METHOD = "browser";
/**
 * Work 47ca2c5d: the sign-in methods the page names itself, by the engine's label (src/accounts/engine-methods.ts
 * CLAUDE_LOGIN_METHODS). `key` leads to the name and the reason of the dictionary (accounts.method.<key>), and the method that
 * ends in the browser is the recommended one. Every other option, and every option of another provider, stays as the engine sends it.
 */
export const CLAUDE_METHODS = Object.freeze({
	"Browser login (default)": Object.freeze({ key: "browser", recommended: true }),
	"Copy code login (headless)": Object.freeze({ key: "code", recommended: false }),
});
/**
 * How often a running sign-in is read again. Cause: the gateway never publishes a sign-in's address, prompts or end
 * (plan: only the surface that started it may read them, by polling GET /api/accounts/login), so the page has no event
 * to wait on. One second is the step the access restart poll already uses (web/app.js ACCESS_POLL_MS).
 */
export const LOGIN_POLL_MS = 1_000;

const RUNNING = ["starting", "url", "prompt"];
const LOGIN_FAILURES = ["unsafe_url", "deadline", "cancelled", "login_failed", "engine_error"];
/** The first line of each state of a sign-in that is neither a method to choose nor a failure. */
const STAGE_LINES = {
	starting: "accounts.login.starting", ask: "accounts.login.prompt", other: "accounts.login.prompt", open: "accounts.login.open", waiting: "accounts.login.waiting",
	done: "accounts.login.done",
};
/** Refusals whose `message` is a field name or a reason word, so the page writes the sentence. */
const REFUSALS = ["accounts_busy", "login_in_progress", "prompt_gone", "invalid_answer", "key_rejected", "test_unsupported", "engine_not_ready"];
const HELPER_BRANDS = { [CLAUDE_PROVIDER]: "claude", [CHATGPT_PROVIDER]: "chatgpt" };

/** One request as `{ status, body }`; a lost connection is status 0. */
export async function ask(send, path, init) {
	try {
		const res = await send(path, init);
		return { status: res.status, body: await res.json().catch(() => null) };
	} catch {
		return { status: 0, body: null };
	}
}

/** True while the gateway still runs the sign-in; the page polls exactly that long. */
export function loginRunning(login) {
	return RUNNING.includes(login?.phase);
}

/** Plan D5: a method only the terminal can finish until the engine sends the device user code. */
export function terminalOnlyOption(provider, label) {
	return provider === CHATGPT_PROVIDER && label === DEVICE_CODE_LABEL;
}

/**
 * One row per provider. The engine lists a provider once per sign-in kind (OAuth, API key); the page shows it once with
 * both ways. `state` comes from the status read; without one a configured provider counts as signed in.
 */
export function providerRows(listing, status) {
	const states = new Map((status?.providers ?? []).map((entry) => [entry.id, entry.state]));
	const rows = new Map();
	for (const entry of listing?.providers ?? []) {
		const row = rows.get(entry.id) ?? {
			id: entry.id, name: entry.name, primary: PRIMARY_PROVIDERS.includes(entry.id), signIn: false, key: false, keyHint: null, configured: false,
			deviceCodeOnly: entry.deviceCodeOnly, state: "none", accounts: [],
		};
		if (entry.authType === "oauth") {
			row.signIn = true;
			row.accounts = entry.accounts;
		}
		if (entry.authType === "api_key") {
			row.key = true;
			row.keyHint = entry.keyHint ?? null;
		}
		if (entry.configured) row.configured = true;
		row.state = states.get(entry.id) ?? (row.configured ? "ok" : "none");
		rows.set(entry.id, row);
	}
	return [...rows.values()];
}

/** Claude and ChatGPT first, in that order; the rest keeps the engine's order. */
export function providerGroups(rows) {
	return {
		primary: PRIMARY_PROVIDERS.flatMap((id) => rows.filter((row) => row.id === id)),
		other: rows.filter((row) => !row.primary),
	};
}

/** The accounts the engine stores. An environment account belongs to its variable: no order, no pin, no removal (plan G33). */
function storedNames(provider) {
	return provider.accounts.filter((account) => account.source !== "env").map((account) => account.name);
}

function needsSignIn(account) {
	return account.signIn === "needs_sign_in" || account.signedOut === true;
}

/** What one account shows and offers. The gateway says which account can be tested (src/accounts/service.ts accountCanTest). */
export function accountRows(provider) {
	const stored = storedNames(provider);
	return provider.accounts.map((account) => {
		const at = stored.indexOf(account.name);
		return {
			name: account.name, pinned: account.pinned, readOnly: account.source === "env", needsSignIn: needsSignIn(account),
			blocked: account.blocked === true ? account.blockedReason ?? "" : null, unused: account.unused === true,
			canTest: account.canTest,
			canUp: at > 0, canDown: at >= 0 && at < stored.length - 1,
			...(account.oneMoreSignIn === true ? { oneMore: true } : {}),
		};
	});
}

/** Improvement 1061: signed in, but every account it could use still needs one more sign-in before GPT answers. A key answers without one. */
function waitsForOneMore(row) {
	const usable = accountRows(row).filter((account) => !account.unused && !account.needsSignIn);
	return row.keyHint === null && usable.length > 0 && usable.every((account) => account.oneMore === true);
}

/** The status as the page goes by it: a provider that waits for one more sign-in does not make zigmini ready, so /setup does not go on as if it answered. */
export function answeringStatus(status, rows) {
	const waiting = rows.filter(waitsForOneMore).map((row) => row.id);
	if (waiting.length === 0) return status;
	const providers = status.providers.map((entry) => waiting.includes(entry.id) ? { ...entry, state: "needs_attention" } : entry);
	return { ...status, providers, ready: providers.some((entry) => entry.state === "ok") };
}

/** The stored accounts' order after `name` moved one place up (-1) or down (1): the body of POST /api/accounts/order. */
export function movedNames(provider, name, delta) {
	const names = storedNames(provider);
	const at = names.indexOf(name);
	[names[at], names[at + delta]] = [names[at + delta], names[at]];
	return names;
}

/**
 * True when removing this account (name null: the provider's key) leaves nothing that can answer. Usable are the used
 * accounts of the providers the status calls "ok"; such a provider without an account is usable through its key.
 */
export function lastUsable(rows, provider, name) {
	const usable = rows.filter((row) => row.state === "ok").flatMap((row) => {
		const names = row.accounts.filter((account) => account.unused !== true).map((account) => account.name);
		return names.length === 0 ? [`${row.id}/`] : names.map((used) => `${row.id}/${used}`);
	});
	return usable.length === 1 && usable[0] === `${provider}/${name ?? ""}`;
}

/** The engine's question for the name of another Claude account: the one typed answer that is neither a code nor a key. */
function namePrompt(provider, prompt) {
	return provider === CLAUDE_PROVIDER && prompt.title.startsWith(ACCOUNT_NAME_PROMPT_PREFIX);
}

/**
 * Plan G36: the engine's typed prompts stay verbatim; only Claude and ChatGPT get a helper line under them. A method question
 * gets none: each method the page knows says itself why to take it (work 47ca2c5d).
 */
function helperKey(provider, prompt) {
	const brand = HELPER_BRANDS[provider];
	if (brand === undefined || prompt.method === "select") return null;
	return namePrompt(provider, prompt) ? "accounts.helper.claude.name" : `accounts.helper.${brand}.paste`;
}

/**
 * A sign-in that ends when the user approves at its address: the engine hears of the approval by itself, and the typed prompt it
 * still opens is only a spare way, which it closes itself at the end. Bug 620: a Claude Browser login (oauth-login.js
 * signInThroughCli). Work 47ca2c5d: a ChatGPT sign-in once it has its address (pi-ai auth/oauth waitForCallbackOrManualInput, "or
 * paste the redirect URL"); the gateway takes no device-code sign-in, so no other kind of it gets an address.
 */
function browserLogin(login) {
	if (login.provider === CLAUDE_PROVIDER) return login.method === CLAUDE_BROWSER_METHOD;
	return login.provider === CHATGPT_PROVIDER && typeof login.url === "string";
}

/** The spare prompt of such a sign-in: any typed prompt but the account name, which the user answers before the method. */
function sparePrompt(login, prompt) {
	return browserLogin(login) && prompt.method === "input" && !namePrompt(login.provider, prompt);
}

function methodOf(provider, label) {
	return provider === CLAUDE_PROVIDER && Object.hasOwn(CLAUDE_METHODS, label) ? CLAUDE_METHODS[label] : null;
}

/** One option of a method question: the engine's label, which is also the answer, with the page's own name and reason where it has them. */
function optionView(provider, label) {
	const method = methodOf(provider, label);
	return {
		label, name: method === null ? null : `accounts.method.${method.key}`, reason: method === null ? null : `accounts.method.${method.key}.reason`,
		recommended: method !== null && method.recommended, terminalOnly: terminalOnlyOption(provider, label),
	};
}

function promptView(login, prompt) {
	const options = (prompt.options ?? []).map((label) => optionView(login.provider, label));
	return {
		dialogId: prompt.dialogId, title: prompt.title, message: prompt.message ?? null, placeholder: prompt.placeholder ?? null,
		kind: prompt.method === "select" ? "select" : prompt.method === "input" || prompt.method === "editor" ? "input" : "other",
		// The recommended method comes first; the others keep the engine's order.
		options: [...options].sort((a, b) => Number(b.recommended) - Number(a.recommended)),
		// The page asks a method question in its own words only when it names every method of it.
		known: options.length > 0 && options.every((option) => option.name !== null),
		helper: helperKey(login.provider, prompt),
		// What is typed stays hidden (it may be a code or a key), except an account name, which the user has to read.
		masked: !namePrompt(login.provider, prompt),
		spare: sparePrompt(login, prompt),
	};
}

/**
 * Work 47ca2c5d: the state a sign-in shows. A question the user has to answer comes first. Without one the address is still to be
 * opened, or, once the starter pressed it (`opened` of the gateway's view), waited on.
 */
function loginStage(login, prompt, link) {
	if (login.phase === "done") return "done";
	if (!loginRunning(login)) return "failed";
	if (prompt !== null && !prompt.spare) return prompt.kind === "select" ? "choose" : prompt.kind === "input" ? "ask" : "other";
	if (link === null) return "starting";
	return login.opened === true ? "waiting" : "open";
}

/**
 * The numbered steps of a state, as dictionary keys: three that end in waiting for an address to open, and three that end in the
 * answer while a question stands beside an address not yet opened.
 */
function loginSteps(stage, link, opened) {
	if (stage === "open") return ["accounts.login.step.press", "accounts.login.step.approve", "accounts.login.step.wait"];
	if (stage === "ask" && link !== null && !opened) return ["accounts.login.step.press", "accounts.login.step.signIn", "accounts.login.step.answer"];
	return [];
}

function loginLine(login, stage, known) {
	if (stage === "choose") return t(known ? "accounts.login.choose" : "accounts.login.prompt");
	if (stage !== "failed") return t(STAGE_LINES[stage]);
	if (login.phase === "interrupted") return t("accounts.login.interrupted");
	const line = LOGIN_FAILURES.includes(login.error) ? t(`accounts.login.failed.${login.error}`) : t("accounts.login.failed.other", { code: login.error });
	return login.message === undefined ? line : `${line} ${login.message}`;
}

/**
 * What the page shows for the gateway's login view. The address becomes a link only when it is https (the gateway already
 * ends a login with any other address; the page does not depend on that for what it puts into an href).
 */
export function loginPanel(login) {
	if (login === null) return null;
	const link = login.url?.startsWith("https://") ? login.url : null;
	const asked = login.prompt ?? null;
	const prompt = asked === null ? null : promptView(login, asked);
	const stage = loginStage(login, prompt, link);
	const opened = login.opened === true;
	return {
		provider: login.provider, phase: login.phase, running: loginRunning(login), stage, link, opened, steps: loginSteps(stage, link, opened),
		progress: login.progress ?? null, prompt,
		line: loginLine(login, stage, prompt !== null && prompt.known), error: stage === "failed",
	};
}

/** The line for a refused or lost request. The gateway's own bilingual sentence is kept where it wrote one. */
export function failureLine(status, body) {
	if (status === 0) return t("accounts.error.network");
	if (REFUSALS.includes(body?.error)) return t(`accounts.error.${body.error}`);
	if (body?.error === "engine_error") return t("accounts.error.engine_error", { message: body.message ?? "" });
	if (typeof body?.message === "string" && body.message !== "") return body.message;
	return t("accounts.error.http", { status });
}

/**
 * The settings section. `deps.request` sends with the page's owner proof (the accounts routes are the Mac's);
 * `deps.fetch` is the plain fetch for the status every caller may read. `deps.onStatus` gets each status the section
 * reads (the setup steps follow it). `deps.copy` puts a text on the clipboard and says whether that worked.
 */
export function mountAccounts(deps) {
	const doc = deps.document;
	// `ended` is the sign-in that is over and still told on the page; `pressed` the address the user opened from this page.
	const s = { mode: "idle", rows: [], status: null, failure: null, login: null, watching: false, ended: null, pressed: null, timer: null, busy: false, confirm: null, notes: new Map(), keys: new Map() };
	// Bug 758: the command that starts this Mac's engine in a terminal, read once when a help block first opens; `failed` is a refused or lost read.
	const terminal = { command: null, failed: null, reading: false };
	/** The help blocks: one per provider, "login" for the option of a running sign-in, "unsupported" for an engine without the sign-in commands. */
	const helps = new Map();

	function make(tag, className, text) {
		const node = doc.createElement(tag);
		if (className) node.className = className;
		if (text !== undefined) node.textContent = text;
		return node;
	}

	function part(node, name) {
		node.setAttribute("data-part", name);
		return node;
	}

	/**
	 * Bug 769: a text of the page on a node that lives across redraws (a question of the sign-in, an open key form). The node
	 * carries its key (data-i18n) and every redraw writes the text again (render), so it follows a language change.
	 */
	function say(node, key) {
		node.setAttribute("data-i18n", key);
		node.textContent = t(key);
		return node;
	}

	function button(action, label, className = "text-btn") {
		const node = make("button", className, label);
		node.type = "button";
		node.setAttribute("data-action", action);
		node.disabled = s.busy;
		return node;
	}

	/**
	 * The info icon of the settings switches: its tip is the full explanation (web/tooltip.js shows only data-tip-keep tips).
	 * Bug 769: the tip and the name carry their keys like say, because the icon beside a sign-in method lives as long as the question.
	 */
	function infoTip(key) {
		const node = make("button", "info-tip", "i");
		node.type = "button";
		node.setAttribute("data-tip-keep", "");
		node.setAttribute("data-i18n-tip", key);
		node.setAttribute("data-tip", t(key));
		node.setAttribute("data-i18n-attr", "aria-label:accounts.details");
		node.setAttribute("aria-label", t("accounts.details"));
		return node;
	}

	/** A typed field. Its name is the caller's: the engine's title, set once, or a text of the page that each draw writes. */
	function field(masked = true) {
		const input = make("input", "access-input");
		input.type = "password";
		if (!masked) input.type = "text";
		input.setAttribute("autocomplete", "off");
		input.spellcheck = false;
		return input;
	}

	// These nodes live across redraws: "Other providers" keeps its open state, and a field keeps what the user types.
	const other = part(make("details", "accounts-other"), "other");
	// The running sign-in, top to bottom: the line of its state, the numbered steps, what to know while it waits, the one button that
	// opens the address, the engine's progress line, the question to answer, the fold with the ways for when the button does not do it
	// (the address itself and the spare prompt), and Cancel.
	const login = {
		el: part(make("div", "update-ask account-login"), "login"), line: part(make("p", "update-line"), "login-line"), steps: part(make("ol", "account-steps"), "login-steps"),
		wait: part(say(make("p", "update-note"), "accounts.login.waiting.note"), "login-wait"), link: part(make("a", "update-run account-open"), "login-link"),
		progress: part(make("p", "update-note"), "login-progress"), box: make("div", "account-prompt"), more: part(make("details", "account-spare"), "login-more"),
		address: part(make("a", "update-link"), "login-address"), spare: make("div", "account-prompt"), cancel: null, submit: null, shown: undefined, stepKeys: "", controls: [],
	};
	for (const link of [login.link, login.address]) {
		link.setAttribute("target", "_blank");
		link.setAttribute("rel", "noopener noreferrer");
		link.onclick = () => opened();
	}
	login.more.append(say(make("summary"), "accounts.login.more"), part(say(make("p", "update-note"), "accounts.login.address"), "login-address-note"), login.address, login.spare);

	const post = (path, body) => ask(deps.request, `${ACCOUNTS_PATH}${path}`,
		{ method: "POST", ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });

	/** A result line under a provider. Bug 769: `text` makes the line at each draw, so it follows a language change. */
	function note(provider, text, error) {
		s.notes.set(provider, { text, error });
	}

	/** Where a control of the section is: its provider, its account (if any) and its action. */
	function place(node) {
		return [node.closest("[data-provider]")?.getAttribute("data-provider"), node.closest("[data-account]")?.getAttribute("data-account"), node.getAttribute("data-action")].join("\n");
	}

	/**
	 * One request at a time: the controls are off while it runs, and a press that still arrives is dropped. Switching the
	 * controls off takes the focus from the pressed one, so the control at the same place gets it back afterwards.
	 */
	async function act(run) {
		if (s.busy) return;
		const active = doc.activeElement;
		const from = active?.getAttribute("data-action") ? place(active) : null;
		s.busy = true;
		// The end of the last sign-in has been read: the next thing the user does takes it off the page.
		s.ended = null;
		render();
		try {
			await run();
		} finally {
			s.busy = false;
			render();
			if (from !== null) [...deps.body.querySelectorAll("[data-action]")].find((node) => place(node) === from)?.focus();
		}
	}

	function schedule() {
		if (s.timer === null) s.timer = deps.setTimeout(poll, LOGIN_POLL_MS);
	}

	function stopWatching() {
		s.watching = false;
		s.login = null;
		s.pressed = null;
		// The question's nodes go with the login: a field that held a code is not kept.
		login.shown = undefined;
		login.controls = [];
		login.submit = null;
		login.box.replaceChildren();
		login.spare.replaceChildren();
		if (s.timer !== null) deps.clearTimeout(s.timer);
		s.timer = null;
	}

	/** The end of a sign-in stays on the page (endView). The gateway hears that a page showed it, so no page shows it a second time. */
	async function showEnd(view) {
		s.ended = view;
		if (view.seen !== true) await post("/login/seen");
	}

	/**
	 * A login view from any answer. While it runs the page polls; its end is told on the page and the list is read again.
	 * Work 47ca2c5d: an end that came while no page looked (the page was away, or loading again) is told once too, by the first page
	 * that reads it; an end that a page has shown (`seen`) is not told again.
	 */
	async function acceptLogin(view) {
		if (loginRunning(view)) {
			// A view that left the gateway before it heard of the press must not take the page back to "open the address".
			s.login = view.url !== undefined && view.url === s.pressed ? { ...view, opened: true } : view;
			s.ended = null;
			s.watching = true;
			schedule();
			return;
		}
		if (s.watching) {
			const last = s.login;
			stopWatching();
			// Without a view the gateway has no login any more: it restarted and lost the one this page watched.
			await showEnd(view ?? { provider: last.provider, phase: "interrupted", ...(last.slotId === undefined ? {} : { slotId: last.slotId }), seen: true });
			await load();
			return;
		}
		if (view !== null && view.seen !== true && s.ended === null) await showEnd(view);
	}

	/**
	 * The press that opens the sign-in address: the browser follows the link, and the page waits from now on. The gateway is told
	 * once, so a page that loads again waits too. Opening the page again is the link alone: it sends nothing and starts nothing.
	 */
	async function opened() {
		const url = s.login?.url;
		if (url === undefined || s.login.opened === true) return;
		s.pressed = url;
		s.login = { ...s.login, opened: true };
		loginView();
		await post("/login/opened");
	}

	async function poll() {
		s.timer = null;
		const reply = await ask(deps.request, `${ACCOUNTS_PATH}/login`);
		if (reply.status !== 200) return schedule();
		await acceptLogin(reply.body.login);
		// A running sign-in is updated in place: a redraw of the section would take the focus out of the field being typed in.
		if (s.login === null) render();
		else loginView();
	}

	async function loginReply(provider, reply) {
		if (reply.status !== 200) return note(provider, () => failureLine(reply.status, reply.body), true);
		// The gateway took it: an earlier refusal of this provider is over.
		s.notes.delete(provider);
		await acceptLogin(reply.body.login);
	}

	/** After a change the gateway accepted, the list is read again; a refusal shows its reason under the provider. */
	async function changed(provider, reply) {
		if (reply.status !== 200) return note(provider, () => failureLine(reply.status, reply.body), true);
		await load();
	}

	// A sign-in again names the account (`slotId`); without it the engine adds a new account.
	const signIn = (provider, slotId, oneMore) => act(async () => loginReply(provider, await post("/login", { provider, slotId, oneMore })));
	const answer = (dialogId, value) => act(async () => loginReply(s.login.provider, await post("/login/answer", { dialogId, value })));
	const cancel = () => act(async () => loginReply(s.login.provider, await post("/login/cancel")));
	const change = (provider, path, body) => act(async () => changed(provider, await post(path, body)));

	const saveKey = (provider, key) => act(async () => {
		const reply = await post("/key", { provider, key });
		if (reply.status !== 200) return note(provider, () => failureLine(reply.status, reply.body), true);
		s.keys.delete(provider);
		note(provider, () => t("accounts.key.saved", { hint: reply.body.keyHint }), false);
		await load();
	});

	/** `name` null removes the provider's key (the engine's logout); else one stored account. */
	const remove = (provider, name) => act(async () => {
		s.confirm = null;
		const reply = name === null ? await post("/logout", { provider }) : await post("/remove", { provider, name });
		if (reply.status !== 200) return note(provider, () => failureLine(reply.status, reply.body), true);
		note(provider, () => name === null ? t("accounts.key.removed") : t("accounts.removed", { name }), false);
		await load();
	});

	const test = (provider, name) => act(async () => {
		const reply = await post("/test", { provider, name });
		if (reply.status !== 200) return note(provider, () => failureLine(reply.status, reply.body), true);
		const check = reply.body.check ?? {};
		note(provider, () => t("accounts.test.result", { name, outcome: [check.outcome, check.reason].filter(Boolean).join(" \u00b7 ") }), false);
		await load();
	});

	function show(mode) {
		s.mode = mode;
		render();
	}

	function fail(reply) {
		s.failure = reply;
		show("failed");
	}

	async function load() {
		if (s.mode === "idle") show("loading");
		const [read, list] = await Promise.all([ask(deps.fetch, ACCOUNTS_STATUS_PATH), ask(deps.request, ACCOUNTS_PATH)]);
		if (read.status !== 200) return fail(read);
		const rows = list.status === 200 ? providerRows(list.body, read.body) : [];
		s.status = answeringStatus(read.body, rows);
		deps.onStatus(s.status);
		if (s.status.unsupported) {
			const reading = readCommand();
			show("unsupported");
			return reading;
		}
		// The listing is the Mac's (src/owner-guard.ts): a page opened through a front host gets the status alone (plan D6).
		if (list.status === 403 && list.body?.code === "mac_only") return show("status");
		if (list.status !== 200) return fail(list);
		s.rows = rows;
		s.mode = "full";
		await acceptLogin(list.body.login);
		reveal();
		render();
	}

	/** A sign-in of a provider under "Other providers", or its end, must not stand in a closed list: a page that loads again would hide it. */
	function reveal() {
		const shown = s.login?.provider ?? s.ended?.provider;
		if (providerGroups(s.rows).other.some((row) => row.id === shown)) other.open = true;
	}

	/** The accounts changed on the gateway. While a change of this page runs, that change reads the list itself. */
	async function reload() {
		if (!s.busy) await load();
	}

	/** Opening the settings: earlier result lines are gone, the list is current. */
	async function start() {
		s.notes.clear();
		for (const help of helps.values()) help.copied = null;
		await load();
	}

	function askRemove(provider, name) {
		s.confirm = { provider, name };
		render();
		s.keep.focus();
	}

	function openKey(row) {
		if (s.keys.has(row.id)) return;
		const input = field();
		const form = part(make("form", "access-form account-key"), "key-form");
		const save = say(button("save-key"), "accounts.key.save");
		save.type = "submit";
		const close = say(button("close-key"), "accounts.key.cancel");
		close.onclick = () => {
			s.keys.delete(row.id);
			render();
		};
		form.onsubmit = (ev) => {
			ev.preventDefault();
			const key = input.value.trim();
			input.value = "";
			if (key === "") return;
			return saveKey(row.id, key);
		};
		form.append(input, save, close);
		s.keys.set(row.id, { form, input, controls: [save, close] });
		render();
	}

	async function readCommand() {
		if (terminal.command !== null || terminal.reading) return;
		terminal.failed = null;
		terminal.reading = true;
		const reply = await ask(deps.request, `${ACCOUNTS_PATH}/terminal`);
		terminal.reading = false;
		if (reply.status === 200) terminal.command = reply.body.command;
		else terminal.failed = reply;
		// Only the open blocks are drawn again: a redraw of the section would take the focus out of a field being typed in.
		drawHelps();
	}

	/** The command with its copy button, or what stands in its place until it is there. */
	function commandNodes(help) {
		if (terminal.failed !== null) {
			const line = part(make("p", "enroll-message error", failureLine(terminal.failed.status, terminal.failed.body)), "terminal-failure");
			line.setAttribute("role", "status");
			return [line];
		}
		if (terminal.command === null) return [part(make("p", "update-note", t("accounts.loading")), "terminal-loading")];
		const nodes = [part(make("pre", "update-ask-text", terminal.command), "terminal-command"), help.copy];
		if (help.copied === null) return nodes;
		const line = part(make("p", help.copied ? "enroll-message" : "enroll-message error", t(help.copied ? "accounts.terminal.copied" : "accounts.terminal.copyFailed")), "terminal-copied");
		line.setAttribute("role", "status");
		return [...nodes, line];
	}

	function drawHelp(help) {
		help.toggle.textContent = [help.option, t("accounts.terminalOnly")].filter(Boolean).join(" \u00b7 ");
		help.toggle.setAttribute("aria-expanded", String(help.open));
		help.toggle.disabled = s.busy;
		help.copy.textContent = t("accounts.terminal.copy");
		help.copy.disabled = s.busy;
		if (!help.open) return help.place.replaceChildren();
		const block = part(make("div", "account-prompt"), "terminal-help");
		block.append(part(make("p", "update-note", t("accounts.terminal.steps")), "terminal-steps"), ...commandNodes(help));
		if (help.key) block.append(part(make("p", "update-note", t("accounts.terminal.key")), "terminal-key"));
		help.place.replaceChildren(block);
	}

	function drawHelps() {
		for (const help of helps.values()) drawHelp(help);
	}

	/**
	 * The help for a sign-in only the terminal can finish. Its toggle, its copy button and its place live across redraws, so an
	 * open block stays open and a focus on one of the buttons stays there. `option` is the engine's label of a sign-in method.
	 */
	function newHelp(id, option, className) {
		const help = { open: false, key: false, copied: null, option, toggle: button("terminal-only", "", className), copy: button("copy-command", ""), place: make("div", "account-prompt") };
		help.toggle.onclick = () => {
			help.open = !help.open;
			help.copied = null;
			const read = help.open ? readCommand() : undefined;
			render();
			return read;
		};
		help.copy.onclick = async () => {
			help.copied = await deps.copy(terminal.command);
			render();
		};
		helps.set(id, help);
		// A poll that brings the question draws the sign-in alone, without render().
		drawHelp(help);
		return help;
	}

	/** A sign-in only the terminal can finish and the icon that says why, as one group: a narrow row never parts them. */
	function terminalOnly(control) {
		const group = make("span", "account-off");
		group.append(control, infoTip("accounts.terminalOnly.tip"));
		return group;
	}

	/**
	 * The methods of a sign-in as a list: each is a button, with its reason under it where the page knows the method.
	 * Work 47ca2c5d: the recommended one is the main button and says so in a word; the choice stays the user's.
	 */
	function methodList(prompt) {
		const list = part(make("ul", "account-methods"), "methods");
		for (const option of prompt.options) {
			const item = make("li", "account-method");
			list.append(item);
			if (option.terminalOnly) {
				// It sends no answer: a press opens the help under it.
				const help = newHelp("login", option.label, "text-btn");
				help.toggle.setAttribute("data-option", option.label);
				item.append(terminalOnly(help.toggle), help.place);
				continue;
			}
			const pick = make("button", option.recommended ? "update-run" : "text-btn", option.label);
			if (option.name !== null) say(pick, option.name);
			pick.type = "button";
			pick.setAttribute("data-option", option.label);
			pick.onclick = () => answer(prompt.dialogId, option.label);
			login.controls.push(pick);
			item.append(pick);
			if (option.recommended) {
				pick.setAttribute("data-recommended", "true");
				item.append(part(say(make("span", "account-recommended"), "accounts.login.recommended"), "recommended"));
			}
			if (option.reason !== null) item.append(part(say(make("p", "update-note"), option.reason), "method-reason"));
		}
		return list;
	}

	/**
	 * Every typed answer may be a code or a key (the gateway marks them all secret): a password field, emptied before the request.
	 * The name of another Claude account is the exception: it is shown as typed, and emptied the same way.
	 */
	function promptForm(prompt) {
		const input = field(prompt.masked);
		input.setAttribute("aria-label", prompt.title);
		input.placeholder = prompt.placeholder ?? "";
		const form = part(make("form", "access-form"), "prompt-form");
		const send = say(button("answer"), "accounts.login.submit");
		send.type = "submit";
		form.onsubmit = (ev) => {
			ev.preventDefault();
			const value = input.value;
			input.value = "";
			return answer(prompt.dialogId, value);
		};
		form.append(input, send);
		login.controls.push(send);
		login.submit = send;
		return form;
	}

	function promptNodes(prompt) {
		// A method question whose every method the page names is asked in the page's own words: the line of the state.
		const nodes = prompt.known ? [] : [part(make("p", "update-line", prompt.title), "prompt-title")];
		if (prompt.message !== null) nodes.push(part(make("p", "update-note", prompt.message), "prompt-message"));
		if (prompt.helper !== null) nodes.push(part(say(make("p", "update-note account-helper"), prompt.helper), "prompt-helper"));
		if (prompt.kind === "select") nodes.push(methodList(prompt));
		else if (prompt.kind === "input") nodes.push(promptForm(prompt));
		else nodes.push(part(say(make("p", "update-note"), "accounts.login.unsupportedPrompt"), "prompt-unsupported"));
		// Bug 620: the approval at the address ends such a sign-in; its typed prompt waits in the fold, for when it does not.
		return prompt.spare ? [part(say(make("p", "update-note"), "accounts.login.spare"), "login-spare-note"), ...nodes] : nodes;
	}

	/** The running sign-in, updated in place: the question's nodes are rebuilt only when the question changes. */
	function loginView() {
		const view = loginPanel(s.login);
		// The way to the address stands where there is something to open: not before a method is chosen.
		const linked = view.link !== null && view.stage !== "choose" && view.stage !== "other";
		const asking = view.prompt !== null && !view.prompt.spare;
		login.el.setAttribute("data-stage", view.stage);
		login.line.textContent = view.line;
		login.line.classList.toggle("account-turning", view.stage === "starting" || view.stage === "waiting");
		if (login.stepKeys !== view.steps.join(" ")) {
			login.stepKeys = view.steps.join(" ");
			login.steps.replaceChildren(...view.steps.map((key) => say(make("li"), key)));
		}
		login.steps.hidden = view.steps.length === 0;
		login.wait.hidden = view.stage !== "waiting";
		// One button opens the address. Once it was pressed it steps back: the user waits, and may open the page again.
		say(login.link, view.opened ? "accounts.login.openAgain" : "accounts.login.openPage");
		login.link.className = view.opened ? "text-btn account-open" : "update-run account-open";
		for (const link of [login.link, login.address]) link.setAttribute("href", view.link ?? "");
		login.address.textContent = view.link ?? "";
		login.link.hidden = !linked;
		login.more.hidden = !linked;
		login.progress.textContent = view.progress ?? "";
		login.progress.hidden = view.progress === null;
		const shown = view.prompt === null ? null : `${view.prompt.dialogId} ${view.prompt.spare}`;
		if (login.shown !== shown) {
			login.shown = shown;
			login.controls = [];
			login.submit = null;
			const nodes = view.prompt === null ? [] : promptNodes(view.prompt);
			login.box.replaceChildren(...(asking ? nodes : []));
			login.spare.replaceChildren(...(asking ? [] : nodes));
		}
		// The answer is the way on once nothing is left to open.
		if (login.submit !== null) login.submit.className = asking && (view.link === null || view.opened) ? "text-btn primary" : "text-btn";
		for (const control of login.controls) control.disabled = s.busy;
		if (login.cancel === null) {
			login.cancel = say(button("cancel-login"), "accounts.login.cancel");
			login.cancel.onclick = () => cancel();
			login.el.append(login.line, login.steps, login.wait, login.link, login.progress, login.box, login.more, login.cancel);
		}
		login.cancel.disabled = s.busy;
		return login.el;
	}

	/** The account of this sign-in still needs one more, and its own button for that stands above (oneMoreBox). */
	function hasOneMore(ended) {
		return s.rows.some((row) => row.id === ended.provider && accountRows(row).some((account) => account.oneMore === true && account.name === ended.slotId));
	}

	/**
	 * The end of a sign-in: "Signed in", or one sentence that says what happened with the one button that starts it again. An account that
	 * needs one more sign-in has that button already, and the usual way again would leave GPT silent (improvement 1061).
	 */
	function endView(ended) {
		const view = loginPanel(ended);
		const box = part(make("div", "account-end"), "login-end");
		box.setAttribute("data-stage", view.stage);
		const line = part(make("p", "update-line", view.line), "login-end-line");
		line.setAttribute("role", "status");
		box.append(line);
		if (view.stage === "done" || hasOneMore(ended)) return box;
		const again = button("sign-in-again", t("accounts.relogin"), "text-btn primary");
		// The same sign-in: with the account's name where it was one of an account, else the engine would add an account.
		again.onclick = () => signIn(ended.provider, ended.slotId);
		box.append(again);
		return box;
	}

	/** The inline confirmation of the inbox (no dialog): what removal means, a danger button, and Keep, which takes the focus. */
	function confirmBox(row) {
		const box = part(make("div", "inbox-dismiss mode-cancel"), "confirm");
		const shared = t("accounts.remove.shared");
		box.append(make("p", "inbox-dismiss-text", lastUsable(s.rows, row.id, s.confirm.name) ? `${shared} ${t("accounts.remove.last")}` : shared));
		const yes = button("confirm-remove", t("accounts.remove.confirm"), "text-btn danger");
		yes.onclick = () => remove(row.id, s.confirm.name);
		s.keep = button("keep", t("accounts.keep"));
		s.keep.onclick = () => {
			s.confirm = null;
			render();
		};
		box.append(yes, s.keep);
		return box;
	}

	/** `number`: the place among the provider's accounts, by which the usage panel and the sign-in notice name it. */
	function accountItem(row, view, number) {
		const item = make("div", "account-row");
		item.setAttribute("data-account", view.name);
		if (view.needsSignIn || view.blocked !== null) item.setAttribute("data-state", "needs_attention");
		else if (view.pinned) item.setAttribute("data-state", "pinned");
		const badges = [view.pinned && t("accounts.account.pinned"), view.needsSignIn && t("accounts.account.needsSignIn"), view.blocked !== null && t("accounts.account.blocked", { reason: view.blocked }),
			view.unused && t("accounts.account.unused"), view.readOnly && t("accounts.account.env")].filter(Boolean);
		const main = make("div", "device-main");
		main.append(make("span", "account-number", String(number)), make("span", "device-name", view.name), make("span", "device-sub", badges.length === 0 ? t("accounts.state.ok") : badges.join(" \u00b7 ")));
		item.append(main);
		if (view.readOnly) return item;
		const actions = make("div", "account-actions");
		const again = button("relogin", t("accounts.relogin"), view.needsSignIn ? "text-btn primary" : "text-btn");
		again.onclick = () => signIn(row.id, view.name);
		actions.append(again);
		if (view.canTest) {
			const check = button("test", t("accounts.test"));
			check.onclick = () => test(row.id, view.name);
			actions.append(check);
		}
		if (!view.unused) {
			const pin = button("pin", t(view.pinned ? "accounts.unpin" : "accounts.pin"));
			pin.setAttribute("aria-pressed", String(view.pinned));
			pin.onclick = () => change(row.id, "/pin", { provider: row.id, name: view.pinned ? null : view.name });
			actions.append(pin);
		}
		const mover = (action, glyph, delta) => {
			const move = button(action, glyph);
			move.setAttribute("aria-label", t(`accounts.${action}`));
			move.onclick = () => change(row.id, "/order", { provider: row.id, names: movedNames(row, view.name, delta) });
			return move;
		};
		if (view.canUp) actions.append(mover("up", "\u2191", -1));
		if (view.canDown) actions.append(mover("down", "\u2193", 1));
		const drop = button("remove", t("accounts.remove"), "text-btn danger");
		drop.onclick = () => askRemove(row.id, view.name);
		actions.append(drop);
		item.append(actions);
		return item;
	}

	/**
	 * Improvement 1061: under an account that GPT answers only after one more sign-in, why that is and the one button for it. A guide
	 * finds the block by [data-part="one-more"] and its button by [data-action="one-more"].
	 */
	function oneMoreBox(row, view) {
		const box = part(make("div", "account-prompt account-one-more"), "one-more");
		const why = make("p", "update-line", t("accounts.oneMore.note"));
		why.setAttribute("role", "status");
		const go = button("one-more", t("accounts.oneMore.button"), "text-btn primary");
		go.onclick = () => signIn(row.id, view.name, true);
		box.append(why, go);
		return box;
	}

	function providerItem(row) {
		const item = make("li", "account-provider");
		item.setAttribute("data-provider", row.id);
		item.setAttribute("data-state", row.state);
		const head = make("div", "account-head");
		const main = make("div", "device-main");
		const state = t(`accounts.state.${row.state}`);
		main.append(make("span", "device-name", row.name), make("span", "device-sub", row.keyHint === null ? state : `${state} \u00b7 ${t("accounts.key.hint", { hint: row.keyHint })}`));
		head.append(main);
		const help = row.signIn && row.deviceCodeOnly ? helps.get(row.id) ?? newHelp(row.id) : null;
		if (help !== null) {
			help.key = row.key;
			head.append(terminalOnly(help.toggle));
		} else if (row.signIn) {
			const more = row.accounts.length > 0;
			// The button is the way on only where nothing else is. Once an account can answer, nothing here has to be pressed (in setup the
			// way on is then Next). While a sign-in runs, its panel has the one thing to press, or says that there is nothing to press. And
			// while the end of a sign-in that failed stands, "Sign in again" is the one way on. An account that waits for one more sign-in
			// has the button for it. In each of them no provider's own button looks like the way on, whoever the provider is.
			const lead = !more && !s.status.ready && s.login === null && (s.ended === null || s.ended.phase === "done") && !s.rows.some(waitsForOneMore);
			const enter = button("sign-in", t(more ? "accounts.addAccount" : "accounts.signIn"), lead ? "text-btn primary" : "text-btn");
			// The provider whose sign-in runs offers Cancel instead of a second start.
			enter.disabled = s.busy || s.login?.provider === row.id;
			enter.onclick = () => signIn(row.id);
			head.append(enter);
		}
		if (row.key) {
			const key = button("key", t(row.keyHint === null ? "accounts.key.enter" : "accounts.key.replace"));
			key.onclick = () => openKey(row);
			head.append(key);
		}
		if (row.keyHint !== null) {
			const drop = button("remove-key", t("accounts.key.remove"), "text-btn danger");
			drop.onclick = () => askRemove(row.id, null);
			head.append(drop);
		}
		// A removal is confirmed right under what it removes: the key's under the provider's own line, an account's under that account.
		const confirming = s.confirm?.provider === row.id ? s.confirm : null;
		item.append(head);
		if (confirming?.name === null) item.append(confirmBox(row));
		if (help !== null) item.append(help.place);
		for (const [index, view] of accountRows(row).entries()) {
			item.append(accountItem(row, view, index + 1));
			if (view.oneMore && s.login?.provider !== row.id) item.append(oneMoreBox(row, view));
			if (confirming?.name === view.name) item.append(confirmBox(row));
		}
		const keyForm = s.keys.get(row.id);
		if (keyForm) {
			// Bug 769: the field lives across redraws and its name holds the provider's name, which say cannot carry: each draw writes it.
			keyForm.input.setAttribute("aria-label", t("accounts.key.label", { name: row.name }));
			for (const control of keyForm.controls) control.disabled = s.busy;
			item.append(keyForm.form);
		}
		if (s.login?.provider === row.id) item.append(loginView());
		if (s.ended?.provider === row.id) item.append(endView(s.ended));
		const noted = s.notes.get(row.id);
		if (noted) {
			const line = part(make("p", noted.error ? "enroll-message error" : "enroll-message", noted.text()), "note");
			line.setAttribute("role", "status");
			item.append(line);
		}
		return item;
	}

	function fullView() {
		const groups = providerGroups(s.rows);
		const summary = part(make("p", "update-line", t(`accounts.summary.${s.rows.some((row) => row.state === "needs_attention") ? "attention" : s.status.ready ? "ready" : s.rows.some(waitsForOneMore) ? "oneMore" : "none"}`)), "summary");
		summary.setAttribute("role", "status");
		const primary = part(make("ul", "accounts-list"), "primary");
		primary.append(...groups.primary.map(providerItem));
		const list = make("ul", "accounts-list");
		list.append(...groups.other.map(providerItem));
		other.replaceChildren(make("summary", "", t("accounts.other", { count: groups.other.length })), list);
		return [part(make("p", "update-note", t("accounts.intro")), "intro"), summary, primary, other];
	}

	/** Plan D6: a page opened through a front host sees states only, with where to sign in and why not here. */
	function statusView() {
		const line = part(make("p", "update-line"), "front-host");
		line.append(make("span", "", t("accounts.frontHost")), infoTip("accounts.frontHost.tip"));
		const list = part(make("ul", "device-list"), "status-list");
		for (const entry of s.status.providers.filter((provider) => PRIMARY_PROVIDERS.includes(provider.id) || provider.state !== "none")) {
			const item = make("li", "device-row");
			item.setAttribute("data-provider", entry.id);
			item.setAttribute("data-state", entry.state);
			const main = make("div", "device-main");
			main.append(make("span", "device-name", entry.name), make("span", "device-sub", t(`accounts.state.${entry.state}`)));
			item.append(main);
			list.append(item);
		}
		return [line, list];
	}

	function failedView() {
		// Bug 769: the line is made from the kept answer at each draw, so it follows a language change.
		const line = part(make("p", "enroll-message error", failureLine(s.failure.status, s.failure.body)), "failure");
		line.setAttribute("role", "status");
		const retry = button("retry", t("accounts.retry"));
		retry.onclick = () => load();
		return [line, retry];
	}

	/** Plan G17: an engine without the auth commands; the terminal is the only way until an update, so its help is always open. */
	function unsupportedView() {
		const help = helps.get("unsupported") ?? newHelp("unsupported");
		help.open = true;
		return [part(make("p", "update-line", t("accounts.unsupported")), "unsupported"), part(make("p", "update-note", t("accounts.unsupported.hint")), "terminal-hint"), help.place];
	}

	function view() {
		if (s.mode === "loading") return [part(make("p", "update-note", t("accounts.loading")), "loading")];
		if (s.mode === "failed") return failedView();
		if (s.mode === "unsupported") return unsupportedView();
		if (s.mode === "status") return statusView();
		return fullView();
	}

	/** A redraw replaces the section's nodes; a node that lives on (a field being typed in) gets the focus it had back. */
	function render() {
		if (s.mode === "idle") return;
		const active = doc.activeElement;
		deps.body.replaceChildren(...view());
		drawHelps();
		// Bug 769: the nodes that live on were drawn in the language of their time; the texts say and infoTip gave them are written again.
		applyI18n(deps.body);
		if (active?.isConnected) active.focus();
	}

	onLanguageChange(render);
	return { start, reload };
}

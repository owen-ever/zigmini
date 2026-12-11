// Web onboarding todo 7 (plan web-onboarding-login): the "Model accounts" settings section and the header notice of the
// web UI, over the gateway's accounts routes (src/accounts/api.ts). The rules are pure functions (which provider comes
// first, what an account may offer, what a running sign-in shows, which line a refusal gets); mountAccounts and
// mountAccountsHead bind them to the page with the document, the fetches and the timer app.js hands in, so
// test/unit/accounts-web.test.ts and the mutation run drive everything without a browser.
// Secrets: an API key or a pasted code lives only in its password field until it is sent; the field is emptied before the
// request leaves, and nothing here writes a value to browser storage, to an attribute or to a text node.
import { onLanguageChange, registerStrings, t } from "./i18n.js";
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
/**
 * How often a running sign-in is read again. Cause: the gateway never publishes a sign-in's address, prompts or end
 * (plan: only the surface that started it may read them, by polling GET /api/accounts/login), so the page has no event
 * to wait on. One second is the step the access restart poll already uses (web/app.js ACCESS_POLL_MS).
 */
export const LOGIN_POLL_MS = 1_000;

const RUNNING = ["starting", "url", "prompt"];
const PHASE_LINES = ["starting", "url", "prompt", "done", "interrupted"];
const LOGIN_FAILURES = ["unsafe_url", "deadline", "cancelled", "login_failed", "engine_error"];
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

/** What one account shows and offers. Test only for a Claude CLI login: the engine tests no other kind (plan G24). */
export function accountRows(provider) {
	const stored = storedNames(provider);
	return provider.accounts.map((account) => {
		const at = stored.indexOf(account.name);
		return {
			name: account.name, pinned: account.pinned, readOnly: account.source === "env", needsSignIn: needsSignIn(account),
			blocked: account.blocked === true ? account.blockedReason ?? "" : null, unused: account.unused === true,
			canTest: provider.id === CLAUDE_PROVIDER && account.store === "claude-cli",
			canUp: at > 0, canDown: at >= 0 && at < stored.length - 1,
		};
	});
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

/** Plan G36: the engine's prompts stay verbatim; only Claude and ChatGPT get a helper line under them. */
function helperKey(provider, prompt) {
	const brand = HELPER_BRANDS[provider];
	if (brand === undefined) return null;
	if (prompt.method === "select") return `accounts.helper.${brand}.select`;
	return namePrompt(provider, prompt) ? "accounts.helper.claude.name" : `accounts.helper.${brand}.paste`;
}

function loginLine(login) {
	if (PHASE_LINES.includes(login.phase)) return t(`accounts.login.${login.phase}`);
	const line = LOGIN_FAILURES.includes(login.error) ? t(`accounts.login.failed.${login.error}`) : t("accounts.login.failed.other", { code: login.error });
	return login.message === undefined ? line : `${line} ${login.message}`;
}

/**
 * What the page shows for the gateway's login view. The address becomes a link only when it is https (the gateway already
 * ends a login with any other address; the page does not depend on that for what it puts into an href).
 */
export function loginPanel(login) {
	if (login === null) return null;
	const prompt = login.prompt ?? null;
	return {
		provider: login.provider, phase: login.phase, running: loginRunning(login),
		link: login.url?.startsWith("https://") ? login.url : null,
		progress: login.progress ?? null,
		prompt: prompt === null ? null : {
			dialogId: prompt.dialogId, title: prompt.title, message: prompt.message ?? null, placeholder: prompt.placeholder ?? null,
			kind: prompt.method === "select" ? "select" : prompt.method === "input" || prompt.method === "editor" ? "input" : "other",
			options: (prompt.options ?? []).map((label) => ({ label, terminalOnly: terminalOnlyOption(login.provider, label) })),
			helper: helperKey(login.provider, prompt),
			// What is typed stays hidden (it may be a code or a key), except an account name, which the user has to read.
			masked: !namePrompt(login.provider, prompt),
		},
		line: loginLine(login), error: login.phase === "failed" || login.phase === "interrupted",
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
 * The header: the re-login notice with its button while a provider must sign in again (plan IS-6), else one sign-in
 * button while no account is usable (IS-5), else nothing. `attention` is the provider list of accounts.attention.
 */
export function headView(status, attention) {
	if (attention.length > 0) return { shown: true, notice: t("accounts.head.attention", { names: attention.map((provider) => provider.name).join(", ") }), label: t("accounts.head.relogin") };
	if (status?.ready === false) return { shown: true, notice: null, label: t("accounts.head.signIn") };
	return { shown: false, notice: null, label: "" };
}

/**
 * The header notice. It reads GET /api/accounts/status, which every caller may read and which waits for a current status;
 * `accounts` of /api/health answers with the last known one and is "not ready" until the first read after a gateway start.
 * A read that fails keeps what is shown; the next gateway event reads again.
 */
export function mountAccountsHead(deps) {
	const s = { status: null, attention: [] };

	function render() {
		const view = headView(s.status, s.attention);
		deps.notice.hidden = view.notice === null;
		deps.notice.textContent = view.notice ?? "";
		deps.button.hidden = !view.shown;
		deps.button.textContent = view.label;
	}

	function status(read) {
		s.status = read;
		s.attention = read.providers.filter((provider) => provider.state === "needs_attention");
		render();
	}

	async function refresh() {
		const reply = await ask(deps.fetch, ACCOUNTS_STATUS_PATH);
		if (reply.status === 200) status(reply.body);
	}

	/** Every gateway event: the notice event and a new connection's snapshot carry the notice; both, and engine ready, read the status. */
	async function event(e) {
		const notice = e.type === "accounts.attention" ? e.data : e.type === "state.snapshot" ? e.data.accountsAttention : undefined;
		if (notice !== undefined) {
			s.attention = notice.providers;
			render();
		}
		if (notice !== undefined || e.type === "state.snapshot" || (e.type === "omo.status" && e.data.status === "ready")) await refresh();
	}

	deps.button.onclick = () => deps.open();
	onLanguageChange(render);
	render();
	return { refresh, status, event };
}

/**
 * The settings section. `deps.request` sends with the page's owner proof (the accounts routes are the Mac's);
 * `deps.fetch` is the plain fetch for the status every caller may read. `deps.onStatus` gets each status the section
 * reads (the header notice and the setup steps follow it).
 */
export function mountAccounts(deps) {
	const doc = deps.document;
	const s = { mode: "idle", rows: [], status: null, failure: "", login: null, watching: false, timer: null, busy: false, confirm: null, notes: new Map(), keys: new Map() };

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

	function button(action, label, className = "text-btn") {
		const node = make("button", className, label);
		node.type = "button";
		node.setAttribute("data-action", action);
		node.disabled = s.busy;
		return node;
	}

	/** The info icon of the settings switches: its tip is the full explanation (web/tooltip.js shows only data-tip-keep tips). */
	function infoTip(text) {
		const node = make("button", "info-tip", "i");
		node.type = "button";
		node.setAttribute("data-tip-keep", "");
		node.setAttribute("data-tip", text);
		node.setAttribute("aria-label", t("accounts.details"));
		return node;
	}

	function field(label, masked = true) {
		const input = make("input", "access-input");
		input.type = "password";
		if (!masked) input.type = "text";
		input.setAttribute("autocomplete", "off");
		input.spellcheck = false;
		input.setAttribute("aria-label", label);
		return input;
	}

	// These nodes live across redraws: "Other providers" keeps its open state, and a field keeps what the user types.
	const other = part(make("details", "accounts-other"), "other");
	const login = { el: part(make("div", "update-ask account-login"), "login"), line: part(make("p", "update-line"), "login-line"), link: part(make("a", "update-link"), "login-link"),
		progress: part(make("p", "update-note"), "login-progress"), box: make("div", "account-prompt"), cancel: null, shown: undefined, controls: [] };
	login.link.setAttribute("target", "_blank");
	login.link.setAttribute("rel", "noopener noreferrer");

	const post = (path, body) => ask(deps.request, `${ACCOUNTS_PATH}${path}`,
		{ method: "POST", ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });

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

	/**
	 * A login view from any answer. While it runs the page polls; its end is shown once, as a line, and the list is read
	 * again. A login this page never saw running (it ended before the page loaded) shows nothing.
	 */
	async function acceptLogin(view) {
		if (loginRunning(view)) {
			s.login = view;
			s.watching = true;
			schedule();
			return;
		}
		if (!s.watching) return;
		s.watching = false;
		s.login = null;
		// The question's nodes go with the login: a field that held a code is not kept.
		login.shown = undefined;
		login.controls = [];
		login.box.replaceChildren();
		if (s.timer !== null) deps.clearTimeout(s.timer);
		s.timer = null;
		if (view === null) return;
		note(view.provider, loginPanel(view).line, view.phase !== "done");
		await load();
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
		if (reply.status !== 200) return note(provider, failureLine(reply.status, reply.body), true);
		await acceptLogin(reply.body.login);
	}

	/** After a change the gateway accepted, the list is read again; a refusal shows its reason under the provider. */
	async function changed(provider, reply) {
		if (reply.status !== 200) return note(provider, failureLine(reply.status, reply.body), true);
		await load();
	}

	// A sign-in again names the account (`slotId`); without it the engine adds a new account.
	const signIn = (provider, slotId) => act(async () => loginReply(provider, await post("/login", { provider, slotId })));
	const answer = (dialogId, value) => act(async () => loginReply(s.login.provider, await post("/login/answer", { dialogId, value })));
	const cancel = () => act(async () => loginReply(s.login.provider, await post("/login/cancel")));
	const change = (provider, path, body) => act(async () => changed(provider, await post(path, body)));

	const saveKey = (provider, key) => act(async () => {
		const reply = await post("/key", { provider, key });
		if (reply.status !== 200) return note(provider, failureLine(reply.status, reply.body), true);
		s.keys.delete(provider);
		note(provider, t("accounts.key.saved", { hint: reply.body.keyHint }), false);
		await load();
	});

	/** `name` null removes the provider's key (the engine's logout); else one stored account. */
	const remove = (provider, name) => act(async () => {
		s.confirm = null;
		const reply = name === null ? await post("/logout", { provider }) : await post("/remove", { provider, name });
		if (reply.status !== 200) return note(provider, failureLine(reply.status, reply.body), true);
		note(provider, name === null ? t("accounts.key.removed") : t("accounts.removed", { name }), false);
		await load();
	});

	const test = (provider, name) => act(async () => {
		const reply = await post("/test", { provider, name });
		if (reply.status !== 200) return note(provider, failureLine(reply.status, reply.body), true);
		const check = reply.body.check ?? {};
		note(provider, t("accounts.test.result", { name, outcome: [check.outcome, check.reason].filter(Boolean).join(" \u00b7 ") }), false);
		await load();
	});

	function show(mode) {
		s.mode = mode;
		render();
	}

	function fail(reply) {
		s.failure = failureLine(reply.status, reply.body);
		show("failed");
	}

	async function load() {
		if (s.mode === "idle") show("loading");
		const [read, list] = await Promise.all([ask(deps.fetch, ACCOUNTS_STATUS_PATH), ask(deps.request, ACCOUNTS_PATH)]);
		if (read.status !== 200) return fail(read);
		s.status = read.body;
		deps.onStatus(s.status);
		if (s.status.unsupported) return show("unsupported");
		// The listing is the Mac's (src/owner-guard.ts): a page opened through a front host gets the status alone (plan D6).
		if (list.status === 403 && list.body?.code === "mac_only") return show("status");
		if (list.status !== 200) return fail(list);
		s.rows = providerRows(list.body, s.status);
		s.mode = "full";
		await acceptLogin(list.body.login);
		render();
	}

	/** Opening the settings: earlier result lines are gone, the list is current. */
	async function start() {
		s.notes.clear();
		await load();
	}

	function askRemove(provider, name) {
		s.confirm = { provider, name };
		render();
		s.keep.focus();
	}

	function openKey(row) {
		if (s.keys.has(row.id)) return;
		const input = field(t("accounts.key.label", { name: row.name }));
		const form = part(make("form", "access-form account-key"), "key-form");
		const save = button("save-key", t("accounts.key.save"));
		save.type = "submit";
		const close = button("close-key", t("accounts.key.cancel"));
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
		s.keys.set(row.id, { form, controls: [save, close] });
		render();
	}

	/** A sign-in only the terminal can finish and the icon that says how, as one group: a narrow row never parts them. */
	function terminalOnly(control) {
		const group = make("span", "account-off");
		group.append(control, infoTip(t("accounts.terminalOnly.tip")));
		return group;
	}

	function optionButtons(prompt) {
		const box = make("div", "update-buttons");
		for (const option of prompt.options) {
			const pick = make("button", "update-run", option.terminalOnly ? `${option.label} \u00b7 ${t("accounts.terminalOnly")}` : option.label);
			pick.type = "button";
			pick.setAttribute("data-option", option.label);
			pick.onclick = () => answer(prompt.dialogId, option.label);
			login.controls.push({ node: pick, off: option.terminalOnly });
			box.append(option.terminalOnly ? terminalOnly(pick) : pick);
		}
		return box;
	}

	/**
	 * Every typed answer may be a code or a key (the gateway marks them all secret): a password field, emptied before the request.
	 * The name of another Claude account is the exception: it is shown as typed, and emptied the same way.
	 */
	function promptForm(prompt) {
		const input = field(prompt.title, prompt.masked);
		input.placeholder = prompt.placeholder ?? "";
		const form = part(make("form", "access-form"), "prompt-form");
		const send = button("answer", t("accounts.login.submit"));
		send.type = "submit";
		form.onsubmit = (ev) => {
			ev.preventDefault();
			const value = input.value;
			input.value = "";
			return answer(prompt.dialogId, value);
		};
		form.append(input, send);
		login.controls.push({ node: send, off: false });
		return form;
	}

	function promptNodes(prompt) {
		const nodes = [part(make("p", "update-line", prompt.title), "prompt-title")];
		if (prompt.message !== null) nodes.push(part(make("p", "update-note", prompt.message), "prompt-message"));
		if (prompt.helper !== null) nodes.push(part(make("p", "update-note account-helper", t(prompt.helper)), "prompt-helper"));
		if (prompt.kind === "select") nodes.push(optionButtons(prompt));
		else if (prompt.kind === "input") nodes.push(promptForm(prompt));
		else nodes.push(part(make("p", "update-note", t("accounts.login.unsupportedPrompt")), "prompt-unsupported"));
		return nodes;
	}

	/** The running sign-in, updated in place: the question's nodes are rebuilt only when the question changes. */
	function loginView() {
		const view = loginPanel(s.login);
		login.line.textContent = view.line;
		login.link.textContent = view.link ?? "";
		login.link.setAttribute("href", view.link ?? "");
		login.link.hidden = view.link === null;
		login.progress.textContent = view.progress ?? "";
		login.progress.hidden = view.progress === null;
		const shown = view.prompt?.dialogId ?? null;
		if (login.shown !== shown) {
			login.shown = shown;
			login.controls = [];
			login.box.replaceChildren(...(view.prompt === null ? [] : promptNodes(view.prompt)));
		}
		for (const control of login.controls) control.node.disabled = s.busy || control.off;
		if (login.cancel === null) {
			login.cancel = button("cancel-login", t("accounts.login.cancel"));
			login.cancel.onclick = () => cancel();
			login.el.append(login.line, login.link, login.progress, login.box, login.cancel);
		}
		login.cancel.disabled = s.busy;
		return login.el;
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

	function accountItem(row, view) {
		const item = make("div", "account-row");
		item.setAttribute("data-account", view.name);
		const badges = [view.pinned && t("accounts.account.pinned"), view.needsSignIn && t("accounts.account.needsSignIn"), view.blocked !== null && t("accounts.account.blocked", { reason: view.blocked }),
			view.unused && t("accounts.account.unused"), view.readOnly && t("accounts.account.env")].filter(Boolean);
		const main = make("div", "device-main");
		main.append(make("span", "device-name", view.name), make("span", "device-sub", badges.length === 0 ? t("accounts.state.ok") : badges.join(" \u00b7 ")));
		item.append(main);
		if (view.readOnly) return item;
		const actions = make("div", "account-actions");
		const again = button("relogin", t("accounts.relogin"));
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
		const drop = button("remove", t("accounts.remove"));
		drop.onclick = () => askRemove(row.id, view.name);
		actions.append(drop);
		item.append(actions);
		return item;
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
		if (row.signIn && row.deviceCodeOnly) {
			const off = button("terminal-only", t("accounts.terminalOnly"));
			off.disabled = true;
			head.append(terminalOnly(off));
		} else if (row.signIn) {
			const enter = button("sign-in", t(row.accounts.length > 0 ? "accounts.addAccount" : "accounts.signIn"));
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
			const drop = button("remove-key", t("accounts.key.remove"));
			drop.onclick = () => askRemove(row.id, null);
			head.append(drop);
		}
		// A removal is confirmed right under what it removes: the key's under the provider's own line, an account's under that account.
		const confirming = s.confirm?.provider === row.id ? s.confirm : null;
		item.append(head);
		if (confirming?.name === null) item.append(confirmBox(row));
		for (const view of accountRows(row)) {
			item.append(accountItem(row, view));
			if (confirming?.name === view.name) item.append(confirmBox(row));
		}
		const keyForm = s.keys.get(row.id);
		if (keyForm) {
			for (const control of keyForm.controls) control.disabled = s.busy;
			item.append(keyForm.form);
		}
		if (s.login?.provider === row.id) item.append(loginView());
		const noted = s.notes.get(row.id);
		if (noted) {
			const line = part(make("p", noted.error ? "enroll-message error" : "enroll-message", noted.text), "note");
			line.setAttribute("role", "status");
			item.append(line);
		}
		return item;
	}

	function fullView() {
		const groups = providerGroups(s.rows);
		const summary = part(make("p", "update-line", t(`accounts.summary.${s.rows.some((row) => row.state === "needs_attention") ? "attention" : s.status.ready ? "ready" : "none"}`)), "summary");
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
		line.append(make("span", "", t("accounts.frontHost")), infoTip(t("accounts.frontHost.tip")));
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
		const line = part(make("p", "enroll-message error", s.failure), "failure");
		line.setAttribute("role", "status");
		const retry = button("retry", t("accounts.retry"));
		retry.onclick = () => load();
		return [line, retry];
	}

	function view() {
		if (s.mode === "loading") return [part(make("p", "update-note", t("accounts.loading")), "loading")];
		if (s.mode === "failed") return failedView();
		// Plan G17: an engine without the auth commands; the terminal is the only way until an update.
		if (s.mode === "unsupported") return [part(make("p", "update-line", t("accounts.unsupported")), "unsupported"), part(make("p", "update-note", t("accounts.unsupported.hint")), "terminal-hint")];
		if (s.mode === "status") return statusView();
		return fullView();
	}

	/** A redraw replaces the section's nodes; a node that lives on (a field being typed in) gets the focus it had back. */
	function render() {
		if (s.mode === "idle") return;
		const active = doc.activeElement;
		deps.body.replaceChildren(...view());
		if (active?.isConnected) active.focus();
	}

	onLanguageChange(render);
	return { start, reload: load };
}

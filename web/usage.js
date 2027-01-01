// The AI subscription usage of the side column: one block for each limit with a column for each account, the details of one
// provider's accounts in the place of the blocks, and the number and the mark of the folded strip. The values are the answer of
// GET /api/usage (src/usage-api.ts). The panel asks only when the page calls refresh(): it has no timer of its own.
import { onLanguageChange, t } from "./i18n.js";
import { button, el, heading, icon, keepFocus, locale, mute, PROVIDER_NAMES, record, stamp } from "./insight.js";
import { keep, slideMark } from "./motion.js";

export const SIDE_KEY = "zgw.usage.side";
const SIDES = ["used", "left"];
const PROVIDERS = ["claude", "chatgpt"];
const STATES = ["ok", "stale", "failed", "sign_in", "not_shared"];
const SESSION_SECONDS = 18_000;
const WEEK_SECONDS = 604_800;
const ACCOUNTS_IN_ROW = 5;
/** A loading panel keeps the room of this many blocks: a usual answer has three limits. */
const GHOSTS = 3;
/** Refusals that pass by themselves: the gateway holds requests during an update (503) and while a session changes (409). */
const TEMPORARY = { 503: "maintenance_held", 409: "session_rotating" };
/** The gateway looks again for a reset when its last look is this old (src/usage.ts RESET_LOOK_MS), so asking it sooner gives nothing new. */
const RESET_LOOK_MS = 60_000;
/** The clocks of the page, the gateway and the provider differ a little: a page that asks this much after a reset finds it has come for all. */
const CLOCKS_DIFFER_MS = 5_000;
const UNIT_LETTERS = { day: "d", hour: "h", minute: "m" };

function timeOf(value) {
	return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;
}

function parseWindow(value) {
	if (!record(value) || typeof value.label !== "string" || !Number.isFinite(value.usedPercent)) return null;
	return {
		label: value.label,
		model: typeof value.model === "string" && value.model ? value.model : null,
		seconds: Number.isFinite(value.seconds) && value.seconds > 0 ? value.seconds : null,
		used: Math.min(100, Math.max(0, Math.round(value.usedPercent))),
		resetsAt: timeOf(value.resetsAt),
	};
}

function parseAccount(value) {
	if (!record(value) || !PROVIDERS.includes(value.provider) || !Number.isInteger(value.number) || value.number < 1) return null;
	if (typeof value.name !== "string" || !STATES.includes(value.state)) return null;
	const windows = Array.isArray(value.windows) ? value.windows.map(parseWindow).filter((window) => window !== null) : [];
	return { provider: value.provider, number: value.number, name: value.name, pinned: value.pinned === true, state: value.state, ...(value.signInAgain === true ? { signInAgain: true } : {}), windows, readAt: timeOf(value.readAt), lastUsedAt: timeOf(value.lastUsedAt) };
}

/** Protocol boundary: a malformed answer is no answer; a malformed account or window is left out. */
export function parseUsage(body) {
	if (!record(body) || !Array.isArray(body.accounts)) return null;
	return { accounts: body.accounts.map(parseAccount).filter((account) => account !== null), readAt: timeOf(body.readAt) };
}

/** An account's limit of [seconds] for [model], or with null the one that belongs to no single model. */
function limitOf(account, model, seconds) {
	return account.windows.find((window) => window.model === model && window.seconds === seconds) ?? null;
}

/** Whether a block is the weekly limit of its provider: the one that stays without a value, and says there why an account shows none. */
function weekly({ model, session }) {
	return model === null && !session;
}

/**
 * The blocks in their order: for each provider its five-hour limit (`session`), which an account reaches first, its weekly limit,
 * then the week of each model as the accounts name them. Every block has a place for each account of the provider, so the columns
 * of one account stand under each other; `window` is null where the account has no such limit. A block other than the weekly one
 * needs one account that has the limit: one that nobody has, as with verified Claude Ultra accounts, takes no room (improvement 1060).
 */
export function usageLimits(data) {
	return PROVIDERS.flatMap((provider) => {
		const accounts = data.accounts.filter((account) => account.provider === provider);
		if (accounts.length === 0) return [];
		const models = new Set(accounts.flatMap((account) => account.windows.flatMap((window) => (window.model === null ? [] : [window.model]))));
		const block = (model, session) => ({ provider, model, session, columns: accounts.map((account) => ({ account, window: limitOf(account, model, session ? SESSION_SECONDS : WEEK_SECONDS) })) });
		const blocks = [block(null, true), block(null, false), ...[...models].map((model) => block(model, false))];
		return blocks.filter((limit) => weekly(limit) || limit.columns.some(({ window }) => window !== null));
	});
}

/** How much of its window has passed at [now], from 0 to 1; null when the window does not say when it ends or how long it is. */
export function elapsed(window, now) {
	if (window.resetsAt === null || window.seconds === null) return null;
	const left = (Date.parse(window.resetsAt) - now) / (window.seconds * 1000);
	return Math.min(1, Math.max(0, 1 - left));
}

/** What a bar shows on [side]: its percent, and in percent where an even use of the window would stand now (null when unknown). */
export function barOf(window, side, now) {
	const passed = elapsed(window, now);
	const used = side === "used";
	return { percent: used ? window.used : 100 - window.used, pace: passed === null ? null : Math.round((used ? passed : 1 - passed) * 1000) / 10 };
}

/**
 * The whole percent that the words of the mark say: the place [pace] where it stands. What is suggested as used and as left add up to
 * 100, as the two values of a bar do.
 */
export function suggested(pace, side) {
	return side === "used" ? Math.round(pace) : 100 - Math.round(100 - pace);
}

export function untilParts(ms) {
	const minutes = Math.max(0, Math.floor(ms / 60_000));
	const hours = Math.floor(minutes / 60);
	if (hours >= 24) return [[Math.floor(hours / 24), "day"], [hours % 24, "hour"]];
	if (hours >= 1) return [[hours, "hour"], [minutes % 60, "minute"]];
	return [[minutes, "minute"]];
}

/** "4d 19h", "3h 12m": the short form is the same in every language, as in the design. */
export function untilText(ms) {
	return untilParts(ms).map(([count, unit]) => `${count}${UNIT_LETTERS[unit]}`).join(" ");
}

/** The same time in the words of the language, for a screen reader and where there is room: "4 days 19 hours", "4일 19시간". */
function untilSaid(ms) {
	return untilParts(ms).map(([count, unit]) => new Intl.NumberFormat(locale(), { style: "unit", unit, unitDisplay: "long" }).format(count)).join(" ");
}

/**
 * The number of the folded strip: the weekly limit the default agent's model draws on. Of the accounts of that model's provider
 * that have a week of no single model: the pinned one; without one the account used last (of two used at the same time the
 * first); without that the average of them all. `accounts` is how many such accounts there are. Null without a provider or account.
 */
export function usageSummary(data, side, provider) {
	if (data === null) return null;
	const weeks = data.accounts.flatMap((account) => {
		const week = account.provider === provider ? limitOf(account, null, WEEK_SECONDS) : null;
		return week === null ? [] : [{ account, used: week.used }];
	});
	if (weeks.length === 0) return null;
	const pinned = weeks.find(({ account }) => account.pinned) ?? null;
	const recent = weeks.reduce((last, week) => (week.account.lastUsedAt !== null && (last === null || Date.parse(week.account.lastUsedAt) > Date.parse(last.account.lastUsedAt)) ? week : last), null);
	const one = pinned ?? recent;
	const used = one === null ? Math.round(weeks.reduce((sum, week) => sum + week.used, 0) / weeks.length) : one.used;
	const basis = pinned !== null ? "pinned" : recent !== null ? "recent" : "average";
	return { side, percent: side === "used" ? used : 100 - used, basis, provider, number: one === null ? null : one.account.number, accounts: weeks.length };
}

/** Whether the limit of [window] has reset by [now]: what was read of it before then is no fact any more. */
function hasReset(window, now) {
	return window.resetsAt !== null && Date.parse(window.resetsAt) <= now;
}

/** The first reset after [time] of any limit in [data], in ms; null when there is none. */
function resetAfter(data, time) {
	const resets = data.accounts.flatMap((account) => account.windows.flatMap(({ resetsAt }) => (resetsAt === null ? [] : [Date.parse(resetsAt)]))).filter((at) => at > time);
	return resets.length === 0 ? null : Math.min(...resets);
}

/**
 * When [data] is worth reading again before its ten minutes are over, in ms: a little after the first reset since it was read (bug 1065). Null when no
 * limit resets after that read, so an answer that the reset did not change gives no second time to ask.
 */
export function usageAgainAt(data) {
	if (data === null || data.readAt === null) return null;
	const read = Date.parse(data.readAt);
	const reset = resetAfter(data, read);
	return reset === null ? null : Math.max(reset, read + RESET_LOOK_MS) + CLOCKS_DIFFER_MS;
}

/**
 * The accounts that have used all of their five-hour limit at [now], of every provider and in the order of the answer. The number of the folded
 * strip is about the week of one provider, so an account that its five hours have stopped could not be seen there: the strip marks its usage tile
 * while this list has an entry (improvement 1062). An account counts as the panel shows it: with a value for that limit, also one of an earlier
 * read, that leaves 0%. A limit whose reset has come is reached no more, so the mark goes at that moment without a new answer; one that names no
 * reset counts until the next answer.
 */
export function usageReached(data, now) {
	if (data === null) return [];
	return data.accounts.flatMap((account) => {
		const session = limitOf(account, null, SESSION_SECONDS);
		if (gapOf(account, session) !== null || session.used < 100) return [];
		if (hasReset(session, now)) return [];
		return [{ provider: account.provider, number: account.number, resetsAt: session.resetsAt }];
	});
}

export function firstSignIn(data) {
	const account = data.accounts.find((entry) => entry.state === "sign_in");
	return account === undefined ? null : { provider: account.provider, number: account.number };
}

/** Why an account shows no value for a limit, as the key of its words: its state, or `none` when it answered without that limit. */
function gapOf(account, window) {
	if (account.state === "not_shared" && account.signInAgain) return "not_shared.again";
	if (account.state === "failed" || account.state === "sign_in" || account.state === "not_shared") return account.state;
	return window === null ? "none" : null;
}

function limitName({ provider, model, session }) {
	if (model !== null) return t("usage.model", { provider: PROVIDER_NAMES[provider], model: capital(model) });
	return t(session ? "usage.session" : "usage.weekly", { provider: PROVIDER_NAMES[provider] });
}

function windowName(window) {
	if (window.model !== null) return t("usage.window.model", { model: capital(window.model) });
	if (window.seconds === WEEK_SECONDS) return t("usage.window.weekly");
	if (window.seconds === null) return window.label;
	return window.seconds >= 86_400 ? t("usage.window.days", { count: Math.round(window.seconds / 86_400) }) : t("usage.window.hours", { count: Math.round(window.seconds / 3_600) });
}

function capital(word) {
	return word.charAt(0).toUpperCase() + word.slice(1);
}

export function createUsagePanel({ section, storage, now, fetchUsage, openAccounts, fold, onSignIn }) {
	const doc = section.ownerDocument;
	let side = storage.getItem(SIDE_KEY) === "used" ? "used" : "left";
	/** The last good answer. It stays on screen through a read that failed or was refused. */
	let data = null;
	/** "loading" until the first answer; then null after a good read, "failed", or "held" for a refusal that passes by itself. */
	let problem = "loading";
	let details = null;
	let running = null;
	/** The accounts changed while a read ran: its answer may be about the accounts before, so it is not shown and read once more. */
	let outdated = false;

	/** The head of the panel and its switch stay in the page through every draw, so the mark of the switch can slide (web/DESIGN.md 6). */
	const headRow = el(doc, "div", "usage-head"), sides = sideSwitch();

	const redraw = (to) => keepFocus(section, draw, to);

	function choose(next) {
		if (next === side) return;
		side = next;
		storage.setItem(SIDE_KEY, side);
		redraw(`side:${side}`);
	}

	function show(provider) {
		const from = details;
		details = provider;
		redraw(provider === null ? `details:${from}:` : "back");
	}

	/** The switch without its words and its choice: every draw of the head gives it both. */
	function sideSwitch() {
		const group = el(doc, "div", "segments usage-side");
		group.setAttribute("role", "radiogroup");
		for (const name of SIDES) {
			const radio = button(doc, "segment", `side:${name}`, () => choose(name));
			radio.setAttribute("role", "radio");
			group.append(radio);
		}
		group.addEventListener("keydown", (ev) => {
			const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ev.key];
			if (step === undefined) return;
			ev.preventDefault();
			choose(SIDES[(SIDES.indexOf(side) + step + SIDES.length) % SIDES.length]);
		});
		return group;
	}

	function head() {
		const title = heading(doc, "h2", "usage-title", t("usage.title"));
		title.id = "usage-title";
		const folder = button(doc, "glass usage-fold", "fold", fold);
		folder.setAttribute("aria-label", t("usage.fold.label"));
		folder.append(icon(doc, "panel-right-close", 15), el(doc, "span", "", t("usage.fold")));
		sides.setAttribute("aria-label", t("usage.side"));
		slideMark(sides.children[SIDES.indexOf(side)], () => SIDES.forEach((name, at) => {
			const radio = sides.children[at];
			radio.setAttribute("aria-checked", String(name === side));
			radio.tabIndex = name === side ? 0 : -1;
			radio.textContent = t(`usage.side.${name}`);
		}));
		// The stylesheet keeps the end of the first line for the button; a switch that has no room beside the title goes under it.
		keep(headRow, [title, sides, folder]);
		return headRow;
	}

	/**
	 * What a pointer, a press or the keyboard finds of the mark at [pace]: a tip (web/tooltip.js) with the use it suggests, which a screen
	 * reader hears after [whose] it is. The stylesheet makes it wider than the line and keeps it off the next account's.
	 */
	function paceMark(pace, focus, whose) {
		const words = t(`usage.pace.${side}`, { percent: suggested(pace, side) });
		const mark = el(doc, "button", "usage-mark");
		mark.type = "button";
		mark.dataset.focus = focus;
		mark.setAttribute("style", `--at: ${pace}%`);
		mark.setAttribute("aria-label", `${whose}: ${words}`);
		mark.setAttribute("data-tip-keep", "");
		mark.setAttribute("data-tip-press", "");
		mark.setAttribute("data-tip", words);
		return mark;
	}

	/** The bar of [shown] for the [window] of [account], which the mark calls [whose]. Without a known reset there is no mark. */
	function bar(shown, account, window, whose) {
		const track = el(doc, "div", "usage-bar");
		const fill = el(doc, "span", "usage-fill");
		fill.setAttribute("style", `width: ${shown.percent}%`);
		track.append(fill);
		if (shown.pace !== null) {
			const mark = el(doc, "span", "usage-pace");
			mark.setAttribute("style", `left: ${shown.pace}%`);
			track.append(mark, paceMark(shown.pace, `pace:${account.provider}:${account.number}:${window.label}`, whose));
		}
		return track;
	}

	function signIn(account) {
		const go = button(doc, "glass usage-signin", `signin:${account.provider}:${account.number}`, () => openAccounts({ provider: account.provider, number: account.number }));
		go.textContent = t("usage.signIn");
		go.setAttribute("aria-label", t("usage.signIn.label", { number: account.number }));
		return go;
	}

	/** One account's column. Its picture is hidden from a screen reader, which hears the one sentence at its head instead. */
	function column({ account, window }) {
		const item = el(doc, "li", "usage-account");
		const top = mute(el(doc, "div", "usage-account-top"));
		top.append(el(doc, "span", "usage-number", String(account.number)));
		const name = t("usage.account", { number: account.number });
		const gap = gapOf(account, window) ?? (hasReset(window, now()) ? "reset" : null);
		if (gap !== null) {
			const words = gap === "sign_in" ? signIn(account) : mute(el(doc, "span", "usage-word", t(gap === "failed" || gap === "reset" ? `usage.state.${gap}` : "usage.state.none")));
			item.append(el(doc, "span", "sr-only", `${name}: ${t(`usage.note.${gap}`)}`), top, el(doc, "div", "usage-bar"), words);
			return item;
		}
		const shown = barOf(window, side, now());
		const until = window.resetsAt === null ? null : Date.parse(window.resetsAt) - now();
		const asOf = account.state === "stale" && account.readAt !== null ? t("usage.asOf", { time: stamp(account.readAt, now()) }) : null;
		const said = [name, t(`usage.value.${side}`, { percent: shown.percent }), until === null ? null : t("usage.resets", { time: untilSaid(until) }), asOf];
		top.append(el(doc, "span", "usage-percent", `${shown.percent}%`));
		item.append(el(doc, "span", "sr-only", said.filter((part) => part !== null).join(", ")), top, bar(shown, account, window, name), mute(el(doc, "span", "usage-until", until === null ? "" : untilText(until))));
		if (asOf !== null) item.append(mute(el(doc, "span", "usage-stale", asOf)));
		return item;
	}

	function limit(row) {
		const { provider, model, session, columns } = row;
		const name = limitName(row);
		// In every block but the weekly one an account without that limit keeps its place empty: the weekly block already says why.
		const empty = ({ window }) => !weekly(row) && window === null;
		const having = columns.filter((entry) => !empty(entry)).length;
		const count = having === 1 ? t("usage.accounts.one") : t("usage.accounts", { count: having });
		const more = button(doc, "insight-link", `details:${provider}:${session ? "5h" : model ?? ""}`, () => show(provider));
		more.setAttribute("aria-label", `${name}: ${count} · ${t("usage.details")}`);
		more.append(el(doc, "span", "", `${count} · ${t("usage.details")}`), icon(doc, "chevron-right", 12));
		const top = el(doc, "div", "usage-limit-head");
		top.append(el(doc, "h3", "usage-limit-name", name), el(doc, "span", "usage-limit-side", t(`usage.side.${side}`)), more);
		const list = el(doc, "ul", "usage-accounts");
		list.dataset.cols = String(Math.min(columns.length, ACCOUNTS_IN_ROW));
		list.append(...columns.map((entry) => (empty(entry) ? mute(el(doc, "li", "usage-account")) : column(entry))));
		const block = el(doc, "div", "usage-limit");
		block.dataset.provider = provider;
		block.append(top, list);
		return block;
	}

	function windowRow(account, window) {
		const name = windowName(window);
		const top = el(doc, "div", "usage-window-top");
		const row = el(doc, "li", "usage-window");
		if (hasReset(window, now())) {
			top.append(el(doc, "span", "usage-window-name", name), el(doc, "span", "usage-word", t("usage.state.reset")));
			row.append(top, el(doc, "div", "usage-bar"), el(doc, "span", "usage-window-reset", t("usage.note.reset")));
			return row;
		}
		const shown = barOf(window, side, now());
		top.append(el(doc, "span", "usage-window-name", name), el(doc, "span", "usage-window-value", t(`usage.value.${side}`, { percent: shown.percent })));
		const reset = window.resetsAt === null ? t("usage.noReset") : t("usage.resetLine", { time: untilSaid(Date.parse(window.resetsAt) - now()), date: stamp(window.resetsAt, now()) });
		row.append(top, bar(shown, account, window, name), el(doc, "span", "usage-window-reset", reset));
		return row;
	}

	function detail(account) {
		const item = el(doc, "li", "usage-detail");
		item.dataset.provider = account.provider;
		const top = el(doc, "div", "usage-detail-head");
		top.append(mute(el(doc, "span", "usage-number", String(account.number))), el(doc, "span", "sr-only", t("usage.account", { number: account.number })), el(doc, "span", "usage-detail-name", account.name));
		if (account.pinned) top.append(el(doc, "span", "usage-pin", t("usage.pinned")));
		item.append(top);
		const gap = gapOf(account, account.windows[0] ?? null);
		if (gap !== null) item.append(el(doc, "p", "usage-detail-note", t(`usage.note.${gap}`)));
		else if (account.state === "stale" && account.readAt !== null) item.append(el(doc, "p", "usage-detail-note", t("usage.note.stale", { time: stamp(account.readAt, now()) })));
		if (gap === "sign_in") item.append(signIn(account));
		if (account.windows.length > 0) {
			const list = el(doc, "ul", "usage-windows");
			list.append(...account.windows.map((window) => windowRow(account, window)));
			item.append(list);
		}
		if (account.state === "ok" && account.readAt !== null) item.append(el(doc, "span", "usage-read", t("usage.readAt", { time: stamp(account.readAt, now()) })));
		return item;
	}

	function detailsView() {
		const back = button(doc, "glass usage-back", "back", () => show(null));
		back.setAttribute("aria-label", t("usage.back.label"));
		back.append(icon(doc, "chevron-left", 14), el(doc, "span", "", t("usage.back")));
		const top = el(doc, "div", "usage-details-head");
		top.append(back, el(doc, "h3", "usage-details-title", t("usage.details.title", { provider: PROVIDER_NAMES[details] })));
		const list = el(doc, "ul", "usage-detail-list");
		list.append(...data.accounts.filter((account) => account.provider === details).map(detail));
		const box = el(doc, "div", "usage-details");
		box.append(top, list);
		return box;
	}

	function note(text, act) {
		const line = el(doc, "p", "usage-note");
		line.setAttribute("role", "status");
		line.append(el(doc, "span", "", text));
		if (act) {
			const go = button(doc, "glass usage-act", act.focus, act.press);
			go.textContent = act.label;
			line.append(go);
		}
		return line;
	}

	function notice() {
		if (problem === "failed") {
			const text = data?.readAt ? t("usage.failed.kept", { time: stamp(data.readAt, now()) }) : t("usage.failed");
			return note(text, { focus: "retry", label: t("usage.retry"), press: refresh });
		}
		if (problem === "held") return data === null ? note(t("usage.held")) : null;
		if (problem === null && data.accounts.length === 0) return note(t("usage.empty"), { focus: "accounts", label: t("usage.empty.open"), press: () => openAccounts(null) });
		return null;
	}

	/** The room of the blocks while nothing is read yet: still shapes of the final height, and the words for a screen reader. */
	function placeholders() {
		const box = el(doc, "div", "usage-limits");
		box.append(el(doc, "span", "sr-only", t("usage.loading")));
		for (let block = 0; block < GHOSTS; block++) box.append(mute(el(doc, "div", "usage-ghost")));
		return box;
	}

	function body() {
		if (data === null) return problem === "failed" ? null : placeholders();
		if (details !== null) return detailsView();
		const blocks = usageLimits(data);
		if (blocks.length === 0) return null;
		const box = el(doc, "div", "usage-limits");
		box.append(...blocks.map(limit));
		return box;
	}

	function draw() {
		section.setAttribute("aria-busy", String(problem === "loading"));
		keep(section, [head(), notice(), body()].filter((part) => part !== null));
	}

	/** The answer as the panel keeps it, or the word of what went wrong. */
	async function read() {
		try {
			const answer = await fetchUsage();
			const body = await answer.json().catch(() => null);
			if (answer.status === 200) return parseUsage(body) ?? "failed";
			const refusal = TEMPORARY[answer.status];
			return refusal !== undefined && record(body) && body.error === refusal ? "held" : "failed";
		} catch {
			return "failed";
		}
	}

	/** A read that is running is not started again: every caller gets the same one. `changed`: the accounts are others than at its start. */
	function refresh(changed = false) {
		if (running !== null && changed) outdated = true;
		running ??= read().then((result) => {
			running = null;
			if (outdated) {
				outdated = false;
				return refresh();
			}
			if (typeof result === "string") {
				problem = result;
			} else {
				data = result;
				problem = null;
				onSignIn(firstSignIn(data));
			}
			if (details !== null && !data?.accounts.some((account) => account.provider === details)) details = null;
			redraw();
		});
		return running;
	}

	onLanguageChange(() => redraw());
	draw();
	return {
		refresh, redraw: () => redraw(), summary: (provider) => usageSummary(data, side, provider), reached: () => usageReached(data, now()),
		nextReset: () => (data === null ? null : resetAfter(data, now())), againAt: () => usageAgainAt(data),
	};
}

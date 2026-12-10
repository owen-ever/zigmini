// Web onboarding todo 7 (plan web-onboarding-login): the setup steps of /setup and the Notion token field of the web UI.
// The bootstrap page of `zigmini setup` (and the URL the terminal prints) leads to /setup: the same web app, with its
// settings dialog shown one group of sections at a time: Model accounts, Notion, Phone and external access, Done. The
// sections are the ordinary settings sections; setup only decides which one shows and when the user may go on.
// Leaving setup (the last step, or closing the dialog) loads the page again at "/", so the normal page starts clean.
// The Notion token is write-only: the page sends it once and afterwards knows only whether one is set.
import { ask } from "./accounts.js";
import { onLanguageChange, registerStrings, t } from "./i18n.js";
import strings from "./i18n/accounts.js";

registerStrings(strings);

export const SETUP_PATH = "/setup";
export const NOTION_TOKEN_PATH = "/api/settings/notion-token";
/** The steps, each with the settings sections (ids of web/index.html) it shows. */
export const SETUP_STEPS = Object.freeze([
	Object.freeze({ id: "accounts", sections: Object.freeze(["accounts"]) }),
	Object.freeze({ id: "notion", sections: Object.freeze(["notion-settings"]) }),
	Object.freeze({ id: "phone", sections: Object.freeze(["enroll", "app-download"]) }),
	Object.freeze({ id: "done", sections: Object.freeze(["setup-done"]) }),
]);

export function setupWanted(pathname) {
	return pathname === SETUP_PATH;
}

/** Plan todo 7: the accounts step goes on with a usable account, or with the explicit "Skip for now"; no other step waits. */
function gated(at, ready) {
	return SETUP_STEPS[at].id === "accounts" && !ready;
}

/** The step after "next", "skip" or "back". Next does nothing while the step waits; skip does nothing unless it does. */
export function setupTransition(at, action, ready) {
	if (action === "back") return at - 1;
	if (action === "skip" ? !gated(at, ready) : gated(at, ready)) return at;
	return at + 1;
}

export function setupView(at, ready) {
	const step = SETUP_STEPS[at];
	const last = at === SETUP_STEPS.length - 1;
	return {
		step: step.id, sections: step.sections, count: t("setup.count", { n: at + 1, total: SETUP_STEPS.length }), intro: `setup.intro.${step.id}`,
		back: at > 0, skip: gated(at, ready), next: !gated(at, ready), nextKey: last ? "setup.finish" : "setup.next", finish: last,
		doneKey: ready ? "setup.done.ready" : "setup.done.skipped",
	};
}

/**
 * Binds the steps to the settings dialog. Outside /setup nothing here touches the page. `deps.access` are the nodes of
 * the external access block: in setup they move ahead of the enrollment QR, because the phone step reads top-down
 * (choose how the phone connects, which may turn the app port on, then scan).
 */
export function mountSetup(deps) {
	const active = setupWanted(deps.pathname);
	const s = { at: 0, ready: false, started: false };

	/** A text with its key, so the page's own language redraw (web/i18n.js applyI18n) keeps it current too. */
	function say(node, key) {
		node.setAttribute("data-i18n", key);
		node.textContent = t(key);
	}

	function render() {
		const view = setupView(s.at, s.ready);
		for (const step of SETUP_STEPS) for (const id of step.sections) deps.section(id).classList.toggle("setup-current", step.id === view.step);
		say(deps.title, "setup.title");
		say(deps.intro, view.intro);
		deps.count.textContent = view.count;
		deps.back.hidden = !view.back;
		deps.skip.hidden = !view.skip;
		deps.next.disabled = !view.next;
		say(deps.next, view.nextKey);
		say(deps.doneLine, view.doneKey);
	}

	/** A new step starts at the dialog's title, for the keyboard and for a screen reader. */
	function go(action) {
		s.at = setupTransition(s.at, action, s.ready);
		render();
		deps.title.focus();
	}

	function start() {
		if (!active) return;
		s.started = true;
		deps.settings.classList.add("onboarding");
		deps.enroll.replaceChildren(...deps.access, ...[...deps.enroll.children].filter((node) => !deps.access.includes(node)));
		deps.intro.hidden = false;
		deps.foot.hidden = false;
		deps.back.onclick = () => go("back");
		deps.skip.onclick = () => go("skip");
		deps.next.onclick = () => setupView(s.at, s.ready).finish ? deps.navigate("/") : go("next");
		render();
		deps.open();
	}

	onLanguageChange(() => {
		if (s.started) render();
	});
	return {
		active,
		start,
		/** Each accounts status the section read: whether a usable account exists. */
		status(read) {
			s.ready = read.ready;
			if (s.started) render();
		},
		/** The settings dialog was closed: in setup that leaves setup. */
		closed() {
			if (s.started) deps.navigate("/");
		},
	};
}

function notionFailure(reply) {
	if (reply.status === 0) return t("notion.network");
	if (reply.body?.error === "invalid_token") return t("notion.invalid");
	if (typeof reply.body?.message === "string" && reply.body.message !== "") return reply.body.message;
	return t("notion.http", { status: reply.status });
}

/** The state line for an answer of the Notion route. Off the Mac (403 mac_only) the field is not offered at all. */
export function notionView(reply) {
	if (reply.status === 200 && typeof reply.body?.set === "boolean") return { line: t(reply.body.set ? "notion.set" : "notion.unset"), form: true, error: false };
	if (reply.status === 403 && reply.body?.code === "mac_only") return { line: t("notion.macOnly"), form: false, error: false };
	return { line: notionFailure(reply), form: true, error: true };
}

/** The Notion token field. `deps.request` sends with the page's owner proof (the route is the Mac's, src/main.ts). */
export function mountNotion(deps) {
	// The answer the state line was last drawn from, drawn again when the language changes.
	let shown = null;

	function show(reply) {
		shown = reply;
		const view = notionView(reply);
		deps.status.textContent = view.line;
		deps.status.classList.toggle("error", view.error);
		deps.form.hidden = !view.form;
	}

	function say(text, error) {
		deps.message.textContent = text;
		deps.message.classList.toggle("error", error);
	}

	async function start() {
		say("", false);
		show(await ask(deps.request, NOTION_TOKEN_PATH));
	}

	deps.form.onsubmit = async (ev) => {
		ev.preventDefault();
		const token = deps.input.value.trim();
		// The field is emptied before the request leaves; the token is in the request body only.
		deps.input.value = "";
		if (token === "") return say(t("notion.empty"), true);
		deps.save.disabled = true;
		const reply = await ask(deps.request, NOTION_TOKEN_PATH, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
		deps.save.disabled = false;
		if (reply.status !== 200) return say(notionFailure(reply), true);
		show(reply);
		say(t("notion.saved"), false);
	};

	onLanguageChange(() => {
		if (shown === null) return;
		show(shown);
		say("", false);
	});
	return { start };
}

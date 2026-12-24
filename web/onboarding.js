// Web onboarding todo 7 (plan web-onboarding-login): the setup steps of /setup.
// The bootstrap page of `zigmini setup` (and the URL the terminal prints) leads to /setup: the same web app, with its
// settings dialog shown one group of sections at a time: Model accounts, Phone and external access, Done. The
// sections are the ordinary settings sections; setup only decides which one shows and when the user may go on.
// Leaving setup (the last step, or closing the dialog) loads the page again at "/", so the normal page starts clean.
import { onLanguageChange, registerStrings, t } from "./i18n.js";
import strings from "./i18n/accounts.js";

registerStrings(strings);

export const SETUP_PATH = "/setup";
/** The steps, each with the settings sections (ids of web/index.html) it shows. */
export const SETUP_STEPS = Object.freeze([
	Object.freeze({ id: "accounts", sections: Object.freeze(["accounts"]) }),
	Object.freeze({ id: "phone", sections: Object.freeze(["app-download", "enroll"]) }),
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
 * the external access block. The phone step reads top-down (bug 759): choose how the phone connects, which may turn the app
 * port on, then download the app, then enroll with it. So in setup the block moves to the top of the app download, and the
 * enrollment moves behind it.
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
		const download = deps.section("app-download");
		download.prepend(...deps.access);
		download.after(deps.section("enroll"));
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

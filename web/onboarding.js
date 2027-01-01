// Web onboarding todo 7 (plan web-onboarding-login): the setup steps of /setup.
// The bootstrap page of `zigmini setup` (and the URL the terminal prints) leads to /setup: the same web app, with its
// settings shown one group of sections at a time: Model accounts, Phone and external access, Done. The
// sections are the ordinary settings sections; setup only decides which one shows and when the user may go on.
// Leaving setup (the last step, or closing the settings) loads the page again at "/", so the normal page starts clean.
// Beside the step stands the list of all steps, in the shape of the bootstrap page's list (web/onboarding-bootstrap), whose
// own steps come first as finished: the two pages read as one flow.
import { onLanguageChange, registerStrings, t } from "./i18n.js";
import strings from "./i18n/accounts.js";

registerStrings(strings);

export const SETUP_PATH = "/setup";
/** The steps, each with the settings sections (ids of web/index.html) it shows, in reading order (bug 759: how the phone connects, the app, the enrollment). */
export const SETUP_STEPS = Object.freeze([
	Object.freeze({ id: "accounts", sections: Object.freeze(["accounts"]) }),
	Object.freeze({ id: "phone", sections: Object.freeze(["access-settings", "app-download", "enroll"]) }),
	Object.freeze({ id: "done", sections: Object.freeze(["setup-done"]) }),
]);
/** The steps of the bootstrap page (web/onboarding-bootstrap/app.js). Whoever reaches /setup has them behind. */
export const INSTALL_STEPS = Object.freeze(["language", "consent", "license", "install", "start"]);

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
		step: step.id, sections: step.sections, count: t("setup.count", { n: at + 1, total: SETUP_STEPS.length }), title: `setup.title.${step.id}`,
		// The last step's line says whether zigmini can answer yet.
		intro: last ? (ready ? "setup.done.ready" : "setup.done.skipped") : `setup.intro.${step.id}`,
		back: at > 0, skip: gated(at, ready), next: !gated(at, ready), nextKey: last ? "setup.finish" : "setup.next", finish: last,
	};
}

/**
 * The step list: the bootstrap page's steps, all finished, then the setup steps. A row is "done", "current", "skipped" or ""
 * (still to come). A step the user passed is done only when what it sets up is really there (a usable account, a registered
 * phone); otherwise it was skipped.
 */
export function setupSteps(at, facts) {
	const there = { accounts: facts.ready, phone: (facts.phones ?? 0) > 0 };
	return [
		{ key: "setup.group.install", steps: INSTALL_STEPS.map((id) => ({ key: `setup.step.${id}`, kind: "done" })) },
		{ key: "setup.group.setup", steps: SETUP_STEPS.map((step, i) => ({ key: `setup.step.${step.id}`, kind: i === at ? "current" : i > at ? "" : there[step.id] ? "done" : "skipped" })) },
	];
}

/** What the last step says was set up, from what the page read alone: the accounts that are signed in, and the phones when the page knows their number. */
export function setupSummary(facts) {
	const names = facts.names.join(", ");
	const accounts = facts.ready ? { kind: "done", key: names ? "setup.done.accounts.named" : "setup.done.accounts.ready", params: { names } }
		: { kind: "skipped", key: "setup.done.accounts.skipped", params: {} };
	if (facts.phones === null) return [accounts];
	return [accounts, facts.phones === 0 ? { kind: "skipped", key: "setup.done.phone.none", params: {} }
		: { kind: "done", key: facts.phones === 1 ? "setup.done.phone.one" : "setup.done.phone.many", params: { count: facts.phones } }];
}

/** Binds the steps to the settings. Outside /setup nothing here touches the page. */
export function mountSetup(deps) {
	const active = setupWanted(deps.pathname);
	const s = { at: 0, ready: false, names: [], phones: null, started: false };
	/** The step list under the logo, drawn again with each step; the logo stays. */
	let groups = null;

	/** A text with its key, so the page's own language redraw (web/i18n.js applyI18n) keeps it current too. */
	function say(node, key) {
		node.setAttribute("data-i18n", key);
		node.textContent = t(key);
	}

	function make(tag, className, text = "") {
		const node = deps.document.createElement(tag);
		node.className = className;
		node.textContent = text;
		return node;
	}

	/** A step is no control: the stylesheet draws its number or check, and the current row wears the main button material (theme.css). */
	function stepRow(step) {
		const name = t(step.key);
		const row = make("li", step.kind === "current" ? "current glass main" : step.kind, name);
		if (step.kind === "current") row.setAttribute("aria-current", "step");
		else if (step.kind !== "") row.setAttribute("aria-label", t(`setup.steps.${step.kind}`, { name }));
		return row;
	}

	function drawSteps() {
		groups.replaceChildren(...setupSteps(s.at, s).map((group, index) => {
			const name = make("p", "setup-group-name", t(group.key));
			name.id = `setup-group-${index}`;
			const list = make("ol", "setup-list");
			list.setAttribute("aria-labelledby", name.id);
			list.append(...group.steps.map(stepRow));
			const box = make("div", "setup-group");
			box.append(name, list);
			return box;
		}));
	}

	function render() {
		const view = setupView(s.at, s.ready);
		// What the guide of the first setup (web/setup-guide.js) reads here: the step, and whether zigmini can answer.
		deps.settings.setAttribute("data-step", view.step);
		deps.settings.setAttribute("data-ready", String(s.ready));
		for (const step of SETUP_STEPS) for (const id of step.sections) deps.section(id).classList.toggle("setup-current", step.id === view.step);
		say(deps.title, view.title);
		say(deps.intro, view.intro);
		deps.count.textContent = view.count;
		deps.back.hidden = !view.back;
		deps.skip.hidden = !view.skip;
		deps.next.disabled = !view.next;
		say(deps.next, view.nextKey);
		// The stylesheet draws the icon of the button that leaves setup.
		deps.next.classList.toggle("setup-finish", view.finish);
		drawSteps();
		deps.summary.replaceChildren(...setupSummary(s).map((row) => make("li", row.kind, t(row.key, row.params))));
	}

	/** A new step starts at the title, for the keyboard and for a screen reader. */
	function go(action) {
		s.at = setupTransition(s.at, action, s.ready);
		render();
		deps.title.focus();
	}

	function start() {
		if (!active) return;
		s.started = true;
		deps.settings.classList.add("onboarding");
		// The phone step reads top-down (bug 759): how the phone connects, the app, then the enrollment. The settings keep their order.
		deps.section("app-download").after(deps.section("enroll"));
		const brand = make("div", "setup-brand");
		brand.append(make("span", "logo-name", "zigmini"));
		groups = make("div", "setup-groups");
		deps.steps.append(brand, groups);
		deps.logo(brand);
		deps.steps.hidden = false;
		deps.intro.hidden = false;
		deps.foot.hidden = false;
		// Work 47ca2c5d: a hook for a guide that points at the thing to press; it is the way on whenever it is not disabled.
		deps.next.setAttribute("data-action", "setup-next");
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
		/** Each accounts status the section read: whether a usable account exists, and which providers are signed in. */
		status(read) {
			s.ready = read.ready;
			s.names = (read.providers ?? []).filter((provider) => provider.state === "ok").map((provider) => provider.name);
			if (s.started) render();
		},
		/** Each list of registered phones the page read: how many there are. */
		phones(count) {
			s.phones = count;
			if (s.started) render();
		},
		/** The settings were closed: in setup that leaves setup. */
		closed() {
			if (s.started) deps.navigate("/");
		},
	};
}

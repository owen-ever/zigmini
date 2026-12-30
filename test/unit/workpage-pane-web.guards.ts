import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as WorkPageWeb from "../../web/workpage.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { SwitchPage } from "../fixtures/switch-page.ts";
import { type FakeEl, press } from "../fixtures/tour-dom.ts";
import { ago, detailOf, facts, good, type Modules, named, names, rig, row, state, texts, trouble } from "./workpage-web.guards.ts";

export { load, type Modules } from "./workpage-web.guards.ts";

// Mutation guard tests for the second tab of a work's detail (web/workpage.js): the page offers a pane, the detail shows two tabs in
// its head, mounts the pane for the work on screen and leaves it when the tab, the work or the detail goes. The rig and the board are
// those of workpage-web.guards.ts. The pane here is a stand-in that notes what the detail asks of it: what a pane shows is not the
// detail's business. A tab and its part are told by what ties them (the one names the other), never by an id written out here.
// The same for the part of its own that a page adds to the facts of a work (talk): its controls under the lines about the work, the
// facts and the recent activity that go with it, and the detail as a sheet over the screen. The controls here are a stand-in too.

type Rig = ReturnType<typeof rig>;

/** A pane that notes what the detail asks of it. What it draws is one button, so a guard sees whether the keyboard focus stays in it. */
function paneOf(label = "Pane") {
	const calls: string[] = [];
	const hosts: FakeEl[] = [];
	const said = { label };
	const pane: WorkPageWeb.WorkPagePane = {
		label: () => said.label,
		mount(host, workId) {
			const el = host as unknown as FakeEl;
			el.append(el.doc.createElement("button"));
			hosts.push(el);
			calls.push(`mount ${workId}`);
		},
		leave: () => { calls.push("leave"); },
	};
	return { pane, calls, hosts, said };
}

const tabsOf = (detail: FakeEl): FakeEl[] => detail.querySelectorAll('[role="tab"]');
/** The tabs as a user meets them: the words of each, whether it is chosen, and whether the Tab key comes to it. */
const tabs = (detail: FakeEl) => tabsOf(detail).map((tab) => [tab.textContent, tab.getAttribute("aria-selected"), tab.tabIndex]);
const chosen = (detail: FakeEl) => tabsOf(detail).map((tab) => tab.getAttribute("aria-selected"));

function panelOf(detail: FakeEl): FakeEl {
	const found = detail.querySelector('[role="tabpanel"]');
	ok(found, "no part of a tab");
	return found;
}

/** A page with the pane open on the most urgent work of the board, w2. */
function opened(m: Modules, options: { layered?: boolean } = {}) {
	const r = rig(m, options), p = paneOf();
	r.page.update(state(trouble()));
	r.page.offer(p.pane);
	if (options.layered) r.page.select("w2");
	named(r.detail, "tab:pane").click();
	return { r, p };
}

const NO_BOARD: WorkPageWeb.WorkPageState = { view: { mode: "unavailable", slots: [] }, online: true, lastAt: null, decisions: [] };

/** An element as a page shows it: its tag, its attributes, its own text, whether it is hidden or disabled, and its children the same way. */
const shape = (el: FakeEl): unknown => [el.tag, [...el.attrs].sort(), el.text, el.hidden, el.disabled, el.children.map(shape)];

type Told = { readonly at: string; readonly text: string };

/** A part of the page's own for the facts of a work: controls that are one element with a button in it, and events. It notes what the detail asks of it. */
function talkOf(r: Rig, events: readonly Told[] = []) {
	const asked: string[] = [];
	const box = r.doc.createElement("div"), stop = r.doc.createElement("button");
	box.className = "own-controls";
	stop.dataset.focus = "own:stop";
	box.append(stop);
	const said: { controls: FakeEl | null; events: readonly Told[] } = { controls: box, events };
	const talk: WorkPageWeb.WorkPageTalk = {
		controls(workId) {
			asked.push(`controls ${workId}`);
			return said.controls as unknown as HTMLElement | null;
		},
		events(workId) {
			asked.push(`events ${workId}`);
			return said.events;
		},
	};
	return { talk, asked, box, stop, said };
}

const classes = (els: readonly FakeEl[]): string[] => els.map((el) => el.className);
/** The parts of the body under the head, by their classes and in their order. */
const parts = (detail: FakeEl): string[] => classes(detail.querySelector(".work-detail-body")?.children ?? []);
/** The lines of the recent activity: the tone of the dot, the words, and the time. */
const lines = (detail: FakeEl) => detail.querySelectorAll(".work-report").map((entry) => [entry.querySelector(".work-dot")?.dataset.tone, texts(entry, ".work-report-text")[0], texts(entry, ".work-report-when")[0]]);
/** The two pictures of the close button: the one of a column, and the one of a layer over the screen. */
const closeIcons = (detail: FakeEl) => named(detail, "close").children.map((picture) => [picture.className, picture.getAttribute("style")]);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "without a pane the detail has no tab and is the detail it was, also after a pane came and went", run: async (m) => {
		const plain = rig(m), other = rig(m), p = paneOf();
		/** The same step on both pages. On the second one a pane comes before the step and goes after it. */
		const both = async (step: (r: Rig) => unknown) => {
			await step(plain);
			other.page.offer(p.pane);
			await step(other);
			other.page.offer(null);
			deepStrictEqual(shape(other.detail), shape(plain.detail));
			deepStrictEqual(plain.detail.querySelectorAll('[role="tablist"], [role="tab"], [role="tabpanel"], .work-tabs, .work-pane').length, 0);
		};
		await both((r) => r.page.update(state(trouble())));
		deepStrictEqual([plain.detail.children.map((el) => el.className), plain.detail.children[0]?.children.map((el) => el.className)], [["work-detail-head", "work-detail-body"], ["work-detail-title"]]);
		await both(async (r) => strictEqual(await r.answer(good(detailOf({ activity: [{ at: new Date(0).toISOString(), kind: "progress", summary: "a report" }] }))), true));
		await both((r) => r.page.select("w3"));
		await both((r) => r.page.select(null));
		await both((r) => r.page.update(state(trouble(), { decisions: [{ id: "d7", workId: "w2" }] })));
		await both((r) => r.page.update(state(trouble(), { online: false })));
		await both((r) => r.page.update(state([null, null])));
		await both((r) => r.page.update(NO_BOARD));
		deepStrictEqual(p.calls, []);
	} },
	{ name: "a pane gives the detail of a work two tabs in its head: the facts first and chosen, each tab tied to the part it shows", run: (m) => {
		const t = m.i18n.t;
		const r = rig(m), p = paneOf("Pane");
		r.page.update(state(trouble()));
		r.page.offer(p.pane);
		// In the head the tabs stand behind the title; the close button of a picked work comes first, as before.
		const head = r.detail.children[0]!;
		deepStrictEqual(head.children.map((el) => el.className), ["work-detail-title", "segments work-tabs"]);
		deepStrictEqual([head.children[1]?.getAttribute("role"), head.children[1]?.getAttribute("aria-label")], ["tablist", t("workpage.title")]);
		deepStrictEqual(tabs(r.detail), [[t("workpage.tab.info"), "true", 0], ["Pane", "false", -1]]);
		deepStrictEqual(tabsOf(r.detail).map((tab) => [tab.tag, tab.type, tab.className]), Array(2).fill(["button", "button", "segment"]));
		// Each tab names the part it shows, and that part names the chosen tab.
		const panel = panelOf(r.detail), ids = tabsOf(r.detail).map((tab) => tab.id);
		deepStrictEqual([[...ids, panel.id].includes(""), new Set([...ids, panel.id]).size], [false, 3]);
		deepStrictEqual([tabsOf(r.detail).map((tab) => tab.getAttribute("aria-controls")), panel.getAttribute("aria-labelledby")], [[panel.id, panel.id], ids[0]]);
		// The facts are the body they were, and no pane is mounted before its tab is pressed.
		deepStrictEqual([panel.className, panel.hasAttribute("tabindex"), r.detail.children.map((el) => el.className), p.calls], ["work-detail-body", false, ["work-detail-head", "work-detail-body"], []]);
		deepStrictEqual(names(r.detail), ["title", "tab:info", "tab:pane", "copy", "problem:w3", "problem:w5"]);
		r.page.select("w3");
		deepStrictEqual(r.detail.children[0]?.children.map((el) => el.className), ["icon-btn work-detail-close", "work-detail-title", "segments work-tabs"]);
		// Without a work on screen there is nothing to show two parts of: an empty board, a board not read yet, no connection.
		for (const none of [state([null, null]), NO_BOARD, state(trouble(), { online: false })]) {
			r.page.update(none);
			deepStrictEqual([tabsOf(r.detail).length, r.detail.querySelectorAll('[role="tablist"], [role="tabpanel"]').length], [0, 0]);
		}
		deepStrictEqual(p.calls, []);
	} },
	{ name: "the second tab mounts the pane for the work on screen under the lines about that work; the first tab leaves it and shows the facts again", run: async (m) => {
		const r = rig(m), p = paneOf();
		r.page.update(state(trouble()));
		strictEqual(await r.answer(good(detailOf({ reason: "the whole reason of w2" }))), true);
		r.page.offer(p.pane);
		named(r.detail, "tab:pane").click();
		deepStrictEqual(p.calls, ["mount w2"]);
		const panel = panelOf(r.detail), host = p.hosts[0]!;
		// The body under the head is the pane's part: the lines about the work, then the element the pane fills.
		deepStrictEqual([r.detail.children.map((el) => el.className), r.detail.children[1] === panel, panel.children.map((el) => el.className), panel.children[1] === host],
			[["work-detail-head", "work-detail-body"], true, ["work-chosen", "work-pane"], true]);
		deepStrictEqual([texts(panel, ".work-state .work-tag")[0], texts(panel, ".work-when")[0], texts(panel, ".work-title")[0], texts(panel, ".work-reason")[0]], ["is broken", "21 ago", "title w2", "the whole reason of w2"]);
		deepStrictEqual(tabs(r.detail), [[m.i18n.t("workpage.tab.info"), "false", -1], ["Pane", "true", 0]]);
		// Nothing in a pane has to take the keyboard focus, so its part does; it is named by its tab.
		deepStrictEqual([panel.hasAttribute("tabindex"), panel.tabIndex, panel.getAttribute("aria-labelledby"), tabsOf(r.detail).map((tab) => tab.getAttribute("aria-controls"))],
			[true, 0, named(r.detail, "tab:pane").id, [panel.id, panel.id]]);
		// The facts and the reports are not there, and their controls with them.
		deepStrictEqual([r.detail.querySelectorAll(".work-facts, .work-activity, .work-problems").length, names(r.detail)], [0, ["title", "tab:info", "tab:pane"]]);
		// The chosen tab pressed again mounts nothing again.
		named(r.detail, "tab:pane").click();
		deepStrictEqual(p.calls, ["mount w2"]);

		named(r.detail, "tab:info").click();
		deepStrictEqual([p.calls, chosen(r.detail), names(r.detail)], [["mount w2", "leave"], ["true", "false"], ["title", "tab:info", "tab:pane", "copy", "problem:w3", "problem:w5"]]);
		const facts = panelOf(r.detail);
		deepStrictEqual([facts === panel, panel.parent, facts.hasAttribute("tabindex"), facts.getAttribute("aria-labelledby")], [false, null, false, named(r.detail, "tab:info").id]);
		named(r.detail, "tab:info").click();
		deepStrictEqual(p.calls, ["mount w2", "leave"]);
		// Opened again, the pane is mounted again, into an element of its own.
		named(r.detail, "tab:pane").click();
		deepStrictEqual([p.calls, p.hosts.length, p.hosts[1] === host], [["mount w2", "leave", "mount w2"], 2, false]);
	} },
	{ name: "the arrow keys go from one tab to the other and around, Home and End to the first and the last; the tab they come to is chosen and has the focus", run: (m) => {
		const r = rig(m), p = paneOf();
		r.page.update(state(trouble()));
		r.page.offer(p.pane);
		named(r.detail, "tab:info").focus();
		/** Presses a key on the tab that has the focus: which tab is chosen then, whether it has the focus, and whether the tabs took the key. */
		const key = (name: string) => {
			const pressed = press(r.doc, r.doc.activeElement, name);
			const now = tabsOf(r.detail).find((tab) => tab.getAttribute("aria-selected") === "true");
			return [now?.dataset.focus, r.doc.activeElement === now, pressed.down.defaultPrevented];
		};
		deepStrictEqual(key("ArrowRight"), ["tab:pane", true, true]);
		deepStrictEqual(key("ArrowRight"), ["tab:info", true, true]);
		deepStrictEqual(key("ArrowLeft"), ["tab:pane", true, true]);
		deepStrictEqual(key("ArrowLeft"), ["tab:info", true, true]);
		deepStrictEqual(key("End"), ["tab:pane", true, true]);
		deepStrictEqual(key("End"), ["tab:pane", true, true]);
		deepStrictEqual(key("Home"), ["tab:info", true, true]);
		deepStrictEqual(key("Home"), ["tab:info", true, true]);
		deepStrictEqual(p.calls, ["mount w2", "leave", "mount w2", "leave", "mount w2", "leave"]);
		// Another key is the page's own: the tabs do not take it.
		for (const other of ["a", "ArrowDown", "Tab", "Escape"]) deepStrictEqual([key(other), p.calls.length], [["tab:info", true, false], 6], other);
	} },
	{ name: "the head and its tabs are the same elements through every draw, so the mark of the tabs slides from one to the other; it moves only when another tab is chosen", run: async (m) => {
		const r = rig(m), p = paneOf(), screen = new SwitchPage(r.doc);
		r.page.update(state(trouble()));
		r.page.offer(p.pane);
		const parts = () => [r.detail.children[0]!, r.detail.querySelector('[role="tablist"]')!, ...tabsOf(r.detail)];
		const first = parts(), [, , info, other] = first;
		const same = () => parts().every((part, at) => part === first[at]);
		const head = () => first[0]!.children.map((el) => el.dataset.focus ?? el.getAttribute("role"));
		screen.lay([info!, other!], [[100, 140], [140, 200]]);
		named(r.detail, "tab:pane").click();
		deepStrictEqual([same(), screen.slides.length, screen.mark(other!)], [true, 1, [100, 140]]);
		screen.now += 120;
		deepStrictEqual(screen.mark(other!), [120, 170]);
		named(r.detail, "tab:info").click();
		deepStrictEqual([same(), screen.slides.length, screen.mark(info!)], [true, 2, [120, 170]]);
		// The board, an answer about the work, another work and the close button of a picked one draw the detail again: the tab stays.
		r.page.update(state([...trouble(), row("w7", "running", 1)]));
		strictEqual(await r.answer(good(detailOf({ reason: "a reason" }))), true);
		r.page.select("w3");
		deepStrictEqual(head(), ["close", "title", "tablist"]);
		r.page.select(null);
		deepStrictEqual([same(), screen.slides.length, head()], [true, 2, ["title", "tablist"]]);
	} },
	{ name: "a board that changes draws the lines about the work again around the pane, whose part is never taken out", run: async (m) => {
		const { r, p } = opened(m);
		const panel = panelOf(r.detail), host = p.hosts[0]!, inner = host.children[0]!, head = r.detail.children[0];
		// What would move the pane on the screen or take the focus out of it: the whole detail drawn anew, or a part of the pane taken out.
		const jumps: string[] = [];
		const redraw = r.detail.insertBefore;
		r.detail.insertBefore = (node, before) => {
			jumps.push("the detail is drawn anew");
			redraw.call(r.detail, node, before);
		};
		for (const part of [panel, host, inner]) {
			const remove = part.remove;
			part.remove = () => {
				jumps.push(`${part.tag} is taken out`);
				remove.call(part);
			};
		}
		inner.focus();
		// The answer about the work comes while the pane shows: the detail is not drawn anew for it, and its reason stands in the lines about the work.
		strictEqual(await r.answer(good(detailOf({ reason: "the reason that came late" }))), false);
		deepStrictEqual([texts(panel, ".work-reason"), jumps], [["the reason that came late"], []]);
		const moved = state(trouble().map((work) => (work.id === "w2" ? row("w2", "broken", 22, { stateLabel: "is still broken", reported: 1 }) : work)), { decisions: [{ id: "d7", workId: "w2" }] });
		r.page.update(moved);
		deepStrictEqual([texts(panel, ".work-state .work-tag")[0], texts(panel, ".work-when")[0], panel.querySelectorAll(".work-chosen").length], ["is still broken", "22 ago", 1]);
		deepStrictEqual([jumps, r.detail.children[1] === panel, panel.children[1] === host, host.children[0] === inner, r.doc.activeElement === inner, p.calls], [[], true, true, true, true, ["mount w2"]]);
		// The head stays, with the pane's tab still chosen, and the button of a waiting decision stays with the facts.
		deepStrictEqual([r.detail.children[0] === head, chosen(r.detail), names(r.detail)], [true, ["false", "true"], ["title", "tab:info", "tab:pane"]]);
		// A tab that has the focus keeps it.
		named(r.detail, "tab:pane").focus();
		r.page.update(moved);
		deepStrictEqual([r.doc.activeElement === named(r.detail, "tab:pane"), jumps, p.calls], [true, [], ["mount w2"]]);
		// The work is not asked about while its facts do not show: the facts ask when they show again.
		deepStrictEqual(r.calls.fetch, ["w2"]);
		// The words of the pane's tab are the pane's own to say: they are asked for again when the page changes its language.
		const before = m.i18n.getLanguage();
		try {
			p.said.label = "Other words";
			m.i18n.setLanguage(before === "ko" ? "en" : "ko");
			deepStrictEqual([tabs(r.detail), jumps, p.calls], [[[m.i18n.t("workpage.tab.info"), "false", -1], ["Other words", "true", 0]], [], ["mount w2"]]);
		} finally {
			m.i18n.setLanguage(before);
		}
		r.detail.insertBefore = redraw;
		named(r.detail, "tab:info").click();
		deepStrictEqual([r.calls.fetch, names(r.detail).includes("inbox")], [["w2", "w2"], true]);
	} },
	{ name: "the pane is of the work it was opened for: another work on screen, no work or no pane leaves it, and the facts are chosen again", run: (m) => {
		const t = m.i18n.t;
		// Another work is picked.
		const picked = opened(m);
		picked.r.page.select("w3");
		deepStrictEqual([picked.p.calls, chosen(picked.r.detail), texts(picked.r.detail, ".work-title")[0], picked.r.detail.querySelectorAll(".work-facts").length], [["mount w2", "leave"], ["true", "false"], "title w3", 1]);
		// The work itself is picked, and given back: it stays on screen, and the pane with it.
		const same = opened(m);
		same.r.page.select("w2");
		deepStrictEqual([same.p.calls, chosen(same.r.detail), names(same.r.detail)], [["mount w2"], ["false", "true"], ["close", "title", "tab:info", "tab:pane"]]);
		same.r.page.select(null);
		deepStrictEqual([same.p.calls, chosen(same.r.detail), names(same.r.detail)], [["mount w2"], ["false", "true"], ["title", "tab:info", "tab:pane"]]);
		// Another work becomes the most urgent one.
		const urgent = opened(m);
		urgent.r.page.update(state([row("w9", "broken", 1), ...trouble()]));
		deepStrictEqual([urgent.p.calls, chosen(urgent.r.detail), texts(urgent.r.detail, ".work-title")[0]], [["mount w2", "leave"], ["true", "false"], "title w9"]);
		// The work leaves the board, and nothing else is on it.
		const gone = opened(m);
		gone.r.page.update(state([null]));
		deepStrictEqual([gone.p.calls, tabsOf(gone.r.detail).length], [["mount w2", "leave"], 0]);
		// The connection breaks. When it is back, the facts show.
		const lost = opened(m);
		lost.r.page.update(state(trouble(), { online: false }));
		deepStrictEqual([lost.p.calls, tabsOf(lost.r.detail).length], [["mount w2", "leave"], 0]);
		lost.r.page.update(state(trouble()));
		deepStrictEqual([lost.p.calls, chosen(lost.r.detail)], [["mount w2", "leave"], ["true", "false"]]);
		// The page takes the pane away: the tabs go with it, and the focus of a tab goes to the title.
		const taken = opened(m);
		named(taken.r.detail, "tab:pane").focus();
		taken.r.page.offer(null);
		deepStrictEqual([taken.p.calls, tabsOf(taken.r.detail).length, taken.r.doc.activeElement === named(taken.r.detail, "title")], [["mount w2", "leave"], 0, true]);
		// The same pane offered again changes nothing, and another pane takes the place of the first.
		const twice = opened(m), second = paneOf("Second");
		twice.r.page.offer(twice.p.pane);
		deepStrictEqual([twice.p.calls, chosen(twice.r.detail)], [["mount w2"], ["false", "true"]]);
		twice.r.page.offer(second.pane);
		deepStrictEqual([twice.p.calls, second.calls, tabs(twice.r.detail)], [["mount w2", "leave"], [], [[t("workpage.tab.info"), "true", 0], ["Second", "false", -1]]]);
	} },
	{ name: "a detail nobody sees leaves the pane: a column that is hidden, and a layer over the screen that closes", run: (m) => {
		// The Work screen closes: the page hides the column and gives the detail back.
		const { r, p } = opened(m);
		r.detail.hidden = true;
		r.page.select(null);
		deepStrictEqual(p.calls, ["mount w2", "leave"]);
		r.detail.hidden = false;
		r.page.update(state(trouble()));
		deepStrictEqual([p.calls, chosen(r.detail)], [["mount w2", "leave"], ["true", "false"]]);

		// As a layer the detail is seen for a picked work only. The pane stays while the board changes, and goes with the layer.
		const phone = opened(m, { layered: true });
		deepStrictEqual([phone.p.calls, chosen(phone.r.detail), names(phone.r.detail), phone.r.detail.hasAttribute("data-picked")], [["mount w2"], ["false", "true"], ["close", "title", "tab:info", "tab:pane"], true]);
		phone.r.page.update(state([...trouble(), row("w7", "running", 1)]));
		deepStrictEqual([phone.p.calls, chosen(phone.r.detail)], [["mount w2"], ["false", "true"]]);
		named(phone.r.detail, "close").click();
		deepStrictEqual([phone.p.calls, phone.r.detail.hasAttribute("data-picked")], [["mount w2", "leave"], false]);
	} },
	{ name: "without a part of the page's own the detail is the detail it was, also after such a part came and went", run: async (m) => {
		const plain = rig(m), other = rig(m), own = talkOf(other, [{ at: ago(5), text: "an event" }]);
		/** The same step on both pages. On the second one the part comes before the step and goes after it. */
		const both = async (step: (r: Rig) => unknown) => {
			await step(plain);
			other.page.talk(own.talk);
			await step(other);
			other.page.talk(null);
			deepStrictEqual(shape(other.detail), shape(plain.detail));
			deepStrictEqual([plain, other].map((r) => r.detail.querySelectorAll(".work-shade, .work-copy-word, .own-controls").length), [0, 0]);
		};
		await both((r) => r.page.update(state(trouble())));
		await both(async (r) => strictEqual(await r.answer(good(detailOf({ activity: [{ at: ago(9), kind: "progress", summary: "a report" }] }))), true));
		await both((r) => r.page.select("w3"));
		await both((r) => r.page.select(null));
		await both((r) => r.page.update(state(trouble(), { decisions: [{ id: "d7", workId: "w2" }] })));
		await both((r) => r.page.update(state(trouble(), { online: false })));
		await both((r) => r.page.update(state([null, null])));
		await both((r) => r.page.update(NO_BOARD));
		// The part was asked while it was there, and never after it went.
		const asked = own.asked.length;
		ok(asked > 0);
		other.page.update(state(trouble()));
		strictEqual(own.asked.length, asked);
	} },
	{ name: "with a part of the page's own the note under the drawing names the button that clears a completed slot, without one it says to press the slot", run: async (m) => {
		const { default: labels } = await import(join(import.meta.dir, "../../web/i18n/workchat.js")) as { default: Record<"en" | "ko", Record<string, string>> };
		const { t, getLanguage, setLanguage } = m.i18n;
		const r = rig(m), before = getLanguage();
		const note = () => texts(r.notes, ".work-note");
		r.page.update(state(trouble()));
		try {
			for (const language of ["en", "ko"] as const) {
				setLanguage(language);
				deepStrictEqual(note(), [t("workpage.note")]);
				r.page.talk(talkOf(r).talk);
				deepStrictEqual(note(), [t("workpage.note.talk")]);
				ok(note()[0]!.includes(labels[language]["workchat.clearSlot"]!), "the button is named by its label");
				r.page.update(state(trouble()));
				deepStrictEqual(note(), [t("workpage.note.talk")], "also after the board changed");
				r.page.talk(null);
			}
			deepStrictEqual(note(), [t("workpage.note")]);
		} finally {
			setLanguage(before);
		}
	} },
	{ name: "the page's own controls stand right under the lines about the work: the same element after every draw, with the keyboard focus that a control of it had", run: async (m) => {
		const r = rig(m), own = talkOf(r), p = paneOf();
		r.page.update(state(trouble()));
		deepStrictEqual([parts(r.detail), own.asked], [["work-chosen", "work-facts", "work-activity", "work-problems"], []]);
		// The part is there at once: the page does not wait for the board to change.
		r.page.talk(own.talk);
		const body = () => r.detail.children[1]!;
		deepStrictEqual([parts(r.detail), body().children[1] === own.box, own.asked.includes("controls w2"), own.asked.some((line) => line !== "controls w2")],
			[["work-chosen", "own-controls", "work-facts", "work-activity"], true, true, false]);
		// A decision that waits puts nothing between them and the facts: its card is on screen.
		r.page.update(state(trouble(), { decisions: [{ id: "d7", workId: "w2" }] }));
		deepStrictEqual(parts(r.detail).slice(0, 3), ["work-chosen", "own-controls", "work-facts"]);
		// As in a browser, a control that leaves the page loses the keyboard focus, and every draw takes the old body out of the page.
		const redraw = r.detail.insertBefore;
		r.detail.insertBefore = (node, before) => {
			if (!r.doc.activeElement.isConnected) r.doc.activeElement.blur();
			redraw.call(r.detail, node, before);
		};
		own.stop.focus();
		r.page.update(state(trouble()));
		deepStrictEqual([body().children[1] === own.box, own.box.children[0] === own.stop, r.doc.activeElement === own.stop], [true, true, true]);
		strictEqual(await r.answer(good(detailOf())), true);
		deepStrictEqual([body().children[1] === own.box, r.doc.activeElement === own.stop], [true, true]);
		r.page.talk(own.talk);
		deepStrictEqual([body().children[1] === own.box, r.doc.activeElement === own.stop], [true, true]);
		r.detail.insertBefore = redraw;
		// The controls are asked for the work on screen.
		r.page.select("w3");
		deepStrictEqual([own.asked.filter((line) => line.startsWith("controls")).at(-1), parts(r.detail).slice(0, 2), texts(r.detail, ".work-title")[0]], ["controls w3", ["work-chosen", "own-controls"], "title w3"]);
		r.page.select(null);
		// The other tab does not show them and does not ask for them; the facts show them again.
		r.page.offer(p.pane);
		named(r.detail, "tab:pane").click();
		const before = own.asked.length;
		r.page.update(state([...trouble(), row("w7", "running", 1)]));
		deepStrictEqual([r.detail.querySelectorAll(".own-controls").length, own.box.isConnected, own.asked.length], [0, false, before]);
		named(r.detail, "tab:info").click();
		deepStrictEqual([parts(r.detail).slice(0, 2), body().children[1] === own.box], [["work-chosen", "own-controls"], true]);
		r.page.offer(null);
		// A part without controls for this work puts nothing there.
		own.said.controls = null;
		r.page.talk(own.talk);
		deepStrictEqual([parts(r.detail), own.box.isConnected], [["work-chosen", "work-facts", "work-activity", "work-problems"], false]);
		// Without a work on screen nothing is asked.
		const quiet = own.asked.length;
		for (const none of [state([null, null]), NO_BOARD, state(trouble(), { online: false })]) r.page.update(none);
		strictEqual(own.asked.length, quiet);
	} },
	{ name: "with a part of the page's own the facts are the owner, the model, the start and the first eight characters of the work ID, whose button of words copies the whole ID", run: async (m) => {
		const t = m.i18n.t;
		const long = "0123456789abcdef";
		const r = rig(m), own = talkOf(r);
		const board = [row(long, "broken", 3, { heavyLines: ["a heavy line"], modelExtra: "more of the model" }), row("w1", "running", 2)];
		r.page.update(state(board));
		strictEqual(await r.answer(good(detailOf())), true);
		const copier = () => named(r.detail, "copy");
		const idLine = () => r.detail.querySelector(".work-id")?.children.map((el) => el.textContent);
		// Without the part: the facts of before, with the whole ID and a button that is a picture.
		deepStrictEqual(facts(r.detail), {
			[t("workpage.owner")]: ["Agent Z"], [t("workpage.model")]: ["model-a · high", "more of the model"], [t("workpage.started")]: [t("workpage.today", { time: m.insight.clockTime(ago(74)) })],
			[t("workpage.active")]: [t("workstatus.time.minutes", { count: 21 })], [t("workpage.heavy")]: ["a heavy line"], [t("workpage.id")]: [long, ""],
		});
		deepStrictEqual([copier().className, copier().children.map((picture) => picture.getAttribute("style")), copier().textContent], ["icon-btn work-copy", ["--i: var(--i-copy); --i-size: 14px"], ""]);

		r.page.talk(own.talk);
		deepStrictEqual(Object.keys(facts(r.detail)), [t("workpage.owner"), t("workpage.model.short"), t("workpage.started"), t("workpage.heavy"), t("workpage.id")]);
		deepStrictEqual([facts(r.detail)[t("workpage.model.short")], facts(r.detail)[t("workpage.started")], facts(r.detail)[t("workpage.heavy")]],
			[["model-a · high", "more of the model"], [t("workpage.today", { time: m.insight.clockTime(ago(74)) })], ["a heavy line"]]);
		ok(t("workpage.model.short") !== t("workpage.model"));
		// The ID is cut to eight characters; the button says what it does in a word, and its name says of what.
		deepStrictEqual(idLine(), [long.slice(0, 8), t("workpage.copy.word")]);
		deepStrictEqual([copier().tag, copier().type, copier().className, copier().children.length, copier().getAttribute("aria-label"), copier().getAttribute("title")],
			["button", "button", "glass work-copy-word", 0, t("workpage.copy"), t("workpage.copy")]);
		ok(t("workpage.copy").includes(t("workpage.copy.word")));
		// It copies the whole ID and the line beside it says how that went, as before.
		copier().click();
		await r.copies[0];
		deepStrictEqual([r.calls.copy, texts(r.detail, ".work-copied"), r.detail.querySelector(".work-copied")?.getAttribute("role")], [[long], [t("workpage.copied")], "status"]);
		r.world.copy = false;
		copier().click();
		await r.copies[1];
		deepStrictEqual([r.calls.copy, texts(r.detail, ".work-copied")], [[long, long], [t("workpage.copyFailed")]]);
		// An ID of eight characters or fewer shows whole, and a work without heavy lines has no such fact.
		r.page.select("w1");
		deepStrictEqual([idLine(), Object.keys(facts(r.detail))], [["w1", t("workpage.copy.word")], [t("workpage.owner"), t("workpage.model.short"), t("workpage.started"), t("workpage.id")]]);
		const eight = rig(m);
		eight.page.talk(talkOf(eight).talk);
		eight.page.update(state([row("12345678", "running", 1)]));
		deepStrictEqual(eight.detail.querySelector(".work-id")?.children[0]?.textContent, "12345678");
	} },
	{ name: "beside the page's own controls the detail offers neither the way to the inbox nor the other works with a problem: what they lead to is on screen", run: (m) => {
		const r = rig(m), own = talkOf(r);
		const waits = state(trouble(), { decisions: [{ id: "d7", workId: "w2" }] });
		const offered = () => [names(r.detail).includes("inbox"), r.detail.querySelectorAll(".work-problems").length];
		r.page.update(waits);
		deepStrictEqual(offered(), [true, 1]);
		deepStrictEqual(r.detail.querySelector(".work-inbox")?.children[0]?.getAttribute("style"), "--i: var(--i-inbox); --i-size: 14px");
		// One other work with a problem is enough for the list, and none leaves it out.
		for (const [others, lists] of [[1, 1], [0, 0]] as const) {
			r.page.update(state([row("w2", "broken", 21), ...others ? [row("w3", "failed", 7)] : [], row("w1", "running", 2)]));
			strictEqual(r.detail.querySelectorAll(".work-problems").length, lists);
		}
		r.page.update(waits);
		r.page.talk(own.talk);
		deepStrictEqual(offered(), [false, 0]);
		// A detail without the controls, as of a work whose conversation is not on screen, has both.
		own.said.controls = null;
		r.page.talk(own.talk);
		deepStrictEqual(offered(), [true, 1]);
	} },
	{ name: "with a part of the page's own the recent activity is, newest first: the last sign of progress, the reports of the work and the events of the page by their time, and the start of the work", run: async (m) => {
		const t = m.i18n.t, minutes = (count: number) => t("workstatus.time.minutes", { count });
		const r = rig(m), own = talkOf(r, [{ at: ago(23), text: "event 23" }, { at: ago(4), text: "event 4" }]);
		r.page.talk(own.talk);
		r.page.update(state(trouble()));
		// Until the answer about the work is there the part says that it is being read, as before, and no event is asked for.
		deepStrictEqual([texts(r.detail, ".work-quiet"), lines(r.detail), own.asked.filter((line) => line.startsWith("events"))], [[t("workpage.reading")], [], []]);
		const reports = [{ at: ago(26), kind: "progress", summary: "report 26" }, { at: ago(12), kind: "failed", summary: "report 12" }, { at: ago(23), kind: "question", summary: "report 23" }];
		strictEqual(await r.answer(good(detailOf({ createdAt: ago(30), lastActivityAt: ago(2), activity: reports }))), true);
		const started = ["rest", t("workpage.activity.started"), m.insight.clockTime(ago(30))];
		deepStrictEqual(lines(r.detail), [
			["ok", t("workpage.activity.progress"), minutes(2)],
			["rest", "event 4", minutes(4)],
			["danger", "report 12", minutes(12)],
			// Of one time the report of the work stands before the event of the page.
			["warn", "report 23", minutes(23)],
			["rest", "event 23", minutes(23)],
			["rest", "report 26", minutes(26)],
			started,
		]);
		deepStrictEqual([own.asked.filter((line) => line.startsWith("events")).at(-1), r.detail.querySelector(".work-reports")?.tag, texts(r.detail, ".work-quiet"), Object.keys(facts(r.detail)).includes(t("workpage.active"))],
			["events w2", "ol", [], false]);
		// The page tells a new event by giving its part again: the detail draws at once.
		own.said.events = [{ at: ago(1), text: "event 1" }];
		r.page.talk(own.talk);
		// Something newer than the last sign of progress takes its place as the first line, in the colour of a work that moves.
		deepStrictEqual(lines(r.detail).map((line) => [line[0], line[1]]), [["ok", "event 1"], ["danger", "report 12"], ["warn", "report 23"], ["rest", "report 26"], ["rest", t("workpage.activity.started")]]);
		own.said.events = [{ at: ago(2), text: "event 2" }];
		r.page.talk(own.talk);
		deepStrictEqual(lines(r.detail).slice(0, 2).map((line) => [line[0], line[1]]), [["ok", t("workpage.activity.progress")], ["rest", "event 2"]]);
		// One event alone is enough to be newer than the last sign of progress.
		own.said.events = [{ at: ago(1), text: "event 1" }];
		r.page.select("w1");
		strictEqual(await r.answer(good(detailOf({ createdAt: ago(30), lastActivityAt: ago(2) }))), true);
		deepStrictEqual(lines(r.detail), [["ok", "event 1", minutes(1)], started]);
		// A work that told nothing yet has its start, and a work without a sign of progress has no line for it.
		own.said.events = [];
		r.page.select("w3");
		strictEqual(await r.answer(good(detailOf({ createdAt: ago(30), lastActivityAt: null }))), true);
		deepStrictEqual([lines(r.detail), texts(r.detail, ".work-quiet")], [[started], []]);
		r.page.select("w5");
		strictEqual(await r.answer(good(detailOf({ createdAt: ago(30), lastActivityAt: ago(7) }))), true);
		deepStrictEqual(lines(r.detail), [["ok", t("workpage.activity.progress"), minutes(7)], started]);
		// A work that is over makes no progress any more: no line for it and no colour. The page says that it ended, so the report that ended it is
		// said neither here nor under the title. A page that does not say it leaves the report.
		own.said.events = [{ at: ago(9), text: "event 9" }];
		r.page.select("w6");
		strictEqual(await r.answer(good(detailOf({ createdAt: ago(30), lastActivityAt: ago(5), reason: "all done", activity: [{ at: ago(20), kind: "completed", summary: "step one" }, { at: ago(8), kind: "completed", summary: "all done" }] }))), true);
		deepStrictEqual([lines(r.detail), texts(r.detail, ".work-reason")], [[["rest", "event 9", minutes(9)], ["rest", "step one", minutes(20)], started], []]);
		own.said.events = [];
		r.page.talk(own.talk);
		deepStrictEqual(lines(r.detail), [["rest", "all done", minutes(8)], ["rest", "step one", minutes(20)], started]);
		// Without the part: the reports alone in their own colours, the reason, and the line that there are none.
		r.page.talk(null);
		deepStrictEqual([lines(r.detail).map((line) => line[0]), texts(r.detail, ".work-reason")], [["ok", "ok"], ["all done"]]);
		r.page.select("w5");
		strictEqual(await r.answer(good(detailOf({ createdAt: ago(30), lastActivityAt: ago(7) }))), true);
		deepStrictEqual([lines(r.detail), texts(r.detail, ".work-quiet")], [[], [t("workpage.activity.empty")]]);
	} },
	{ name: "with a part of the page's own the detail of a picked work has the dimmed rest of the screen as its first child: pressing it closes the detail as the button does", run: (m) => {
		const r = rig(m, { layered: true }), own = talkOf(r), p = paneOf();
		const opener = r.doc.createElement("button");
		r.doc.body.append(opener);
		r.page.update(state(trouble()));
		opener.focus();
		r.page.select("w2");
		// Without the part the layer is the one it was: no shade, and a back arrow as the picture of a layer's button.
		deepStrictEqual([classes(r.detail.children), closeIcons(r.detail)], [["work-detail-head", "work-detail-body"], [["i wide", "--i: var(--i-x); --i-size: 18px"], ["i phone", "--i: var(--i-chevron-left); --i-size: 20px"]]]);
		// The style sheet makes the layer a sheet by what the detail says of itself: that a work is picked, and that the part is there.
		const says = () => ["data-picked", "data-talk"].map((name) => r.detail.getAttribute(name));
		deepStrictEqual(says(), ["", null]);
		r.page.talk(own.talk);
		deepStrictEqual(says(), ["", ""]);
		deepStrictEqual([classes(r.detail.children), closeIcons(r.detail)], [["work-shade", "work-detail-head", "work-detail-body"], [["i wide", "--i: var(--i-x); --i-size: 18px"], ["i phone", "--i: var(--i-x); --i-size: 20px"]]]);
		const shade = r.detail.children[0]!;
		// The shade is a place to press, not a control: a keyboard closes the detail with its button or with Escape.
		deepStrictEqual([shade.tag, shade.getAttribute("aria-hidden"), shade.children.length, shade.dataset.focus, shade.hasAttribute("tabindex"), names(r.detail)], ["div", "true", 0, undefined, false, ["close", "title", "own:stop", "copy"]]);
		// A board that changes draws a shade again, one and in its place.
		r.page.update(state([...trouble(), row("w7", "running", 1)]));
		deepStrictEqual(classes(r.detail.children), ["work-shade", "work-detail-head", "work-detail-body"]);
		r.detail.children[0]!.click();
		deepStrictEqual([says(), r.detail.querySelectorAll(".work-shade").length, r.doc.activeElement === opener], [[null, ""], 0, true]);
		// No work is picked: the detail is a column, or nobody sees it, and nothing is dimmed.
		r.page.update(state(trouble()));
		deepStrictEqual([says(), r.detail.querySelectorAll(".work-shade").length], [[null, ""], 0]);
		// With the other tab open the shade stands in front of the head too, and stays one while the board changes around the pane.
		r.page.offer(p.pane);
		r.page.select("w2");
		named(r.detail, "tab:pane").click();
		const panel = panelOf(r.detail);
		deepStrictEqual([classes(r.detail.children), r.detail.children[2] === panel], [["work-shade", "work-detail-head", "work-detail-body"], true]);
		r.page.update(state([...trouble(), row("w7", "running", 1)]));
		deepStrictEqual([classes(r.detail.children), r.detail.children[2] === panel, p.calls], [["work-shade", "work-detail-head", "work-detail-body"], true, ["mount w2"]]);
		r.detail.children[0]!.click();
		deepStrictEqual([r.detail.hasAttribute("data-picked"), p.calls], [false, ["mount w2", "leave"]]);
		// When the part goes, the shade goes with it.
		r.page.select("w2");
		strictEqual(classes(r.detail.children)[0], "work-shade");
		r.page.talk(null);
		deepStrictEqual([says(), classes(r.detail.children), closeIcons(r.detail)[1]], [["", null], ["work-detail-head", "work-detail-body"], ["i phone", "--i: var(--i-chevron-left); --i-size: 20px"]]);
	} },
];

/** The lines of web/workpage.js that these guards watch: the mutation run changes them one at a time and every change must fail a guard. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/workpage.js", anchor: "const unseen = () =>", lines: 1 },
	{ file: "web/workpage.js", anchor: "if (pane !== null && onScreen !== null) parts.push(tabs());", lines: 1 },
	{ file: "web/workpage.js", anchor: "function tabBar(" },
	{ file: "web/workpage.js", anchor: "function tabs(" },
	{ file: "web/workpage.js", anchor: "function panel(" },
	{ file: "web/workpage.js", anchor: "function enter(" },
	{ file: "web/workpage.js", anchor: "function turn(" },
	{ file: "web/workpage.js", anchor: "if (pane !== null) panel(box, \"info\");", lines: 1 },
	{ file: "web/workpage.js", anchor: "function drawDetail(" },
	{ file: "web/workpage.js", anchor: "offer(next) {" },
	{ file: "web/workpage.js", anchor: "const ID_SHOWN = ", lines: 1 },
	{ file: "web/workpage.js", anchor: "const phone = icon(doc, own === null ? ", lines: 1 },
	{ file: "web/workpage.js", anchor: "fact(t(own === null ? ", lines: 1 },
	{ file: "web/workpage.js", anchor: "if (own === null) list.append(fact(", lines: 1 },
	{ file: "web/workpage.js", anchor: "const copier = button(doc, own === null ? ", lines: 1 },
	{ file: "web/workpage.js", anchor: "if (own === null) copier.append(", lines: 2 },
	{ file: "web/workpage.js", anchor: "id.append(words(own === null ? ", lines: 1 },
	{ file: "web/workpage.js", anchor: "function recent(" },
	{ file: "web/workpage.js", anchor: "const reason = own !== null", lines: 1 },
	{ file: "web/workpage.js", anchor: "const controls = own?.controls(row.id);", lines: 12 },
	{ file: "web/workpage.js", anchor: "const lines = own === null ? ", lines: 1 },
	{ file: "web/workpage.js", anchor: "const controls = own?.controls(", lines: 2 },
	{ file: "web/workpage.js", anchor: "function shade(" },
	{ file: "web/workpage.js", anchor: "talk(next) {" },
	{ file: "web/workpage.js", anchor: "t(own === null ? \"workpage.note\"", lines: 1 },
];

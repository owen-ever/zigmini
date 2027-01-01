import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as WebI18n from "../../web/i18n.js";
import type * as InsightWeb from "../../web/insight.js";
import type { UsageSummary } from "../../web/usage.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, type FakeEl } from "../fixtures/tour-dom.ts";

// Mutation guard tests for the side column's own parts (web/insight.js): which tickets show and in what order, the ticket of an
// item that waits and of one that is done, the folded strip with the words of its usage tile and its mark of a used-up five-hour
// limit, the time forms, and the way a redraw keeps the keyboard focus, which web/usage.js and web/workpage.js share. They take
// the modules as a parameter so the mutation run can execute them against a mutated copy. A text of the page is compared with
// what the dictionary gives for its key, never with words written out here.

export interface Modules {
	readonly insight: typeof InsightWeb;
	readonly i18n: typeof WebI18n;
}

const NOW = new Date(2026, 11, 29, 12, 0).getTime();
const MINUTE = 60_000;
const ago = (minutes: number): string => new Date(NOW - minutes * MINUTE).toISOString();
const item = (id: string, minutes: number, done = false, from = `from ${id}`) => ({ id, title: `title ${id}`, from, at: ago(minutes), done });

const texts = (root: FakeEl, selector: string): string[] => root.querySelectorAll(selector).map((el) => el.textContent);

function named(root: FakeEl, name: string): FakeEl {
	const found = root.querySelectorAll("[data-focus]").find((el) => el.dataset.focus === name);
	ok(found, `no control named ${name}`);
	return found;
}

const names = (root: FakeEl): (string | undefined)[] => root.querySelectorAll("[data-focus]").map((el) => el.dataset.focus);

/** The markup of [node] as a browser writes it: every attribute in the order it was set, then the text and the children. */
const markup = (node: FakeEl): string => `<${node.tag}${[...node.attrs].map(([name, value]) => ` ${name}="${value}"`).join("")}>${node.text}${node.children.map(markup).join("")}</${node.tag}>`;

function todo(m: Modules) {
	const doc = new FakeDocument();
	const section = doc.createElement("section");
	doc.body.append(section);
	const calls = { open: [] as string[], all: 0 };
	const part = m.insight.createTodo({ section: section as unknown as HTMLElement, open: (id) => { calls.open.push(id); }, openAll: () => { calls.all += 1; }, now: () => NOW });
	return { doc, section, calls, part };
}

function strip(m: Modules) {
	const doc = new FakeDocument();
	const root = doc.createElement("div");
	doc.body.append(root);
	const unfolded: unknown[][] = [];
	const part = m.insight.createStrip({ el: root as unknown as HTMLElement, unfold: (...tile: unknown[]) => { unfolded.push(tile); }, now: () => NOW });
	return { doc, root, unfolded, part };
}

const summary = (patch: Partial<UsageSummary> = {}): UsageSummary => ({ side: "left", percent: 42, basis: "pinned", provider: "claude", number: 1, accounts: 3, ...patch });

/** A part with named controls, as the three parts draw theirs. */
function part(m: Modules, ...controls: readonly string[]) {
	const doc = new FakeDocument();
	const root = doc.createElement("section");
	doc.body.append(root);
	const draw = (...next: readonly string[]) => root.replaceChildren(...next.map((name) => (name === "title" ? m.insight.heading(doc as unknown as Document, "h2", "", "Title") : m.insight.button(doc as unknown as Document, "", name, () => {})) as unknown as FakeEl));
	draw(...controls);
	return { doc, root, draw, element: root as unknown as Element };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the items that wait come before the done ones, the newest first in each, and three show at most", run: (m) => {
		const ids = (items: ReturnType<typeof item>[]) => m.insight.ticketsOf(items).map((entry) => entry.id);
		deepStrictEqual(ids([item("old", 50), item("new", 3), item("mid", 14)]), ["new", "mid", "old"]);
		// A done item that is newer never hides one that still waits.
		deepStrictEqual(ids([item("done-new", 1, true), item("wait-old", 500), item("done-mid", 20, true), item("wait-new", 30)]), ["wait-new", "wait-old", "done-new"]);
		deepStrictEqual(ids([item("done-old", 90, true), item("done-new", 5, true)]), ["done-new", "done-old"]);
		strictEqual(m.insight.TICKETS_SHOWN, 3);
		deepStrictEqual(ids([item("e", 50), item("a", 10), item("c", 30), item("b", 20), item("d", 40)]), ["a", "b", "c"]);
		deepStrictEqual(ids([]), []);
		const given = [item("old", 50), item("new", 3)];
		m.insight.ticketsOf(given);
		deepStrictEqual(given.map((entry) => entry.id), ["old", "new"]);
	} },
	{ name: "a ticket has its number by place, its title, who asks and when, and the button that opens that item", run: (m) => {
		const t = m.i18n.t;
		const r = todo(m);
		r.part.render([item("d2", 49), item("d0", 26 * 60, true), item("d1", 3)]);
		deepStrictEqual(r.section.querySelectorAll(".ticket").map((ticket) => ticket.className), ["ticket", "ticket", "ticket done"]);
		deepStrictEqual(texts(r.section, ".ticket-no"), ["01", "02", "03"].map((number) => t("todo.number", { number })));
		deepStrictEqual(r.section.querySelectorAll(".ticket-no").map((number) => number.getAttribute("aria-hidden")), ["true", "true", "true"]);
		deepStrictEqual(texts(r.section, ".ticket-title"), ["title d1", "title d2", "title d0"]);
		deepStrictEqual(texts(r.section, ".ticket-meta"), [`from d1 · ${t("workstatus.time.minutes", { count: 3 })}`, `from d2 · ${t("workstatus.time.minutes", { count: 49 })}`, `from d0 · ${t("workstatus.time.days", { count: 1 })}`]);

		const check = named(r.section, "open:d2");
		strictEqual(check.textContent, t("todo.check"));
		strictEqual(check.getAttribute("aria-label"), t("todo.check.label", { title: "title d2" }));
		check.click();
		named(r.section, "open:d1").click();
		deepStrictEqual(r.calls.open, ["d2", "d1"]);

		// A done ticket is stamped and has no button: its stub is a picture.
		const done = r.section.querySelectorAll(".ticket")[2]!;
		deepStrictEqual(texts(done, ".ticket-stamp"), [t("todo.done")]);
		strictEqual(done.querySelector(".ticket-stub")?.getAttribute("aria-hidden"), "true");
		deepStrictEqual(names(done), []);
		strictEqual(r.section.querySelectorAll(".ticket-stamp").length, 1);

		strictEqual(r.section.querySelector("#todo-title")?.textContent, t("todo.title"));
		strictEqual(named(r.section, "all").textContent, t("todo.all"));
		named(r.section, "all").click();
		strictEqual(r.calls.all, 1);
	} },
	{ name: "without an item the section says so, and a title from the gateway stays text", run: (m) => {
		const r = todo(m);
		r.part.render([]);
		deepStrictEqual(texts(r.section, ".todo-empty"), [m.i18n.t("todo.empty")]);
		strictEqual(r.section.querySelectorAll(".tickets").length, 0);
		deepStrictEqual(names(r.section), ["title", "all"]);

		r.part.render([{ id: "x", title: "<b>bold</b>", from: "", at: ago(5), done: false }]);
		strictEqual(r.section.querySelectorAll(".todo-empty").length, 0);
		deepStrictEqual(texts(r.section, ".ticket-title"), ["<b>bold</b>"]);
		strictEqual(r.section.querySelectorAll("b").length, 0);
		// Without a name of who asks the line is the time alone.
		deepStrictEqual(texts(r.section, ".ticket-meta"), [m.i18n.t("workstatus.time.minutes", { count: 5 })]);
	} },
	{ name: "a redraw of the tickets keeps the keyboard focus on the same item's button, and gives it to the title when the item is gone", run: (m) => {
		const r = todo(m);
		r.part.render([item("d1", 3), item("d2", 49)]);
		const before = named(r.section, "open:d2");
		before.focus();
		r.part.render([item("d1", 3), item("d2", 49), item("d3", 1)]);
		strictEqual(r.doc.activeElement, named(r.section, "open:d2"));
		strictEqual(r.doc.activeElement === before, false);
		r.part.render([item("d1", 3)]);
		strictEqual(r.doc.activeElement, named(r.section, "title"));
		strictEqual(r.doc.activeElement.id, "todo-title");
	} },
	{ name: "a control is found by its name alone, and a missing one is told", run: (m) => {
		const r = part(m, "a", "b", 'x"]');
		strictEqual(m.insight.focusOn(r.element, "b"), true);
		strictEqual(r.doc.activeElement, named(r.root, "b"));
		strictEqual(m.insight.focusOn(r.element, "nothing"), false);
		strictEqual(r.doc.activeElement, named(r.root, "b"));
		// A name is compared as it is: nothing in it is read as a selector.
		strictEqual(m.insight.focusOn(r.element, 'x"]'), true);
		strictEqual(r.doc.activeElement, named(r.root, 'x"]'));
	} },
	{ name: "a redraw keeps the keyboard focus inside its part: on the same name, on the named successor, else on the title, and never from outside", run: (m) => {
		const r = part(m, "title", "a", "b");
		named(r.root, "a").focus();
		m.insight.keepFocus(r.element, () => r.draw("title", "a", "b"));
		strictEqual(r.doc.activeElement, named(r.root, "a"));

		// The draw replaces the control that was pressed: the focus goes to the one the caller names.
		m.insight.keepFocus(r.element, () => r.draw("title", "c", "b"), "c");
		strictEqual(r.doc.activeElement, named(r.root, "c"));
		m.insight.keepFocus(r.element, () => r.draw("title", "b"));
		strictEqual(r.doc.activeElement, named(r.root, "title"));
		// The named successor is gone too: the title.
		named(r.root, "b").focus();
		m.insight.keepFocus(r.element, () => r.draw("title", "d"), "c");
		strictEqual(r.doc.activeElement, named(r.root, "title"));

		// Without a title the draw still runs and nothing else takes the focus.
		named(r.root, "d").focus();
		let drawn = 0;
		m.insight.keepFocus(r.element, () => { drawn += 1; r.draw("e"); });
		strictEqual(drawn, 1);
		strictEqual(r.root.contains(r.doc.activeElement), false);

		const outside = r.doc.createElement("button");
		r.doc.body.append(outside);
		outside.focus();
		m.insight.keepFocus(r.element, () => r.draw("title", "e"), "e");
		strictEqual(r.doc.activeElement, outside);
	} },
	{ name: "the drawing helpers: an icon is a picture, a button has its name and its press, a title can take the focus", run: (m) => {
		const doc = new FakeDocument();
		const page = doc as unknown as Document;
		const sized = m.insight.icon(page, "inbox", 15) as unknown as FakeEl;
		deepStrictEqual([sized.tag, sized.className, sized.getAttribute("style"), sized.getAttribute("aria-hidden")], ["i", "i", "--i: var(--i-inbox); --i-size: 15px", "true"]);
		strictEqual((m.insight.icon(page, "copy") as unknown as FakeEl).getAttribute("style"), "--i: var(--i-copy)");

		const presses: unknown[][] = [];
		const made = m.insight.button(page, "glass main", "go", (...given: unknown[]) => { presses.push(given); }) as unknown as FakeEl;
		deepStrictEqual([made.tag, made.type, made.className, made.dataset.focus], ["button", "button", "glass main", "go"]);
		made.click();
		deepStrictEqual(presses, [[]]);

		const title = m.insight.heading(page, "h2", "todo-title", "Title") as unknown as FakeEl;
		deepStrictEqual([title.tag, title.className, title.textContent, title.tabIndex, title.dataset.focus], ["h2", "todo-title", "Title", -1, "title"]);
		const plain = m.insight.el(page, "span") as unknown as FakeEl;
		deepStrictEqual([plain.tag, plain.getAttribute("class"), plain.textContent], ["span", null, ""]);
		strictEqual(m.insight.mute(plain as unknown as Element), plain as unknown as Element);
		strictEqual(plain.getAttribute("aria-hidden"), "true");

		deepStrictEqual([{}, { a: 1 }].map(m.insight.record), [true, true]);
		deepStrictEqual([null, undefined, "x", 5, true, [], [{}]].map(m.insight.record), [false, false, false, false, false, false, false]);
		deepStrictEqual(m.insight.PROVIDER_NAMES, { claude: "Claude", chatgpt: "ChatGPT" });
	} },
	{ name: "a time is in the 24-hour form in both languages, and a time of another day comes with its date", run: (m) => {
		const now = new Date(2026, 11, 29, 12, 0).getTime();
		const afternoon = new Date(2026, 11, 29, 15, 4);
		const before = m.i18n.getLanguage();
		try {
			for (const lang of ["ko", "en"] as const) {
				m.i18n.setLanguage(lang);
				strictEqual(m.insight.locale(), lang === "ko" ? "ko-KR" : "en-US");
				strictEqual(m.insight.clockTime(afternoon), "15:04", lang);
				strictEqual(m.insight.clockTime(new Date(2026, 11, 29, 0, 7)), "00:07", lang);
				strictEqual(m.insight.clockTime(afternoon.toISOString()), "15:04", lang);
				strictEqual(m.insight.stamp(afternoon, now), "15:04", lang);
				strictEqual(m.insight.stamp(new Date(2026, 11, 29, 0, 7), new Date(2026, 11, 29, 23, 59).getTime()), "00:07", lang);
				for (const other of [new Date(2026, 11, 28, 15, 4), new Date(2026, 11, 30, 15, 4), new Date(2026, 10, 29, 15, 4)]) {
					const text = m.insight.stamp(other, now);
					strictEqual(text.endsWith("15:04"), true, `${lang} ${text}`);
					strictEqual(text.includes(String(other.getDate())), true, `${lang} ${text}`);
					strictEqual(text === "15:04", false, lang);
				}
			}
		} finally {
			m.i18n.setLanguage(before);
		}
		// Days are the days of the viewer's calendar, not spans of 24 hours.
		const day = (date: number, hour: number, minute: number, month = 11) => new Date(2026, month, date, hour, minute);
		strictEqual(m.insight.daysAgo(day(29, 0, 7), day(29, 23, 59).getTime()), 0);
		strictEqual(m.insight.daysAgo(day(28, 23, 59), day(29, 0, 1).getTime()), 1);
		strictEqual(m.insight.daysAgo(day(27, 12, 0), day(29, 12, 0).getTime()), 2);
		strictEqual(m.insight.daysAgo(day(30, 0, 1), day(29, 23, 59).getTime()), -1);
		strictEqual(m.insight.daysAgo(day(30, 23, 0, 10), day(1, 1, 0).getTime()), 1);
		strictEqual(m.insight.daysAgo(day(29, 12, 0).toISOString(), day(29, 18, 0).getTime()), 0);
	} },
	{ name: "the folded column has the button that unfolds it and three tiles that unfold it too, each naming what it shows", run: (m) => {
		const t = m.i18n.t;
		const r = strip(m);
		r.part.render({ usage: summary(), reached: [], works: 5, decisions: 2 });
		deepStrictEqual(names(r.root), ["unfold", "usage", "work", "todo"]);
		deepStrictEqual(r.root.querySelectorAll(".strip-tile").map((tile) => [texts(tile, ".strip-label")[0], texts(tile, ".strip-value")[0]]), [[t("strip.usage"), "42%"], [t("strip.works"), "5"], [t("strip.todo"), "2"]]);
		strictEqual(named(r.root, "unfold").getAttribute("aria-label"), t("strip.unfold"));
		strictEqual(named(r.root, "work").getAttribute("aria-label"), t("strip.works.label", { count: 5 }));
		strictEqual(named(r.root, "todo").getAttribute("aria-label"), t("strip.todo.label", { count: 2 }));
		for (const name of ["unfold", "usage", "work", "todo"]) named(r.root, name).click();
		deepStrictEqual(r.unfolded, [[], ["usage"], ["work"], ["todo"]]);
	} },
	{ name: "the usage tile says in a tip whose weekly limit its number is; the other controls of the strip have no second reading", run: (m) => {
		const t = m.i18n.t;
		const r = strip(m);
		const tile = (usage: UsageSummary | null) => {
			r.part.render({ usage, reached: [], works: 1, decisions: 0 });
			return named(r.root, "usage");
		};
		const left = t("usage.value.left", { percent: 42 });
		const pinned = tile(summary());
		strictEqual(pinned.getAttribute("aria-label"), `${t("strip.usage")}: ${left}`);
		strictEqual(pinned.getAttribute("title"), t("strip.usage.pinned", { value: left, provider: "Claude", number: 1, count: 3 }));
		strictEqual(pinned.hasAttribute("data-tip-keep"), true);
		strictEqual(pinned.hasAttribute("data-tip-beside"), true);
		for (const name of ["unfold", "work", "todo"]) {
			deepStrictEqual([named(r.root, name).getAttribute("title"), named(r.root, name).hasAttribute("data-tip-keep")], [null, false], name);
		}

		const used = t("usage.value.used", { percent: 58 });
		strictEqual(tile(summary({ side: "used", percent: 58, basis: "recent", provider: "chatgpt", number: 4, accounts: 5 })).getAttribute("title"), t("strip.usage.recent", { value: used, provider: "ChatGPT", number: 4, count: 5 }));
		strictEqual(named(r.root, "usage").getAttribute("aria-label"), `${t("strip.usage")}: ${used}`);
		strictEqual(texts(r.root, ".strip-value")[0], "58%");
		// The average names how many accounts it is of; one account alone is not called an average.
		const average = (accounts: number) => tile(summary({ basis: "average", number: null, accounts })).getAttribute("title");
		strictEqual(average(3), t("strip.usage.average", { value: left, provider: "Claude", count: 3 }));
		strictEqual(average(2), t("strip.usage.average", { value: left, provider: "Claude", count: 2 }));
		strictEqual(average(1), t("strip.usage.single", { value: left, provider: "Claude", count: 1 }));
		strictEqual(tile(summary({ accounts: 1 })).getAttribute("title"), t("strip.usage.pinned", { value: left, provider: "Claude", number: 1, count: 1 }));
		strictEqual(tile(summary({ basis: "recent", accounts: 1 })).getAttribute("title"), t("strip.usage.recent", { value: left, provider: "Claude", number: 1, count: 1 }));

		// Without a number the tile says that there is none.
		const none = tile(null);
		deepStrictEqual([texts(none, ".strip-value")[0], none.getAttribute("aria-label"), none.getAttribute("title")], ["-", t("strip.usage"), t("strip.usage.none")]);
		strictEqual(none.hasAttribute("data-tip-keep"), true);
	} },
	{ name: "while no account is at its five-hour limit the strip is what it was before it had a mark: not a node, an attribute or a word more", run: (m) => {
		const t = m.i18n.t;
		const r = strip(m);
		r.part.render({ usage: summary(), reached: [], works: 5, decisions: 2 });
		const picture = (name: string) => `<i class="i" aria-hidden="true" style="--i: var(--i-${name}); --i-size: 18px"></i>`;
		const tile = (name: string, icon: string, label: string, value: string, said: string, tip = "") =>
			`<button class="strip-tile" type="button" data-focus="${name}" aria-label="${said}"${tip}>${picture(icon)}<span class="strip-label">${label}</span><span class="strip-value">${value}</span></button>`;
		const left = t("usage.value.left", { percent: 42 });
		strictEqual(r.root.children.map(markup).join(""), [
			`<div class="strip"><button class="glass strip-unfold" type="button" data-focus="unfold" aria-label="${t("strip.unfold")}">${picture("panel-right-open")}</button>`,
			tile("usage", "usage", t("strip.usage"), "42%", `${t("strip.usage")}: ${left}`, ` data-tip-keep="" data-tip-beside="" title="${t("strip.usage.pinned", { value: left, provider: "Claude", number: 1, count: 3 })}"`),
			tile("work", "activity", t("strip.works"), "5", t("strip.works.label", { count: 5 })), tile("todo", "inbox", t("strip.todo"), "2", t("strip.todo.label", { count: 2 })), "</div>",
		].join(""));
	} },
	{ name: "an account at its five-hour limit puts one mark on the usage tile, and the tip and the name say after their own words which accounts and until when, in both languages", run: (m) => {
		const r = strip(m);
		const today = new Date(2026, 11, 29, 14, 5).toISOString(), tomorrow = new Date(2026, 11, 30, 0, 30).toISOString();
		const reached = [{ provider: "chatgpt", number: 2, resetsAt: today }, { provider: "claude", number: 1, resetsAt: null }, { provider: "chatgpt", number: 1, resetsAt: tomorrow }] as const;
		const sentences: string[][] = [];
		const before = m.i18n.getLanguage();
		try {
			for (const lang of ["ko", "en"] as const) {
				m.i18n.setLanguage(lang);
				const t = m.i18n.t;
				const left = t("usage.value.left", { percent: 42 });
				// The time is the clock time of the reset, with the date on another day: it stays right while nothing is drawn again. A limit that names no reset has the sentence without one.
				const said = [
					t("strip.usage.reached", { provider: "ChatGPT", number: 2, time: m.insight.stamp(today, NOW) }), t("strip.usage.reached.open", { provider: "Claude", number: 1 }),
					t("strip.usage.reached", { provider: "ChatGPT", number: 1, time: m.insight.stamp(tomorrow, NOW) }),
				];
				sentences.push(said);
				const drawn = (usage: UsageSummary | null, accounts: number) => {
					r.part.render({ usage, reached: reached.slice(0, accounts), works: 1, decisions: 0 });
					const tile = named(r.root, "usage");
					return { tile, name: tile.getAttribute("aria-label"), tip: tile.getAttribute("title"), marks: r.root.querySelectorAll(".strip-reached") };
				};
				// One account: its sentence stands after the words the tile has without it, which end without a full stop.
				const one = drawn(summary(), 1);
				deepStrictEqual([one.name, one.tip], [`${t("strip.usage")}: ${left}. ${said[0]}`, `${t("strip.usage.pinned", { value: left, provider: "Claude", number: 1, count: 3 })}. ${said[0]}`], lang);
				// The mark is a picture at the end of the tile: no control of its own, and hidden from a screen reader, which hears the name.
				deepStrictEqual(one.marks.map((mark) => [mark.tag, mark.className, mark.getAttribute("style"), mark.getAttribute("aria-hidden"), mark === one.tile.lastElementChild]), [["i", "i strip-reached", "--i: var(--i-triangle-alert); --i-size: 14px", "true", true]]);
				deepStrictEqual([one.tile.children.length, names(r.root)], [4, ["unfold", "usage", "work", "todo"]]);
				// Several accounts are still one mark, said in the order they came in. A tile without a number says them too.
				const all = drawn(null, 3);
				deepStrictEqual([all.marks.length, all.name, all.tip], [1, `${t("strip.usage")}. ${said.join(" ")}`, `${t("strip.usage.none")}. ${said.join(" ")}`], lang);
			}
		} finally {
			m.i18n.setLanguage(before);
		}
		// Each language has sentences of its own, with every place filled.
		const [ko, en] = sentences as [string[], string[]];
		deepStrictEqual(ko.map((sentence, at) => sentence === en[at]), [false, false, false]);
		deepStrictEqual([...ko, ...en].filter((sentence) => /[{}]|strip\.usage/.test(sentence)), []);
		// With nobody at a limit any more the mark is gone.
		r.part.render({ usage: summary(), reached: [], works: 1, decisions: 0 });
		deepStrictEqual([r.root.querySelectorAll(".strip-reached").length, named(r.root, "usage").children.length], [0, 3]);
	} },
	{ name: "a redraw of the strip keeps the keyboard focus on its tile, and the parts say everything again in a new language", run: (m) => {
		const r = strip(m);
		r.part.render({ usage: summary(), reached: [], works: 5, decisions: 2 });
		const before = named(r.root, "work");
		before.focus();
		r.part.render({ usage: summary(), reached: [], works: 6, decisions: 2 });
		strictEqual(r.doc.activeElement, named(r.root, "work"));
		strictEqual(r.doc.activeElement === before, false);
		strictEqual(texts(r.root, ".strip-value")[1], "6");

		const tickets = todo(m);
		tickets.part.render([item("d1", 3)]);
		const language = m.i18n.getLanguage();
		const other = language === "ko" ? "en" : "ko";
		try {
			m.i18n.setLanguage(other);
			strictEqual(texts(r.root, ".strip-label")[0], m.i18n.t("strip.usage"));
			strictEqual(tickets.section.querySelector("#todo-title")?.textContent, m.i18n.t("todo.title"));
			strictEqual(named(tickets.section, "open:d1").textContent, m.i18n.t("todo.check"));
			strictEqual(r.doc.activeElement, named(r.root, "work"));
		} finally {
			m.i18n.setLanguage(language);
		}
		strictEqual(texts(r.root, ".strip-label")[0], m.i18n.t("strip.usage"));
	} },
];

/** The lines of web/insight.js that these guards watch: the mutation run changes them one at a time and every change must fail a guard. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/insight.js", anchor: "export function record(" },
	{ file: "web/insight.js", anchor: "export function focusOn(" },
	{ file: "web/insight.js", anchor: "export function keepFocus(" },
	{ file: "web/insight.js", anchor: "export function daysAgo(" },
	{ file: "web/insight.js", anchor: "export function stamp(" },
	{ file: "web/insight.js", anchor: "export const TICKETS_SHOWN = 3;", lines: 1 },
	{ file: "web/insight.js", anchor: "export function ticketsOf(" },
	{ file: "web/insight.js", anchor: "function usageTile(" },
	{ file: "web/insight.js", anchor: "function usageSaid(" },
	{ file: "web/insight.js", anchor: "function reachedSaid(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runMutant runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "web/i18n.js")) as typeof WebI18n;
	i18n.setLanguage("ko");
	return { insight: await import(join(root, "web/insight.js")) as typeof InsightWeb, i18n };
};

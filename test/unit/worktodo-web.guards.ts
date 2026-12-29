import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type * as View from "../../web/worktodo.js";
import type { WorkTodoList, WorkTodoPhase, WorkTodoStatus, WorkTodoTask } from "../../web/worktodo.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, FakeEl } from "../fixtures/tour-dom.ts";
import { dictionaryProblems } from "./i18n-dictionaries.ts";
import { cssRules, cssValue } from "./sendmode-web.guards.ts";

// Work 5417268e: the to-do list of a work (web/worktodo.js). The view runs over the small document of test/fixtures/tour-dom.ts with
// stand-ins for what a page hands in. No text is pinned: every expected text is read from web/i18n/worktodo.js. The guards take the
// modules as a parameter, so the mutation run can execute them against a mutated copy.

type Language = "en" | "ko";
type Frame = Parameters<View.WorkTodoView["frame"]>[0];

export interface Modules {
	readonly view: typeof View;
	readonly strings: Readonly<Record<Language, Readonly<Record<string, string>>>>;
	/** The text files of web/ by their path from it. */
	readonly web: ReadonlyMap<string, string>;
}

const TEXT_FILE = /\.(?:js|ts|css|html|md|json|svg)$/;

function textFiles(dir: string, under = ""): [string, string][] {
	return readdirSync(join(dir, under), { withFileTypes: true }).flatMap((entry): [string, string][] => {
		const path = under ? `${under}/${entry.name}` : entry.name;
		if (entry.isDirectory()) return textFiles(dir, path);
		return TEXT_FILE.test(entry.name) ? [[path, readFileSync(join(dir, path), "utf8")]] : [];
	});
}

/** Imports what the guards test from the tree at [root]: the repository, or a mutant tree the mutation run prepared. */
export const load = async (_src: string, root: string): Promise<Modules> => ({
	view: await import(join(root, "web/worktodo.js")) as typeof View,
	strings: (await import(join(root, "web/i18n/worktodo.js")) as { readonly default: Modules["strings"] }).default,
	web: new Map(textFiles(join(root, "web"))),
});

/** The files of the list itself. Every other file of web/ is a page that ships. */
const OWN = ["worktodo.js", "worktodo.d.ts", "worktodo.css", "i18n/worktodo.js"];
/** The files of the page around the list. The texts of the list come from its own dictionary, never from them. */
const SHIPPED = ["app.js", "index.html", "workpage.js", "style.css", "insight.css"];
const NAMES = /work[-._]?todo/i;

/** The element of test/fixtures/tour-dom.ts with what the view uses beyond it, and a note of what a reader would notice. */
class El extends FakeEl {
	/** How often the text was written: a status is read out again for every write, and a selection in it is lost. */
	writes = 0;
	override get textContent(): string { return super.textContent; }
	override set textContent(value: string) {
		this.writes++;
		super.textContent = value;
	}
	/** As in a browser: the node leaves the place it had and stands before [before], or last. */
	override insertBefore(node: El, before: El | null): void {
		(this.doc as Doc).moved.push(`insert ${node.className}`);
		node.parent?.children.splice(node.parent.children.indexOf(node), 1);
		node.parent = this;
		this.children.splice(before === null ? this.children.length : this.children.indexOf(before), 0, node);
	}
	override remove(): void {
		(this.doc as Doc).moved.push(`remove ${this.className}`);
		super.remove();
	}
}

export class Doc extends FakeDocument {
	/** Every element that was put into a part or taken out of one, in order: what a reader sees as a jump. */
	readonly moved: string[] = [];
	override createElement(tag: string): El { return new El(this, tag); }
}

const task = (text: string, status: WorkTodoStatus = "pending"): WorkTodoTask => ({ text, status });
const phase = (name: string, ...tasks: WorkTodoTask[]) => ({ name, tasks });
/** Two phases with every state of the contract: of the five tasks to do two are done, and one more was dropped. */
const board = () => ({ phases: [
	phase("Investigate", task("Reproduce the bug", "completed"), task("Read the log", "completed"), task("Find the cause", "in_progress")),
	phase("Fix", task("Patch the parser"), task("The first plan", "abandoned"), task("Write the test")),
] });

const OPEN = (workId: string) => ({ type: "work.todo.open", data: { workId } });
const CLOSE = (workId: string) => ({ type: "work.todo.close", data: { workId } });
const SNAPSHOT: Frame = { type: "state.snapshot", conv: "*", data: { workTodo: true } };
const NOTHING = { count: null, hint: null, phases: [] };

/** The view over a page of stand-ins that note what the view asks of them. */
function world(m: Modules, language: Language = "ko") {
	const doc = new Doc();
	const host = doc.createElement("section");
	doc.body.append(host);
	const sent: unknown[] = [];
	const said = { language };
	/** A text of the dictionary. A key that is not there fails the case, so the view can show no text the dictionary lacks. */
	const text = (key: string, params: Readonly<Record<string, string | number>> = {}): string => {
		const found = m.strings[said.language][key];
		if (found === undefined) throw new Error(`no_text:${key}`);
		return found.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]));
	};
	const view = m.view.mountWorkTodo(host, { t: text, send: (frame) => sent.push(frame) > 0 });
	const one = (selector: string): El => {
		const found = host.querySelector(selector);
		ok(found, `no ${selector}`);
		return found as El;
	};
	const shown = (el: El): string | null => (el.hidden ? null : el.textContent);
	const all = (): El[] => host.descendants() as El[];
	return {
		doc, host, sent, said, text, view,
		/** The list of a work as the gateway sends it. */
		feed: (workId: string, list: unknown) => view.frame({ type: "work.todo", conv: `work:${workId}`, data: { workId, list } }),
		rows: (): El[] => host.querySelectorAll(".wt-task") as El[],
		parts: (): El[] => host.querySelectorAll(".wt-phase") as El[],
		/** What a reader finds: the count line, the line that waits or says there is no list, and each phase with its tasks. */
		seen: () => ({
			count: shown(one(".wt-count")), hint: shown(one(".wt-hint")),
			phases: host.querySelectorAll(".wt-phase").map((part) => [part.querySelector(".wt-phase-name")?.textContent ?? null,
				...part.querySelectorAll(".wt-task").map((row) => [row.querySelector(".wt-text")?.textContent, row.querySelector(".wt-state")?.textContent, row.dataset.status])]),
		}),
		/** How a list has to stand on the screen: the words of the work as they are, and each state in the words of the dictionary. */
		drawn: (list: WorkTodoList) => list.phases.map((part) => [part.name === "" ? null : part.name, ...part.tasks.map((item) => [item.text, text(`worktodo.state.${item.status}`), item.status])]),
		/** Where the screen stands: how often each element was written, and how many were put in or taken out. */
		mark: () => ({ writes: new Map(all().map((el) => [el, el.writes])), moved: doc.moved.length }),
		/** What a reader could notice since then: the elements whose text was written, and the elements put in or taken out. */
		since: (then: { readonly writes: ReadonlyMap<El, number>; readonly moved: number }) => ({
			written: all().filter((el) => el.writes !== (then.writes.get(el) ?? 0)).map((el) => el.className),
			moved: doc.moved.slice(then.moved),
		}),
	};
}

const same = (now: readonly FakeEl[], before: readonly FakeEl[]): boolean => now.length === before.length && now.every((el, at) => el === before[at]);
const textsOf = (rows: readonly FakeEl[]): (string | undefined)[] => rows.map((row) => row.querySelector(".wt-text")?.textContent);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "L01 the page names the list only where it takes it in, and the pages hold none of its words", run(m) {
		const others = [...m.web].filter(([path]) => !OWN.includes(path) && !path.endsWith(".md"));
		deepStrictEqual(others.filter(([, text]) => NAMES.test(text)).map(([path]) => path).sort(), ["app.js", "index.html"]);
		// A text of the list in a page that ships would show the list there. One word is not the list's alone (the page has a "Done",
		// a "List" and a "목록" of its own), so the texts of two words and more are looked for.
		const words = Object.values(m.strings).flatMap((side) => Object.values(side)).flatMap((text) => text.split(/\{\w+\}/)).map((part) => part.trim()).filter((part) => part.includes(" "));
		deepStrictEqual(SHIPPED.flatMap((path) => words.filter((word) => m.web.get(path)?.includes(word)).map((word) => `${path}: ${word}`)), []);
	} },
	{ name: "T01 every text is there in English and Korean with the same placeholders, and none has a long dash", run(m) {
		deepStrictEqual(dictionaryProblems(m.strings), []);
		const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
		for (const [key, english] of Object.entries(m.strings.en)) deepStrictEqual(names(m.strings.ko[key] ?? ""), names(english), key);
		deepStrictEqual(Object.values(m.strings).flatMap((side) => Object.entries(side)).filter(([, text]) => /[\u2013\u2014]/.test(text)).map(([key]) => key), []);
	} },
	{ name: "F01 opening a work, another one, a new connection and closing send the frames of the contract", run(m) {
		const w = world(m);
		// Nothing is open: there is nothing to close, and a new connection has nothing to ask for.
		w.view.close();
		w.view.frame(SNAPSHOT);
		deepStrictEqual(w.sent, []);
		w.view.open("a");
		w.view.open("b");
		w.view.frame(SNAPSHOT);
		w.view.close();
		w.view.close();
		w.view.frame(SNAPSHOT);
		deepStrictEqual(w.sent, [OPEN("a"), CLOSE("a"), OPEN("b"), OPEN("b"), CLOSE("b")]);
	} },
	{ name: "S01 a work's list is loading until the gateway answers, and then it is the list or the line that the work has none", run(m) {
		const w = world(m);
		// No work is open: the view says nothing.
		deepStrictEqual(w.seen(), NOTHING);
		w.view.open("a");
		deepStrictEqual(w.seen(), { ...NOTHING, hint: w.text("worktodo.loading") });
		w.feed("a", null);
		deepStrictEqual(w.seen(), { ...NOTHING, hint: w.text("worktodo.none") });
		w.feed("a", board());
		deepStrictEqual(w.seen(), { count: w.text("worktodo.count", { done: 2, total: 5 }), hint: null, phases: w.drawn(board()) });
		// A list without a phase is no list.
		w.feed("a", { phases: [] });
		deepStrictEqual(w.seen(), { ...NOTHING, hint: w.text("worktodo.none") });
		notStrictEqual(w.text("worktodo.loading"), w.text("worktodo.none"));
	} },
	{ name: "S02 every phase is a heading over the list of its tasks, in the order and the words of the work, and each task says its state in words", run(m) {
		const w = world(m);
		w.view.open("a");
		const list = { phases: [phase("<i>Plan</i>", task("<b>bold</b> & more", "in_progress"), task("second")), phase("", task("no heading above")), phase("Empty")] };
		w.feed("a", list);
		deepStrictEqual(w.seen().phases, w.drawn(list));
		// A text of a work is text: nothing in it becomes an element.
		strictEqual(w.host.querySelectorAll("b, i").length, 0);
		// A phase without a name has no heading, and one without a task has its heading over an empty list.
		deepStrictEqual(w.parts().map((part) => part.children.map((el) => [el.tag, el.className, el.getAttribute("role")])), [
			[["h4", "wt-phase-name", null], ["ul", "wt-tasks", "list"]], [["ul", "wt-tasks", "list"]], [["h4", "wt-phase-name", null], ["ul", "wt-tasks", "list"]],
		]);
		deepStrictEqual(w.rows().map((row) => [row.tag, ...row.children.map((el) => `${el.tag}.${el.className}`)]), Array(3).fill(["li", "span.wt-mark", "span.wt-text", "span.wt-state"]));
		// Each state of the contract has a word of its own.
		const states = ["pending", "in_progress", "completed", "abandoned"] as const;
		w.feed("a", { phases: [phase("All", ...states.map((status) => task(`is ${status}`, status)))] });
		deepStrictEqual(w.seen().phases, [["All", ...states.map((status) => [`is ${status}`, w.text(`worktodo.state.${status}`), status])]]);
		strictEqual(new Set(states.map((status) => w.text(`worktodo.state.${status}`))).size, states.length);
	} },
	{ name: "S03 the count line says how many tasks are done of those there are to do: a dropped task counts for neither, and without a task to count the line is gone", run(m) {
		const w = world(m);
		w.view.open("a");
		/** The count line of these tasks, the first in one phase and the others in a second one. */
		const counted = (...tasks: WorkTodoTask[]) => {
			w.feed("a", { phases: [phase("One", ...tasks.slice(0, 1)), phase("Two", ...tasks.slice(1))] });
			return w.seen().count;
		};
		const line = (done: number, total: number) => w.text("worktodo.count", { done, total });
		strictEqual(counted(task("a", "completed"), task("b", "completed"), task("c", "in_progress"), task("d"), task("e", "abandoned"), task("f", "abandoned")), line(2, 4));
		strictEqual(counted(task("a"), task("b", "in_progress")), line(0, 2));
		strictEqual(counted(task("a", "completed")), line(1, 1));
		strictEqual(counted(task("a", "abandoned"), task("b", "completed")), line(1, 1));
		// Nothing to count: every task was dropped, or there is none. The line comes back with the next task.
		strictEqual(counted(task("a", "abandoned"), task("b", "abandoned")), null);
		strictEqual(counted(), null);
		strictEqual(counted(task("a")), line(0, 1));
		notStrictEqual(line(2, 4), line(4, 2));
	} },
	{ name: "U01 a list that comes again changes only what changed: a task keeps its row when its state moves on, and nothing is taken out and put back", run(m) {
		const w = world(m);
		w.view.open("a");
		w.feed("a", board());
		const frame = [...w.host.children], rows = w.rows(), parts = w.host.querySelectorAll(".wt-phase, .wt-phase-name, .wt-tasks");
		const then = w.mark();
		// The same list again: not a text is written and not a row is moved, so a reader notices nothing.
		w.feed("a", board());
		deepStrictEqual(w.since(then), { written: [], moved: [] });
		// One task is done and the next one starts.
		const next = board();
		next.phases[0]!.tasks[2] = task("Find the cause", "completed");
		next.phases[1]!.tasks[0] = task("Patch the parser", "in_progress");
		w.feed("a", next);
		deepStrictEqual(w.seen(), { count: w.text("worktodo.count", { done: 3, total: 5 }), hint: null, phases: w.drawn(next) });
		// Only the count and the words of the two states were written, and every element is the one it was.
		deepStrictEqual(w.since(then), { written: ["wt-count", "wt-state", "wt-state"], moved: [] });
		deepStrictEqual([same(w.host.children, frame), same(w.rows(), rows), same(w.host.querySelectorAll(".wt-phase, .wt-phase-name, .wt-tasks"), parts)], [true, true, true]);
	} },
	{ name: "U02 a task that is new, gone, moved or said in other words changes its own row and leaves every other row the element it was", run(m) {
		const w = world(m);
		w.view.open("a");
		const a = task("a", "completed"), b = task("b"), c = task("c"), d = task("d");
		/** Shows the tasks as one phase: the rows, their texts, and what was put in or taken out for them. */
		const show = (...tasks: WorkTodoTask[]) => {
			const then = w.mark();
			w.feed("a", { phases: [phase("One", ...tasks)] });
			return { rows: w.rows(), texts: textsOf(w.rows()), moved: w.since(then).moved };
		};
		const first = show(a, b, c);
		deepStrictEqual([first.moved, first.texts], [["insert wt-phase", "insert wt-task", "insert wt-task", "insert wt-task"], ["a", "b", "c"]]);
		// A new task between two others: one row is put in, where the work has it.
		const added = show(a, d, b, c);
		deepStrictEqual([added.moved, added.texts, same([added.rows[0]!, added.rows[2]!, added.rows[3]!], first.rows)], [["insert wt-task"], ["a", "d", "b", "c"], true]);
		// A task that is gone: one row is taken out.
		const gone = show(a, d, c);
		deepStrictEqual([gone.moved, gone.texts, same(gone.rows, [added.rows[0]!, added.rows[1]!, added.rows[3]!])], [["remove wt-task"], ["a", "d", "c"], true]);
		// Two tasks that changed places: one row moves, and both are the rows they were.
		const turned = show(a, c, d);
		deepStrictEqual([turned.moved, turned.texts, same(turned.rows, [gone.rows[0]!, gone.rows[2]!, gone.rows[1]!])], [["insert wt-task"], ["a", "c", "d"], true]);
		// A task said in other words is another task: its row is new and stands where the old one stood.
		const reworded = show(a, task("c, said better"), d);
		deepStrictEqual([reworded.moved, reworded.texts, same([reworded.rows[0]!, reworded.rows[2]!], [turned.rows[0]!, turned.rows[2]!]), reworded.rows[1] === turned.rows[1]],
			[["remove wt-task", "insert wt-task"], ["a", "c, said better", "d"], true, false]);
		// Two tasks with the same words are two rows, each with its own state. When one of them goes, one row goes.
		const twice = show(task("same", "completed"), task("same"), d);
		deepStrictEqual([twice.rows[0] === twice.rows[1], w.seen().phases], [false, w.drawn({ phases: [phase("One", task("same", "completed"), task("same"), d)] })]);
		const once = show(task("same"), d);
		deepStrictEqual([once.moved, w.seen().phases], [["remove wt-task"], w.drawn({ phases: [phase("One", task("same"), d)] })]);
	} },
	{ name: "U03 a phase that is new, gone or moved changes its own part, and the rows of the other phases stay the elements they were", run(m) {
		const w = world(m);
		w.view.open("a");
		const one = phase("One", task("a"), task("b")), two = phase("Two", task("c")), three = phase("Three", task("d"));
		const show = (...phases: WorkTodoPhase[]) => {
			const then = w.mark();
			w.feed("a", { phases });
			deepStrictEqual(w.seen().phases, w.drawn({ phases }));
			return { rows: w.rows(), parts: w.parts(), moved: w.since(then).moved };
		};
		const first = show(one, two);
		// A phase in front: its part and its row are put in, and nothing else moves.
		const added = show(three, one, two);
		deepStrictEqual([added.moved, same(added.parts.slice(1), first.parts), same(added.rows.slice(1), first.rows)], [["insert wt-phase", "insert wt-task"], true, true]);
		// A phase that is gone takes its rows with it.
		const gone = show(three, two);
		deepStrictEqual([gone.moved, same(gone.parts, [added.parts[0]!, added.parts[2]!])], [["remove wt-phase"], true]);
		// Two phases that changed places: one part moves.
		const turned = show(two, three);
		deepStrictEqual([turned.moved, same(turned.parts, [gone.parts[1]!, gone.parts[0]!]), same(turned.rows, [gone.rows[1]!, gone.rows[0]!])], [["insert wt-phase"], true, true]);
		// A task that goes to another phase leaves the one and comes to the other, and two phases of one name are two parts.
		show(phase("Two"), phase("Three", task("d"), task("c")));
		show(phase("Same", task("x")), phase("Same", task("y", "completed")));
	} },
	{ name: "P01 a frame that is not the open work's list in the form of the contract changes nothing", run(m) {
		const w = world(m);
		// Before a work is open no frame is its list.
		w.feed("a", board());
		deepStrictEqual(w.seen(), NOTHING);
		w.view.open("a");
		w.feed("a", board());
		const shown = w.seen(), then = w.mark();
		const other = { phases: [phase("Other", task("other"))] };
		const lists: unknown[] = [
			undefined, "x", 5, [], {}, { phases: "x" }, { phases: [null] }, { phases: ["x"] }, { phases: [{ name: 5, tasks: [] }] }, { phases: [{ name: "n" }] }, { phases: [{ name: "n", tasks: "x" }] },
			{ phases: [{ name: "n", tasks: [null] }] }, { phases: [{ name: "n", tasks: ["x"] }] }, { phases: [{ name: "n", tasks: [{ text: 5, status: "pending" }] }] },
			{ phases: [{ name: "n", tasks: [{ text: "t" }] }] }, { phases: [{ name: "n", tasks: [{ text: "t", status: "done" }] }] },
		];
		const frames: Frame[] = [
			// The list of another work, another frame of this work, and a frame without what it should carry.
			{ type: "work.todo", conv: "work:b", data: { workId: "b", list: other } },
			{ type: "work.chat.page", conv: "work:a", data: { workId: "a", list: other } },
			{ type: "work.todo", conv: "work:a" },
			{ type: "work.todo", conv: "work:a", data: "a" },
			{ type: "work.todo", conv: "work:a", data: { list: other } },
			...lists.map((list) => ({ type: "work.todo", conv: "work:a", data: { workId: "a", list } })),
		];
		for (const frame of frames) {
			w.view.frame(frame);
			deepStrictEqual([w.seen(), w.since(then)], [shown, { written: [], moved: [] }], JSON.stringify(frame));
		}
		// The frame of the contract after all of them is taken.
		w.feed("a", other);
		deepStrictEqual(w.seen().phases, w.drawn(other));
	} },
	{ name: "C01 a list belongs to its work: a work that is closed or changed takes its list from the screen, and what the gateway says of it later is dropped", run(m) {
		const w = world(m);
		w.view.open("a");
		w.feed("a", board());
		// The same work opened again keeps its list while the gateway is asked once more.
		w.view.open("a");
		deepStrictEqual([w.seen().phases, w.sent], [w.drawn(board()), [OPEN("a"), OPEN("a")]]);
		// Another work: its list is not there yet, and the list of the work before does not stand in its place.
		w.view.open("b");
		deepStrictEqual(w.seen(), { ...NOTHING, hint: w.text("worktodo.loading") });
		w.feed("a", board());
		deepStrictEqual(w.seen(), { ...NOTHING, hint: w.text("worktodo.loading") });
		w.feed("b", null);
		w.view.close();
		deepStrictEqual(w.seen(), NOTHING);
		w.feed("b", board());
		deepStrictEqual(w.seen(), NOTHING);
		// Opened again, the work is asked about again: what was read before the close is not shown as if it were of now.
		w.view.open("b");
		deepStrictEqual(w.seen(), { ...NOTHING, hint: w.text("worktodo.loading") });
	} },
	{ name: "N01 a change of the language writes the view's own words again and leaves the words of the work and every row as they are", run(m) {
		const w = world(m, "ko");
		w.view.open("a");
		const seenIn = (language: Language) => {
			w.said.language = language;
			w.view.language();
			return w.seen();
		};
		strictEqual(seenIn("en").hint, m.strings.en["worktodo.loading"]);
		w.feed("a", null);
		strictEqual(seenIn("ko").hint, m.strings.ko["worktodo.none"]);
		w.feed("a", board());
		const rows = w.rows(), then = w.mark();
		deepStrictEqual(seenIn("en"), { count: w.text("worktodo.count", { done: 2, total: 5 }), hint: null, phases: w.drawn(board()) });
		deepStrictEqual([same(w.rows(), rows), w.since(then).moved, w.since(then).written.filter((name) => name !== "wt-count" && name !== "wt-state")], [true, [], []]);
		for (const key of ["worktodo.loading", "worktodo.none", "worktodo.count", "worktodo.state.completed"]) notStrictEqual(m.strings.en[key], m.strings.ko[key], key);
	} },
	{ name: "A01 only the line that waits or says there is no list is read out by itself: the list changes without a word, and a mark is no part of what is read", run(m) {
		const w = world(m);
		w.view.open("a");
		w.feed("a", board());
		strictEqual(w.host.classList.contains("worktodo"), true);
		deepStrictEqual(w.host.descendants().filter((el) => el.hasAttribute("role") || el.hasAttribute("aria-live")).map((el) => [el.className, el.getAttribute("role"), el.getAttribute("aria-live")]),
			[["wt-hint", "status", null], ["wt-tasks", "list", null], ["wt-tasks", "list", null]]);
		deepStrictEqual(w.host.querySelectorAll(".wt-mark").map((mark) => [mark.getAttribute("aria-hidden"), mark.textContent]), Array(6).fill(["true", ""]));
		// The view takes no place in the page's order of headings and regions by itself: the page that mounts it names it.
		deepStrictEqual([w.host.getAttribute("role"), w.host.getAttribute("aria-live"), w.host.hasAttribute("tabindex")], [null, null, false]);
	} },
	{ name: "V01 the style sheet writes no colour and no size of its own: each is a property of the list's one block, and a colour there is a variable of the page", run(m) {
		const rules = cssRules(m.web.get("worktodo.css")!);
		const declarations = rules.flatMap((rule) => rule.body.split(";").map((declaration) => declaration.trim()).filter(Boolean));
		// `transparent` is no colour: it is the open part of a mark's shape.
		const coloured = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(|\b(?:white|black|red|green|blue|yellow|orange|purple|gr[ae]y|currentcolor)\b/i;
		deepStrictEqual(declarations.filter((declaration) => coloured.test(declaration.slice(declaration.indexOf(":")))), []);
		deepStrictEqual(declarations.filter((declaration) => /\dpx\b/.test(declaration) && !declaration.startsWith("--wt-")), []);
		const block = rules.find((rule) => rule.at === "" && rule.selector === ".worktodo" && rule.body.includes("--wt-"))!;
		const own = new Set([...block.body.matchAll(/(--wt-[\w-]+)\s*:/g)].map((match) => match[1]!));
		// A property of the block that takes a colour of the page is that variable and nothing else: the one name both pages have, or the
		// renewed page's name with today's behind it for a page without it.
		const taken = [...block.body.matchAll(/--wt-[\w-]+\s*:\s*([^;]*var\([^;]*)/g)].map((match) => match[1]!.trim()).filter((value) => ![...value.matchAll(/var\((--[\w-]+)/g)].every((match) => own.has(match[1]!)));
		deepStrictEqual([taken.length > 0, taken.filter((value) => !/^var\(--(?!wt-)[\w-]+(?:, var\(--(?!wt-)[\w-]+\))?\)$/.test(value))], [true, []]);
		const used = rules.filter((rule) => rule !== block).flatMap((rule) => [...rule.body.matchAll(/var\((--[\w-]+)/g)].map((match) => match[1]!));
		deepStrictEqual([used.length > 0, [...new Set(used)].filter((name) => !own.has(name))], [true, []]);
	} },
	{ name: "V02 nothing of the list moves or blurs, a narrow page changes the block's properties and nothing else, and a part the view hid is not drawn", run(m) {
		const text = m.web.get("worktodo.css")!;
		const rules = cssRules(text);
		deepStrictEqual(rules.filter((rule) => /(?:^|;)\s*(?:animation|transition|backdrop-filter|filter)[\w-]*\s*:/.test(rule.body)).map((rule) => rule.selector), []);
		strictEqual(/@keyframes/.test(text), false);
		// The one question to the page is whether it is a phone's, at the page's own width; the answer is other sizes for the same rules.
		const asked = rules.filter((rule) => rule.at !== "");
		deepStrictEqual(asked.map((rule) => [rule.at, rule.selector, rule.body.split(";").map((declaration) => declaration.trim()).filter((declaration) => declaration !== "" && !declaration.startsWith("--wt-"))]),
			[["@media (max-width: 640px)", ".worktodo", []]]);
		// Many parts have a display of their own, which would show them again: the rule for hidden parts has the last word.
		const last = rules.at(-1)!;
		deepStrictEqual([last.at, last.selector, cssValue(last, "display")], ["", ".worktodo[hidden], .worktodo [hidden]", "none"]);
	} },
];

/** The lines of web/worktodo.js that these guards watch: the mutation run changes them one at a time and every change must fail a guard. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/worktodo.js", anchor: "const STATES = [", lines: 1 },
	{ file: "web/worktodo.js", anchor: "function parseList(" },
	{ file: "web/worktodo.js", anchor: "function keysOf(" },
	{ file: "web/worktodo.js", anchor: "function settle(" },
	{ file: "web/worktodo.js", anchor: "function drawPhase(" },
	{ file: "web/worktodo.js", anchor: "function render(" },
	{ file: "web/worktodo.js", anchor: "open(workId) {" },
	{ file: "web/worktodo.js", anchor: "close() {" },
	{ file: "web/worktodo.js", anchor: "frame(frame) {" },
];

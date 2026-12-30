import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as WebI18n from "../../web/i18n.js";
import type * as InsightWeb from "../../web/insight.js";
import type * as WorkPageWeb from "../../web/workpage.js";
import type { WorkStatusRow } from "../../web/workstatus.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, FakeEl, press } from "../fixtures/tour-dom.ts";

// Mutation guard tests for the Work screen around the drawing (web/workpage.js): which work shows while none is picked, the
// problem counts, the notes, the detail of a work with the answer of GET /api/works/<id>, the answers that are dropped, the
// picked work and its close button, the copy of a work ID, and the detail as a layer over the screen. They take the modules as
// a parameter so the mutation run can execute them against a mutated copy. A text of the page is compared with what the
// dictionary gives for its key, never with words written out here. An answer of the gateway comes when the guard gives it, and
// the guard then waits for the draw that follows, so no guard waits for a time.

export interface Modules {
	readonly workpage: typeof WorkPageWeb;
	readonly insight: typeof InsightWeb;
	readonly i18n: typeof WebI18n;
}

const NOW = new Date(2026, 11, 29, 12, 0).getTime();
const MINUTE = 60_000;
export const ago = (minutes: number): string => new Date(NOW - minutes * MINUTE).toISOString();

/** A row of the board as workStatusView makes it; its words are stand-ins, so a guard sees that the page shows the row's own. */
export function row(id: string, state: string, minutes: number, extra: object = {}): WorkStatusRow {
	return {
		key: `work:${id}`, id, kind: "work", kindLabel: "work", title: `title ${id}`, state, stateLabel: `is ${state}`, owner: "main", updatedAt: ago(minutes), when: `${minutes} ago`,
		clearable: false, reported: 0, note: null, model: null, modelText: "model-a · high", modelExtra: null, heavy: null, heavyLines: [], ...extra,
	} as unknown as WorkStatusRow;
}

/** A board with a problem of each kind beside a running work, one that waits for input and a completed one. */
export const trouble = (): WorkStatusRow[] => [
	row("w1", "running", 2), row("w3", "failed", 7, { note: "note w3" }), row("w2", "broken", 21, { note: "note w2" }),
	row("w4", "waiting_input", 14), row("w5", "unresponsive", 11, { note: "note w5" }), row("w6", "completed", 31),
];

type Slots = readonly (WorkStatusRow | null)[];
export const state = (slots: Slots, patch: Partial<WorkPageWeb.WorkPageState> = {}): WorkPageWeb.WorkPageState =>
	({ view: { mode: slots.some((slot) => slot !== null) ? "list" : "empty", slots }, online: true, lastAt: NOW, decisions: [], ...patch });

type Answer = { readonly status: number; readonly body: unknown } | "down";
export const good = (body: unknown): Answer => ({ status: 200, body });
export const detailOf = (patch: object = {}) => ({ id: "any", createdAt: ago(74), lastActivityAt: ago(21), reason: null, activity: [], ...patch });

/** The page's document. A state's dot is of the drawing's kind (SVG), which this document makes like any other element. */
class Page extends FakeDocument {
	createElementNS(_space: string, tag: string): FakeEl {
		return this.createElement(tag);
	}
}

/**
 * True when a part of [el] is drawn anew; false when 50 turns of the queue pass without a draw, so a draw that never comes is told at
 * once. The head of the detail stays through every draw, and a new part is put in behind it.
 */
function nextDraw(el: FakeEl): Promise<boolean> {
	const insert = el.insertBefore;
	return new Promise((resolve) => {
		el.insertBefore = (node, before) => {
			el.insertBefore = insert;
			insert.call(el, node, before);
			resolve(true);
		};
		void (async () => {
			for (let turn = 0; turn < 50; turn++) await Promise.resolve();
			el.insertBefore = insert;
			resolve(false);
		})();
	});
}

/** The Work screen's three places with a gateway that answers a detail request only when the guard says so. */
export function rig(m: Modules, options: { layered?: boolean } = {}) {
	const doc = new Page();
	const counts = doc.createElement("div");
	const notes = doc.createElement("div");
	const detail = doc.createElement("aside");
	doc.body.append(counts, notes, detail);
	const calls = { fetch: [] as string[], copy: [] as string[], inbox: [] as string[], reconnect: 0 };
	const waiting: { readonly id: string; readonly reply: (answer: Answer) => void }[] = [];
	const copies: Promise<unknown>[] = [];
	const world: { copy: boolean | undefined } = { copy: true };
	const page = m.workpage.createWorkPage({
		counts: counts as unknown as HTMLElement, notes: notes as unknown as HTMLElement, detail: detail as unknown as HTMLElement,
		fetchDetail: (id) => {
			calls.fetch.push(id);
			return new Promise((resolve, reject) => {
				waiting.push({ id, reply: (answer) => (answer === "down" ? reject(new Error("the gateway does not answer")) : resolve({ status: answer.status, json: async () => answer.body })) });
			});
		},
		copyId: (id) => {
			calls.copy.push(id);
			const result = Promise.resolve(world.copy);
			copies.push(result);
			return result;
		},
		openInbox: (id) => { calls.inbox.push(id); }, reconnect: () => { calls.reconnect += 1; }, now: () => NOW, agentName: () => "Agent Z", layered: () => options.layered === true,
	});
	/** Gives the request at [index] of those that wait its answer; true when the detail was drawn again for it. */
	const answer = (reply: Answer, index = 0): Promise<boolean> => {
		const [request] = waiting.splice(index, 1);
		ok(request, "no request waits for an answer");
		const drawn = nextDraw(detail);
		request.reply(reply);
		return drawn;
	};
	return { doc, counts, notes, detail, calls, waiting, copies, world, page, answer };
}

export const texts = (root: FakeEl, selector: string): string[] => root.querySelectorAll(selector).map((el) => el.textContent);
export const names = (root: FakeEl): (string | undefined)[] => root.querySelectorAll("[data-focus]").map((el) => el.dataset.focus);

export function named(root: FakeEl, name: string): FakeEl {
	const found = root.querySelectorAll("[data-focus]").find((el) => el.dataset.focus === name);
	ok(found, `no control named ${name}`);
	return found;
}

/** The facts of the detail by their label: the lines of each value. */
export function facts(detail: FakeEl): Record<string, string[]> {
	return Object.fromEntries(detail.querySelectorAll(".work-fact").map((fact) => [fact.querySelector("dt")?.textContent ?? "", fact.querySelector("dd")?.children.map((line) => line.textContent) ?? []]));
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "while no work is picked the most urgent one shows: by its state, and of one state the work that changed last", run: (m) => {
		const order = ["broken", "failed", "unresponsive", "waiting_input", "running", "waiting", "unknown", "completed", "cancelled"];
		deepStrictEqual([...m.workpage.URGENCY], order);
		strictEqual(m.workpage.mostUrgent([]), null);
		for (let index = 0; index < order.length - 1; index++) {
			const urgent = row("urgent", order[index]!, 50);
			const later = row("later", order[index + 1]!, 1);
			strictEqual(m.workpage.mostUrgent([later, urgent]), urgent, `${order[index]} after`);
			strictEqual(m.workpage.mostUrgent([urgent, later]), urgent, `${order[index]} before`);
		}
		// A state this page does not know is the least urgent.
		strictEqual(m.workpage.mostUrgent([row("new", "resting", 1), row("old", "cancelled", 50)])?.id, "old");
		strictEqual(m.workpage.mostUrgent([row("old", "failed", 30), row("new", "failed", 2)])?.id, "new");
		strictEqual(m.workpage.mostUrgent([row("new", "failed", 2), row("old", "failed", 30)])?.id, "new");
		strictEqual(m.workpage.mostUrgent([row("first", "failed", 5), row("second", "failed", 5)])?.id, "first");
	} },
	{ name: "the problems are the failed, the broken and the unresponsive works: counted in that order, and listed without the work on screen", run: (m) => {
		deepStrictEqual([...m.workpage.TROUBLE], ["failed", "broken", "unresponsive"]);
		const board = [...trouble(), row("w7", "unresponsive", 3), row("w8", "failed", 4)];
		deepStrictEqual(m.workpage.troubleCounts(board), [{ state: "failed", count: 2 }, { state: "broken", count: 1 }, { state: "unresponsive", count: 2 }]);
		deepStrictEqual(m.workpage.troubleCounts([row("a", "unresponsive", 1)]), [{ state: "unresponsive", count: 1 }]);
		deepStrictEqual(m.workpage.troubleCounts([row("a", "running", 1), row("b", "completed", 2)]), []);
		deepStrictEqual(m.workpage.otherProblems(trouble(), "w2").map((entry) => entry.id), ["w3", "w5"]);
		deepStrictEqual(m.workpage.otherProblems(trouble(), "w1").map((entry) => entry.id), ["w3", "w2", "w5"]);
		deepStrictEqual(m.workpage.otherProblems([row("a", "running", 1), row("b", "failed", 2)], "b"), []);
	} },
	{ name: "the head of the screen has a tag for each kind of problem that the board has, and one tag alone while disconnected", run: (m) => {
		const t = m.i18n.t;
		const r = rig(m);
		const tags = () => r.counts.children.map((tag) => [tag.textContent, tag.dataset.tone]);
		const count = (kind: string, works: number) => t("workpage.count", { state: t(`workstatus.state.${kind}`), count: works });
		r.page.update(state([...trouble(), row("w8", "failed", 4)]));
		deepStrictEqual(tags(), [[count("failed", 2), "danger"], [count("broken", 1), "danger"], [count("unresponsive", 1), "warn"]]);
		r.page.update(state([row("w1", "running", 2), null, row("w6", "completed", 31)]));
		deepStrictEqual(tags(), []);
		r.page.update(state(trouble(), { online: false }));
		deepStrictEqual(tags(), [[t("workpage.offline"), "danger"]]);
	} },
	{ name: "under the drawing stand the legend of the cards' dots and the note; while disconnected the message with the button that connects", run: (m) => {
		const t = m.i18n.t;
		const r = rig(m);
		r.page.update(state(trouble()));
		const label = (...kinds: string[]) => kinds.map((kind) => t(`workstatus.state.${kind}`)).join(" · ");
		const legend = r.notes.querySelector(".work-legend")!;
		strictEqual(legend.getAttribute("aria-label"), t("workpage.legend"));
		deepStrictEqual(legend.children.map((entry) => entry.children[1]?.textContent), [label("running"), label("waiting_input", "unresponsive"), label("waiting"), label("failed", "broken"), label("completed")]);
		// A dot is the drawing's own dot for that state, so it can never show another colour than the cards.
		deepStrictEqual(legend.children.map((entry) => [entry.children[0]?.getAttribute("class"), entry.children[0]?.getAttribute("aria-hidden"), entry.children[0]?.children[0]?.getAttribute("class")]), [
			["state-dot ws-node ws-running", "true", "ws-node-dot"], ["state-dot ws-node ws-waiting_input", "true", "ws-node-dot"], ["state-dot ws-node ws-waiting", "true", "ws-node-dot"],
			["state-dot ws-node ws-failed", "true", "ws-node-dot"], ["state-dot ws-node ws-completed", "true", "ws-node-dot"],
		]);
		deepStrictEqual(texts(r.notes, ".work-note"), [t("workpage.note")]);
		deepStrictEqual(names(r.notes), []);

		r.page.update(state(trouble(), { online: false }));
		const lost = r.notes.querySelector(".work-lost")!;
		strictEqual(lost.getAttribute("role"), "status");
		deepStrictEqual(lost.children.slice(1).map((line) => line.textContent), [t("workpage.lost"), t("workpage.lost.note")]);
		strictEqual(r.notes.querySelectorAll(".work-legend").length, 0);
		const connect = named(r.notes, "reconnect");
		strictEqual(connect.textContent, t("workpage.reconnect"));
		connect.focus();
		connect.click();
		strictEqual(r.calls.reconnect, 1);
		// A redraw keeps the keyboard focus on the button.
		r.page.update(state(trouble(), { online: false, lastAt: NOW - MINUTE }));
		strictEqual(r.doc.activeElement, named(r.notes, "reconnect"));
		strictEqual(r.doc.activeElement === connect, false);
	} },
	{ name: "the detail shows the work's state, time, title and reason at once, and the facts of the gateway's answer when it comes", run: async (m) => {
		const t = m.i18n.t;
		const r = rig(m);
		r.page.update(state(trouble()));
		deepStrictEqual(r.calls.fetch, ["w2"]);
		const seen = () => {
			const tag = r.detail.querySelector(".work-state .work-tag");
			const reason = r.detail.querySelector(".work-reason");
			return [tag?.textContent, tag?.dataset.tone, texts(r.detail, ".work-when")[0], texts(r.detail, ".work-title")[0], reason?.textContent, reason?.dataset.tone];
		};
		strictEqual(r.detail.querySelector(".work-detail-title")?.textContent, t("workpage.title"));
		deepStrictEqual(seen(), ["is broken", "danger", "21 ago", "title w2", "note w2", "danger"]);
		deepStrictEqual(facts(r.detail), {
			[t("workpage.owner")]: ["Agent Z"], [t("workpage.model")]: ["model-a · high"], [t("workpage.started")]: [t("workpage.reading")],
			[t("workpage.active")]: [t("workpage.reading")], [t("workpage.id")]: ["w2", ""],
		});
		deepStrictEqual(texts(r.detail, ".work-quiet"), [t("workpage.reading")]);
		// Nothing here leads to the conversation of a work: the controls are the title, the copy button and the other problems.
		deepStrictEqual(names(r.detail), ["title", "copy", "problem:w3", "problem:w5"]);

		const report = (minutes: number, kind: unknown, summary: string) => ({ at: ago(minutes), kind, summary });
		const activity = [report(48, "progress", "third"), report(6, "observation", "first"), report(73, "progress", "last"), report(21, "failed", "second"), report(59, "question", "fifth"), report(60, "completed", "sixth"), report(30, "toString", "fourth")];
		strictEqual(await r.answer(good(detailOf({ reason: "  the whole reason of w2 ", activity }))), true);
		deepStrictEqual(seen(), ["is broken", "danger", "21 ago", "title w2", "the whole reason of w2", "danger"]);
		deepStrictEqual(facts(r.detail)[t("workpage.started")], [t("workpage.today", { time: m.insight.clockTime(ago(74)) })]);
		deepStrictEqual(facts(r.detail)[t("workpage.active")], [t("workstatus.time.minutes", { count: 21 })]);
		// The reports stand newest first. Under an hour a time is said as the cards say it, from an hour on as the clock time.
		const minutes = (count: number) => t("workstatus.time.minutes", { count });
		deepStrictEqual(r.detail.querySelectorAll(".work-report").map((entry) => [entry.querySelector(".work-dot")?.dataset.tone, texts(entry, ".work-report-text")[0], texts(entry, ".work-report-when")[0]]), [
			["warn", "first", minutes(6)], ["danger", "second", minutes(21)], ["rest", "fourth", minutes(30)], ["rest", "third", minutes(48)], ["warn", "fifth", minutes(59)],
			["ok", "sixth", m.insight.stamp(ago(60), NOW)], ["rest", "last", m.insight.stamp(ago(73), NOW)],
		]);
		strictEqual(r.detail.querySelectorAll(".work-quiet").length, 0);
		deepStrictEqual(r.calls.fetch, ["w2"]);
		deepStrictEqual(names(r.detail), ["title", "copy", "problem:w3", "problem:w5"]);
	} },
	{ name: "the inbox button shows when a decision of the work on screen waits, and opens the inbox at that decision", run: (m) => {
		const r = rig(m);
		const has = (decisions: WorkPageWeb.WorkPageState["decisions"]) => {
			r.page.update(state(trouble(), { decisions }));
			return names(r.detail).includes("inbox");
		};
		strictEqual(has([]), false);
		strictEqual(has([{ id: "d1", workId: "w3" }, { id: "d2", workId: null }]), false);
		strictEqual(has([{ id: "d1", workId: "w3" }, { id: "d7", workId: "w2" }, { id: "d8", workId: "w2" }]), true);
		const button = named(r.detail, "inbox");
		strictEqual(button.textContent, m.i18n.t("workpage.inbox"));
		button.click();
		deepStrictEqual(r.calls.inbox, ["d7"]);
		// It stands above the facts, and follows the work that is picked.
		deepStrictEqual(names(r.detail), ["title", "inbox", "copy", "problem:w3", "problem:w5"]);
		r.page.select("w3");
		named(r.detail, "inbox").click();
		deepStrictEqual(r.calls.inbox, ["d7", "d1"]);
		r.page.select("w5");
		strictEqual(names(r.detail).includes("inbox"), false);
	} },
	{ name: "the facts say who owns the work, its models, when it started and was last active, and its heavy slots when it uses one", run: async (m) => {
		const t = m.i18n.t;
		const shown = async (work: WorkStatusRow, body: object) => {
			const r = rig(m);
			r.page.update(state([work]));
			strictEqual(await r.answer(good(detailOf(body))), true);
			return { all: facts(r.detail), detail: r.detail };
		};
		// A work of the main conversation is the default agent's; another conversation keeps its name.
		strictEqual((await shown(row("a", "running", 1), {})).all[t("workpage.owner")]?.[0], "Agent Z");
		strictEqual((await shown(row("a", "running", 1, { owner: "Researcher" }), {})).all[t("workpage.owner")]?.[0], "Researcher");
		const plain = await shown(row("a", "running", 1), {});
		deepStrictEqual(Object.keys(plain.all), [t("workpage.owner"), t("workpage.model"), t("workpage.started"), t("workpage.active"), t("workpage.id")]);
		const busy = await shown(row("a", "running", 1, { modelExtra: "now model-b · sub model-c ×2", heavyLines: ["holds a slot", "2 of 4 in use"] }), {});
		deepStrictEqual(busy.all[t("workpage.model")], ["model-a · high", "now model-b · sub model-c ×2"]);
		deepStrictEqual(busy.all[t("workpage.heavy")], ["holds a slot", "2 of 4 in use"]);
		deepStrictEqual(Object.keys(busy.all), [t("workpage.owner"), t("workpage.model"), t("workpage.started"), t("workpage.active"), t("workpage.heavy"), t("workpage.id")]);

		// The start: today and yesterday by those words, an earlier day by its date.
		const started = async (minutes: number) => (await shown(row("a", "running", 1), { createdAt: ago(minutes) })).all[t("workpage.started")]?.[0];
		strictEqual(await started(11 * 60), t("workpage.today", { time: m.insight.clockTime(ago(11 * 60)) }));
		strictEqual(await started(13 * 60), t("workpage.yesterday", { time: m.insight.clockTime(ago(13 * 60)) }));
		strictEqual(await started(36 * 60), t("workpage.yesterday", { time: m.insight.clockTime(ago(36 * 60)) }));
		strictEqual(await started(37 * 60), m.insight.stamp(ago(37 * 60), NOW));
		// The last activity: under an hour as the cards say it, from an hour on as the clock time, and that there is no record.
		const active = async (lastActivityAt: string | null) => (await shown(row("a", "running", 1), { lastActivityAt })).all[t("workpage.active")]?.[0];
		strictEqual(await active(ago(59)), t("workstatus.time.minutes", { count: 59 }));
		strictEqual(await active(ago(60)), m.insight.stamp(ago(60), NOW));
		strictEqual(await active(null), t("workpage.none"));

		// Without a report the list says so; a work with no reason has no reason line, and a blank reason of the answer leaves the board's.
		const quiet = await shown(row("a", "running", 1), { reason: null });
		deepStrictEqual(texts(quiet.detail, ".work-quiet"), [t("workpage.activity.empty")]);
		strictEqual(quiet.detail.querySelectorAll(".work-reason").length, 0);
		strictEqual((await shown(row("a", "running", 1, { note: "the board's note" }), { reason: "   " })).detail.querySelector(".work-reason")?.textContent, "the board's note");
		strictEqual((await shown(row("a", "unresponsive", 1, { note: "slow" }), {})).detail.querySelector(".work-reason")?.dataset.tone, "warn");
	} },
	{ name: "a detail that cannot be read shows its place as unknown with Retry, and Retry asks again", run: async (m) => {
		const t = m.i18n.t;
		for (const failure of [{ status: 503, body: { error: "busy" } }, { status: 404, body: { error: "work_not_found" } }, "down", good(null), good({ lastActivityAt: ago(5) }), good("x")] as const) {
			const r = rig(m);
			r.page.update(state(trouble()));
			strictEqual(await r.answer(failure), true, JSON.stringify(failure));
			deepStrictEqual([facts(r.detail)[t("workpage.started")], facts(r.detail)[t("workpage.active")]], [[t("workpage.unknown")], [t("workpage.unknown")]], JSON.stringify(failure));
			const missing = r.detail.querySelector(".work-missing")!;
			strictEqual(missing.getAttribute("role"), "status");
			strictEqual(missing.children[0]?.textContent, t("workpage.activity.failed"));
			strictEqual(r.detail.querySelectorAll(".work-quiet").length, 0);
			// The board's own facts stay: the answer adds to them.
			strictEqual(texts(r.detail, ".work-title")[0], "title w2");

			const retry = named(r.detail, "retry");
			strictEqual(retry.textContent, t("workpage.retry"));
			retry.focus();
			retry.click();
			deepStrictEqual(r.calls.fetch, ["w2", "w2"]);
			deepStrictEqual(facts(r.detail)[t("workpage.started")], [t("workpage.reading")]);
			strictEqual(names(r.detail).includes("retry"), false);
			strictEqual(r.doc.activeElement, named(r.detail, "title"));
			strictEqual(await r.answer(good(detailOf())), true);
			deepStrictEqual(facts(r.detail)[t("workpage.started")], [t("workpage.today", { time: m.insight.clockTime(ago(74)) })]);
			strictEqual(r.detail.querySelectorAll(".work-missing").length, 0);
		}
		// A report that is malformed is left out; the others show.
		const r = rig(m);
		r.page.update(state(trouble()));
		const reports = [null, "x", { at: 5, summary: "no time" }, { at: ago(3), summary: 7 }, { at: ago(4), kind: "progress", summary: "kept" }];
		strictEqual(await r.answer(good(detailOf({ activity: reports, lastActivityAt: 5 }))), true);
		deepStrictEqual(texts(r.detail, ".work-report-text"), ["kept"]);
		deepStrictEqual(facts(r.detail)[t("workpage.active")], [t("workpage.none")]);
	} },
	{ name: "an answer for a work that is no longer on screen is dropped, and so is one that a newer request replaced", run: async (m) => {
		const t = m.i18n.t;
		const r = rig(m);
		r.page.update(state(trouble()));
		r.page.select("w3");
		deepStrictEqual(r.calls.fetch, ["w2", "w3"]);
		// The answer about w2 comes late: the detail of w3 is not drawn again and keeps waiting for its own.
		strictEqual(await r.answer(good(detailOf({ reason: "late answer of w2" }))), false);
		strictEqual(texts(r.detail, ".work-title")[0], "title w3");
		strictEqual(texts(r.detail, ".work-reason")[0], "note w3");
		deepStrictEqual(facts(r.detail)[t("workpage.started")], [t("workpage.reading")]);
		strictEqual(await r.answer(good(detailOf({ reason: "answer of w3" }))), true);
		strictEqual(texts(r.detail, ".work-reason")[0], "answer of w3");

		// The work moves on while its first answer is on the way: only the answer to the newer request counts.
		const moved = rig(m);
		moved.page.update(state([row("a", "running", 5)]));
		moved.page.update(state([row("a", "failed", 1)]));
		deepStrictEqual(moved.calls.fetch, ["a", "a"]);
		strictEqual(await moved.answer(good(detailOf({ reason: "of the running work" }))), false);
		strictEqual(moved.detail.querySelectorAll(".work-reason").length, 0);
		strictEqual(await moved.answer(good(detailOf({ reason: "of the failed work" }))), true);
		strictEqual(texts(moved.detail, ".work-reason")[0], "of the failed work");
	} },
	{ name: "a work's detail is asked once, again when the work moves on, and never for a column that is hidden or a page that is disconnected", run: async (m) => {
		const r = rig(m);
		const board = (patch: object = {}, minutes = 5) => state([row("a", "running", minutes, patch), row("b", "completed", 9)]);
		r.page.update(board());
		r.page.update(board());
		deepStrictEqual(r.calls.fetch, ["a"]);
		strictEqual(await r.answer(good(detailOf())), true);
		r.page.update(board());
		deepStrictEqual(r.calls.fetch, ["a"]);
		// The work reported, changed its state or changed at all: each is asked about once, and the facts on screen stay meanwhile.
		r.page.update(board({ reported: 1 }));
		deepStrictEqual(r.calls.fetch, ["a", "a"]);
		deepStrictEqual(facts(r.detail)[m.i18n.t("workpage.started")], [m.i18n.t("workpage.today", { time: m.insight.clockTime(ago(74)) })]);
		strictEqual(await r.answer(good(detailOf())), true);
		r.page.update(board({ reported: 1 }, 4));
		r.page.update(state([row("a", "waiting", 4, { reported: 1 }), row("b", "completed", 9)]));
		deepStrictEqual(r.calls.fetch, ["a", "a", "a", "a"]);

		const hidden = rig(m);
		hidden.detail.hidden = true;
		hidden.page.update(board());
		deepStrictEqual(hidden.calls.fetch, []);
		hidden.detail.hidden = false;
		hidden.page.update(board());
		deepStrictEqual(hidden.calls.fetch, ["a"]);

		const offline = rig(m);
		offline.page.update(state(trouble(), { online: false }));
		deepStrictEqual(offline.calls.fetch, []);
		offline.page.update(state(trouble()));
		deepStrictEqual(offline.calls.fetch, ["w2"]);
		strictEqual(await offline.answer(good(detailOf())), true);
		// After a time without connection the work is asked about again.
		offline.page.update(state(trouble(), { online: false }));
		offline.page.update(state(trouble()));
		deepStrictEqual(offline.calls.fetch, ["w2", "w2"]);
	} },
	{ name: "an empty board says that no work is there, and a board not read yet says that it is being read", run: (m) => {
		const t = m.i18n.t;
		const r = rig(m);
		r.page.update(state([null, null]));
		deepStrictEqual([texts(r.detail, ".work-blank-title"), texts(r.detail, ".work-blank-text")], [[t("workpage.empty.title")], [t("workpage.empty.text")]]);
		deepStrictEqual(r.calls.fetch, []);
		deepStrictEqual(names(r.detail), ["title"]);
		r.page.update({ view: { mode: "unavailable", slots: [] }, online: true, lastAt: null, decisions: [] });
		deepStrictEqual([texts(r.detail, ".work-blank-title"), texts(r.detail, ".work-blank-text")], [[t("workstatus.caption.unavailable")], []]);
	} },
	{ name: "a picked work takes the detail with a close button; the button, a work that is not on the board and a work that left give it back", run: (m) => {
		const r = rig(m);
		r.page.update(state(trouble()));
		const title = () => texts(r.detail, ".work-title")[0];
		strictEqual(r.detail.hasAttribute("data-picked"), false);
		strictEqual(names(r.detail).includes("close"), false);

		r.page.select("w1");
		strictEqual(title(), "title w1");
		strictEqual(r.detail.hasAttribute("data-picked"), true);
		strictEqual(named(r.detail, "close").getAttribute("aria-label"), m.i18n.t("workpage.close"));
		// A work without a problem lists all three problems as the others.
		deepStrictEqual(names(r.detail), ["close", "title", "copy", "problem:w3", "problem:w2", "problem:w5"]);

		named(r.detail, "close").click();
		strictEqual(title(), "title w2");
		strictEqual(r.detail.hasAttribute("data-picked"), false);
		strictEqual(names(r.detail).includes("close"), false);

		r.page.select("nowhere");
		strictEqual(title(), "title w2");
		strictEqual(names(r.detail).includes("close"), false);
		r.page.select("w5");
		r.page.select(null);
		strictEqual(title(), "title w2");
		strictEqual(r.detail.hasAttribute("data-picked"), false);

		// The picked work leaves the board: the detail goes back to the most urgent one.
		r.page.select("w6");
		strictEqual(title(), "title w6");
		r.page.update(state(trouble().slice(0, 5)));
		strictEqual(title(), "title w2");
		strictEqual(names(r.detail).includes("close"), false);
		// A board of one work: that work can be picked too.
		const one = rig(m);
		one.page.update(state([row("only", "running", 1)]));
		one.page.select("only");
		strictEqual(names(one.detail).includes("close"), true);
	} },
	{ name: "the other problems are buttons with the state, the time and the reason of each, and pressing one picks that work", run: (m) => {
		const t = m.i18n.t;
		const r = rig(m);
		r.page.update(state(trouble()));
		strictEqual(texts(r.detail, ".work-problems .work-section")[0], t("workpage.problems", { count: 2 }));
		deepStrictEqual(r.detail.querySelectorAll(".work-problem").map((problem) => [
			problem.querySelector(".state-dot")?.getAttribute("class"), texts(problem, ".work-problem-title")[0], texts(problem, ".work-problem-state")[0],
			problem.querySelector(".work-problem-state")?.dataset.tone, texts(problem, ".work-problem-note")[0],
		]), [
			["state-dot ws-node ws-failed", "title w3", "is failed · 7 ago", "danger", "note w3"],
			["state-dot ws-node ws-unresponsive", "title w5", "is unresponsive · 11 ago", "warn", "note w5"],
		]);
		const other = named(r.detail, "problem:w5");
		other.focus();
		other.click();
		strictEqual(texts(r.detail, ".work-title")[0], "title w5");
		deepStrictEqual(names(r.detail), ["close", "title", "copy", "problem:w3", "problem:w2"]);
		// The pressed button is gone with its work's place in the list: the focus goes to the close button of the work it opened.
		strictEqual(r.doc.activeElement, named(r.detail, "close"));
		named(r.detail, "close").click();
		strictEqual(r.doc.activeElement, named(r.detail, "title"));

		r.page.update(state([row("a", "broken", 1), row("b", "failed", 2)]));
		strictEqual(texts(r.detail, ".work-problems .work-section")[0], t("workpage.problems.one"));
		strictEqual(r.detail.querySelectorAll(".work-problem-note").length, 0);
		r.page.update(state([row("a", "broken", 1), row("b", "running", 2)]));
		strictEqual(r.detail.querySelectorAll(".work-problems").length, 0);
	} },
	{ name: "while disconnected the detail says that it comes back, when the page last heard from the gateway, and what holds meanwhile", run: (m) => {
		const t = m.i18n.t;
		const r = rig(m);
		r.page.update(state(trouble(), { online: false, lastAt: NOW - 3 * MINUTE }));
		deepStrictEqual(texts(r.detail, ".work-blank-title"), [t("workpage.offline.title")]);
		deepStrictEqual(texts(r.detail, ".work-blank-text"), [`${t("workpage.offline.text")} ${t("workpage.offline.last", { when: t("workstatus.time.minutes", { count: 3 }) })}`]);
		strictEqual(texts(r.detail, ".work-while .work-section")[0], t("workpage.offline.while"));
		deepStrictEqual(r.detail.querySelector(".work-while-list")?.children.map((line) => line.children[1]?.textContent), [t("workpage.offline.inbox"), t("workpage.offline.draft"), t("workpage.offline.retry")]);
		strictEqual(r.detail.querySelectorAll(".work-title").length, 0);
		deepStrictEqual(names(r.detail), ["title"]);
		r.page.update(state(trouble(), { online: false, lastAt: null }));
		deepStrictEqual(texts(r.detail, ".work-blank-text"), [t("workpage.offline.text")]);
	} },
	{ name: "the copy button copies the work's ID and the line beside it says how that went, in the line that is already there", run: async (m) => {
		const t = m.i18n.t;
		const r = rig(m);
		r.page.update(state(trouble()));
		const line = () => r.detail.querySelector(".work-copied")!;
		const before = line();
		strictEqual(before.getAttribute("role"), "status");
		strictEqual(named(r.detail, "copy").getAttribute("aria-label"), t("workpage.copy"));
		named(r.detail, "copy").click();
		deepStrictEqual(r.calls.copy, ["w2"]);
		await r.copies[0];
		strictEqual(before.textContent, t("workpage.copied"));
		strictEqual(line(), before);
		// The result stays through a redraw of the same work and goes with the work.
		r.page.update(state(trouble()));
		strictEqual(line().textContent, t("workpage.copied"));
		r.page.select("w3");
		strictEqual(line().textContent, "");

		r.world.copy = false;
		named(r.detail, "copy").click();
		await r.copies[1];
		strictEqual(line().textContent, t("workpage.copyFailed"));
		deepStrictEqual(r.calls.copy, ["w2", "w3"]);
		// A page that says the result itself gives none: the line stays empty.
		r.page.select("w5");
		r.world.copy = undefined;
		named(r.detail, "copy").click();
		await r.copies[2];
		strictEqual(line().textContent, "");
		r.page.update(state(trouble()));
		strictEqual(line().textContent, "");
		// A result that comes after another work took the detail is not said about that work.
		r.world.copy = true;
		named(r.detail, "copy").click();
		r.page.select("w3");
		await r.copies[3];
		strictEqual(line().textContent, "");
	} },
	{ name: "as a layer over the screen the detail asks only about a picked work, takes the keyboard focus when it opens and gives it back when it closes", run: (m) => {
		const r = rig(m, { layered: true });
		const opener = r.doc.createElement("button");
		const second = r.doc.createElement("button");
		r.doc.body.append(opener, second);
		r.page.update(state(trouble()));
		deepStrictEqual(r.calls.fetch, []);
		opener.focus();
		r.page.select("w2");
		deepStrictEqual(r.calls.fetch, ["w2"]);
		strictEqual(r.doc.activeElement, named(r.detail, "close"));
		// Another work picked inside the layer keeps the layer and the place the focus goes back to.
		named(r.detail, "problem:w3").focus();
		named(r.detail, "problem:w3").click();
		strictEqual(r.doc.activeElement, named(r.detail, "close"));
		named(r.detail, "close").click();
		strictEqual(r.doc.activeElement, opener);
		deepStrictEqual(r.calls.fetch, ["w2", "w3"]);

		second.focus();
		r.page.select("w5");
		strictEqual(r.doc.activeElement, named(r.detail, "close"));
		r.page.select(null);
		strictEqual(r.doc.activeElement, second);
		// Closing what is not open moves nothing.
		opener.focus();
		r.page.select(null);
		strictEqual(r.doc.activeElement, opener);

		// Beside the drawing the detail is no layer: a work picked from the drawing leaves the focus where it is.
		const wide = rig(m);
		const card = wide.doc.createElement("button");
		wide.doc.body.append(card);
		wide.page.update(state(trouble()));
		deepStrictEqual(wide.calls.fetch, ["w2"]);
		card.focus();
		wide.page.select("w3");
		strictEqual(wide.doc.activeElement, card);
		wide.page.select(null);
		strictEqual(wide.doc.activeElement, card);
	} },
	{ name: "a layer that closes is closed at once and keeps what it shows until its picture is gone; the focus is back at once, and the next work is drawn after that", run: async (m) => {
		/** The browser still draws [detail] on its way: one move of it is under way until the guard ends it. */
		const moving = (detail: FakeEl) => {
			const move = Promise.withResolvers<void>();
			(detail as unknown as { getAnimations: () => object[] }).getAnimations = () => [{ transitionProperty: "transform", finished: move.promise }];
			return move;
		};
		const r = rig(m, { layered: true });
		const opener = r.doc.createElement("button");
		r.doc.body.append(opener);
		r.page.update(state(trouble()));
		const title = () => texts(r.detail, ".work-title")[0];
		opener.focus();
		r.page.select("w5");
		strictEqual(title(), "title w5");
		const leaving = moving(r.detail);
		named(r.detail, "close").click();
		deepStrictEqual([r.detail.hasAttribute("data-picked"), title(), names(r.detail).includes("close"), r.doc.activeElement === opener], [false, "title w5", true, true]);
		// The gateway's answer about the work comes while the layer leaves, and so does a change of the board: nothing is drawn over what it shows.
		strictEqual(await r.answer(good(detailOf({ reason: "late" }))), false);
		r.page.update(state(trouble()));
		deepStrictEqual([title(), names(r.detail).includes("close")], ["title w5", true]);
		const drawn = nextDraw(r.detail);
		leaving.resolve();
		strictEqual(await drawn, true);
		deepStrictEqual([title(), names(r.detail).includes("close"), r.detail.hasAttribute("data-picked"), r.doc.activeElement === opener], ["title w2", false, false, true]);

		// Another work picked inside the layer is no close: it shows at once, whatever the browser still draws.
		r.page.select("w5");
		moving(r.detail);
		r.page.select("w3");
		deepStrictEqual([title(), r.detail.hasAttribute("data-picked")], ["title w3", true]);

		// Beside the drawing the detail is no layer and never leaves: the next work shows at once.
		const wide = rig(m);
		wide.page.update(state(trouble()));
		wide.page.select("w5");
		moving(wide.detail);
		wide.page.select(null);
		deepStrictEqual([texts(wide.detail, ".work-title")[0], wide.detail.hasAttribute("data-picked")], ["title w2", false]);
	} },
	{ name: "Escape gives a picked work's detail back and goes no further; without a picked work the key is left alone", run: (m) => {
		const r = rig(m);
		r.page.update(state(trouble()));
		const free = press(r.doc, named(r.detail, "title"), "Escape");
		deepStrictEqual([free.down.defaultPrevented, free.down.stopped], [false, false]);

		r.page.select("w3");
		named(r.detail, "copy").focus();
		const other = press(r.doc, named(r.detail, "copy"), "a");
		deepStrictEqual([other.down.defaultPrevented, other.down.stopped, texts(r.detail, ".work-title")[0]], [false, false, "title w3"]);
		const closed = press(r.doc, named(r.detail, "copy"), "Escape");
		deepStrictEqual([closed.down.defaultPrevented, closed.down.stopped, texts(r.detail, ".work-title")[0]], [true, true, "title w2"]);
		strictEqual(r.detail.hasAttribute("data-picked"), false);
		strictEqual(r.doc.activeElement, named(r.detail, "copy"));
	} },
	{ name: "the Work screen says everything again in the language the page changes to, and a title from the gateway stays text", run: (m) => {
		const r = rig(m);
		r.page.update(state([row("a", "failed", 3, { title: "<i>slanted</i>", note: "<b>bold</b>" })]));
		deepStrictEqual([texts(r.detail, ".work-title")[0], texts(r.detail, ".work-reason")[0], r.detail.querySelectorAll("b").length], ["<i>slanted</i>", "<b>bold</b>", 0]);
		const before = m.i18n.getLanguage();
		const other = before === "ko" ? "en" : "ko";
		try {
			m.i18n.setLanguage(other);
			strictEqual(r.detail.querySelector(".work-detail-title")?.textContent, m.i18n.t("workpage.title"));
			deepStrictEqual(texts(r.notes, ".work-note"), [m.i18n.t("workpage.note")]);
			strictEqual(r.counts.children[0]?.textContent, m.i18n.t("workpage.count", { state: m.i18n.t("workstatus.state.failed"), count: 1 }));
		} finally {
			m.i18n.setLanguage(before);
		}
		strictEqual(r.detail.querySelector(".work-detail-title")?.textContent, m.i18n.t("workpage.title"));
	} },
];

/** The lines of web/workpage.js that these guards watch: the mutation run changes them one at a time and every change must fail a guard. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/workpage.js", anchor: "export const URGENCY = [", lines: 1 },
	{ file: "web/workpage.js", anchor: "function rank(" },
	{ file: "web/workpage.js", anchor: "export function mostUrgent(" },
	{ file: "web/workpage.js", anchor: "export function troubleCounts(" },
	{ file: "web/workpage.js", anchor: "export function otherProblems(" },
	{ file: "web/workpage.js", anchor: "function parseDetail(" },
	{ file: "web/workpage.js", anchor: "function dayTime(" },
	{ file: "web/workpage.js", anchor: "const ago = (iso) =>", lines: 1 },
	{ file: "web/workpage.js", anchor: "function ask(" },
	{ file: "web/workpage.js", anchor: "function sync(" },
	{ file: "web/workpage.js", anchor: "async function copy(" },
	{ file: "web/workpage.js", anchor: "const redraw = () => {", lines: 3 },
	{ file: "web/workpage.js", anchor: "function select(" },
	{ file: "web/workpage.js", anchor: 'detail.addEventListener("keydown", (ev) => {' },
];

/** Imports what the guards test from a mutant tree the suite prepared (runMutant runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "web/i18n.js")) as typeof WebI18n;
	i18n.setLanguage("ko");
	return { workpage: await import(join(root, "web/workpage.js")) as typeof WorkPageWeb, insight: await import(join(root, "web/insight.js")) as typeof InsightWeb, i18n };
};

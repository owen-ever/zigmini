import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 465 (work ad9fe476): a work card's state line ("Waiting for child tasks" in English) ran past the card's right edge. Beside
// the mini of a card a state that would be shortened or drawn small takes two lines at the full size instead.
// Bug 767: a work that finished its last instruction and is still open keeps the plain waiting word, and its reason line says in
// the page's language that it waits for the next one. A wait reason the page does not know is a plain wait with its card.
// Unmutated in test:all (work-state-line-web.test.ts); against seeded mutants in test/mutation/web-card-lines.test.ts.

export interface Modules {
	readonly ws: typeof import("../../web/workstatus.js");
	readonly i18n: typeof import("../../web/i18n.js");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/workstatus.js", anchor: "export function fitStateLine(text) {", lines: 7 },
	{ file: "web/workstatus.js", anchor: "export const STATE_LINE = ", lines: 1 },
	{ file: "web/workstatus.js", anchor: "function cardState(text) {" },
	// Bug 765: the word of a stopped work.
	{ file: "web/workstatus.js", anchor: "\tSTOPPED_LABEL = t(", lines: 1 },
	{ file: "web/workstatus.js", anchor: "if (state === \"unresponsive\" && value.stopped === true)", lines: 1 },
	{ file: "web/workstatus.js", anchor: "export function stateWord(" },
	{ file: "web/workstatus.js", anchor: "stateLabel: stateWord(item),", lines: 1 },
	// Bug 767: what a waiting work waits for, and the reason line of a wait for the next instruction.
	{ file: "web/workstatus.js", anchor: "const WAITING_FOR = ", lines: 1 },
	{ file: "web/workstatus.js", anchor: "WAITING_FOR.has(value.waitingFor)", lines: 1 },
	{ file: "web/workstatus.js", anchor: "function reasonLine(item) {" },
	{ file: "web/workstatus.js", anchor: "note: reasonLine(item),", lines: 1 },
	// Bug 931: the word of a work whose remaining work another work took over, in the viewer's language.
	{ file: "web/workstatus.js", anchor: "\tWORK_WAIT_LABEL = t(", lines: 1 },
];

// The card's state line as the browser draws it (web/style.css .ws-node-state: 600 10px monospace, 0.04em spacing), measured
// with getComputedTextLength in Chrome 157: "Waiting for child tasks" is 147.5px (6.4px a Latin glyph) and "하위 작업 대기"
// 67.1px (about 9px a Hangul glyph; 10.4px is counted here to stay on the safe side). The line starts 67px into the 148px
// card, right of the mini, and keeps 4px clear of its right bracket, so 77px is the room it has.
const ROOM_PX = 77;
const widthPx = (text: string, size: number) =>
	[...text].reduce((sum, ch) => sum + (/[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch) ? 10.4 : 6.4), 0) * (size / 10);

const AT = "2026-11-27T01:02:00.000Z";
const work = (state: string, waitingFor?: string) =>
	({ kind: "work", id: `w-${state}-${waitingFor ?? ""}`, conv: "main", title: "ux-control-tower", state, updatedAt: AT, ...(waitingFor ? { waitingFor } : {}) });
/** Bug 767: the text of the wait for the next instruction, and a line that stands for the watcher's. */
const WAIT_KEY = "workstatus.waitingFor.instruction";
const REPORT = "Report: finished step 1";

function workItems(m: Modules) {
	const all = [...Object.keys(m.ws.STATE_LABELS).map((state) => work(state)), work("waiting", "children"), work("waiting", "instruction"),
		{ ...work("unresponsive"), id: "w-unresponsive-stopped", stopped: true }];
	const kept = new Set(m.ws.parseWorkStatus({ rev: 1, items: all, slots: [], queued: 0 })?.items.map((item) => item.id));
	return all.filter((item) => kept.has(item.id));
}

/** The cards the page draws for [items], six to a board. */
function cards(m: Modules, items: readonly object[]) {
	const boards = Array.from({ length: Math.ceil(items.length / m.ws.SLOT_COUNT) }, (_, i) => items.slice(i * m.ws.SLOT_COUNT, (i + 1) * m.ws.SLOT_COUNT));
	return boards.flatMap((slots) => {
		const status = m.ws.createWorkStatus();
		const generation = m.ws.beginGeneration(status);
		m.ws.applyWorkStatusSnapshot(status, generation, { workStatus: { rev: 1, items: slots, slots, queued: 0 } });
		return m.ws.graphLayout(m.ws.workStatusView(status, new Map(), Date.parse(AT))).nodes;
	});
}

function cardLines(m: Modules): { id: string; label: string; lines: readonly string[]; size: number; full: boolean }[] {
	return cards(m, workItems(m)).map((node) => ({ id: node.id, label: node.stateLabel, ...node.stateLine }));
}

function inLanguage(m: Modules, lang: "en" | "ko", run: () => void) {
	const before = m.i18n.getLanguage();
	try {
		m.i18n.setLanguage(lang);
		run();
	} finally {
		m.i18n.setLanguage(before);
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "every-state-line-stays-inside-its-card-with-its-whole-wording-in-both-languages", run: (m) => {
		for (const lang of ["en", "ko"] as const) inLanguage(m, lang, () => {
			const lines = cardLines(m);
			strictEqual(lines.length, workItems(m).length, "one card per work state, the two waits with a reason and the stopped work");
			ok(lines.length >= 9 && lines.some((line) => line.label === m.ws.CHILD_WAIT_LABEL), "every work state and the sub-task wait are drawn");
			for (const [id, key] of [["w-unresponsive-stopped", "stopped"], ["w-unresponsive-", "unresponsive"], ["w-waiting-instruction", "waiting"]] as const) {
				strictEqual(lines.find((line) => line.id === id)?.label, m.i18n.t(`workstatus.state.${key}`), `the word of ${id}`);
			}
			for (const card of lines) {
				ok(card.lines.length >= 1 && card.lines.length <= 2, `${lang} "${card.label}" takes one or two lines`);
				for (const line of card.lines) ok(widthPx(line, card.size) <= ROOM_PX, `${lang} "${line}" at ${card.size}px is ${widthPx(line, card.size)}px, over ${ROOM_PX}px`);
				strictEqual(card.lines.join(" "), card.label, `${lang} "${card.label}" keeps its whole wording`);
				strictEqual(card.full, true, `${lang} "${card.label}" is whole, so the card detail does not repeat it`);
			}
		});
	} },
	{ name: "a-long-english-state-takes-two-lines-at-the-full-size-and-the-short-states-keep-one", run: (m) => {
		inLanguage(m, "en", () => {
			const lines = cardLines(m);
			const two = new Map([["Waiting for child tasks", ["Waiting for", "child tasks"]], ["Waiting for input", ["Waiting for", "input"]], ["Not responding", ["Not", "responding"]]]);
			for (const [label, want] of two) {
				const card = lines.find((line) => line.label === label);
				ok(card, `the card of "${label}" is there`);
				deepStrictEqual([card.lines, card.size], [want, m.ws.STATE_LINE.size], `"${label}" on two lines at the full size`);
			}
			for (const card of lines.filter((line) => !two.has(line.label))) deepStrictEqual([card.lines, card.size], [[card.label], 10], `"${card.label}" fits one line at 10px`);
		});
		inLanguage(m, "ko", () => {
			for (const card of cardLines(m)) deepStrictEqual([card.lines, card.size], [[card.label], 10], `"${card.label}" fits one line at 10px`);
		});
	} },
	{ name: "a-state-too-long-even-at-8px-is-shortened-and-flagged-for-the-card-detail", run: (m) => {
		const long = "Waiting for the gateway to finish its restart";
		const line = m.ws.fitStateLine(long);
		strictEqual(line.size, m.ws.STATE_LINE.minSize);
		strictEqual(line.full, false);
		ok(line.text.endsWith("…") && line.text.length < long.length, line.text);
		ok(long.startsWith(line.text.slice(0, -1).trimEnd()), "the shortened text is the start of the state");
		ok(widthPx(line.text, line.size) <= ROOM_PX, `${widthPx(line.text, line.size)}px`);
		const korean = m.ws.fitStateLine("게이트웨이가 다시 시작하기를 기다리는 중입니다");
		strictEqual(korean.full, false);
		ok(widthPx(korean.text, korean.size) <= ROOM_PX, `${widthPx(korean.text, korean.size)}px`);
		const short = m.ws.fitStateLine("Running");
		strictEqual(short.text, "Running");
		strictEqual(short.size, m.ws.STATE_LINE.size);
		strictEqual(short.full, true);
	} },
	{ name: "a-state-a-little-too-wide-is-drawn-a-little-smaller-on-one-line-and-from-under-9px-on-it-takes-two", run: (m) => {
		const status = m.ws.createWorkStatus(), generation = m.ws.beginGeneration(status), item = work("running");
		m.ws.applyWorkStatusSnapshot(status, generation, { workStatus: { rev: 1, items: [item], slots: [item, null, null, null, null, null], queued: 0 } });
		const view = m.ws.workStatusView(status, new Map(), Date.parse(AT));
		const drawn = (stateLabel: string) => m.ws.graphLayout({ ...view, slots: view.slots.map((row) => row && { ...row, stateLabel }) }).nodes[0]!.stateLine;
		// A Hangul glyph is one unit wide, and the line has 7.2 of them at 10px.
		const [eight, nine] = ["가나다라마바사아", "가나다라마바사아자"] as const;
		deepStrictEqual([m.ws.fitStateLine(eight), m.ws.fitStateLine(nine)], [{ text: eight, size: 9, full: true }, { text: nine, size: 8, full: true }]);
		deepStrictEqual(drawn(eight), { lines: [eight], size: 9, full: true });
		const two = drawn(nine);
		deepStrictEqual([two.lines.length, two.lines.join(""), two.size, two.full], [2, nine, m.ws.STATE_LINE.size, true]);
		// Too long for two lines: the second one is shortened, and the card's detail shows the whole.
		const cut = drawn("가".repeat(20));
		deepStrictEqual([cut.lines.length, cut.lines[1]!.endsWith("…"), cut.full], [2, true, false]);
	} },
	// Bug 767.
	{ name: "a-work-that-waits-for-its-next-instruction-keeps-the-plain-waiting-word-and-says-so-in-its-reason-line", run: (m) => {
		const texts = (["en", "ko"] as const).map((lang) => {
			let text = "";
			inLanguage(m, lang, () => {
				text = m.i18n.t(WAIT_KEY);
				const [open, reported, plain, other] = cards(m, [
					work("waiting", "instruction"),
					{ ...work("waiting", "instruction"), id: "w-reported", note: REPORT },
					work("waiting"),
					{ ...work("waiting"), id: "w-other", note: REPORT },
				]);
				ok(open && reported && plain && other, `${lang}: the four waiting works are drawn`);
				for (const card of [open, reported]) strictEqual(card.stateLabel, m.ws.STATE_LABELS.waiting, `${lang}: ${card.id} keeps the plain waiting word`);
				strictEqual(open.note, text, `${lang}: the reason line says what the work waits for`);
				strictEqual(reported.note, `${text} · ${REPORT}`, `${lang}: the watcher's line follows the page's own`);
				strictEqual(plain.note, null, `${lang}: a plain wait has no reason line`);
				strictEqual(other.note, REPORT, `${lang}: another wait shows the watcher's line alone`);
			});
			return text;
		});
		ok(texts.every((text) => text.trim() !== "" && text !== WAIT_KEY), "both languages have a text for the wait");
		notStrictEqual(texts[0], texts[1], "each language has its own text");
	} },
	{ name: "a-wait-reason-this-page-does-not-know-reads-as-a-plain-wait-and-keeps-its-card", run: (m) => {
		const unknown: unknown[] = ["review", "", "Instruction", 7, true, null, {}, ["instruction"]];
		const items = unknown.map((waitingFor, i) => ({ ...work("waiting"), id: `w-unknown-${i}`, waitingFor, ...(i % 2 === 0 ? { note: REPORT } : {}) }));
		const parsed = m.ws.parseWorkStatus({ rev: 1, items, slots: [], queued: 0 });
		strictEqual(parsed?.items.length, items.length, "no work is dropped at the boundary");
		for (const item of parsed?.items ?? []) ok(!("waitingFor" in item), `${item.id} keeps no reason the page cannot say`);
		for (const lang of ["en", "ko"] as const) inLanguage(m, lang, () => {
			const drawn = cards(m, items);
			strictEqual(drawn.length, items.length, `${lang}: every card stays`);
			for (const [i, card] of drawn.entries()) {
				strictEqual(card.stateLabel, m.ws.STATE_LABELS.waiting, `${lang}: ${card.id} reads as a plain wait`);
				strictEqual(card.note, i % 2 === 0 ? REPORT : null, `${lang}: ${card.id} adds no line of the page`);
			}
		});
	} },
	{ name: "what-a-work-waits-for-is-kept-only-on-a-waiting-work", run: (m) => {
		const others = Object.keys(m.ws.STATE_LABELS).filter((state) => state !== "waiting").flatMap((state) => [work(state, "instruction"), work(state, "children")]);
		const kept = m.ws.parseWorkStatus({ rev: 1, items: others, slots: [], queued: 0 })?.items ?? [];
		ok(kept.length >= 16, "every other work state is tried with both reasons");
		for (const item of kept) ok(!("waitingFor" in item), `${item.id} is not waiting and keeps no reason`);
		inLanguage(m, "en", () => {
			const drawn = cards(m, others.filter((item) => kept.some((found) => found.id === item.id)));
			strictEqual(drawn.length, kept.length, "every other work is drawn");
			for (const card of drawn) {
				strictEqual(card.stateLabel, (m.ws.STATE_LABELS as Record<string, string>)[card.state], `${card.id} keeps the word of its state`);
				strictEqual(card.note, null, `${card.id} has no reason line`);
			}
		});
	} },
	// Bug 931.
	{ name: "a-work-whose-remaining-work-another-work-took-over-says-so-with-the-gateways-reason-line", run: (m) => {
		const note = "Another work took over the rest: ux-control-tower";
		for (const [lang, label] of [["en", "Waiting on work"], ["ko", "다른 작업 대기"]] as const) inLanguage(m, lang, () => {
			const [card, bare] = cards(m, [{ ...work("waiting", "work"), note }, { ...work("waiting", "work"), id: "w-bare" }]);
			ok(card && bare, `${lang}: both cards are drawn`);
			deepStrictEqual([card.stateLabel, card.note], [label, note], `${lang}: its own word, and the gateway's line alone`);
			deepStrictEqual([bare.stateLabel, bare.note], [label, null], `${lang}: the page adds no line of its own`);
			deepStrictEqual([card.stateLine.size, card.stateLine.full], [m.ws.STATE_LINE.size, true], `${lang}: whole, at the full size`);
		});
		const others = Object.keys(m.ws.STATE_LABELS).filter((state) => state !== "waiting").map((state) => work(state, "work"));
		const kept = m.ws.parseWorkStatus({ rev: 1, items: [...others, { ...work("waiting"), waitingFor: "Work" }], slots: [], queued: 0 })?.items ?? [];
		ok(kept.length >= 9, "the other work states and the unknown reason are tried");
		for (const item of kept) ok(!("waitingFor" in item), `${item.id} keeps no reason`);
	} },
	{ name: "the-word-of-a-state-is-the-same-for-the-card-and-the-conversation-and-an-unknown-state-stays-as-it-is", run: (m) => {
		inLanguage(m, "en", () => deepStrictEqual([
			{ state: "waiting", waitingFor: "work" }, { state: "waiting", waitingFor: "children" }, { state: "waiting", waitingFor: "instruction" }, { state: "waiting", waitingFor: "review" },
			{ state: "unresponsive", stopped: true }, { state: "unresponsive" }, { state: "newer" },
		].map((item) => m.ws.stateWord(item)), ["Waiting on work", "Waiting for child tasks", "Waiting", "Waiting", "Stopped", "Not responding", "newer"]));
	} },
];

export const load = async (_src: string, root: string): Promise<Modules> => ({
	ws: await import(join(root, "web/workstatus.js")),
	i18n: await import(join(root, "web/i18n.js")),
});

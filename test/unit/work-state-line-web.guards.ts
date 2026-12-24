import { ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 465 (work ad9fe476): a work card's state line ("Waiting for child tasks" in English) ran past the card's right edge.
// Unmutated in test:all (work-state-line-web.test.ts); against seeded mutants in test/mutation/web-card-lines.test.ts.

export interface Modules {
	readonly ws: typeof import("../../web/workstatus.js");
	readonly i18n: typeof import("../../web/i18n.js");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/workstatus.js", anchor: "export function fitStateLine(text) {", lines: 7 },
	{ file: "web/workstatus.js", anchor: "export const STATE_LINE = ", lines: 1 },
	// Bug 765: the word of a stopped work.
	{ file: "web/workstatus.js", anchor: "\tSTOPPED_LABEL = t(", lines: 1 },
	{ file: "web/workstatus.js", anchor: "if (state === \"unresponsive\" && value.stopped === true)", lines: 1 },
	{ file: "web/workstatus.js", anchor: "stateLabel: item.waitingFor === \"children\"", lines: 1 },
];

// The card's state line as the browser draws it (web/style.css .ws-node-state: 600 10px monospace, 0.04em spacing), measured
// with getComputedTextLength in Chrome 157: "Waiting for child tasks" is 147.5px (6.4px a Latin glyph) and "하위 작업 대기"
// 67.1px (about 9px a Hangul glyph; 10.4px is counted here to stay on the safe side). The line starts 20px into the 148px
// card and keeps 8px clear of its right bracket, so 120px is the room it has.
const ROOM_PX = 120;
const widthPx = (text: string, size: number) =>
	[...text].reduce((sum, ch) => sum + (/[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch) ? 10.4 : 6.4), 0) * (size / 10);

const AT = "2026-11-27T01:02:00.000Z";
const work = (state: string, waitingFor?: string) =>
	({ kind: "work", id: `w-${state}-${waitingFor ?? ""}`, conv: "main", title: "ux-control-tower", state, updatedAt: AT, ...(waitingFor ? { waitingFor } : {}) });

function workItems(m: Modules) {
	const all = [...Object.keys(m.ws.STATE_LABELS).map((state) => work(state)), work("waiting", "children"), { ...work("unresponsive"), id: "w-unresponsive-stopped", stopped: true }];
	const kept = new Set(m.ws.parseWorkStatus({ rev: 1, items: all, slots: [], queued: 0 })?.items.map((item) => item.id));
	return all.filter((item) => kept.has(item.id));
}

function cardLines(m: Modules): { id: string; label: string; text: string; size: number }[] {
	const items = workItems(m);
	const lines = [];
	for (let i = 0; i < items.length; i += m.ws.SLOT_COUNT) {
		const slots = items.slice(i, i + m.ws.SLOT_COUNT);
		const status = m.ws.createWorkStatus();
		const generation = m.ws.beginGeneration(status);
		m.ws.applyWorkStatusSnapshot(status, generation, { workStatus: { rev: 1, items: slots, slots, queued: 0 } });
		const layout = m.ws.graphLayout(m.ws.workStatusView(status, new Map(), Date.parse(AT)));
		for (const node of layout.nodes) {
			const line = (node as { stateLine?: { text: string; size: number } }).stateLine;
			lines.push({ id: node.id, label: node.stateLabel, text: line?.text ?? node.stateLabel, size: line?.size ?? 10 });
		}
	}
	return lines;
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
			strictEqual(lines.length, workItems(m).length, "one card per work state, the sub-task wait and the stopped work");
			ok(lines.length >= 9 && lines.some((line) => line.label === m.ws.CHILD_WAIT_LABEL), "every work state and the sub-task wait are drawn");
			for (const [id, key] of [["w-unresponsive-stopped", "stopped"], ["w-unresponsive-", "unresponsive"]] as const) {
				strictEqual(lines.find((line) => line.id === id)?.label, m.i18n.t(`workstatus.state.${key}`), `the word of ${id}`);
			}
			for (const line of lines) {
				ok(widthPx(line.text, line.size) <= ROOM_PX, `${lang} "${line.text}" at ${line.size}px is ${widthPx(line.text, line.size)}px, over ${ROOM_PX}px`);
				strictEqual(line.text, line.label, `${lang} "${line.label}" keeps its whole wording`);
			}
		});
	} },
	{ name: "the-english-sub-task-wait-is-drawn-smaller-and-the-short-states-keep-the-full-size", run: (m) => {
		inLanguage(m, "en", () => {
			const lines = cardLines(m);
			const wait = lines.find((line) => line.label === "Waiting for child tasks");
			ok(wait, "the sub-task wait card is there");
			ok(wait.size < 10 && wait.size >= 8, `drawn between 8px and 10px, got ${wait.size}`);
			ok(widthPx(wait.text, wait.size) > ROOM_PX - 3, "it takes the room it needs and no less");
			strictEqual(m.ws.fitStateLine(wait.label).full, true, "drawn whole, so the card detail does not repeat it");
			for (const line of lines.filter((l) => l.label !== wait.label)) strictEqual(line.size, 10, `"${line.label}" fits at 10px`);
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
];

export const load = async (_src: string, root: string): Promise<Modules> => ({
	ws: await import(join(root, "web/workstatus.js")),
	i18n: await import(join(root, "web/i18n.js")),
});

import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as TurnStats from "../../web/turn-stats.js";
import type { StatsBody, StatsLine } from "../../web/turn-stats.js";
import type { Guard } from "../fixtures/mutation.ts";

type Modules = typeof TurnStats;

export class Line implements StatsLine {
	className = "";
	dataset: Record<string, string | undefined> = {};
	attributes: Record<string, string> = {};
	textContent = "";
	setAttribute(name: string, value: string) { this.attributes[name] = value; }
}

export class Body implements StatsBody {
	readonly lines: StatsLine[] = [];
	/** The message row; the renderer marks an answered one. */
	readonly parentElement = { dataset: {} as Record<string, string> };
	readonly ownerDocument = { createElement: () => new Line() };
	querySelector(selector: string) { return this.lines.find((line) => `.${line.className}` === selector) ?? null; }
	appendChild(line: StatsLine) { this.lines.push(line); }
}

export const final = (seq = 10, itemId = "answer", conv = "main") => ({
	type: "message.final", seq, conv, data: { itemId, text: "Ordinary answer." },
});
export const stats = (messageSeq = 10, itemId = "answer", conv = "main") => ({
	type: "message.stats", seq: messageSeq + 1, conv,
	data: { itemId, messageSeq, turnId: "turn", stats: { tokensPerSecond: 25.25, modelDurationMs: 2345, cacheHitPercent: 50 } },
});

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "one separate metadata node survives duplicate stats and replay", run: (m) => {
		const view = m.createTurnStats();
		const body = new Body();
		view.reset("main");
		view.accept(final(), body);
		view.accept(stats());
		view.accept(stats());
		view.accept(final(), body);
		strictEqual(body.lines.length, 1);
		strictEqual(body.lines[0]?.className, "turn-stats");
		strictEqual(body.lines[0]?.dataset.label, "TPS 25.3 tok/s · 모델 처리 2.3초 · 캐시 적중 50.0%");
	} },
	{ name: "pending stats bind an older page only by item and source sequence", run: (m) => {
		const view = m.createTurnStats();
		const wrongItem = new Body();
		const wrongSeq = new Body();
		const target = new Body();
		view.reset("main");
		view.accept(stats());
		view.accept(final(10, "other"), wrongItem);
		view.accept(final(12), wrongSeq);
		view.accept(final(), target);
		deepStrictEqual([wrongItem.lines.length, wrongSeq.lines.length, target.lines.length], [0, 0, 1]);
	} },
	{ name: "late unmatched statistics cannot fall back to newest answer", run: (m) => {
		const view = m.createTurnStats();
		const body = new Body();
		view.reset("main");
		view.accept(final(30, "latest"), body);
		view.accept(stats());
		view.accept(stats(30, "missing"));
		view.accept(stats(31, "latest"));
		strictEqual(body.lines.length, 0);
	} },
	{ name: "conversation reset clears both pending stats and retained bodies", run: (m) => {
		const view = m.createTurnStats();
		const old = new Body();
		const fresh = new Body();
		view.reset("main");
		view.accept(final(), old);
		view.accept(stats(20));
		view.reset("other");
		view.accept(stats());
		view.accept(final(20, "answer", "other"), fresh);
		strictEqual(old.lines.length, 0);
		strictEqual(fresh.lines.length, 0);
		view.accept(stats(20, "answer", "other"));
		strictEqual(fresh.lines.length, 1);
	} },
	{ name: "gateway instances and envelopes do not share stats", run: (m) => {
		const first = m.createTurnStats();
		const second = m.createTurnStats();
		const body = new Body();
		first.reset("main");
		second.reset("main");
		first.accept(stats());
		second.accept(final(), body);
		second.accept(stats(10, "answer", "other"));
		strictEqual(body.lines.length, 0);
		second.accept(stats());
		strictEqual(body.lines.length, 1);
	} },
	{ name: "missing invalid and partial statistics preserve unknown values", run: (m) => {
		for (const value of [null, undefined, [], {}, { tokensPerSecond: 0 }, { modelDurationMs: -1 },
			{ tokensPerSecond: Infinity }, { modelDurationMs: NaN }, { modelDurationMs: 0 }, { cacheHitPercent: -0.1 },
			{ cacheHitPercent: 100.1 }, { tokensPerSecond: "2" }, { cacheHitPercent: null }]) {
			strictEqual(m.turnStatsLabel(value), "");
		}
		strictEqual(m.turnStatsLabel({ cacheHitPercent: 0 }), "캐시 적중 0.0%");
		strictEqual(m.turnStatsLabel({ cacheHitPercent: 100 }), "캐시 적중 100.0%");
		strictEqual(m.turnStatsLabel({ modelDurationMs: 1000, tokensPerSecond: 0 }), "모델 처리 1.0초");
		strictEqual(m.turnStatsLabel({ tokensPerSecond: 0.01 }), "TPS 0.0 tok/s");
	} },
	{ name: "invalid identities and nonfinal rows never acquire statistics", run: (m) => {
		const view = m.createTurnStats();
		view.reset("main");
		for (const event of [
			{ ...final(), seq: 0 }, { ...final(), seq: -1 }, { ...final(), seq: 1.5 },
			{ ...final(), seq: undefined }, { ...final(), data: { itemId: "" } },
			{ ...final(), data: { itemId: null } }, { ...final(), conv: undefined },
			...["message.delta", "thinking.final", "message.precomment", "turn.completed"].map((type) => ({ ...final(), type })),
		]) {
			const body = new Body();
			view.accept(event, body);
			view.accept(stats());
			strictEqual(body.lines.length, 0);
		}
	} },
	{ name: "invalid stats identity or empty metrics cannot create a blank row", run: (m) => {
		for (const data of [
			{ ...stats().data, turnId: "" }, { ...stats().data, turnId: null },
			{ ...stats().data, messageSeq: 0 }, { ...stats().data, messageSeq: -1 },
			{ ...stats().data, messageSeq: 1.5 }, { ...stats().data, messageSeq: "10" },
			{ ...stats().data, itemId: "" }, { ...stats().data, stats: {} },
		]) {
			const view = m.createTurnStats();
			const body = new Body();
			view.reset("main");
			view.accept(final(), body);
			view.accept({ ...stats(), data });
			strictEqual(body.lines.length, 0);
		}
	} },
	{ name: "matching malformed identities on both events never become targets", run: (m) => {
		for (const itemId of ["", 7, {}, null, undefined]) {
			const view = m.createTurnStats();
			const body = new Body();
			view.reset("main");
			view.accept({ ...final(), data: { itemId } }, body);
			view.accept({ ...stats(), data: { ...stats().data, itemId } });
			strictEqual(body.lines.length, 0);
		}
	} },
	{ name: "matching invalid source sequences cannot bypass either event boundary", run: (m) => {
		for (const seq of [0, -1, 1.5, Infinity, NaN, undefined]) {
			const view = m.createTurnStats();
			const body = new Body();
			view.reset("main");
			view.accept({ ...final(), seq }, body);
			view.accept({ ...stats(), data: { ...stats().data, messageSeq: seq } });
			strictEqual(body.lines.length, 0);
		}
	} },
	{ name: "a final without a rendered body cannot replace a registered answer", run: (m) => {
		const view = m.createTurnStats();
		const body = new Body();
		view.reset("main");
		view.accept(final(), body);
		view.accept(final());
		view.accept(stats());
		strictEqual(body.lines.length, 1);
	} },
	{ name: "generated metadata has an accessible name but no transcript text", run: (m) => {
		const view = m.createTurnStats();
		const body = new Body();
		view.reset("main");
		view.accept(final(), body);
		view.accept(stats());
		const line = body.lines[0];
		if (!(line instanceof Line)) throw new Error("missing_metadata");
		strictEqual(line.textContent, "");
		strictEqual(line.attributes.role, "note");
		strictEqual(line.attributes["aria-label"], line.dataset.label);
	} },
];

export const MUTATION_REGIONS = [
	{ file: "web/turn-stats.js", anchor: "export function turnStatsLabel" },
	{ file: "web/turn-stats.js", anchor: "export function createTurnStats" },
] as const;

export async function load(_src: string, root: string): Promise<Modules> {
	const i18n = await import(join(root, "web/i18n.js"));
	i18n.setLanguage("ko");
	return await import(join(root, "web/turn-stats.js"));
}

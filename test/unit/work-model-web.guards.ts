import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 349 (work 5e0ea718): the web work card shows the work's current model and its detail lists the history.
// Unmutated in test:all (work-model-web.test.ts); against seeded mutants in test/mutation/work-model.test.ts.

export interface Modules {
	readonly ws: typeof import("../../web/workstatus.js");
	readonly i18n: typeof import("../../web/i18n.js");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/workstatus.js", anchor: "function parseModel(value) {", lines: 6 },
	{ file: "web/workstatus.js", anchor: "export function parseModelHistory(value) {", lines: 7 },
	{ file: "web/workstatus.js", anchor: "export function modelLabel(model) {", lines: 4 },
	{ file: "web/workstatus.js", anchor: "export function modelHistoryLine(entry) {", lines: 5 },
	{ file: "web/workstatus.js", anchor: "const model = parseModel(value.model);", lines: 2 },
	{ file: "web/workstatus.js", anchor: "model: item.model ?? null,", lines: 2 },
];

const AT = "2026-11-27T01:02:00.000Z";
const work = (extra: Record<string, unknown>) => ({ kind: "work", id: "w1", conv: "main", title: "w", state: "running", updatedAt: AT, ...extra });
const MODEL = { provider: "anthropic", id: "claude-opus-5-5", thinkingLevel: "high", at: AT };

function parsedModel(m: Modules, model: unknown): unknown {
	const data = m.ws.parseWorkStatus({ rev: 1, items: [work({ model })], slots: [work({ model })], queued: 0 });
	return (data?.items[0] as { model?: unknown } | undefined)?.model;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-valid-model-parses-and-a-malformed-one-is-no-record", run: (m) => {
		deepStrictEqual(parsedModel(m, MODEL), MODEL);
		deepStrictEqual(parsedModel(m, { ...MODEL, thinkingLevel: 3 }), { ...MODEL, thinkingLevel: null }, "a level that is not text is unknown");
		deepStrictEqual(parsedModel(m, { ...MODEL, thinkingLevel: "" }), { ...MODEL, thinkingLevel: null });
		for (const bad of [null, "claude", { ...MODEL, id: "" }, { ...MODEL, id: 5 }, { ...MODEL, provider: "" }, { ...MODEL, at: 1 }]) {
			strictEqual(parsedModel(m, bad), undefined, `malformed ${JSON.stringify(bad)}`);
		}
		const data = m.ws.parseWorkStatus({ rev: 1, items: [work({ model: { id: "x" } })], slots: [], queued: 0 });
		strictEqual(data?.items.length, 1, "the work itself stays");
	} },
	{ name: "the-history-keeps-valid-rows-in-order-and-drops-the-rest", run: (m) => {
		strictEqual(m.ws.parseModelHistory(null), null);
		strictEqual(m.ws.parseModelHistory({ models: "x" }), null);
		deepStrictEqual(m.ws.parseModelHistory({ id: "w1", models: [] }), []);
		deepStrictEqual(m.ws.parseModelHistory({ models: [
			{ ...MODEL, reason: "start" }, { id: "broken" }, { ...MODEL, id: "gpt-6.2-astra", reason: "fallback" },
			{ ...MODEL, id: "m3", reason: "fallback_revert" }, { ...MODEL, id: "m4", reason: "changed" }, { ...MODEL, id: "m5", reason: "made-up" },
		] }), [
			{ ...MODEL, reason: "start" }, { ...MODEL, id: "gpt-6.2-astra", reason: "fallback" },
			{ ...MODEL, id: "m3", reason: "fallback_revert" }, { ...MODEL, id: "m4", reason: "changed" }, { ...MODEL, id: "m5", reason: null },
		]);
	} },
	{ name: "labels-name-the-model-and-level-or-say-no-record-in-both-languages", run: (m) => {
		const before = m.i18n.getLanguage();
		try {
			m.i18n.setLanguage("ko");
			strictEqual(m.ws.modelLabel(MODEL), "claude-opus-5-5 · high");
			strictEqual(m.ws.modelLabel({ ...MODEL, thinkingLevel: null }), "claude-opus-5-5");
			strictEqual(m.ws.modelLabel(null), "기록 없음");
			const line = m.ws.modelHistoryLine({ ...MODEL, reason: "fallback" });
			ok(/^\d{1,2}\. \d{1,2}\. \d{2}:\d{2} /.test(line), `Korean local time first: ${line}`);
			ok(line.endsWith("claude-opus-5-5 · high (대체 모델로 전환)"), line);
			ok(m.ws.modelHistoryLine({ ...MODEL, reason: "start" }).endsWith("(작업 시작)"));
			ok(m.ws.modelHistoryLine({ ...MODEL, reason: "fallback_revert" }).endsWith("(원래 모델로 복귀)"));
			ok(m.ws.modelHistoryLine({ ...MODEL, reason: null }).endsWith("claude-opus-5-5 · high"), "no reason, no brackets");
			m.i18n.setLanguage("en");
			strictEqual(m.ws.modelLabel(null), "No record");
			ok(m.ws.modelHistoryLine({ ...MODEL, reason: "changed" }).endsWith("(Model changed)"));
			ok(/^\d{1,2}\/\d{1,2}, \d{2}:\d{2} /.test(m.ws.modelHistoryLine({ ...MODEL, reason: null })), "English local time first");
		} finally {
			m.i18n.setLanguage(before);
		}
	} },
	{ name: "a-work-row-carries-its-model-line-and-a-session-row-none", run: (m) => {
		const status = m.ws.createWorkStatus();
		const generation = m.ws.beginGeneration(status);
		const session = { kind: "session", id: "main", conv: "main", title: "main", state: "idle", updatedAt: AT };
		const old = { ...work({}), id: "w2" };
		m.ws.applyWorkStatusSnapshot(status, generation, { workStatus: { rev: 1, items: [session, work({ model: MODEL }), old], slots: [work({ model: MODEL }), old], queued: 0 } });
		const view = m.ws.workStatusView(status, new Map(), Date.parse(AT));
		strictEqual(view.publisher?.modelText, null);
		strictEqual(view.publisher?.model, null);
		deepStrictEqual(view.slots[0]?.model, MODEL);
		strictEqual(view.slots[0]?.modelText, m.ws.modelLabel(MODEL));
		strictEqual(view.slots[1]?.model, null);
		strictEqual(view.slots[1]?.modelText, m.ws.modelLabel(null), "an old work reads no record");
	} },
];

export const load = async (_src: string, root: string): Promise<Modules> => ({
	ws: await import(join(root, "web/workstatus.js")),
	i18n: await import(join(root, "web/i18n.js")),
});

import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 349 (work 5e0ea718), work 3b1ff69b: the web work card shows the model the work was assigned with, then the
// model its session runs on now when that changed and the models of its running sub-tasks.
// Unmutated in test:all (work-model-web.test.ts); against seeded mutants in test/mutation/work-model.test.ts.

export interface Modules {
	readonly ws: typeof import("../../web/workstatus.js");
	readonly i18n: typeof import("../../web/i18n.js");
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/workstatus.js", anchor: "function parseModel(value) {", lines: 6 },
	{ file: "web/workstatus.js", anchor: "function parseChildModels(value) {", lines: 7 },
	{ file: "web/workstatus.js", anchor: "export function modelLabel(model) {", lines: 4 },
	{ file: "web/workstatus.js", anchor: "export function modelExtra(item) {", lines: 8 },
	{ file: "web/workstatus.js", anchor: "export function modelLine(row) {", lines: 3 },
	{ file: "web/workstatus.js", anchor: "const model = parseModel(value.model);", lines: 6 },
	{ file: "web/workstatus.js", anchor: "model: item.model ?? null,", lines: 3 },
];

const AT = "2026-11-27T01:02:00.000Z";
const work = (extra: Record<string, unknown>) => ({ kind: "work", id: "w1", conv: "main", title: "w", state: "running", updatedAt: AT, ...extra });
const MODEL = { provider: "anthropic", id: "claude-opus-5-5", thinkingLevel: "high", at: AT };
const NOW = { provider: "anthropic", id: "claude-sonnet-5", thinkingLevel: null, at: AT };
const CHILD = { provider: "openai", id: "gpt-6.2-astra", count: 2 };

function parsed(m: Modules, fields: Record<string, unknown>): Record<string, unknown> | undefined {
	const data = m.ws.parseWorkStatus({ rev: 1, items: [work(fields)], slots: [work(fields)], queued: 0 });
	return data?.items[0] as Record<string, unknown> | undefined;
}

function inLanguage(m: Modules, lang: string, run: () => void): void {
	const before = m.i18n.getLanguage();
	try {
		m.i18n.setLanguage(lang);
		run();
	} finally {
		m.i18n.setLanguage(before);
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-valid-model-parses-and-a-malformed-one-is-no-record", run: (m) => {
		deepStrictEqual(parsed(m, { model: MODEL })?.model, MODEL);
		deepStrictEqual(parsed(m, { model: { ...MODEL, thinkingLevel: 3 } })?.model, { ...MODEL, thinkingLevel: null }, "a level that is not text is unknown");
		deepStrictEqual(parsed(m, { model: { ...MODEL, thinkingLevel: "" } })?.model, { ...MODEL, thinkingLevel: null });
		for (const bad of [null, "claude", { ...MODEL, id: "" }, { ...MODEL, id: 5 }, { ...MODEL, provider: "" }, { ...MODEL, at: 1 }]) {
			strictEqual(parsed(m, { model: bad })?.model, undefined, `malformed ${JSON.stringify(bad)}`);
		}
		const data = m.ws.parseWorkStatus({ rev: 1, items: [work({ model: { id: "x" } })], slots: [], queued: 0 });
		strictEqual(data?.items.length, 1, "the work itself stays");
	} },
	{ name: "the-current-and-sub-task-models-parse-and-malformed-parts-drop", run: (m) => {
		const item = parsed(m, { model: MODEL, currentModel: NOW, childModels: [CHILD, { provider: "anthropic", id: "claude-haiku-5", count: 1 }] });
		deepStrictEqual(item?.currentModel, NOW);
		deepStrictEqual(item?.childModels, [CHILD, { provider: "anthropic", id: "claude-haiku-5", count: 1 }]);
		strictEqual(parsed(m, { currentModel: { ...NOW, id: "" } })?.currentModel, undefined);
		deepStrictEqual(parsed(m, { childModels: [{ ...CHILD, count: 0 }, { ...CHILD, count: "2" }, { ...CHILD, count: 1.5 }, { ...CHILD, id: "" },
			{ ...CHILD, provider: 7 }, "x", { ...CHILD, id: "kept", count: 1 }] })?.childModels, [{ ...CHILD, id: "kept", count: 1 }]);
		strictEqual(parsed(m, { childModels: [] })?.childModels, undefined, "an empty list is no sub-task");
		strictEqual(parsed(m, { childModels: { ...CHILD } })?.childModels, undefined, "not a list");
		deepStrictEqual(parsed(m, { childModels: [{ ...CHILD, extra: true }] })?.childModels, [CHILD], "only the known fields");
	} },
	{ name: "the-model-line-names-the-assigned-model-then-now-and-sub-tasks-in-both-languages", run: (m) => {
		inLanguage(m, "ko", () => {
			strictEqual(m.ws.modelLabel(MODEL), "claude-opus-5-5 · high");
			strictEqual(m.ws.modelLabel({ ...MODEL, thinkingLevel: null }), "claude-opus-5-5");
			strictEqual(m.ws.modelLabel(null), "기록 없음");
			strictEqual(m.ws.modelExtra({}), null, "nothing changed, nothing runs: no extra");
			strictEqual(m.ws.modelExtra({ currentModel: NOW }), "지금 claude-sonnet-5");
			strictEqual(m.ws.modelExtra({ childModels: [{ ...CHILD, count: 1 }] }), "하위 gpt-6.2-astra", "one sub-task has no count");
			strictEqual(m.ws.modelExtra({ currentModel: { ...NOW, thinkingLevel: "low" }, childModels: [CHILD, { provider: "x", id: "m2", count: 1 }] }),
				"지금 claude-sonnet-5 · low · 하위 gpt-6.2-astra ×2, m2");
			strictEqual(m.ws.modelLine({ modelText: "claude-opus-5-5 · high", modelExtra: null }), "claude-opus-5-5 · high");
			strictEqual(m.ws.modelLine({ modelText: "claude-opus-5-5 · high", modelExtra: "하위 gpt-6.2-astra" }), "claude-opus-5-5 · high · 하위 gpt-6.2-astra");
			strictEqual(m.i18n.t("workstatus.model.assigned", { model: "a" }), "맡긴 모델: a");
		});
		inLanguage(m, "en", () => {
			strictEqual(m.ws.modelLabel(null), "No record");
			strictEqual(m.ws.modelExtra({ currentModel: NOW, childModels: [CHILD] }), "now claude-sonnet-5 · sub gpt-6.2-astra ×2");
			strictEqual(m.i18n.t("workstatus.model.assigned", { model: "a" }), "Assigned model: a");
		});
	} },
	{ name: "a-work-row-carries-its-model-lines-and-a-session-row-none", run: (m) => {
		const status = m.ws.createWorkStatus();
		const generation = m.ws.beginGeneration(status);
		const session = { kind: "session", id: "main", conv: "main", title: "main", state: "idle", updatedAt: AT, model: MODEL, childModels: [CHILD] };
		const old = { ...work({}), id: "w2" };
		const busy = work({ model: MODEL, currentModel: NOW, childModels: [CHILD] });
		inLanguage(m, "ko", () => {
			m.ws.applyWorkStatusSnapshot(status, generation, { workStatus: { rev: 1, items: [session, busy, old], slots: [busy, old], queued: 0 } });
			const view = m.ws.workStatusView(status, new Map(), Date.parse(AT));
			strictEqual(view.publisher?.modelText, null);
			strictEqual(view.publisher?.model, null);
			strictEqual(view.publisher?.modelExtra, null, "a session has no model line");
			deepStrictEqual(view.slots[0]?.model, MODEL);
			strictEqual(view.slots[0]?.modelText, "claude-opus-5-5 · high");
			strictEqual(view.slots[0]?.modelExtra, "지금 claude-sonnet-5 · 하위 gpt-6.2-astra ×2");
			strictEqual(view.slots[1]?.model, null);
			strictEqual(view.slots[1]?.modelText, "기록 없음", "an old work reads no record");
			strictEqual(view.slots[1]?.modelExtra, null);
		});
	} },
];

export const load = async (_src: string, root: string): Promise<Modules> => ({
	ws: await import(join(root, "web/workstatus.js")),
	i18n: await import(join(root, "web/i18n.js")),
});

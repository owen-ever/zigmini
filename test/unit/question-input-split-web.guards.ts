import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, FakeNode } from "./agent-tool-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

type Decisions = typeof import("../../web/decisions.js");
type I18n = typeof import("../../web/i18n.js");
type Modules = { readonly app: string; readonly decisions: Decisions; readonly t: I18n["t"] };
type Question = { readonly id: string; readonly question: string; readonly options: readonly { readonly label: string }[]; readonly multiSelect?: boolean };
type Form = { readonly answers: Record<string, { selected: string[]; text: string }>; comment: string };
type Renderers = {
	readonly renderAnswerFields: (decision: unknown, form: Form, locked: boolean, onEdit: () => void) => FakeNode[];
	readonly renderLegacyBody: (card: FakeNode, req: unknown) => void;
	readonly setCardState: (card: FakeNode, state: { readonly disabled: boolean }) => void;
};

const ROOT = join(import.meta.dir, "../..");
const Q = { id: "q", question: "Which answer?", options: [{ label: "A" }, { label: "B" }] } as const;
const TEXT = { id: "text", question: "What else?", options: [] } as const;
const FUNCTIONS = [
	"make", "renderMarkdown", "cardMarkdown", "detailBlock", "questionHead", "makeQuestionLockHint", "syncQuestionLock", "renderAnswerFields",
	"renderLegacyBody", "setCardState",
] as const;
const CHOICE_HINT = "approval.lockedByChoice";
const TEXT_HINT = "approval.lockedByText";

export async function load(_srcDir: string, rootDir = ROOT): Promise<Modules> {
	const web = join(rootDir, "web");
	const decisions: Decisions = await import(join(web, "decisions.js"));
	const i18n: I18n = await import(join(web, "i18n.js"));
	const { default: strings } = await import(join(web, "i18n/main.js"));
	i18n.registerStrings(strings);
	return { app: readFileSync(join(web, "app.js"), "utf8"), decisions, t: i18n.t };
}

function harness(m: Modules) {
	const document = new FakeDocument();
	const sent: unknown[] = [];
	const renderers = appFunctions<Renderers>(m.app, FUNCTIONS, {
		document, t: m.t, questionLockHintId: 0, questionInputLock: m.decisions.questionInputLock, questionParts: m.decisions.questionParts,
		renderDiagramMarkdown: (el: FakeNode, text: string) => { el.textContent = text; }, marked: {}, DOMPurify: {}, OPTION_STYLE: {},
		optionLabel: (value: string) => value, deadlineLabel: () => "", answer: (_req: unknown, response: unknown) => sent.push(response),
	});
	return { document, renderers, sent };
}

function decisionForm(m: Modules, questions: readonly Question[], setup: { readonly form?: Form; readonly locked?: boolean } = {}) {
	const { document, renderers } = harness(m);
	const card = document.createElement("div");
	const form: Form = setup.form ?? { answers: {}, comment: "" };
	const decision = { method: "question", payload: { questions } } as const;
	const edits: Form[] = [];
	const render = (locked: boolean) => renderers.renderAnswerFields(decision, form, locked, () => edits.push(structuredClone(form)));
	card.append(...render(setup.locked ?? false));
	return { card, form, edits, render };
}

function field(parent: FakeNode, selector: string) {
	const element = parent.querySelector(selector);
	ok(element, `Missing ${selector}`);
	return element;
}

function noteField(card: FakeNode) {
	const note = card.children.find((node) => node.tagName === "textarea" && node.classList.contains("approval-input"));
	ok(note, "Missing the note field");
	return note;
}

function controls(block: FakeNode) {
	return { input: field(block, "textarea.approval-input"), hint: field(block, "p.approval-lock-hint"), buttons: block.querySelectorAll(".approval-options button") };
}

function typeInto(input: FakeNode, value: string) {
	strictEqual(input.disabled, false, "The field must accept input");
	input.value = value;
	input.dispatch("input");
}

function checkLock(m: Modules, { input, hint, buttons }: ReturnType<typeof controls>, key: typeof CHOICE_HINT | typeof TEXT_HINT | null) {
	strictEqual(hint.hidden, key === null);
	if (key !== null) strictEqual(hint.textContent, m.t(key));
	ok(hint.id);
	strictEqual(hint.getAttribute("aria-live"), "polite");
	strictEqual(input.disabled, key === CHOICE_HINT);
	strictEqual(input.getAttribute("aria-describedby"), key === CHOICE_HINT ? hint.id : null);
	for (const button of buttons) {
		strictEqual(button.disabled, key === TEXT_HINT);
		strictEqual(button.getAttribute("aria-describedby"), key === TEXT_HINT ? hint.id : null);
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the lock rule handles blank, conflicting, missing and malformed input", run(m) {
		const rows = [
			[Q, { selected: [], text: "" }, false, false],
			[Q, { selected: [], text: " \t\n" }, false, false],
			[Q, { selected: [], text: " typed " }, true, false],
			[Q, { selected: ["A"] }, false, true],
			[Q, { selected: ["A", "B"], text: "old text" }, false, true],
			[TEXT, { selected: ["A"], text: "answer" }, false, false],
			[TEXT, { selected: [], text: "answer" }, false, false],
			[null, { selected: ["A"], text: "answer" }, false, false],
			[{ options: "invalid" }, { text: "answer" }, false, false],
			[Q, undefined, false, false],
			[Q, { selected: "A", text: 42 }, false, false],
			[Q, { selected: "A", text: "answer" }, true, false],
		] as const;
		for (const [q, given, choices, text] of rows) deepStrictEqual(m.decisions.questionInputLock(q, given), { choices, text });
	} },
	{ name: "picking then unpicking a single choice locks only its text field and leaves the note editable", run(m) {
		const { card, form, edits } = decisionForm(m, [Q]);
		const group = controls(field(card, ".approval-question"));
		const first = field(card, "button");
		const note = noteField(card);
		checkLock(m, group, null);
		first.click();
		checkLock(m, group, CHOICE_HINT);
		strictEqual(first.getAttribute("aria-pressed"), "true");
		typeInto(note, " a note ");
		deepStrictEqual(form, { answers: { q: { selected: ["A"], text: "" } }, comment: " a note " });
		first.click();
		checkLock(m, group, null);
		strictEqual(first.getAttribute("aria-pressed"), "false");
		deepStrictEqual(edits.map((draft) => draft.answers.q?.selected), [["A"], ["A"], []]);
	} },
	{ name: "nonblank text blocks real choice clicks until cleared and whitespace locks nothing", run(m) {
		const { card, form, edits } = decisionForm(m, [Q]);
		const group = controls(field(card, ".approval-question"));
		typeInto(group.input, " \t ");
		checkLock(m, group, null);
		typeInto(group.input, " my answer ");
		checkLock(m, group, TEXT_HINT);
		field(card, "button").click();
		deepStrictEqual(form, { answers: { q: { selected: [], text: " my answer " } }, comment: "" });
		typeInto(group.input, "");
		checkLock(m, group, null);
		field(card, "button").click();
		checkLock(m, group, CHOICE_HINT);
		deepStrictEqual(edits.map((draft) => draft.answers.q?.text), [" \t ", " my answer ", "", ""]);
	} },
	{ name: "two questions and a second surface have independent controls and unique hint IDs", run(m) {
		const second = { ...Q, id: "second" };
		const { card, render } = decisionForm(m, [Q, second]);
		const left = field(card, ".approval-question");
		const [, right] = card.querySelectorAll(".approval-question");
		ok(right);
		const a = controls(left);
		const b = controls(right);
		field(left, "button").click();
		checkLock(m, b, null);
		typeInto(b.input, "other answer");
		checkLock(m, a, CHOICE_HINT);
		checkLock(m, b, TEXT_HINT);
		const [mirroredLeft, mirroredRight] = render(false);
		ok(mirroredLeft && mirroredRight);
		checkLock(m, controls(mirroredLeft), CHOICE_HINT);
		checkLock(m, controls(mirroredRight), TEXT_HINT);
		const ids = [a, b, controls(mirroredLeft), controls(mirroredRight)].map(({ hint }) => hint.id);
		strictEqual(new Set(ids).size, ids.length);
	} },
	{ name: "multiselect keeps all choices operable until every pick is removed", run(m) {
		const { card, form } = decisionForm(m, [{ ...Q, multiSelect: true }]);
		const group = controls(field(card, ".approval-question"));
		const [first, second] = group.buttons;
		ok(first && second);
		first.click();
		second.click();
		deepStrictEqual(form.answers.q?.selected, ["A", "B"]);
		first.click();
		checkLock(m, group, CHOICE_HINT);
		second.click();
		checkLock(m, group, null);
	} },
	{ name: "text-only questions never show a lock hint, even with a stale selection", run(m) {
		const { card } = decisionForm(m, [TEXT], { form: { answers: { text: { selected: ["stale"], text: "restored" } }, comment: "" } });
		const group = controls(field(card, ".approval-question"));
		checkLock(m, group, null);
		typeInto(group.input, "replacement");
		checkLock(m, group, null);
	} },
	{ name: "restored picks win without erasing text and a whole-card lock disables all controls", run(m) {
		const form: Form = { answers: { q: { selected: ["A"], text: "restored" } }, comment: "note" };
		const { card, render } = decisionForm(m, [Q], { form, locked: true });
		const active = field(card, ".approval-question");
		strictEqual(field(active, "textarea").disabled, true);
		strictEqual(noteField(card).disabled, true);
		for (const button of active.querySelectorAll("button")) {
			strictEqual(button.disabled, true);
			strictEqual(button.getAttribute("aria-describedby"), null);
		}
		const [unlocked] = render(false);
		ok(unlocked);
		const group = controls(unlocked);
		checkLock(m, group, CHOICE_HINT);
		strictEqual(group.input.value, "restored");
		field(unlocked, "button").click();
		checkLock(m, group, TEXT_HINT);
		deepStrictEqual(form, { answers: { q: { selected: [], text: "restored" } }, comment: "note" });
	} },
	{ name: "legacy cards apply the same lock, retain it after card unlock and send the original payload", run(m) {
		const { document, renderers, sent } = harness(m);
		const card = document.createElement("div");
		const second = { ...Q, id: "second" };
		renderers.renderLegacyBody(card, { method: "question", questions: [Q, second] });
		const [left, right] = card.querySelectorAll(".approval-question");
		ok(left && right);
		const a = controls(left);
		const b = controls(right);
		notStrictEqual(a.hint.id, b.hint.id);
		checkLock(m, a, null);
		checkLock(m, b, null);
		const first = field(left, "button");
		first.click();
		checkLock(m, a, CHOICE_HINT);
		first.click();
		checkLock(m, a, null);
		renderers.setCardState(card, { disabled: false });
		checkLock(m, a, null);
		first.click();
		typeInto(b.input, " typed ");
		checkLock(m, b, TEXT_HINT);
		typeInto(b.input, "");
		checkLock(m, b, null);
		typeInto(b.input, " typed ");
		renderers.setCardState(card, { disabled: true });
		for (const element of card.querySelectorAll("button, textarea, input")) strictEqual(element.disabled, true);
		renderers.setCardState(card, { disabled: false });
		checkLock(m, a, CHOICE_HINT);
		checkLock(m, b, TEXT_HINT);
		typeInto(noteField(card), " a note ");
		field(card, ".approval-actions button.ok").click();
		deepStrictEqual(sent, [{ answers: { q: { selected: ["A"] }, second: { selected: [], text: "typed" } }, comment: "a note" }]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/decisions.js", anchor: "export function questionInputLock" },
	{ file: "web/app.js", anchor: "function makeQuestionLockHint" },
	{ file: "web/app.js", anchor: "function syncQuestionLock" },
	{ file: "web/app.js", anchor: 'el.disabled = disabled || el.dataset.questionInputLock === "true"', lines: 1 },
	{ file: "web/app.js", anchor: "const refreshLock = () => syncQuestionLock(controls, questionInputLock(q, { selected:", lines: 1 },
	{ file: "web/app.js", anchor: 'for (const el of opts.children) el.classList.toggle("picked", chosen.has(el.dataset.label));', lines: 2 },
	{ file: "web/app.js", anchor: "other.oninput = refreshLock;", lines: 4 },
	{ file: "web/app.js", anchor: "const refreshLock = () => syncQuestionLock(controls, questionInputLock(q, given)", lines: 1 },
	{ file: "web/app.js", anchor: "given.selected = [...chosen];", lines: 4 },
	{ file: "web/app.js", anchor: "given.text = other.value;", lines: 6 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	{ name: "drop-lock-update", pattern: /^\s*(?:refreshLock\(\);|other\.oninput = refreshLock;|(?:hint|control)\.(?:setAttribute|removeAttribute)\("(?:aria-live|aria-describedby)".*;|control\.dataset\.questionInputLock = "true";|delete control\.dataset\.questionInputLock;)$/g, replace: () => "" },
	{ name: "skip-trim", pattern: /\.trim\(\)(?=\.length)/g, replace: () => "" },
	{ name: "fixed-hint-id", pattern: /\+\+questionLockHintId/g, replace: () => "questionLockHintId" },
	{ name: "swap-hint", pattern: /approval\.lockedBy(?:Choice|Text)/g, replace: (key) => key === CHOICE_HINT ? TEXT_HINT : CHOICE_HINT },
	{ name: "omit-hint", pattern: /, hint(?=\);$)/g, replace: () => "" },
	{ name: "drop-card-lock", pattern: /, locked(?=\);$)/g, replace: () => "" },
	{ name: "drop-draft-selection", pattern: /given\.selected = \[\.\.\.chosen\];/g, replace: () => "" },
	{ name: "drop-draft-text", pattern: /given\.text = other\.value;/g, replace: () => "" },
];

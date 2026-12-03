import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, type FakeNode } from "./agent-tool-web.guards.ts";
import { load as loadModules } from "./question-input-split-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Improvement 506: every typed field of a question card takes several lines (Enter makes a new line; the send button
// sends), and an answer keeps its inner line breaks on the way to the session and in the answered summaries. The guards
// run the real app.js functions over a fake DOM; the browser's own Enter handling and height are checked on screen.

type Modules = Awaited<ReturnType<typeof loadModules>>;
type Form = { answers: Record<string, { selected: string[]; text: string }>; comment: string; value?: string };
type Renderers = {
	readonly renderAnswerFields: (decision: unknown, form: Form, locked: boolean, onEdit: () => void) => FakeNode[];
	readonly renderLegacyBody: (card: FakeNode, req: unknown) => void;
	readonly markResolved: (card: FakeNode, res: unknown) => void;
	readonly describeAnswer: (answer: unknown) => string;
};

const Q = { id: "q", question: "Which answer?", options: [{ label: "A" }, { label: "B" }] } as const;
const TEXT = { id: "text", question: "What else?", options: [] } as const;
const FUNCTIONS = [
	"make", "renderMarkdown", "cardMarkdown", "detailBlock", "questionHead", "makeQuestionLockHint", "syncQuestionLock", "renderAnswerFields",
	"renderLegacyBody", "markResolved", "describeAnswer",
] as const;
const LINES = "first line\nsecond line";

export const load = loadModules;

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

function typeInto(field: FakeNode, value: string) {
	strictEqual(field.disabled, false, "The field must accept input");
	field.value = value;
	field.dispatch("input");
}

function typedFields(card: FakeNode): FakeNode[] {
	const blocks = card.querySelectorAll(".approval-question");
	ok(blocks.length > 0, "Missing question blocks");
	return blocks.map((block) => {
		deepStrictEqual(block.querySelectorAll("input"), [], "A question's typed field must not be a one-line input");
		const [box, ...extra] = block.querySelectorAll("textarea.approval-input");
		ok(box, "Missing the typed field");
		strictEqual(extra.length, 0);
		return box;
	});
}

function noteBox(card: FakeNode): FakeNode {
	const notes = card.children.filter((node) => node.tagName === "textarea" && node.classList.contains("approval-input"));
	strictEqual(notes.length, 1, "One note box per card");
	return notes[0]!;
}

function decisionCard(m: Modules, decision: unknown, form: Form) {
	const { document, renderers } = harness(m);
	const card = document.createElement("div");
	const edits: Form[] = [];
	card.append(...renderers.renderAnswerFields(decision, form, false, () => edits.push(structuredClone(form))));
	return { card, edits };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a decision card gives every question and the note a multi-line box whose draft keeps line breaks", run(m) {
		const form: Form = { answers: {}, comment: "" };
		const { card, edits } = decisionCard(m, { method: "question", payload: { questions: [Q, TEXT] } }, form);
		const [withChoices, textOnly] = typedFields(card);
		ok(withChoices && textOnly);
		typeInto(withChoices, LINES);
		typeInto(textOnly, `${LINES}\n`);
		typeInto(noteBox(card), "note 1\nnote 2");
		deepStrictEqual(form, { answers: { q: { selected: [], text: LINES }, text: { selected: [], text: `${LINES}\n` } }, comment: "note 1\nnote 2" });
		strictEqual(edits.length, 3);
	} },
	{ name: "a decision card's input and editor answers are multi-line boxes, the editor one taller, and keep line breaks", run(m) {
		const heights: number[] = [];
		for (const method of ["input", "editor"]) {
			const form: Form = { answers: {}, comment: "" };
			const { card } = decisionCard(m, { method, payload: {} }, form);
			deepStrictEqual(card.querySelectorAll("input"), []);
			const [box, ...extra] = card.querySelectorAll("textarea.approval-input");
			ok(box);
			strictEqual(extra.length, 0);
			heights.push(box.rows);
			typeInto(box, LINES);
			strictEqual(form.value, LINES);
		}
		ok(heights[0]! >= 1 && heights[1]! > heights[0]!, `editor box must start taller: ${heights}`);
	} },
	{ name: "a chat card sends typed answers and the note with inner line breaks, trimming only the ends", run(m) {
		const { document, renderers, sent } = harness(m);
		const card = document.createElement("div");
		renderers.renderLegacyBody(card, { method: "question", questions: [Q, TEXT] });
		const [withChoices, textOnly] = typedFields(card);
		ok(withChoices && textOnly);
		typeInto(withChoices, "  ");
		typeInto(textOnly, `\n  ${LINES}  \n`);
		typeInto(noteBox(card), "\nnote 1\n\nnote 2 \n");
		card.querySelector(".approval-actions button.ok")!.click();
		deepStrictEqual(sent, [{ answers: { text: { selected: [], text: LINES } }, comment: "note 1\n\nnote 2" }]);
	} },
	{ name: "a chat card sends nothing for blank fields, and a note alone is sent with its line breaks", run(m) {
		const { document, renderers, sent } = harness(m);
		const card = document.createElement("div");
		renderers.renderLegacyBody(card, { method: "question", questions: [TEXT] });
		const [field] = typedFields(card);
		ok(field);
		const send = card.querySelector(".approval-actions button.ok")!;
		typeInto(field, " \n ");
		typeInto(noteBox(card), "\n  \n");
		send.click();
		deepStrictEqual(sent, []);
		typeInto(noteBox(card), "\nnote 1\nnote 2\n");
		send.click();
		deepStrictEqual(sent, [{ answers: {}, comment: "note 1\nnote 2" }]);
	} },
	{ name: "a chat card's input and editor answers are multi-line boxes, the editor one taller, and the value is sent as typed", run(m) {
		const heights: number[] = [];
		for (const method of ["input", "editor"]) {
			const { document, renderers, sent } = harness(m);
			const card = document.createElement("div");
			renderers.renderLegacyBody(card, { method });
			deepStrictEqual(card.querySelectorAll("input"), []);
			const box = noteBox(card);
			heights.push(box.rows);
			typeInto(box, `${LINES}\n`);
			card.querySelector(".approval-actions button.ok")!.click();
			deepStrictEqual(sent, [{ value: `${LINES}\n` }]);
		}
		ok(heights[0]! >= 1 && heights[1]! > heights[0]!, `editor box must start taller: ${heights}`);
	} },
	{ name: "answered summaries keep each line of a typed answer and the note, and an answered card turns every field off", run(m) {
		const { document, renderers } = harness(m);
		const answer = { answers: { q: { selected: ["A"], text: LINES }, text: { selected: [], text: "x\ny" } }, comment: "c1\nc2" };
		const value = `A, ${LINES} / x\ny / c1\nc2`;
		strictEqual(renderers.describeAnswer(answer), value);
		strictEqual(renderers.describeAnswer({ value: "line 1\nline 2" }), "line 1\nline 2");
		strictEqual(renderers.describeAnswer({}), "");
		strictEqual(renderers.describeAnswer(null), "");
		strictEqual(renderers.describeAnswer({ answers: null }), "");
		const timedOut = document.createElement("div");
		renderers.renderLegacyBody(timedOut, { method: "question", questions: [TEXT] });
		renderers.markResolved(timedOut, { by: "timeout", answer: { kind: "question", ...answer } });
		strictEqual(timedOut.children.at(-1)?.textContent, `${m.t("approval.cancelled")}${m.t("approval.byTimeout")}`);
		const card = document.createElement("div");
		renderers.renderLegacyBody(card, { method: "question", questions: [Q, TEXT] });
		renderers.markResolved(card, { by: "user", answer: { kind: "question", ...answer } });
		const notes = card.children.filter((node) => node.classList.contains("approval-meta"));
		strictEqual(notes.at(-1)?.textContent, m.t("approval.answered", { value }));
		const fields = card.querySelectorAll("textarea");
		strictEqual(fields.length, 3);
		for (const node of [...fields, ...card.querySelectorAll("button")]) strictEqual(node.disabled, true);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "const other = document.createElement(", lines: 3 },
	{ file: "web/app.js", anchor: "const comment = document.createElement(", lines: 4 },
	{ file: "web/app.js", anchor: "const selected = [...picked.get(q.id)];", lines: 6 },
	{ file: "web/app.js", anchor: 'const box = document.createElement("textarea");', lines: 5 },
	{ file: "web/app.js", anchor: 'for (const el of card.querySelectorAll("button, textarea, input")) el.disabled = true;', lines: 1 },
	{ file: "web/app.js", anchor: 'else if (a.kind === "question" && res.by === "user") {', lines: 4 },
	{ file: "web/app.js", anchor: 'if (a.answers && typeof a.answers === "object") {', lines: 4 },
	{ file: "web/app.js", anchor: '} else if (decision.method === "input" || decision.method === "editor") {', lines: 10 },
	{ file: "web/app.js", anchor: "const other = make(", lines: 1 },
	{ file: "web/app.js", anchor: "given.text = other.value;", lines: 1 },
	{ file: "web/app.js", anchor: "const comment = make(", lines: 10 },
];

export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	{ name: "one-line-field", pattern: /make\("textarea"|createElement\("textarea"\)/g, replace: (m) => m.replace("textarea", "input") },
	{ name: "flatten-lines", pattern: /\.trim\(\)/g, replace: () => '.replace(/\\s+/g, " ").trim()' },
	{ name: "skip-trim", pattern: /\.trim\(\)/g, replace: () => "" },
	{ name: "row-shift", pattern: /\? 6 : 2/g, replace: () => "? 2 : 2" },
	{ name: "drop-value", pattern: /^\s*(?:form\.value = box\.value;|form\.comment = comment\.value;|given\.text = other\.value;)$/g, replace: () => "" },
	{ name: "join-lines", pattern: /\.join\(", "\)/g, replace: () => '.join(", ").replaceAll("\\n", " ")' },
];

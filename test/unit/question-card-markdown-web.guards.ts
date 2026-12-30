import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Dictionary } from "../../web/i18n.js";
import type * as WebDecisions from "../../web/decisions.js";
import type * as WebI18n from "../../web/i18n.js";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, FakeNode, toolDecision } from "./agent-tool-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Mutation guard tests for the question card drawn as Markdown (web/app.js cardMarkdown, questionHead and their callers;
// web/decisions.js questionParts). app.js draws the page at import, so the guards run the named top-level functions over
// the fake DOM of agent-tool-web.guards.ts. The Markdown renderer itself (marked + DOMPurify in web/diagram.js) is the
// chat's and is replaced here by a recorder: the guards prove which text goes through it and which stays plain text.

export interface Modules {
	/** The text of web/app.js. */
	readonly app: string;
	readonly decisions: typeof WebDecisions;
	readonly i18n: typeof WebI18n;
	/** The dictionary of web/i18n/main.js. */
	readonly strings: Dictionary;
}

/** Stand-ins for the vendor globals; renderMarkdown must hand these very objects to the renderer. */
const MARKED = { name: "marked" };
const PURIFY = { name: "DOMPurify" };

interface Rendered { el: FakeNode; text: string; markdown: unknown; purify: unknown }

const FUNCTIONS = [
	"make", "renderMarkdown", "cardMarkdown", "detailBlock", "questionHead", "formFor", "makeQuestionLockHint", "syncQuestionLock", "renderAnswerFields", "renderSavedChoices", "renderReference",
	"renderDecisionActions", "decisionTitle", "renderInboxItem", "renderLegacyBody",
] as const;
type Fn = (...args: unknown[]) => FakeNode | FakeNode[] | null | undefined;

/** The card functions of app.js over a fake DOM, with every Markdown render recorded and drawn as a marker node. */
export function harness(m: Modules) {
	m.i18n.registerStrings(m.strings);
	m.i18n.setLanguage("ko", null);
	const document = new FakeDocument();
	const rendered: Rendered[] = [];
	const renderDiagramMarkdown = (el: FakeNode, text: string, markdown: unknown, purify: unknown) => {
		rendered.push({ el, text, markdown, purify });
		el.replaceChildren(Object.assign(new FakeNode("p"), { textContent: `md:${text}` }));
	};
	const edits: unknown[] = [];
	const answers: unknown[][] = [];
	const state = m.decisions.createInbox();
	const inbox = { state, online: true, forms: new Map(), notes: new Map(), nodes: new Map(), dismissing: new Set(), dismissBusy: new Set() };
	const context = {
		document, t: m.i18n.t, inbox, renderDiagramMarkdown, questionLockHintId: 0, marked: MARKED, DOMPurify: PURIFY, OPTION_STYLE: {},
		agentState: { list: [] }, state: { conversations: [] }, toolTargets: new Map(),
		submitDecision: () => Promise.resolve(), submitDecisionForm: () => Promise.resolve(), loadToolTargets: () => Promise.resolve(),
		designateToolTarget: () => Promise.resolve(), syncDecisionSurfaces: () => {}, reviewLatest: () => {}, openDismiss: () => {}, showOriginal: () => {},
		renderSourceContext: () => null, renderDismissConfirm: () => new FakeNode("div"), renderSecurityInboxItem: () => new FakeNode("li"),
		renderToolGrantFields: () => [], agentDisplayName: (id: string) => id, conversationTitle: (id: string) => id,
		describeAnswer: () => "", dateTimeLabel: () => "", deadlineLabel: () => "", optionLabel: (value: string) => value, noteFor: () => null,
		answer: (...args: unknown[]) => { answers.push(args); },
		...m.decisions,
	};
	const fns = appFunctions<Record<(typeof FUNCTIONS)[number], Fn>>(m.app, FUNCTIONS, context);
	return { document, rendered, edits, answers, inbox, fns };
}

/** A question decision with one Markdown question, a Markdown detail and option descriptions. */
export function questionDecision(status: "pending" | "submitted" = "pending") {
	return toolDecision({}, {
		id: `d-q-${status}`, method: "question", status,
		payload: {
			title: "번역 범위", detail: "**주의**: 아래 `표`를 보세요.\n\n| 언어 | 상태 |\n| --- | --- |\n| 영어 | 완료 |",
			options: [],
			questions: [
				{ id: "scope", header: "범위", question: "어디까지 할까요?\n\n- 문서\n- **코드**", multiSelect: true, required: false,
					options: [{ label: "전체", description: "모든 `파일`을 바꿉니다." }, { label: "일부", description: "" }] },
				{ id: "plain", question: "그냥 글 질문입니다", options: [{ label: "예" }, { label: "아니요" }] },
			],
		},
	});
}

/** The text handed to the Markdown renderer for each node class, in render order. */
const renderedBy = (rendered: readonly Rendered[], cls: string) => rendered.filter((r) => r.el.classList.contains(cls)).map((r) => r.text);
/** A node's own leading text: the option name before any description child. */
const ownText = (node: FakeNode) => (node.childNodes.length ? node.childNodes[0]!.textContent : node.textContent);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "question-parts-keep-header-and-hints-plain-and-the-title-line-unchanged", run: (m) => {
		m.i18n.setLanguage("ko", null);
		const multi = m.i18n.t("decisions.question.multi");
		const optional = m.i18n.t("decisions.question.optional");
		deepStrictEqual(m.decisions.questionParts({ header: "범위", question: "**어디**?", multiSelect: true, required: false }),
			{ header: "범위", text: "**어디**?", hints: `${multi}${optional}` });
		deepStrictEqual(m.decisions.questionParts({ question: "x" }), { header: "", text: "x", hints: "" });
		deepStrictEqual(m.decisions.questionParts({ question: 3, multiSelect: "yes", required: true }), { header: "", text: "", hints: "" });
		strictEqual(m.decisions.questionTitle({ header: "범위", question: "어디?", multiSelect: true }), `[범위] 어디?${multi}`);
		strictEqual(m.decisions.questionTitle({ question: "어디?", required: false }), `어디?${optional}`);
	} },
	{ name: "card-markdown-renders-through-the-chat-renderer-with-dompurify-and-msg-text", run: (m) => {
		const h = harness(m);
		const el = h.fns.cardMarkdown("div", "approval-detail", "<img src=x onerror=alert(1)> **b**") as FakeNode;
		strictEqual(el.tagName, "div");
		strictEqual(el.className, "approval-detail msg-text");
		strictEqual(h.rendered.length, 1);
		strictEqual(h.rendered[0]!.el, el);
		strictEqual(h.rendered[0]!.text, "<img src=x onerror=alert(1)> **b**");
		strictEqual(h.rendered[0]!.markdown, MARKED);
		strictEqual(h.rendered[0]!.purify, PURIFY);
		strictEqual(el.dataset.raw, "<img src=x onerror=alert(1)> **b**");
	} },
	{ name: "a-permission-detail-stays-literal-and-every-other-detail-is-markdown", run: (m) => {
		const h = harness(m);
		const command = "rm -rf **/build && echo `done`";
		const literal = h.fns.detailBlock(true, command) as FakeNode;
		deepStrictEqual([literal.className, literal.textContent, h.rendered.length], ["approval-detail", command, 0]);
		const prose = h.fns.detailBlock(false, "**prose**") as FakeNode;
		deepStrictEqual([prose.className, h.rendered.map((r) => r.text)], ["approval-detail msg-text", ["**prose**"]]);
		const permission = toolDecision({}, { id: "d-perm", method: "select", permission: true, payload: { title: "권한 요청: bash", detail: command, options: ["Allow once", "Deny"] } });
		m.decisions.applyDecision(h.inbox.state, permission);
		const li = h.fns.renderInboxItem(permission) as FakeNode;
		strictEqual(li.querySelector(".approval-detail")?.textContent, command);
		strictEqual(li.querySelector(".approval-detail")?.classList.contains("msg-text"), false);
		const card = new FakeNode("div");
		h.fns.renderLegacyBody(card, { actionId: "a-perm", method: "select", permission: true, title: "권한 요청: bash", detail: command, options: ["Allow once"] });
		strictEqual(card.querySelector(".approval-detail")?.textContent, command);
		deepStrictEqual(renderedBy(h.rendered, "approval-detail"), ["**prose**"]);
	} },
	{ name: "question-head-draws-header-and-hints-as-text-and-only-the-question-as-markdown", run: (m) => {
		const h = harness(m);
		const head = h.fns.questionHead({ header: "범위", text: "**어디**?", hints: " (선택)" }) as FakeNode;
		strictEqual(head.className, "approval-qtitle");
		deepStrictEqual(head.children.map((node) => [node.tagName, node.className]),
			[["span", "approval-qheader"], ["div", "approval-qtext msg-text"], ["span", "approval-qhint"]]);
		deepStrictEqual(head.children.map((node) => node.textContent), ["[범위]", "md:**어디**?", "(선택)"]);
		deepStrictEqual(h.rendered.map((r) => r.text), ["**어디**?"]);
		const bare = h.fns.questionHead({ header: "", text: "그냥", hints: "" }) as FakeNode;
		deepStrictEqual(bare.children.map((node) => node.className), ["approval-qtext msg-text"]);
	} },
	{ name: "the-answer-form-renders-questions-and-option-descriptions-as-markdown-and-still-takes-choices", run: (m) => {
		const h = harness(m);
		const decision = questionDecision();
		const form = { answers: {} as Record<string, { selected: string[]; text: string }> };
		let edited = 0;
		const nodes = h.fns.renderAnswerFields(decision, form, false, () => { edited++; }) as FakeNode[];
		const blocks = nodes.filter((node) => node.classList.contains("approval-question"));
		strictEqual(blocks.length, 2);
		deepStrictEqual(renderedBy(h.rendered, "approval-qtext"), ["어디까지 할까요?\n\n- 문서\n- **코드**", "그냥 글 질문입니다"]);
		deepStrictEqual(renderedBy(h.rendered, "approval-option-desc"), ["모든 `파일`을 바꿉니다."]);
		const first = blocks[0]!;
		strictEqual(first.querySelector(".approval-qheader")?.textContent, "[범위]");
		strictEqual(first.querySelector(".approval-qhint")?.textContent, `${m.i18n.t("decisions.question.multi")}${m.i18n.t("decisions.question.optional")}`.trim());
		const buttons = first.querySelectorAll(".approval-options .btn");
		// The option name stays the button's plain text; its description is a Markdown child under it.
		deepStrictEqual(buttons.map(ownText), ["전체", "일부"]);
		deepStrictEqual(buttons.map((b) => b.querySelector("small.approval-option-desc")?.textContent ?? null), ["md:모든 `파일`을 바꿉니다.", null]);
		buttons[0]!.click();
		buttons[1]!.click();
		deepStrictEqual(form.answers.scope?.selected, ["전체", "일부"]);
		strictEqual(edited, 2);
		const plain = blocks[1]!.querySelectorAll(".approval-options .btn");
		plain[0]!.click();
		plain[1]!.click();
		deepStrictEqual(form.answers.plain?.selected, ["아니요"]);
		strictEqual(blocks[1]!.querySelector(".approval-qheader"), null);
	} },
	{ name: "the-inbox-item-renders-the-detail-as-markdown-and-keeps-the-title-plain", run: (m) => {
		const h = harness(m);
		const decision = questionDecision();
		m.decisions.applyDecision(h.inbox.state, decision);
		const li = h.fns.renderInboxItem(decision) as FakeNode;
		strictEqual(li.querySelector(".inbox-question")?.textContent, "번역 범위");
		const detail = li.querySelector(".approval-detail")!;
		strictEqual(detail.className, "approval-detail msg-text");
		const payload = decision.payload as Record<string, unknown>;
		deepStrictEqual(renderedBy(h.rendered, "approval-detail"), [payload.detail]);
		deepStrictEqual(renderedBy(h.rendered, "approval-qtext").length, 2);
		ok(!h.rendered.some((r) => r.text === "번역 범위"), "the title is never Markdown");
		// A question without a detail draws no empty detail box.
		const bare = { ...decision, id: "d-q-bare", payload: { ...payload, detail: "" } };
		m.decisions.applyDecision(h.inbox.state, bare);
		const before = h.rendered.length;
		const bareLi = h.fns.renderInboxItem(bare) as FakeNode;
		strictEqual(bareLi.querySelector(".approval-detail"), null);
		deepStrictEqual(renderedBy(h.rendered.slice(before), "approval-detail"), []);
	} },
	{ name: "saved-choices-render-the-question-and-descriptions-as-markdown", run: (m) => {
		const h = harness(m);
		const box = h.fns.renderSavedChoices(questionDecision("submitted")) as FakeNode;
		const heads = box.querySelectorAll(".approval-qtitle");
		strictEqual(heads.length, 2);
		strictEqual(heads[0]!.querySelector(".approval-qheader")?.textContent, "[범위]");
		deepStrictEqual(renderedBy(h.rendered, "approval-qtext"), ["어디까지 할까요?\n\n- 문서\n- **코드**", "그냥 글 질문입니다"]);
		deepStrictEqual(renderedBy(h.rendered, "approval-option-desc"), ["모든 `파일`을 바꿉니다."]);
		deepStrictEqual(box.querySelectorAll(".inbox-choice-list li").map(ownText), ["전체", "일부", "예", "아니요"]);
		// A select keeps its plain title line (it has no question text).
		const h2 = harness(m);
		const select = h2.fns.renderSavedChoices(toolDecision({}, { id: "d-s", method: "select", status: "submitted", payload: { title: "고르기", options: ["A", { label: "B", description: "**b**" }] } })) as FakeNode;
		strictEqual(select.querySelectorAll(".approval-qtitle").length, 0);
		deepStrictEqual(renderedBy(h2.rendered, "approval-option-desc"), ["**b**"]);
	} },
	{ name: "the-legacy-card-renders-detail-question-and-descriptions-as-markdown-and-sends-the-choice", run: (m) => {
		const h = harness(m);
		const card = new FakeNode("div");
		const req = {
			actionId: "a1", method: "question", title: "확인", detail: "- 하나\n- 둘",
			questions: [{ id: "q1", header: "머리", question: "`코드` 질문", multiSelect: false, options: [{ label: "좋아요", description: "**설명**" }, { label: "싫어요" }] }],
		};
		h.fns.renderLegacyBody(card, req);
		strictEqual(card.querySelector(".approval-title")?.textContent, "확인");
		deepStrictEqual(renderedBy(h.rendered, "approval-detail"), ["- 하나\n- 둘"]);
		deepStrictEqual(renderedBy(h.rendered, "approval-qtext"), ["`코드` 질문"]);
		deepStrictEqual(renderedBy(h.rendered, "approval-option-desc"), ["**설명**"]);
		strictEqual(card.querySelector(".approval-qheader")?.textContent, "[머리]");
		strictEqual(card.querySelector(".approval-qhint"), null);
		const options = card.querySelectorAll(".approval-options .btn");
		options[0]!.click();
		card.querySelectorAll(".approval-actions .btn")[0]!.click();
		deepStrictEqual(h.answers, [[req, { answers: { q1: { selected: ["좋아요"] } }, comment: "" }]]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "function cardMarkdown(" },
	{ file: "web/app.js", anchor: "function questionHead(" },
	{ file: "web/decisions.js", anchor: "export function questionParts(" },
	{ file: "web/decisions.js", anchor: "export function questionTitle(" },
	{ file: "web/decisions.js", anchor: ".map((q) => ({ title: questionTitle(q), parts: questionParts(q)", lines: 1 },
	{ file: "web/app.js", anchor: "function detailBlock(" },
	{ file: "web/app.js", anchor: "\tif (req.detail) card.append(detailBlock(", lines: 1 },
	{ file: "web/app.js", anchor: "const head = questionHead({ header: q.header", lines: 1 },
	{ file: "web/app.js", anchor: "block.append(questionHead(questionParts(q)));", lines: 1 },
	{ file: "web/app.js", anchor: "if (group.parts) block.append(questionHead(group.parts));", lines: 2 },
	{ file: "web/app.js", anchor: "if (o.description) item.append(cardMarkdown(", lines: 1 },
	{ file: "web/app.js", anchor: "if (!tool && payload.detail) li.append(detailBlock(", lines: 1 },
];

/** The shared operators barely touch these lines, so this run also turns Markdown back into plain text and drops statements. */
export const EXTRA_OPERATORS: readonly MutationOperator[] = [
	{ name: "markdown-to-text", pattern: /cardMarkdown\(("[\w]+", "[\w-]+", [^)]+)\)/g, replace: (match) => match.replace(/^cardMarkdown\(/, "make(") },
	{ name: "class-drop", pattern: / msg-text/g, replace: () => "" },
	{ name: "parts-to-title", pattern: /questionHead\(questionParts\(q\)\)/g, replace: () => 'make("div", "approval-qtitle", questionTitle(q))' },
	{ name: "statement-drop", pattern: /^\s*(?:[\w.]+ = .*|[\w.]+\(.*\)|if \(.*\) [\w.]+\(.*\));$/g, replace: () => "" },
	{ name: "condition-flip", pattern: /if \((?=[\w.]+\))/g, replace: () => "if (!" },
	{ name: "ternary-swap", pattern: /\? String\(q\.header\) : ""/g, replace: () => '? "" : String(q.header)' },
	{ name: "header-bracket-drop", pattern: /`\[\$\{parts\.header\}\]`/g, replace: () => "parts.header" },
	{ name: "hint-trim-drop", pattern: /parts\.hints\.trim\(\)/g, replace: () => "parts.hints" },
	{ name: "permission-flip", pattern: /return permission \?/g, replace: () => "return !permission ?" },
	{ name: "permission-drop", pattern: /detailBlock\((?:decision|req)\.permission,/g, replace: () => "detailBlock(false," },
];

/** The app.js text and the web modules of a mutant tree (runMutant copies web/app.js, web/decisions.js and the i18n files). */
export const load = async (_src: string, root: string): Promise<Modules> => ({
	app: readFileSync(join(root, "web/app.js"), "utf8"),
	decisions: await import(join(root, "web/decisions.js")),
	i18n: await import(join(root, "web/i18n.js")),
	strings: (await import(join(root, "web/i18n/main.js"))).default as Dictionary,
});

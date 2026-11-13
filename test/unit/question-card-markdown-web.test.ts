import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as decisions from "../../web/decisions.js";
import * as i18n from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import { GUARDS } from "./question-card-markdown-web.guards.ts";
import { appFunction } from "./settings-i18n-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const app = readFileSync(join(ROOT, "web/app.js"), "utf8");
const css = readFileSync(join(ROOT, "web/style.css"), "utf8");

for (const guard of GUARDS) test(`question card markdown guard: ${guard.name}`, () => guard.run({ app, decisions, i18n, strings: mainStrings }));

test("question-card text reaches the page only through the sanitizing chat renderer, never as raw HTML", () => {
	expect(appFunction(app, "renderMarkdown")).toContain("renderDiagramMarkdown(el, text, marked, DOMPurify);");
	for (const name of ["cardMarkdown", "questionHead", "renderAnswerFields", "renderSavedChoices", "renderLegacyBody", "renderCardBody", "renderInboxItem"]) {
		const body = appFunction(app, name);
		expect(body, name).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML/);
		expect(body, name).not.toMatch(/textContent = (?:q\.question|o\.description|req\.detail|payload\.detail)/);
	}
	expect(readFileSync(join(ROOT, "web/diagram.js"), "utf8")).toContain('el.insertAdjacentHTML("beforeend", purify.sanitize(part.html));');
});

test("every question-card surface draws the detail, the question and option descriptions as Markdown", () => {
	expect(appFunction(app, "renderCardBody")).toContain('cardMarkdown("div", "approval-detail", payload.detail)');
	expect(appFunction(app, "renderInboxItem")).toContain('cardMarkdown("div", "approval-detail", payload.detail)');
	expect(appFunction(app, "renderLegacyBody")).toContain('cardMarkdown("div", "approval-detail", req.detail)');
	for (const name of ["renderAnswerFields", "renderLegacyBody", "renderSavedChoices"]) {
		expect(appFunction(app, name), name).toContain('cardMarkdown("small", "approval-option-desc", o.description)');
		expect(appFunction(app, name), name).toContain("questionHead(");
	}
});

test("the card keeps Markdown inside its width: a wide table scrolls in the card and the detail loses the monospace pre-wrap box", () => {
	expect(css).toContain(".msg-text table { border-collapse: collapse; display: block; overflow-x: auto; }");
	expect(css).toContain(".approval .msg-text table, .inbox-item .msg-text table { max-width: 100%; }");
	expect(css).toContain(".approval-options .btn { max-width: 100%; min-width: 0; }");
	expect(css).toContain(".approval-qtext { display: inline; font-weight: 400; }");
	expect(css).toContain(".approval-qtext > p:first-child, .approval-qtext > p:last-child { display: inline; }");
	expect(css).toContain(".approval-detail.msg-text { font-family: inherit; font-size: inherit; white-space: normal; }");
});

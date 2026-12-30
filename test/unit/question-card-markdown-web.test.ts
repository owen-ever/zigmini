import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as decisions from "../../web/decisions.js";
import * as i18n from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import { cssDeclared, PHONE } from "../fixtures/web-page.ts";
import { GUARDS } from "./question-card-markdown-web.guards.ts";
import { appFunction } from "./settings-i18n-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const app = readFileSync(join(ROOT, "web/app.js"), "utf8");
const css = readFileSync(join(ROOT, "web/style.css"), "utf8");

for (const guard of GUARDS) test(`question card markdown guard: ${guard.name}`, () => guard.run({ app, decisions, i18n, strings: mainStrings }));

test("question-card text reaches the page only through the sanitizing chat renderer, never as raw HTML", () => {
	const render = appFunction(app, "renderMarkdown");
	expect(render).toStartWith("function renderMarkdown(el, text, markdown = marked) {");
	expect(render).toContain("renderDiagramMarkdown(el, text, markdown, DOMPurify);");
	expect(appFunction(app, "cardMarkdown")).toContain("renderMarkdown(el, text);");
	for (const name of ["cardMarkdown", "detailBlock", "questionHead", "renderAnswerFields", "renderSavedChoices", "renderLegacyBody", "renderCardBody", "renderInboxItem"]) {
		const body = appFunction(app, name);
		expect(body, name).not.toMatch(/innerHTML|insertAdjacentHTML|outerHTML/);
		expect(body, name).not.toMatch(/textContent = (?:q\.question|o\.description|req\.detail|payload\.detail)/);
	}
	expect(readFileSync(join(ROOT, "web/diagram.js"), "utf8")).toContain('el.insertAdjacentHTML("beforeend", purify.sanitize(part.html));');
});

test("every question-card surface draws the detail, the question and option descriptions as Markdown", () => {
	expect(appFunction(app, "renderCardBody")).toContain("detailBlock(decision.permission, payload.detail)");
	expect(appFunction(app, "renderInboxItem")).toContain("detailBlock(decision.permission, payload.detail)");
	expect(appFunction(app, "renderLegacyBody")).toContain("detailBlock(req.permission, req.detail)");
	for (const name of ["renderAnswerFields", "renderLegacyBody", "renderSavedChoices"]) {
		expect(appFunction(app, name), name).toContain('cardMarkdown("small", "approval-option-desc", o.description)');
		expect(appFunction(app, name), name).toContain("questionHead(");
	}
});

test("the card keeps Markdown inside its width: a wide table scrolls in the card and the detail loses the monospace pre-wrap box", () => {
	expect(css).toContain(".msg-text table { border-collapse: collapse; display: block; overflow-x: auto; }");
	expect(css).toContain(".approval .msg-text table, .inbox-item .msg-text table { max-width: 100%; }");
	// The choices stand in columns that take their width from the card (1fr over a fixed least width), never from a long description.
	expect(cssDeclared(css, ".approval-options", "grid-template-columns")).toMatch(/^repeat\(auto-fit, minmax\(\d+px, 1fr\)\)$/);
	expect(cssDeclared(css, ".approval-options", "grid-template-columns", PHONE)).toBe("minmax(0, 1fr)");
	// The question goes on in the line of its header.
	expect(cssDeclared(css, ".approval-qtext.msg-text", "display")).toBe("inline");
	expect(css).toContain(".approval-qtext > p:first-child, .approval-qtext > p:last-child { display: inline; }");
	const detail = (property: string) => cssDeclared(css, ".approval-detail.msg-text", property);
	expect([detail("font-family"), detail("white-space")]).toEqual(["inherit", "normal"]);
});

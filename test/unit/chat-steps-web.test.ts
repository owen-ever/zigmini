import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cssDeclared } from "../fixtures/web-page.ts";
import { GUARDS, load } from "./chat-steps-web.guards.ts";

// Work 59b72d0d: the switches for the lines of the steps, on the shipped web/app.js, and their card in the settings.
const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);

for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));

const html = readFileSync(join(ROOT, "web/index.html"), "utf8");

test("the two switches are a card of their own right under Display, and the one of the works is out of sight until the gateway offers their chats", () => {
	const panes = [...html.matchAll(/<section class="settings-section" id="([^"]+)" data-pane="display"/g)].map((match) => match[1]);
	expect(panes.slice(0, 3)).toEqual(["look-settings", "chat-detail-settings", "language-settings"]);
	const start = html.indexOf('id="chat-detail-settings"'), card = html.slice(start, html.indexOf("</section>", start));
	expect([...card.matchAll(/<div class="set-row" id="([^"]+)"( hidden)?>/g)].map((match) => [match[1], match[2] !== undefined])).toEqual([["toggle-steps-row", false], ["toggle-work-steps-row", true]]);
});

test("the page comes as a browser that chose nothing has it, both switches off and the main chat without its steps, so none shows for a moment", () => {
	for (const id of ["toggle-steps", "toggle-work-steps"]) {
		expect(html).toContain(`<button type="button" class="switch" id="${id}" role="switch" aria-checked="false" aria-labelledby="${id}-label ${id}-state" aria-describedby="${id}-summary"></button>`);
	}
	expect(html).toContain('<section class="messages no-steps" id="messages"');
});

test("only the main chat is hidden by the stylesheet, and what the event panel shows is not", () => {
	const css = readFileSync(join(ROOT, "web/style.css"), "utf8");
	expect(cssDeclared(css, ".messages.no-steps .progress", "display")).toBe("none");
	expect(css.match(/no-steps/g)).toHaveLength(1);
});

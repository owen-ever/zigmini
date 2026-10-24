import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { fence, GUARDS, load } from "./diagram-web.guards.ts";

const diagrams = await load("", join(import.meta.dir, "../.."));
for (const guard of GUARDS) test(`diagram web guard: ${guard.name}`, () => guard.run(diagrams));

test("the app retains raw message text and existing safe link decoration", () => {
	const app = readFileSync(new URL("../../web/app.js", import.meta.url), "utf8");
	const start = app.indexOf("function renderMarkdown(");
	const end = app.indexOf("\n}", start) + 2;
	expect(start).toBeGreaterThan(0);
	expect(end).toBeGreaterThan(start);
	const calls: unknown[][] = [];
	const markdown = {};
	const purify = {};
	const link = { target: "", rel: "" };
	const el = { dataset: { raw: "" }, querySelectorAll: () => [link] };
	const render: (element: typeof el, text: string) => void = runInNewContext(
		`${app.slice(start, end)}; renderMarkdown`,
		{ marked: markdown, DOMPurify: purify,
			renderDiagramMarkdown: (...args: unknown[]) => calls.push(args) },
	);
	render(el, fence());
	expect(el.dataset.raw).toBe(fence());
	expect(calls).toEqual([[el, fence(), markdown, purify]]);
	expect(link).toEqual({ target: "_blank", rel: "noopener noreferrer" });
});

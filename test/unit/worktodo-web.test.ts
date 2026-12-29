import { expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { buildWorkTodoPage } from "../fixtures/work-todo-page/build.ts";
import { cssRules } from "./sendmode-web.guards.ts";
import { GUARDS, load } from "./worktodo-web.guards.ts";

// Work 5417268e: the to-do list of a work and the page of its browser test. The cases are in worktodo-web.guards.ts.
const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);

for (const guard of GUARDS) test(`work to-do list: ${guard.name}`, () => guard.run(modules));

test("the guards read the real folder: the page is there, and the list that names itself", () => {
	expect(["app.js", "index.html", "style.css", "worktodo.js", "worktodo.css", "i18n/worktodo.js"].filter((path) => !modules.web.has(path))).toEqual([]);
	expect(/worktodo/.test(modules.web.get("worktodo.js") ?? "")).toBe(true);
});

test("every colour of the list is a variable that the page has: the renewed page's, or today's behind it", () => {
	const page = new Set([...modules.web].filter(([name]) => name.endsWith(".css") && name !== "worktodo.css").flatMap(([, text]) => cssRules(text)).filter((rule) => rule.selector === ":root")
		.flatMap((rule) => [...rule.body.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]!)));
	const taken = [...modules.web.get("worktodo.css")!.matchAll(/(--wt-[\w-]+)\s*:\s*(var\(--(?!wt-)[^;]*)/g)]
		.map((match) => ({ name: match[1]!, from: [...match[2]!.matchAll(/var\((--[\w-]+)/g)].map((found) => found[1]!) }));
	expect(taken.length).toBeGreaterThan(0);
	expect(taken.filter(({ from }) => !from.some((name) => page.has(name))).map(({ name }) => name)).toEqual([]);
});

test("the page of the browser test is web/ in a folder of its own, with one more page that shows the list alone", () => {
	const alone = readFileSync(join(ROOT, "test/fixtures/work-todo-page/alone.html"), "utf8");
	const dir = buildWorkTodoPage();
	try {
		expect(readFileSync(join(dir, "work-todo.html"), "utf8")).toBe(alone);
		// Every file that page loads from the folder is there. theme.css is the renewed page's own to have or not.
		const loaded = [...alone.matchAll(/(?:href|from)\s*=?\s*"\/([^"]+)"/g)].map((match) => match[1]!).filter((path) => path !== "theme.css");
		expect(loaded.sort()).toEqual(["i18n.js", "i18n/worktodo.js", "style.css", "worktodo.css", "worktodo.js"]);
		expect(loaded.filter((path) => !existsSync(join(dir, path)))).toEqual([]);
		// web/ itself is as it was: the page of the list is in the copy only.
		expect(existsSync(join(ROOT, "web/work-todo.html"))).toBe(false);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

import { expect, test } from "bun:test";
import { join } from "node:path";
import { cssRules } from "./sendmode-web.guards.ts";
import { GUARDS, load } from "./worktodo-web.guards.ts";

// Work 5417268e: the to-do list of a work. The cases are in worktodo-web.guards.ts.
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

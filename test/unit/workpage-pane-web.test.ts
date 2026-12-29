import { expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import * as i18n from "../../web/i18n.js";
import * as insight from "../../web/insight.js";
import * as workpage from "../../web/workpage.js";
import type { WorkPagePane } from "../../web/workpage.js";
import { buildWorkTodoPage } from "../fixtures/work-todo-page/build.ts";
import { GUARDS } from "./workpage-pane-web.guards.ts";
import { Doc, load as loadList } from "./worktodo-web.guards.ts";

i18n.setLanguage("ko");

for (const guard of GUARDS) test(`workpage-pane-web guard: ${guard.name}`, () => guard.run({ workpage, insight, i18n }));

// Work 5417268e: the page of the browser test that joins the second tab to the to-do list of a work (test/fixtures/work-todo-page).
const ROOT = join(import.meta.dir, "../..");
const CONNECT = readFileSync(join(ROOT, "test/fixtures/work-todo-page/connect.js"), "utf8");

test("the page of the browser test is web/ with connect.js behind its app.js, as one module", () => {
	const app = readFileSync(join(ROOT, "web/app.js"), "utf8");
	const dir = buildWorkTodoPage();
	try {
		const built = readFileSync(join(dir, "app.js"), "utf8");
		expect(built).toBe(`${app}\n${CONNECT}`);
		// The two texts are one module: a name that both declare, or a broken line, does not parse.
		expect(() => new Bun.Transpiler({ loader: "js" }).scan(built)).not.toThrow();
		expect(readFileSync(join(dir, "index.html"), "utf8")).toBe(readFileSync(join(ROOT, "web/index.html"), "utf8"));
		// web/ itself is as it was: the list is connected in the copy only.
		expect(readFileSync(join(ROOT, "web/app.js"), "utf8")).toBe(app);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("connect.js gives a work's detail the list as its pane once the gateway says it has the feature, and closes the list when the pane is left", async () => {
	const list = await loadList(join(ROOT, "src"), ROOT);
	const doc = new Doc();
	const head = doc.createElement("head");
	const registered: unknown[] = [], sent: unknown[] = [], offered: (WorkPagePane | null)[] = [];
	const waits = new Set<(frame: object) => void>(), languages: (() => void)[] = [];
	const said = { language: "ko" as "en" | "ko" };
	const t = (key: string) => list.strings[said.language][key] ?? key;
	// The script is the end of app.js: what it imports is handed in, and the names of app.js it uses are stand-ins that note its calls.
	new Function("mountWorkTodo", "workTodoStrings", "registerStrings", "document", "t", "send", "onLanguageChange", "applyWaits", "side", CONNECT.replace(/^import .*$/gm, ""))(
		list.view.mountWorkTodo, list.strings, (strings: unknown) => registered.push(strings), { head, createElement: (tag: string) => doc.createElement(tag) }, t,
		(frame: unknown) => sent.push(frame) > 0, (listen: () => void) => languages.push(listen), waits, { work: { offer: (pane: WorkPagePane | null) => offered.push(pane) } });
	const frame = (value: object) => { for (const wait of waits) wait(value); };
	expect(registered).toEqual([list.strings]);
	expect(head.children.map((link) => [link.tag, Reflect.get(link, "rel"), Reflect.get(link, "href")])).toEqual([["link", "stylesheet", "/worktodo.css"]]);

	// The first frame of a connection: a gateway without the feature gives the detail no pane, one with it gives the list.
	frame({ type: "state.snapshot", conv: "*", data: {} });
	frame({ type: "state.snapshot", conv: "*", data: { workTodo: true } });
	expect(offered.map((pane) => pane === null)).toEqual([true, false]);
	const pane = offered[1]!;
	expect(pane.label()).toBe(list.strings.ko["worktodo.tab"]!);

	// The pane is mounted: the list asks the gateway for the work, and the gateway's frame of it is drawn.
	const host = doc.createElement("div");
	pane.mount(host as unknown as HTMLElement, "w1");
	expect(sent).toEqual([{ type: "work.todo.open", data: { workId: "w1" } }]);
	const todo = { type: "work.todo", conv: "work:w1", data: { workId: "w1", list: { phases: [{ name: "One", tasks: [{ text: "a task", status: "completed" }] }] } } };
	frame(todo);
	const states = () => host.querySelectorAll(".wt-state").map((state) => state.textContent);
	expect(states()).toEqual([list.strings.ko["worktodo.state.completed"]!]);
	said.language = "en";
	for (const listen of languages) listen();
	expect(states()).toEqual([list.strings.en["worktodo.state.completed"]!]);

	// The pane is left: the gateway is told to send no more, and a frame or a change of the language that comes later finds no list.
	pane.leave();
	expect(sent.slice(1)).toEqual([{ type: "work.todo.close", data: { workId: "w1" } }]);
	frame(todo);
	for (const listen of languages) listen();
	expect(sent.length).toBe(2);
});

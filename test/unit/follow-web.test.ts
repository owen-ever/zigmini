import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GUARDS, List, load } from "./follow-web.guards.ts";

// Bug 894 (work 52664c6d): the guard cases of web/follow.js on the shipped file, then the buttons of the page with it.

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));

/** The source from the first `start` up to the next `end` after it; both must exist. */
function between(source: string, start: string, end: string): string {
	const from = source.indexOf(start), to = source.indexOf(end, from + start.length);
	if (from < 0 || to < 0) throw new Error(`not in web/app.js: ${start} ... ${end}`);
	return source.slice(from, to);
}

/** The page's own scroll lines and button handlers over a list with the user's rows at 108 and 508. */
function buttons() {
	const app = readFileSync(join(ROOT, "web/app.js"), "utf8");
	const list = Object.assign(new List(), { querySelectorAll: () => [{ offsetTop: 108 }, { offsetTop: 508 }] });
	const control = () => ({ disabled: false, title: "", classList: { toggle() {} } });
	const nodes: Record<string, unknown> = { "nav-prev": control(), "nav-next": control() };
	const page = new Function("createFollow", "els", "$", "t", "loadOlder", "ResizeObserver", `${between(app, "const SCROLL_EDGE_PX", "// Bug 717: the texts")}
${between(app, "nav.prev.onclick = ", "/** `icon`:")}
return { nav, piece: () => scrollToBottom() };`)(
		modules.createFollow, { messages: list }, (id: string) => nodes[id], (key: string) => key, () => {}, class { observe() {} },
	) as { nav: { prev: { onclick(): void }; next: { onclick(): void; ondblclick(): void } }; piece(): void };
	/** A piece of an answer: the list is longer, then the page asks whether to follow. */
	return { list, ...page, piece() { list.scrollHeight += 100; page.piece(); } };
}

test("the button to the message before leaves the end of a chat whose answer still comes, and the pieces do not pull it back", () => {
	const { list, nav, piece } = buttons();
	nav.prev.onclick();
	expect(list.asked).toEqual([{ top: 500, behavior: "smooth" }]);
	for (const top of [598, 580, 540]) {
		list.step(top);
		piece();
		expect(list.scrollTop).toBe(top);
	}
	list.step(500);
	piece();
	expect(list.scrollTop).toBe(500);
});

test("the button down goes to the next message, and from the last one, or with a double click, to the end, where the chat follows again", () => {
	for (const press of ["onclick", "ondblclick"] as const) {
		const { list, nav, piece } = buttons();
		list.step(press === "onclick" ? 500 : 0);
		nav.next[press]();
		expect(list.asked).toEqual([{ top: 600, behavior: "smooth" }]);
		list.step(550);
		piece();
		expect(list.scrollTop).toBe(700);
		piece();
		expect(list.scrollTop).toBe(800);
	}
	const { list, nav } = buttons();
	list.step(0);
	nav.next.onclick();
	expect(list.asked).toEqual([{ top: 100, behavior: "smooth" }]);
});

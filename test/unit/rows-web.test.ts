import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cssRules, cssValue } from "./sendmode-web.guards.ts";
import { GUARDS, load } from "./rows-web.guards.ts";

// Work 52664c6d: the guard cases of web/rows.js on the shipped file.

const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));

test("a phone shows the picture in a heading where a wide page has it (improvement 936)", () => {
	const phone = cssRules(readFileSync(join(ROOT, "web/style.css"), "utf8")).filter((rule) => rule.at === "@media (max-width: 640px)");
	expect(phone.length).toBeGreaterThan(0);
	const says = (part: string, property: string) => phone.filter((rule) => rule.selector.includes(part) && cssValue(rule, property) !== "").map((rule) => rule.selector);
	// The picture, the room for it before the name, and the line that begins under it.
	expect([says(":not(.mine) > .avatar", "display"), says(":not(.mine) .msg-head", "padding-left"), says(".msg-body::before", "top")]).toEqual([[], [], []]);
});

test("on a phone the button that refers to a reply is no higher than its heading, and a finger gets 44px (improvement 936)", () => {
	const rules = cssRules(readFileSync(join(ROOT, "web/style.css"), "utf8"));
	const px = (selector: string, property: string, phone = true) => {
		const rule = rules.find((each) => each.selector === selector && (each.at === "@media (max-width: 640px)") === phone && cssValue(each, property) !== "");
		return rule === undefined ? [] : cssValue(rule, property).split(" ").map(parseFloat);
	};
	const button = ".msg:not(.mine) .msg-ref-btn", [height] = px(button, "min-height"), [heading] = px(".msg-head", "min-height", false);
	expect([height, px(button, "margin-block")]).toEqual([heading, []]);
	// The press around it starts inside the button's edge of 1px.
	expect(height! - 2 - 2 * px(`${button}::after`, "inset")[0]!).toBe(44);
});

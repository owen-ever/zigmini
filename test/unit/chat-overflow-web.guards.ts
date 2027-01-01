import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { cssDeclared, PHONE } from "../fixtures/web-page.ts";

// Mutation guard tests for bug 54 (the web chat column scrolled sideways because a markdown image kept its natural width).
// They take the stylesheet text as a parameter so the mutation run can execute them against a mutated copy of web/style.css.

export interface Guard {
	name: string;
	run(css: string): void;
}

/** Where no pointer can rest on a message, or too little room is left to wait for one. */
const UNPOINTED = "@media (hover: none), (max-width: 640px)";

/** The messages while the button to the bookmark shows. */
const BOOKMARKED = ".chat:has(.nav-mark:not([hidden])) .messages";

/** Declarations of every plain rule whose selector list names `selector`, later rules overriding earlier ones. */
export function declarations(css: string, selector: string): Record<string, string> {
	const out: Record<string, string> = {};
	const plain = css.replace(/\/\*[\s\S]*?\*\//g, "");
	for (const match of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
		const selectors = match[1]!.split(",").map((s) => s.trim());
		if (!selectors.includes(selector)) continue;
		for (const decl of match[2]!.split(";")) {
			const colon = decl.indexOf(":");
			if (colon > 0) out[decl.slice(0, colon).trim()] = decl.slice(colon + 1).trim();
		}
	}
	return out;
}

export const GUARDS: readonly Guard[] = [
	{ name: "markdown-image-shrinks-to-bubble", run: (css) => {
		const img = declarations(css, ".msg-text img");
		strictEqual(img["max-width"], "100%");
		strictEqual(img.height, "auto");
	} },
	{ name: "code-block-scrolls-inside-itself", run: (css) => {
		strictEqual(declarations(css, ".msg-text pre")["overflow-x"], "auto");
	} },
	{ name: "table-scrolls-inside-itself", run: (css) => {
		const table = declarations(css, ".msg-text table");
		strictEqual(table.display, "block");
		strictEqual(table["overflow-x"], "auto");
	} },
	{ name: "long-words-wrap", run: (css) => {
		strictEqual(declarations(css, "body")["overflow-wrap"], "anywhere");
	} },
	{ name: "chat-columns-can-shrink", run: (css) => {
		strictEqual(declarations(css, ".msg-body")["min-width"], "0");
		strictEqual(declarations(css, ".chat")["min-width"], "0");
	} },
	// The messages reach the edge of the composer (the renewed design), so the buttons lie over that edge: the lines of an answer end
	// before them, and at the end of the chat the last row stands above them.
	{ name: "nothing-to-read-lies-under-navigation-controls", run: (css) => {
		const phone = (selector: string, property: string) => cssDeclared(css, selector, property, PHONE) || cssDeclared(css, selector, property);
		const wide = (selector: string, property: string) => cssDeclared(css, selector, property);
		const px = (value: string) => Number.parseFloat(value);
		for (const [page, of, side, below] of [["a wide page", wide, wide(".messages", "padding").split(" ")[1]!, wide(".messages", "padding").split(" ")[2] ?? "0"], ["a phone", phone, phone(".messages", "padding-inline"), phone(".messages", "padding-bottom")]] as const) {
			const text = px(side) + px(of(".msg:not(.mine) .msg-text", "margin-right") || "0");
			const beside = px(of(".scroll-nav", "right")) + px(of(".nav-btn", "width"));
			ok(text >= beside, `${page}: the lines end ${text}px before the edge, the buttons take ${beside}px`);
			const stack = px(of(".scroll-nav", "bottom")) + 2 * px(of(".nav-btn", "height")) + px(of(".scroll-nav", "gap"));
			ok(px(below) >= stack, `${page}: ${below} below the last row, the buttons take ${stack}px`);
			// The way back to the bookmark (improvement 996) is a third button over them.
			const three = stack + px(of(".nav-btn", "height")) + px(of(".scroll-nav", "gap")), room = of(BOOKMARKED, "padding-bottom");
			ok(px(room) >= three, `${page}: ${room} below the last row, the three buttons take ${three}px`);
		}
	} },
	// A later row of an answer hides its heading until somebody points at the row, and the button to bookmark it stands in there (bug 1105).
	{ name: "the-bookmark-button-of-every-message-shows-without-a-pointer", run: (css) => {
		const heading = ".app:not(.picking-ref) .msg.follow:not(:hover, :has(:focus-visible)) .msg-head";
		for (const part of [".msg-mark-btn", ".msg.follow .msg-head"]) strictEqual(`${cssDeclared(css, part, "opacity")} ${cssDeclared(css, part, "opacity", UNPOINTED)}`, "0 1", part);
		// The rest of that heading would lie over the words.
		strictEqual(cssDeclared(css, heading, "background", UNPOINTED), "none");
		strictEqual(cssDeclared(css, `${heading} > :not(.msg-mark-btn)`, "visibility", UNPOINTED), "hidden");
		// Nor does it come when a finger presses the button, which then counts as pointing at the row.
		const touched = ".app:not(.picking-ref) .msg.follow:has(.msg-mark-btn:hover) .msg-head", finger = "@media (hover: none)";
		deepStrictEqual([cssDeclared(css, touched, "background", finger), cssDeclared(css, `${touched} > :not(.msg-mark-btn)`, "visibility", finger)], ["none", "hidden"]);
	} },
	{ name: "message-viewport-retains-bounded-vertical-scroll", run: (css) => {
		const messages = declarations(css, ".messages");
		strictEqual(messages["overflow-y"], "auto");
		strictEqual(messages["min-height"], "0");
		strictEqual(declarations(css, ".messages-wrap")["min-height"], "0");
	} },
];

/** The declarations of web/style.css that the mutation run changes, by rule selector. */
export const MUTATION_TARGETS: Record<string, readonly string[]> = {
	body: ["overflow-wrap"],
	".chat": ["min-width"],
	".msg-body": ["min-width"],
	".msg-text img": ["max-width", "height"],
	".msg-text pre": ["overflow-x"],
	".msg-text table": ["display", "overflow-x"],
	".messages": ["padding", "padding-bottom", "overflow-y", "min-height"],
	[BOOKMARKED]: ["padding-bottom"],
	".msg-mark-btn": ["opacity"],
	".msg.follow .msg-head": ["opacity"],
	".msg:not(.mine) .msg-text": ["margin-right"],
	".messages-wrap": ["min-height"],
};

import { ok, strictEqual } from "node:assert/strict";

// Mutation guard tests for bug 54 (the web chat column scrolled sideways because a markdown image kept its natural width).
// They take the stylesheet text as a parameter so the mutation run can execute them against a mutated copy of web/style.css.

export interface Guard {
	name: string;
	run(css: string): void;
}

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
	{ name: "message-viewport-ends-before-navigation-controls", run: (css) => {
		const messages = declarations(css, ".messages");
		const nav = declarations(css, ".scroll-nav");
		const button = declarations(css, ".nav-btn");
		const gutter = Number.parseFloat(messages["margin-right"] ?? "0");
		const occupied = Number.parseFloat(nav.right ?? "") + Number.parseFloat(button.width ?? "");
		ok(gutter >= occupied, `message viewport gutter ${gutter}px overlaps navigation occupying ${occupied}px`);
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
	".messages": ["margin-right", "overflow-y", "min-height"],
	".messages-wrap": ["min-height"],
};

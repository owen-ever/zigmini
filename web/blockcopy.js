import strings from "./i18n/blockcopy.js";
import { registerStrings, t } from "./i18n.js";

// A copy button on every code block and every quote of a chat message. An agent writes text to pass on as a quote and a
// command as a code block, and selecting a long one by hand is slow, on a phone most of all.

registerStrings(strings);

const MARK = "data-copy-block";

/**
 * [markdown] (the vendored Marked) with rules that mark each code block and each outermost quote, and `texts`, the source
 * text behind each mark. The source is what the button copies: a code block without its fence and language, a quote without
 * its `>`, so its numbers, lists and blank lines stay. A code block inside a quote keeps its fence in the quote's text and
 * has a button of its own. A quote inside a quote has none: the outer text holds it with its own `>`, which tells the reader
 * whose words they are. The marks carry a random key, so HTML written in a message cannot tie a button to another text.
 */
export function copyableMarkdown(markdown) {
	const { code, blockquote } = markdown.Renderer.prototype;
	const key = Math.random().toString(36).slice(2);
	const texts = new Map();
	let depth = 0;
	const mark = (html, text) => {
		if (text.trim() === "") return html;
		const id = `${key}-${texts.size}`;
		texts.set(id, text);
		return html.replace(/^<\w+/, `$& ${MARK}="${id}"`);
	};
	const renderer = {
		// Marked leaves the line break that ends an indented block in its text. Pasted into a terminal it would run the command.
		code(token) { return mark(code.call(this, token), token.codeBlockStyle === "indented" ? token.text.replace(/\n+$/, "") : token.text); },
		blockquote(token) {
			depth++;
			const html = blockquote.call(this, token);
			depth--;
			return depth === 0 ? mark(html, token.text) : html;
		},
	};
	class Marked extends markdown.Marked {
		constructor(options) {
			super(options);
			this.use({ renderer });
		}
	}
	return { markdown: { Marked }, texts };
}

/** Gives each block that [copyableMarkdown] marked in [el] its button; a press hands the block's source text to [copy]. */
export function addCopyButtons(el, texts, copy) {
	const doc = el.ownerDocument;
	for (const block of el.querySelectorAll(`[${MARK}]`)) {
		const text = texts.get(block.getAttribute(MARK));
		block.removeAttribute(MARK);
		if (text === undefined) continue;
		const quote = block.localName === "blockquote";
		const name = quote ? "blockcopy.quote" : "blockcopy.code";
		const button = doc.createElement("button");
		button.type = "button";
		button.className = "block-copy";
		button.textContent = t("blockcopy.copy");
		button.setAttribute("data-i18n", "blockcopy.copy");
		button.setAttribute("aria-label", t(name));
		button.setAttribute("data-i18n-attr", `aria-label:${name}`);
		button.onclick = () => copy(text);
		if (quote) {
			block.prepend(button);
			continue;
		}
		// The code scrolls sideways in its own box, so the button needs a box around both to stand still.
		const box = doc.createElement("div");
		box.className = "code-block";
		block.replaceWith(box);
		box.append(button, block);
	}
}

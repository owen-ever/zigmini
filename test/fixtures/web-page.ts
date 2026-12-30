import { cssRules, cssValue } from "../unit/sendmode-web.guards.ts";

// What the web tests read from web/index.html and the stylesheets as text: the value a rule gives a control, and the pane of
// the settings that holds a section.

/** The at-rule of a phone's width in web/style.css. */
export const PHONE = "@media (max-width: 640px)";

/** The selectors of a rule, with the list of one outer `:is(...)` taken apart; a comma inside other brackets divides nothing. */
function selectors(list: string): string[] {
	const text = /^:is\(([^()]*(?:\([^()]*\)[^()]*)*)\)$/.exec(list)?.[1] ?? list;
	const out: string[] = [];
	let depth = 0, from = 0;
	for (let i = 0; i <= text.length; i++) {
		if (text[i] === "(") depth++;
		else if (text[i] === ")") depth--;
		else if (i === text.length || (text[i] === "," && depth === 0)) {
			out.push(text.slice(from, i).trim());
			from = i + 1;
		}
	}
	return out;
}

/** The value the last rule that names exactly `selector` gives `property`, inside the at-rule `at` ("" at the top level); "" when none does. */
export function cssDeclared(css: string, selector: string, property: string, at = ""): string {
	let value = "";
	for (const rule of cssRules(css)) if (rule.at === at && selectors(rule.selector).includes(selector)) value = cssValue(rule, property) || value;
	return value;
}

/** A section of the settings page and the pane it stands in; a section without a pane that the list of panes offers cannot be reached. */
export function settingsSection(html: string, id: string): { readonly pane: string; readonly markup: string } {
	const start = html.search(new RegExp(`<section [^>]*\\bid="${id}"`));
	const markup = html.slice(start, html.indexOf("</section>", start));
	const pane = /^<section class="settings-section"[^>]* data-pane="([^"]+)"/.exec(markup)?.[1];
	if (start < 0 || pane === undefined || !html.includes(`data-show-pane="${pane}"`)) throw new Error(`settings_section_unreachable:${id}`);
	return { pane, markup };
}

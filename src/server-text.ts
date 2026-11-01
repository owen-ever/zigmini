import type { Language } from "./cli/messages.ts";
import { DEFAULT_UI_LANGUAGE } from "./ui-language.ts";

/**
 * Fixed text the gateway server writes for people (HTTP `message` fields, chat notices and errors, notifications,
 * gateway-answered commands), in English and Korean (improvement 253). The language is the gateway-wide UI language
 * (the install home's `language` file, src/ui-language.ts); main.ts sets the source once at startup. Machine values
 * (`error`/`code` fields, event types) never go through here. Text is chosen when it is made: a notice already stored
 * in the chat history keeps the language it was made in.
 */

export type { Language };
export type Text = Readonly<Record<Language, string>>;

let source: () => Language = () => DEFAULT_UI_LANGUAGE;

/** main.ts: read the saved UI language each time text is made. Tests set a fixed language and restore it after. */
export function setServerLanguage(next: () => Language): void {
	source = next;
}

export function serverLanguage(): Language {
	return source();
}

/** The text in `lang`, with each `{name}` replaced by `values[name]`; an unknown placeholder stays as written. */
export function textIn(lang: Language, text: Text, values: Readonly<Record<string, string | number>> = {}): string {
	return text[lang].replace(/\{(\w+)\}/g, (placeholder, name: string) => Object.hasOwn(values, name) ? String(values[name]) : placeholder);
}

export function say(text: Text, values: Readonly<Record<string, string | number>> = {}): string {
	return textIn(source(), text, values);
}

/** True when `value` is the text in any language (for a reader that must recognize text made earlier or elsewhere). */
export function isTextOf(value: string, text: Text): boolean {
	return value === text.en || value === text.ko;
}

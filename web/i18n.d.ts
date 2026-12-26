export type UiLanguage = "en" | "ko";
export type Strings = Readonly<Record<string, string>>;
export type Dictionary = { readonly en: Strings; readonly ko: Strings };
export type I18nElement = {
	getAttribute(name: string): string | null;
	setAttribute(name: string, value: string): void;
	textContent: string | null;
};
export type I18nRoot = {
	querySelectorAll(selector: string): Iterable<I18nElement>;
	matches?(selector: string): boolean;
};
export const UI_LANGUAGES: readonly UiLanguage[];
export function isUiLanguage(value: unknown): value is UiLanguage;
export function registerStrings(dict: Partial<Dictionary>): void;
export function getLanguage(): UiLanguage;
export function setWindows(on: boolean): boolean;
export function onWindows(): boolean;
export function subjectName(name: string, lang?: string): string;
/** A sentence the gateway sends in every UI language, such as the `unsupported` field of a settings answer. */
export type Sentence = Readonly<Record<UiLanguage, string>>;
export function sentenceOf(text: unknown): string | null;
export function t(key: string, params?: Readonly<Record<string, string | number>>): string;
export function applyI18n(root?: I18nRoot | null): void;
export function setLanguage(lang: unknown, doc?: (I18nRoot & { documentElement?: { lang: string } }) | null): boolean;
export function onLanguageChange(fn: (lang: UiLanguage) => void): () => boolean;

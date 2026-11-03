// The owner's profile nickname and the agent's (gateway main) name, kept in the gateway settings so every web browser,
// the phone and the main session see the same names. The web (web/profile.js) applies the same rules for its local cache.
import { isTextOf, say, type Text } from "./server-text.ts";
import type { Store } from "./store.ts";

export const NICKNAME_SETTING = "profile.nickname";
/**
 * Built-in default names. The nickname default follows the saved UI language; a stored built-in nickname of either
 * language reads as the current one. The agent name is not translated (bug 271): fixAgentName stores the default once
 * at startup and every saved agent name, "Zig" and "지그" included, stays as written in every language.
 */
export const NICKNAME_DEFAULT: Text = { en: "Me", ko: "나" };
export const NICKNAME_MAX = 20;

export const AGENT_NAME_SETTING = "profile.agentName";
export const AGENT_NAME_DEFAULT: Text = { en: "Zig", ko: "지그" };
/** Display-width units: Hangul, CJK and full-width characters count 2, ASCII and half-width characters 1. */
export const AGENT_NAME_WIDTH = 20;

export interface Profile {
	readonly nickname: string;
	readonly agentName: string;
}

export type ProfileError = "nickname_required" | "agent_name_required" | "agent_name_too_long";
export type ProfileSave = { readonly profile: Profile } | { readonly error: ProfileError };

/** The nickname default in the current UI language. */
export function defaultNickname(): string {
	return say(NICKNAME_DEFAULT);
}

/** The agent name default in the current UI language. */
export function defaultAgentName(): string {
	return say(AGENT_NAME_DEFAULT);
}

/** The user's own nickname: whitespace collapsed and trimmed, at most NICKNAME_MAX characters; "" for blank or a built-in default. */
function ownNickname(value: string): string {
	const name = [...value.replace(/\s+/g, " ").trim()].slice(0, NICKNAME_MAX).join("");
	return isTextOf(name, NICKNAME_DEFAULT) ? "" : name;
}

/** The agent name as saved: whitespace collapsed and trimmed; "" for blank. */
function ownAgentName(value: string): string {
	return value.replace(/\s+/g, " ").trim();
}

/** The nickname to show: the user's own, else the current language's default. */
export function normalizeNickname(value: string): string {
	return ownNickname(value) || defaultNickname();
}

/** True for a code point shown two columns wide: Hangul, CJK, full-width forms and wide emoji. */
export function isWide(code: number): boolean {
	return (code >= 0x1100 && code <= 0x115f) || (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
		(code >= 0xa960 && code <= 0xa97f) || (code >= 0xac00 && code <= 0xd7a3) || (code >= 0xf900 && code <= 0xfaff) ||
		(code >= 0xfe30 && code <= 0xfe4f) || (code >= 0xff00 && code <= 0xff60) || (code >= 0xffe0 && code <= 0xffe6) ||
		(code >= 0x1f300 && code <= 0x1f64f) || (code >= 0x1f900 && code <= 0x1f9ff) || (code >= 0x20000 && code <= 0x3fffd);
}

/** Display width of the text, not its bytes: "지그" = 4, "Zig" = 3. */
export function displayWidth(text: string): number {
	let width = 0;
	for (const ch of text) width += isWide(ch.codePointAt(0)!) ? 2 : 1;
	return width;
}

export function normalizeAgentName(value: string): string {
	return ownAgentName(value) || defaultAgentName();
}

function storedAgentName(value: string | null): string {
	const name = ownAgentName(value ?? "");
	return name && displayWidth(name) <= AGENT_NAME_WIDTH ? name : defaultAgentName();
}

export function readProfile(store: Pick<Store, "getSetting">): Profile {
	return {
		nickname: normalizeNickname(store.getSetting(NICKNAME_SETTING) ?? ""),
		agentName: storedAgentName(store.getSetting(AGENT_NAME_SETTING)),
	};
}

/**
 * Saves the `nickname` and/or `agentName` of a PUT body and returns the whole profile. Nothing is written unless every
 * given field is valid. A body with neither field is `nickname_required`, the error older clients already know.
 */
/** Gateway startup: an install without a saved agent name stores the default of the current language once. */
export function fixAgentName(store: Pick<Store, "getSetting" | "setSetting">): void {
	if (!ownAgentName(store.getSetting(AGENT_NAME_SETTING) ?? "")) store.setSetting(AGENT_NAME_SETTING, defaultAgentName());
}

export function saveProfile(store: Pick<Store, "getSetting" | "setSetting">, body: unknown): ProfileSave {
	if (typeof body !== "object" || body === null) return { error: "nickname_required" };
	const { nickname, agentName } = body as { nickname?: unknown; agentName?: unknown };
	if (nickname === undefined && agentName === undefined) return { error: "nickname_required" };
	if (nickname !== undefined && typeof nickname !== "string") return { error: "nickname_required" };
	if (agentName !== undefined && typeof agentName !== "string") return { error: "agent_name_required" };
	const name = agentName === undefined ? undefined : normalizeAgentName(agentName);
	if (name !== undefined && displayWidth(name) > AGENT_NAME_WIDTH) return { error: "agent_name_too_long" };
	if (nickname !== undefined) store.setSetting(NICKNAME_SETTING, ownNickname(nickname));
	if (name !== undefined) store.setSetting(AGENT_NAME_SETTING, name);
	return { profile: readProfile(store) };
}

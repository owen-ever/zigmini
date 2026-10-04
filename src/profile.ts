// The owner's profile nickname, kept in the gateway settings so every web browser shows the same name. The web
// (web/profile.js) applies the same rules for its local cache.
import type { Store } from "./store.ts";

export const NICKNAME_SETTING = "profile.nickname";
export const DEFAULT_NICKNAME = "redacted";
export const NICKNAME_MAX = 20;

export interface Profile {
	readonly nickname: string;
}

/** Whitespace collapsed and trimmed, at most NICKNAME_MAX characters; blank becomes the default. */
export function normalizeNickname(value: string): string {
	const name = value.replace(/\s+/g, " ").trim();
	return name ? [...name].slice(0, NICKNAME_MAX).join("") : DEFAULT_NICKNAME;
}

export function readProfile(store: Pick<Store, "getSetting">): Profile {
	return { nickname: normalizeNickname(store.getSetting(NICKNAME_SETTING) ?? "") };
}

/** Saves the `nickname` of a PUT body; null when the body has no string nickname. */
export function saveProfile(store: Pick<Store, "setSetting">, body: unknown): Profile | null {
	if (typeof body !== "object" || body === null || typeof (body as { nickname?: unknown }).nickname !== "string") return null;
	const nickname = normalizeNickname((body as { nickname: string }).nickname);
	store.setSetting(NICKNAME_SETTING, nickname);
	return { nickname };
}

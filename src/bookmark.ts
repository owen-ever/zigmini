import type { Store } from "./store.ts";

/**
 * Improvement 996: the one message of main's chat the user marked, to come back to it after other messages have pushed it away. It is the
 * message's event seq. The gateway keeps it, so the web page and the app show the same one.
 */
export const BOOKMARK_PATH = "/api/bookmark";
/** Live event (conv "*") with the bookmark as it is now. state.snapshot carries the same seq as `bookmark`. */
export const BOOKMARK_UPDATED = "bookmark.updated";
const SETTING = "chat.bookmark";

export interface Bookmark {
	/** null: nothing is marked. */
	readonly seq: number | null;
}

export type BookmarkSaved = Bookmark | { readonly error: "invalid_bookmark"; readonly status: 400 } | { readonly error: "unknown_message"; readonly status: 404 };

export function readBookmark(store: Pick<Store, "getSetting">): number | null {
	const saved = store.getSetting(SETTING);
	return saved === null ? null : Number(saved);
}

/** Marks the message `{ seq }` in place of the one before, or takes the mark away with `{ seq: null }`. */
export function saveBookmark(store: Pick<Store, "setSetting" | "deleteSetting" | "getEvent">, body: unknown): BookmarkSaved {
	const seq = typeof body === "object" && body !== null && "seq" in body ? body.seq : undefined;
	if (seq === null) {
		store.deleteSetting(SETTING);
		return { seq };
	}
	if (typeof seq !== "number" || !Number.isSafeInteger(seq)) return { error: "invalid_bookmark", status: 400 };
	const event = store.getEvent(seq);
	// What the clients offer it on: a message of the user or a finished answer, in main's chat alone.
	if (event?.conv !== "main" || (event.type !== "message.user" && event.type !== "message.final")) return { error: "unknown_message", status: 404 };
	store.setSetting(SETTING, String(seq));
	return { seq };
}

import type { Store } from "./store.ts";

/**
 * Improvement 996: the one message of main's chat the user marked, to come back to it after other messages have pushed it away. It is the
 * message's event seq. The gateway keeps it, so the web page and the app show the same one.
 */
export const BOOKMARK_PATH = "/api/bookmark";
/** Live event (conv "*") with the bookmark as it is now. state.snapshot carries the same (bookmarkSnapshot). */
export const BOOKMARK_UPDATED = "bookmark.updated";
const SETTING = "chat.bookmark";

/**
 * At most one of the two is set; both null: nothing is marked. An app from before bug 1105 reads `seq` alone and can't show a mark on a
 * notice. It would page through the whole history for it, so a marked notice is no bookmark there. And an app that finds no `notice` at
 * all knows that the gateway is too old to take one.
 */
export interface Bookmark {
	/** The message of the user or the answer that is marked. */
	readonly seq: number | null;
	/** The notice before longer work (message.precomment) that is marked. */
	readonly notice: number | null;
}

export type BookmarkSaved = Bookmark | { readonly error: "invalid_bookmark"; readonly status: 400 } | { readonly error: "unknown_message"; readonly status: 404 };

export function readBookmark(store: Pick<Store, "getSetting" | "getEvent">): Bookmark {
	const saved = store.getSetting(SETTING);
	return saved === null ? { seq: null, notice: null } : bookmarkOn(Number(saved), store.getEvent(Number(saved))?.type);
}

/** What state.snapshot says of the bookmark. */
export function bookmarkSnapshot(store: Pick<Store, "getSetting" | "getEvent">) {
	const { seq, notice } = readBookmark(store);
	return { bookmark: seq, bookmarkNotice: notice };
}

function bookmarkOn(seq: number, type: string | undefined): Bookmark {
	return type === "message.precomment" ? { seq: null, notice: seq } : { seq, notice: null };
}

/** Marks the message `{ seq }` in place of the one before, or takes the mark away with `{ seq: null }`. */
export function saveBookmark(store: Pick<Store, "setSetting" | "deleteSetting" | "getEvent">, body: unknown): BookmarkSaved {
	const seq = typeof body === "object" && body !== null && "seq" in body ? body.seq : undefined;
	if (seq === null) {
		store.deleteSetting(SETTING);
		return { seq, notice: null };
	}
	if (typeof seq !== "number" || !Number.isSafeInteger(seq)) return { error: "invalid_bookmark", status: 400 };
	const event = store.getEvent(seq);
	// What the clients offer it on: what the user or main said in main's chat, a finished answer and a notice before longer work alike.
	if (event?.conv !== "main" || (event.type !== "message.user" && event.type !== "message.final" && event.type !== "message.precomment")) return { error: "unknown_message", status: 404 };
	store.setSetting(SETTING, String(seq));
	return bookmarkOn(seq, event.type);
}

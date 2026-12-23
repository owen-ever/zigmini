import { OmoCommandError, type OmoClient } from "./client.ts";

/**
 * Bug 573: the engine refuses an unpaged `get_entries` answer over 48 MiB ("The session history is larger than one answer can
 * carry"), so a long work could not report. Every session read of the work router goes through these two paged walks.
 * Bug 714: so does every read of the Hub's history ledger and of the collaboration call check; no caller asks for an unpaged answer.
 */
export const PAGE_BYTES = 4 * 1024 * 1024;
/** The first page from the end: what a report or stall check looks for is almost always among the newest entries. */
export const FIRST_TAIL_PAGE_BYTES = 256 * 1024;
/** The most a read from the end asks for before it gives up ("not found"); pages grow from the first page up to PAGE_BYTES. */
export const TAIL_READ_BYTES = 32 * 1024 * 1024;

type Rpc = Pick<OmoClient, "command">;
interface Page<E> { entries: E[]; leafId?: string | null; hasMore?: boolean; nextSince?: string; next_before?: string }

export function entryNotFound(error: unknown): boolean {
	return error instanceof OmoCommandError && error.code.startsWith("Entry not found");
}

/**
 * The entries after `since` (from the first entry when null), in append order, read forward page by page, with the leaf the
 * last page reported. Each page starts after the last entry of the page before, so an entry appended during the walk is read
 * once, by a later page. Null when `live()` turns false between pages. An unknown `since` throws the engine's "Entry not
 * found" refusal.
 */
export async function readHistory<E>(omo: Rpc, sessionId: string, since: string | null, live: () => boolean): Promise<{ entries: E[]; leafId: string | null } | null> {
	const entries: E[] = [];
	let cursor = since;
	for (;;) {
		if (!live()) return null;
		const page = await omo.command<Page<E>>("get_entries", { sessionId, maxBytes: PAGE_BYTES, ...(cursor === null ? {} : { since: cursor }) });
		for (const entry of page.entries) entries.push(entry);
		if (page.hasMore !== true || !page.nextSince) return { entries, leafId: page.leafId ?? null };
		cursor = page.nextSince;
	}
}

/** The entries of `readHistory` alone. */
export async function readForward<E>(omo: Rpc, sessionId: string, since: string | null, live: () => boolean): Promise<E[] | null> {
	return (await readHistory<E>(omo, sessionId, since, live))?.entries ?? null;
}

/** How a read from the end stopped: `visit` had enough, the first entry was read, or TAIL_READ_BYTES was asked for. */
export type TailRead = "enough" | "start" | "limit";

/**
 * Pages from the newest entry back, each in append order, newest page first. Stops when `visit` returns true, at the first
 * entry, or once the pages asked for reach `limitBytes`. Null when `live()` turns false between pages. The caller keeps what it
 * needs from each page, so a long history is never held whole. `visit` also gets the leaf its page reported.
 */
export async function readBackward<E>(omo: Rpc, sessionId: string, visit: (page: readonly E[], leafId: string | null) => boolean, live: () => boolean,
	limitBytes = TAIL_READ_BYTES): Promise<TailRead | null> {
	let before: string | undefined;
	let asked = 0;
	let pageBytes = FIRST_TAIL_PAGE_BYTES;
	for (;;) {
		if (!live()) return null;
		const page = await omo.command<Page<E>>("get_entries", { sessionId, tail: Number.MAX_SAFE_INTEGER, maxBytes: pageBytes, ...(before === undefined ? {} : { before }) });
		asked += pageBytes;
		if (visit(page.entries, page.leafId ?? null)) return "enough";
		if (page.hasMore !== true || !page.next_before) return "start";
		if (asked >= limitBytes) return "limit";
		before = page.next_before;
		pageBytes = Math.min(pageBytes * 2, PAGE_BYTES, limitBytes - asked);
	}
}

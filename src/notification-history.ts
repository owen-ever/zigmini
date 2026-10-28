import { open, stat } from "node:fs/promises";
import { nativeReplyEntry, type NativeReplyEntry } from "./reply-notifications.ts";

/**
 * Read only the owned native JSONL, never the disposable resident blobs or an opened native session.
 * The byte snapshot is finite; memory is bounded by a chunk plus the largest JSONL record, not the history.
 */
export async function notificationHistory(
	path: string,
	visit: (entry: NativeReplyEntry) => void,
	baseline = false,
): Promise<void> {
	let file;
	try { file = await open(path, "r"); }
	catch (error) {
		// Native buffers setup-only sessions until the first user/assistant message.
		if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
		throw error;
	}
	try {
		const snapshot = await file.stat();
		const chunk = Buffer.alloc(64 * 1024);
		const decoder = new TextDecoder("utf-8", { fatal: true });
		let offset = 0;
		let tail = "";
		let header = false;
		while (offset < snapshot.size) {
			const { bytesRead } = await file.read(chunk, 0, Math.min(chunk.length, snapshot.size - offset), offset);
			if (bytesRead === 0) throw new Error("reply_history_truncated");
			offset += bytesRead;
			tail += decoder.decode(chunk.subarray(0, bytesRead), { stream: true });
			let newline: number;
			while ((newline = tail.indexOf("\n")) !== -1) {
				const line = tail.slice(0, newline);
				tail = tail.slice(newline + 1);
				const value: unknown = JSON.parse(line);
				const entry = nativeReplyEntry(value);
				if (!entry) throw new Error("reply_history_invalid_entry");
				if (!header) {
					if (entry.type !== "session") throw new Error("reply_history_invalid_header");
					header = true;
				} else {
					if (entry.type === "session") throw new Error("reply_history_duplicate_header");
					visit(baseline ? { id: entry.id, type: entry.type } : entry);
				}
			}
		}
		tail += decoder.decode();
		if (!header || tail.length !== 0) throw new Error("reply_history_incomplete");
		const current = await stat(path);
		if (current.dev !== snapshot.dev || current.ino !== snapshot.ino || current.size < snapshot.size ||
			(current.size === snapshot.size && current.mtimeMs !== snapshot.mtimeMs)) throw new Error("reply_history_replaced");
	} finally {
		await file.close();
	}
}

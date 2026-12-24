import { appendFileSync, readFileSync } from "node:fs";

/**
 * Gives a parked session a last state the engine cannot read. Since senpi 2026.12.23-4 a new engine opens a parked session by itself only
 * when the session has work to resume or its records do not prove it idle (senpi#7609); an idle one waits for its client. Call it
 * after the engine that parked the session has exited.
 */
export function leaveUnclassified(sessionPath: string): void {
	const entries = readFileSync(sessionPath, "utf8").trimEnd().split("\n").map((line) => JSON.parse(line) as { readonly id: string });
	appendFileSync(sessionPath, `${JSON.stringify({ type: "custom", id: crypto.randomUUID().slice(0, 8), parentId: entries.at(-1)!.id,
		timestamp: new Date().toISOString(), customType: "session-lifecycle", data: { sessionId: entries[0]!.id } })}\n`);
}

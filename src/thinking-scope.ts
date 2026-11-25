import { readFileSync } from "node:fs";

/**
 * Bug 369: the thinking level of a gateway conversation belongs to that conversation only.
 *
 * - The bridge starts the engine host with this variable. The patched engine (omo-5.1.51-thinking-scope.patch) then
 *   never reads or writes the per-model thinking memory that every OMO process on this Mac shares (state.json), and a
 *   model switch keeps the session's own level.
 * - A new session file of an existing conversation (main rotation) starts at the level the old session had.
 * - A new work session starts at the level its main conversation had when the work was created.
 */
export const THINKING_SCOPE_ENV = { ZGW_THINKING_SCOPE: "session" } as const;

/** The level a session asked for: the requested level of a clamped selection, else the applied level. */
export function requestedThinkingLevel(state: { readonly thinkingLevel?: unknown; readonly thinkingSelection?: unknown }): string | null {
	const selection = state.thinkingSelection;
	if (typeof selection === "object" && selection !== null) {
		const requested = (selection as { requested?: unknown }).requested;
		if (typeof requested === "string" && requested) return requested;
		const level = (selection as { level?: unknown }).level;
		if (typeof level === "string" && level) return level;
	}
	return typeof state.thinkingLevel === "string" && state.thinkingLevel ? state.thinkingLevel : null;
}

/**
 * Bug 432: the level a live session belongs at, read from its engine state (`get_state`) and its session file.
 *
 * A model fallback (for example Opus 5.5 to the chain rung `claude-fable-5-2:medium`) runs the turn at the rung's own
 * level. The engine applies that level without a selection (`thinkingLevelSource` "fallback") and never records it in
 * the session file, and its own session level stays as it was. So the live level then is the rung's, and the session's
 * level is the last one its file recorded (the level the engine itself restores when it reopens the file).
 */
export function sessionThinkingLevel(state: { readonly thinkingLevel?: unknown; readonly thinkingSelection?: unknown;
	readonly thinkingLevelSource?: unknown }, sessionPath: string): string | null {
	return state.thinkingLevelSource === "fallback" ? sessionFileThinkingLevel(sessionPath) : requestedThinkingLevel(state);
}

/** The last thinking level recorded in a session file, or null when the file or a level entry is missing. */
export function sessionFileThinkingLevel(path: string | null): string | null {
	if (!path) return null;
	let text: string;
	try {
		text = readFileSync(path, "utf8");
	} catch {
		return null;
	}
	const lines = text.split("\n");
	for (let index = lines.length - 1; index >= 0; index--) {
		const line = lines[index]!;
		if (!line.includes("\"thinking_level_change\"")) continue;
		try {
			const entry = JSON.parse(line) as { type?: unknown; thinkingLevel?: unknown; thinkingSelection?: unknown };
			if (entry.type !== "thinking_level_change") continue;
			const level = requestedThinkingLevel(entry);
			if (level) return level;
		} catch {
			// A torn last line of a live file is not a level record; keep looking further up.
		}
	}
	return null;
}

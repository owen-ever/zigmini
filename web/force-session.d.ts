/** One background item of the gateway's preview. */
export interface ForcePreviewItem { readonly id: string; readonly label?: string; readonly startedAt?: string }

/** `data` of a `conversation.force.preview` frame: what holds a plain new session now, and what a forced session change would move and stop. */
export interface ForcePreview {
	/** false: an agent conversation, the engine is not ready, or maintenance runs. */
	readonly available: boolean;
	readonly reason: "agent" | "engine_not_ready" | "maintenance" | null;
	readonly scheduled: { readonly requestedAt: string; readonly waitUntil: string | null } | null;
	readonly turnRunning: boolean;
	readonly dialogs: number;
	readonly questions: number;
	/** Why a plain new session is held now: the gateway's kinds, in its order. Empty: it goes through. */
	readonly blockers: readonly string[];
	/** The cap the gateway waits for background items. */
	readonly waitMs: number;
	readonly carry: {
		readonly works: number;
		readonly decisions: number;
		readonly goal: { readonly objective: string; readonly status: string } | null;
		readonly todos: readonly { readonly phase: string; readonly content: string; readonly status: string }[];
		readonly children: readonly ForcePreviewItem[];
	};
	readonly cut: {
		readonly cells: readonly ForcePreviewItem[];
		readonly terminals: readonly ForcePreviewItem[];
		readonly monitors: readonly ForcePreviewItem[];
		readonly tools: readonly { readonly id: string; readonly name: string; readonly args: string }[];
		readonly inProcess: readonly ForcePreviewItem[];
		readonly other: readonly ForcePreviewItem[];
	};
	readonly unknown: readonly string[];
}

/** `data` of a live `session.force` frame (broadcast, never stored). */
export interface ForceFrame {
	readonly state: "scheduled" | "waiting" | "done" | "failed";
	readonly requestedAt: string;
	readonly waitUntil?: string;
	readonly waiting?: readonly string[];
	readonly message?: string;
}

/** One line or note of the card; `id` names what it says ("main_turn", "holds", "cells", "wait"). */
export interface ForceCardLine { readonly id: string; readonly text: string }
/** One titled group of the card; "held" says why a plain new session waits. Only "cut" carries notes: the wait note ("wait") and the unread state ("unknown"). */
export interface ForceCardSection {
	readonly id: "held" | "when" | "carry" | "cut";
	readonly title: string;
	readonly lines: readonly ForceCardLine[];
	readonly notes: readonly ForceCardLine[];
}
export interface ForceCardButton { readonly id: "confirm" | "cancel"; readonly label: string }
/** What app.js draws: the card of a held session, or an unavailable card with no intro and no sections, only `unavailableReason` (null when the gateway named none) and cancel. */
export interface ForceCard {
	readonly available: boolean;
	readonly title: string;
	readonly intro: string | null;
	readonly unavailableReason: string | null;
	readonly sections: readonly ForceCardSection[];
	readonly buttons: readonly ForceCardButton[];
}

/** The card for a preview frame's `data`, read tolerantly, or null when nothing holds a plain new session; `formatTime` shows an ISO time in the page's local time. */
export function forceCard(data: unknown, formatTime: (iso: string) => string): ForceCard | null;
/** The header status line for a session.force frame's `data`, or null when the line is cleared. */
export function forceStatus(data: unknown, formatTime: (iso: string) => string): string | null;
/** Whether an error frame's `data` says that the gateway held a plain new session (code `turn_running` or `rotation_held`). */
export function rotationHeld(data: unknown): boolean;

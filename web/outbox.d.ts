export const RECEIPT_MS: number;
/** The storage key of a waiting text is this and its submissionId. */
export const OUTBOX_PREFIX: string;
/** "sending": waits for its receipt; "failed": the gateway refused it; "unknown": it left, and nobody can say whether it arrived. */
export type OutboxState = "sending" | "failed" | "unknown";
export type OutboxData = { readonly text: string; readonly images?: readonly string[]; readonly references?: readonly number[]; readonly mode?: string };
export type OutboxEntry = { readonly id: string; readonly conv: string; readonly data: OutboxData; readonly at: number; readonly state: OutboxState };
export type OutboxFrame = { type: "input.text"; conv: string; data: OutboxData & { submissionId?: string } };
export type OutboxPage<Timer = unknown> = {
	/** Hands a frame to the socket; false when the socket is not open. */
	transmit(frame: OutboxFrame): boolean;
	/** Closes the socket, so that the page connects again. */
	drop(): void;
	/** Whether the open conversation is `conv` and still has to draw its stored message `seq`. */
	undrawn(conv: string, seq: number): boolean;
	/** The entries or their states changed. */
	changed(): void;
	/** localStorage: it keeps the waiting texts over a reload. */
	readonly storage: Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;
	id(): string;
	now(): number;
	setTimer(fn: () => void, ms: number): Timer;
	clearTimer(timer: Timer | null): void;
};
export type Outbox = {
	add(conv: string, data: OutboxData): boolean;
	receive(event: { readonly type: string; readonly data?: any }): void;
	disconnect(): void;
	retry(id: string): void;
	remove(id: string): void;
	entries(conv: string): readonly OutboxEntry[];
};
export function createOutbox<Timer>(page: OutboxPage<Timer>): Outbox;

export type WorkChatDelivery = "waiting" | "sent" | "refused" | "unknown";
export type WorkChatRow =
	/** `messageId`: the id a page sent this text under. */
	| { id: string; at: string; type: "user"; seq: number; text: string; images?: string[]; delivery: WorkChatDelivery; messageId?: string }
	| { id: string; at: string; type: "instruction"; seq: number; text: string }
	/** `ends`: the work ended its turn with this answer. `lines` below: how many lines an output had before the gateway shortened it. */
	| { id: string; at: string; type: "answer"; itemId: string; text: string; ends?: true }
	| { id: string; at: string; type: "tool"; itemId: string; name: string; summary: string; status: "inProgress" | "completed" | "failed"; output?: string; lines?: number }
	| { id: string; at: string; type: "note"; note: "stopped" | "error" | "compacted"; text?: string };
/** `at`: when it began, by the gateway's clock. Its finished row keeps that time. */
export type WorkChatLive = { itemId: string; text: string; at: string } | null;
export type WorkChatWork = {
	id: string; title: string; state: string; waitingFor?: "children" | "instruction" | "work"; stopped?: true; stateNote: string | null; ended: boolean; answering: boolean;
	canWrite: boolean; refusal: "folder_missing" | null; clearable: boolean;
	model: { provider: string; id: string; thinkingLevel: string | null } | null;
	updatedAt: string;
};
/** "held": the security check keeps the text in its own card; "network": no answer came; "error": any other refusal. */
export type WorkChatFailure = "folder_missing" | "held" | "network" | "error";
/** A text of this page that has no server row yet. */
export type WorkChatLocalRow<Picture> = {
	readonly id: string; readonly at: string; readonly type: "user"; readonly local: true; readonly text: string;
	readonly images: readonly Picture[]; readonly delivery: "sending" | "failed" | WorkChatDelivery; readonly failure: WorkChatFailure | null;
};
/** A picture is the page's own object. It comes back as the same object, so an upload name noted on it is there for a retry. */
export type WorkChatDraft<Picture> = { readonly text: string; readonly images: readonly Picture[]; readonly reopen: boolean };
/** What to post to /api/works/<workId>/chat/messages once the pictures have their upload names. */
export type WorkChatMessage<Picture> = WorkChatDraft<Picture> & { readonly id: string; readonly workId: string };
export type WorkChatOlder = { readonly workId: string; readonly before: string };
export type WorkChatStop = "answer" | "work";
export type WorkChatOffers = {
	readonly write: boolean;
	/** Why nothing can be written; null when it can. "loading": the page of the work is not here yet. */
	readonly whyNot: "loading" | "folder_missing" | null;
	readonly stopAnswer: boolean;
	readonly stopWork: boolean;
	readonly reopen: boolean;
	readonly clearSlot: boolean;
};
export type WorkChatView<Picture> = {
	readonly work: WorkChatWork | null;
	/** In drawing order; the live answer goes behind the last row that is not `local`. */
	readonly rows: readonly (WorkChatRow | WorkChatLocalRow<Picture>)[];
	readonly live: WorkChatLive;
	/** An answer is being written: not while the engine's turn only waits for the user's answer to a question. */
	readonly answering: boolean;
	/** There are older rows. */
	readonly more: boolean;
	readonly loadingOlder: boolean;
	/** The stop that is on its way. */
	readonly stopping: WorkChatStop | null;
	readonly offers: WorkChatOffers;
};
export type WorkChatPage = {
	/** A new id for a message or a stop. */
	id(): string;
	now(): number;
};
export type WorkChat<Picture> = {
	open(workId: string): { type: "work.chat.open"; data: { workId: string } };
	close(): { type: "work.chat.close"; data: { workId: string } };
	accept(frame: { readonly type: string; readonly conv?: string; readonly ts?: string; readonly data?: any }): boolean;
	older(): WorkChatOlder | null;
	olderAnswered(request: WorkChatOlder, answer: { rows: readonly WorkChatRow[]; before: string | null } | null): void;
	draft(): WorkChatDraft<Picture>;
	setDraft(change: Partial<WorkChatDraft<Picture>>): void;
	send(): WorkChatMessage<Picture> | null;
	/** `status` is the HTTP status, or null when no answer came. */
	answered(id: string, status: number | null, body?: { delivery?: WorkChatDelivery; error?: string }): void;
	retry(id: string): WorkChatMessage<Picture>;
	discard(id: string): void;
	stop(what: WorkChatStop): { id: string; what: WorkChatStop } | null;
	stopAnswered(id: string, status: number | null): void;
	view(): WorkChatView<Picture>;
};
export function createWorkChat<Picture = unknown>(page: WorkChatPage): WorkChat<Picture>;

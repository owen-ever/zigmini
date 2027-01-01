import type { WorkChatWork } from "./workchat-state.js";

/** What the page draws a chat row from, as its own row function takes it. `tag` is a text key. */
export type WorkChatRowSpec = { readonly who: string; readonly bot: boolean; readonly ts: string; readonly tag?: string };
/** A tool line, as the page's progress line takes it. */
export type WorkChatToolLine = { readonly kind: string; readonly status: "inProgress" | "completed" | "failed"; readonly summary: string; readonly output?: string };
/** The page's own drawing of the parts of a chat. None of them puts anything on the page: each returns what it drew. */
export type WorkChatDraw<E> = {
	/** A chat row. Returns its body, whose parent is the row. */
	row(spec: WorkChatRowSpec): E;
	/** Appends a text as Markdown to a body and returns its element. `streaming`: the text is still being written. */
	text(body: E, text: string, streaming?: boolean): E;
	/** Appends a text of the user, which keeps every character as typed. */
	ownText(body: E, text: string): E;
	/** Writes the element of text() again. */
	retext(element: E, text: string): void;
	/** The pictures of a message, by their upload names. */
	pictures(names: readonly string[]): E;
	tool(line: WorkChatToolLine): E;
	/** A line that is no message, such as the note that an answer was stopped. */
	note(text: string, error: boolean): E;
	/**
	 * Draws the days and marks the replies (web/rows.js), as for the rows of the main chat. The rows come in the order they stand in, in parts:
	 * a reply never goes on from one part into the next.
	 */
	arrange(parts: readonly (readonly E[])[]): void;
};
/** Everything the view needs from the page. No function is called with a `this`. */
export type WorkChatHost<E = HTMLElement> = {
	/** A text of web/i18n/workchat.js in the page's language. The page registers that dictionary. */
	t(key: string, params?: Readonly<Record<string, string | number>>): string;
	/** Sends a frame over the page's socket; false when there is no connection. */
	send(frame: { readonly type: string; readonly data: unknown }): boolean;
	fetch(path: string, init: RequestInit): Promise<Pick<Response, "status" | "json">>;
	/** A new id for a message or a stop: a UUID, which the gateway asks for. */
	id(): string;
	now(): number;
	/** The names on the user's rows and on main's rows. */
	names(): { readonly user: string; readonly main: string };
	/** A state of a work in words, as the page's work cards say it. */
	stateLabel(work: Pick<WorkChatWork, "state" | "waitingFor" | "stopped">): string;
	readonly draw: WorkChatDraw<E>;
	/** The questions of a work that wait for an answer, oldest first, with the time each was asked. */
	questions(workId: string): readonly { readonly id: string; readonly at: string }[];
	/** The card of a question. The page keeps it current; the view places it and takes it away. */
	question(id: string): E;
	/** Uploads a picture and resolves its name, or rejects with a sentence for the user. */
	upload(file: File): Promise<string>;
	/** Says above the composer that the gateway's computer takes no files yet, and answers whether it did. `files` are those that are no pictures the chat takes. */
	refuseFiles(composer: E, files: readonly File[]): boolean;
	/** The security check kept a text: the page shows the card on which the user decides. */
	held(card: unknown): void;
	/** Empties the slot of a completed or cancelled work; false when that failed. */
	clearSlot(workId: string): Promise<boolean | undefined>;
	/** Leaves the view. */
	back(): void;
	/** Shows the detail of the work, on a width that has no room for it beside the conversation. */
	details(workId: string): void;
};
export type WorkChatView<E = HTMLElement> = {
	/** The buttons that end the work on screen or empty its slot. The page gives them their place, in its detail of the work. */
	readonly controls: E;
	/** What happened last in the conversation on screen, for the detail's list of recent activity. */
	events(): readonly { readonly at: string; readonly text: string }[];
	/** Shows a work. The element has to be on screen, because the title takes the focus. */
	open(workId: string): void;
	close(): void;
	/** Every frame of the page's socket. */
	frame(frame: { readonly type: string; readonly conv?: string; readonly ts?: string; readonly data?: any }): void;
	/** The questions that wait may have changed. */
	questions(): void;
	/** Shows the lines of the steps, or hides them. They show until this says otherwise. */
	steps(shown: boolean): void;
	/** The user comes back to the page, on another day perhaps. */
	days(): void;
	/** The page's language changed. */
	language(): void;
};
/** Fills `element`, which needs a height of its own: the list scrolls inside it. */
export function mountWorkChat<E = HTMLElement>(element: E, page: WorkChatHost<E>): WorkChatView<E>;

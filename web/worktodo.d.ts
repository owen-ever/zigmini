/** The state of a task as the work's session keeps it. */
export type WorkTodoStatus = "pending" | "in_progress" | "completed" | "abandoned";
export type WorkTodoTask = { readonly text: string; readonly status: WorkTodoStatus };
export type WorkTodoPhase = { readonly name: string; readonly tasks: readonly WorkTodoTask[] };
/** The whole list of a work, as a `work.todo` frame of the gateway carries it. A work without a list has null in its place. */
export type WorkTodoList = { readonly phases: readonly WorkTodoPhase[] };
/** What the view needs from the page. No function is called with a `this`. */
export type WorkTodoHost = {
	/** A text of web/i18n/worktodo.js in the page's language. The page registers that dictionary. */
	t(key: string, params?: Readonly<Record<string, string | number>>): string;
	/** Sends a frame over the page's socket; false when there is no connection. */
	send(frame: { readonly type: string; readonly data: { readonly workId: string } }): boolean;
};
export type WorkTodoView = {
	/** Shows the list of a work and asks the gateway for it. Another work that was open is closed first. */
	open(workId: string): void;
	/** Takes the list from the screen and tells the gateway to send no more of it. */
	close(): void;
	/** Every frame of the page's socket. After the first frame of a connection the view asks again for the open work. */
	frame(frame: { readonly type: string; readonly conv?: string; readonly data?: unknown }): void;
	/** The page's language changed. */
	language(): void;
};
/** Fills `element`. The page gives it its place and its width; the list has no scroll of its own. */
export function mountWorkTodo<E = HTMLElement>(element: E, page: WorkTodoHost): WorkTodoView;

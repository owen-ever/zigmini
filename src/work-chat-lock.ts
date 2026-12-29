/**
 * Work 5417268e: talking to a work in its own conversation, and seeing the todo list its session keeps. Both are open. Either can be closed
 * without the other: with WORK_CHAT_FEATURE_LOCKED or WORK_TODO_FEATURE_LOCKED set to true the gateway offers it nowhere, answers its
 * addresses and socket messages like unknown ones, serves none of its files, and no prompt or tool description names it. There is no
 * setting and no environment value for them.
 */
export const WORK_CHAT_FEATURE_LOCKED = false;
export const WORK_TODO_FEATURE_LOCKED = false;

export function workChatLocked(): boolean {
	return WORK_CHAT_FEATURE_LOCKED;
}
export function workTodoLocked(): boolean {
	return WORK_TODO_FEATURE_LOCKED;
}

/** The files of the views (web/workchat*, web/worktodo* and their texts in web/i18n), which no page loads while their feature is closed. */
export function hiddenWorkFile(pathname: string): boolean {
	return (workChatLocked() && /\/workchat[^/]*$/i.test(pathname)) || (workTodoLocked() && /\/worktodo[^/]*$/i.test(pathname));
}

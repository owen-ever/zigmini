/**
 * Work 5417268e: talking to a work in its own conversation, and seeing the todo list its session keeps, are finished and closed until the
 * operator gives a separate instruction to open them. While one is closed nothing shows that it exists: the page draws and offers nothing,
 * its addresses and socket messages are answered like unknown ones, and no prompt or tool description names it.
 *
 * Open: set WORK_CHAT_FEATURE_LOCKED or WORK_TODO_FEATURE_LOCKED to false. Either can open without the other. Nothing else changes, and
 * there is no setting and no environment value for them.
 */
export const WORK_CHAT_FEATURE_LOCKED = true;
export const WORK_TODO_FEATURE_LOCKED = true;

let chatOpenForTests = false;
let todoOpenForTests = false;

/** Only the test entries under test/fixtures call these two, in their own process before they load the gateway or the bridge extension. */
export function openWorkChatForTests(): void {
	chatOpenForTests = true;
}
export function openWorkTodoForTests(): void {
	todoOpenForTests = true;
}

export function workChatLocked(): boolean {
	return WORK_CHAT_FEATURE_LOCKED && !chatOpenForTests;
}
export function workTodoLocked(): boolean {
	return WORK_TODO_FEATURE_LOCKED && !todoOpenForTests;
}

/** The files of the views (web/workchat*, web/worktodo* and their texts in web/i18n), which no page loads while their feature is closed. */
export function hiddenWorkFile(pathname: string): boolean {
	return (workChatLocked() && /\/workchat[^/]*$/i.test(pathname)) || (workTodoLocked() && /\/worktodo[^/]*$/i.test(pathname));
}

/**
 * Work 5417268e: talking to a work in its own conversation is finished and closed until the operator gives a separate instruction to
 * open it. While it is closed nothing shows that it exists: the page draws and offers nothing, its addresses and socket messages are
 * answered like unknown ones, and no prompt or tool description names it.
 *
 * Open: set WORK_CHAT_FEATURE_LOCKED to false. Nothing else changes, and there is no setting and no environment value for it.
 */
export const WORK_CHAT_FEATURE_LOCKED = true;

let openForTests = false;

/** Only the test entries under test/fixtures call this, in their own process before they load the gateway or the bridge extension. */
export function openWorkChatForTests(): void {
	openForTests = true;
}

export function workChatLocked(): boolean {
	return WORK_CHAT_FEATURE_LOCKED && !openForTests;
}

/** The files of the view (web/workchat*, web/i18n/workchat*), which no page loads while the feature is closed. */
export function hiddenWorkChatFile(pathname: string): boolean {
	return workChatLocked() && /\/workchat[^/]*$/i.test(pathname);
}

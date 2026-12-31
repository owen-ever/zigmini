package dev.zigmini.app

/** What the inbox's status line shows (bug 166). */
enum class InboxNotice { None, Connecting, Offline, Error, Loading }

/**
 * Bug 166: before this session's first list arrives the inbox is still connecting, not offline, so a notification tapped
 * on a fresh start or a gateway switch shows no error. Offline is only said over a list received earlier.
 */
internal fun inboxNoticeOf(online: Boolean, connecting: Boolean, loaded: Boolean, loading: Boolean, failed: Boolean): InboxNotice = when {
    online && failed -> InboxNotice.Error
    online && loading && !loaded -> InboxNotice.Loading
    online -> InboxNotice.None
    connecting || !loaded -> InboxNotice.Connecting
    else -> InboxNotice.Offline
}

/**
 * Bug 166: a tapped question's focus is done once the question is in the list, or once a current list (connected, loaded,
 * not loading, not failed) does not hold it. A list kept from before a reconnect or a failed request keeps the focus.
 */
internal fun inboxFocusDone(found: Boolean, online: Boolean, loaded: Boolean, loading: Boolean, failed: Boolean): Boolean =
    found || (online && loaded && !loading && !failed)

/**
 * Bug 975: where the inbox draws the card that [focus] names, or -1. The held messages ([held], their ids) stand above every other
 * card, whenever they came; the cards below them are named by their id or by their chat action id ([cards]).
 */
internal fun inboxFocusIndex(focus: String, held: List<String>, cards: List<Pair<String, String>>): Int =
    (held.map { it to it } + cards).indexOfFirst { (id, actionId) -> focus == id || focus == actionId }

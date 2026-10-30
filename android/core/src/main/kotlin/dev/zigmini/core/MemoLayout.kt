package dev.zigmini.core

/**
 * The rows under the chat: the composer (input, 쪽지, 전송, 📎) and the "새 앱 버전" notice. While the memo is open it
 * takes their place, so the memo field keeps the height above the keyboard; 닫기 on the memo brings them back.
 */
data class ChatBottomRows(val composer: Boolean, val appUpdate: Boolean)

fun chatBottomRowsOf(memoOpen: Boolean, appUpdateOffered: Boolean): ChatBottomRows =
    ChatBottomRows(composer = !memoOpen, appUpdate = appUpdateOffered && !memoOpen)

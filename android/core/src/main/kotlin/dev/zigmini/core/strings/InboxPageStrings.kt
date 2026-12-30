package dev.zigmini.core.strings

/**
 * The inbox page and the question cards in their new look (app ui/InboxScreen.kt and ui/Cards.kt, work 52664c6d), in the
 * words of the web page's approval.* and inbox.meta.* strings: key to (English, Korean).
 */
val InboxPageStrings: Map<String, Pair<String, String>> = mapOf(
    // The head of a card in the chat: what waits, and the way to its item in the inbox.
    "inboxpage.card.waiting" to ("Answer needed · {title}" to "답변 필요 · {title}"),
    "inboxpage.card.inInbox" to ("In the inbox" to "확인함과 연결"),
    // The quiet list of an inbox item: the name of each fact.
    "inboxpage.meta.kind" to ("Kind" to "종류"),
    "inboxpage.meta.created" to ("Created" to "생성"),
    "inboxpage.meta.deadline" to ("Deadline" to "기한"),
    "inboxpage.meta.none" to ("None" to "없음"),
    "inboxpage.meta.state" to ("State" to "상태"),
    "inboxpage.meta.reason" to ("Waiting because" to "대기 이유"),
)

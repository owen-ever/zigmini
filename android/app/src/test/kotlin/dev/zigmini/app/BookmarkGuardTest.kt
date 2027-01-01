package dev.zigmini.app

import androidx.compose.ui.semantics.CustomAccessibilityAction
import dev.zigmini.app.ui.SwipeEnd
import dev.zigmini.app.ui.messageSwipeEnd
import dev.zigmini.app.ui.messageSwipeKeeps
import dev.zigmini.app.ui.messageSwipeMarks
import dev.zigmini.app.ui.messageSwipeOffset
import dev.zigmini.core.Bookmark
import dev.zigmini.core.ChatItem
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.bookmarkOf
import dev.zigmini.core.offeredOn
import dev.zigmini.core.rowInFocus
import dev.zigmini.core.snapshotBookmark
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method

/** The two swipes of a message as one gesture: the shipped functions in `ReferenceSwipe.kt` or a code mutant of them. */
internal class MarkSwipeRule(
    val end: (dx: Float, density: Float, left: Boolean, right: Boolean) -> SwipeEnd?,
    val offset: (dx: Float, cancelled: Boolean, density: Float, left: Boolean, right: Boolean) -> Float,
    val marks: (seq: Long, marked: Boolean?, mark: (Long?) -> Unit) -> List<CustomAccessibilityAction>,
    val keeps: (dx: Float, atStart: Boolean, right: Boolean) -> Boolean,
)

internal val shippedMarkSwipe = MarkSwipeRule(::messageSwipeEnd, ::messageSwipeOffset, { seq, marked, mark -> messageSwipeMarks(seq, marked, mark, UiLanguage.KO) }, ::messageSwipeKeeps)

/** What the gateway says of the bookmark and where its message is: the shipped functions in core's `Bookmark.kt` or a code mutant of them. */
internal class BookmarkRule(
    val snapshot: (JsonElement) -> Bookmark?,
    val event: (JsonElement) -> Bookmark?,
    val row: (items: List<ChatItem>, action: String?, bookmark: Long?) -> Int,
    val offered: (bookmark: Bookmark, item: ChatItem) -> Long?,
)

internal val shippedBookmark = BookmarkRule(::snapshotBookmark, ::bookmarkOf, { items, action, bookmark -> items.rowInFocus(action, bookmark) }, Bookmark::offeredOn)

/** Mutation guard 1: from 40.8dp on, a swipe to the left refers and one to the right marks, each only where it is offered. */
internal fun guardMarkEnd(rule: MarkSwipeRule) {
    for (density in listOf(1f, 2.625f, 3f)) {
        val far = REFERENCE_SWIPE_DP * density
        for (other in listOf(true, false)) {
            assertEquals("density=$density: to the right marks, references on=$other", SwipeEnd.Bookmark, rule.end(far, density, other, true))
            assertEquals("density=$density: to the left refers, bookmark offered=$other", SwipeEnd.Reference, rule.end(-far, density, true, other))
            assertEquals("density=$density: no bookmark, no mark", SwipeEnd.None, rule.end(far, density, other, false))
            assertEquals("density=$density: no references, none added", SwipeEnd.None, rule.end(-far, density, false, other))
        }
        for (dx in listOf(40f * density, 0f, -40f * density)) assertEquals("density=$density: $dx is too short", SwipeEnd.None, rule.end(dx, density, true, true))
    }
}

/** Mutation guard 2: the row follows either side 1:1 up to 64dp, and rests on a side that does nothing and after a cancel. */
internal fun guardMarkOffset(rule: MarkSwipeRule) {
    for (density in listOf(1f, 3f)) for (way in listOf(1f, -1f)) for (other in listOf(true, false)) {
        val left = way < 0f || other
        val right = way > 0f || other
        val at = "density=$density way=$way other side=$other"
        assertEquals("$at: follows", way * 10f * density, rule.offset(way * 10f * density, false, density, left, right), 0f)
        assertEquals("$at: stops at 64dp", way * 64f * density, rule.offset(way * 90f * density, false, density, left, right), 0f)
        assertEquals("$at: rests when cancelled", 0f, rule.offset(way * 10f * density, true, density, left, right), 0f)
        assertEquals("$at: rests where this side does nothing", 0f, rule.offset(way * 10f * density, false, density, left && way > 0f, right && way < 0f), 0f)
        assertEquals("$at: rests without a move", 0f, rule.offset(0f, false, density, left, right), 0f)
    }
}

/** Mutation guard 3: TalkBack marks this message, removes the mark from the marked one, and has nothing where no bookmark is offered. */
internal fun guardMarkActions(rule: MarkSwipeRule) {
    val asked = mutableListOf<Long?>()
    val mark = rule.marks(7L, false) { asked += it }.single()
    assertEquals("북마크", mark.label)
    assertTrue("handled", mark.action())
    val remove = rule.marks(7L, true) { asked += it }.single()
    assertEquals("북마크 지우기", remove.label)
    assertTrue("handled", remove.action())
    assertEquals(listOf(7L, null), asked)
    assertEquals("an older gateway", emptyList<CustomAccessibilityAction>(), rule.marks(7L, null) { asked += it })
}

/** Mutation guard 8: a pull to the right on a table at its start is the bookmark's, and every other pull on a table is the table's. */
internal fun guardMarkOnTable(rule: MarkSwipeRule) {
    for (dx in listOf(-60f, -0.5f, 0f, 0.5f, 60f, Float.NaN)) for (atStart in listOf(true, false)) for (right in listOf(true, false))
        assertEquals("dx=$dx at its start=$atStart bookmark offered=$right", dx > 0f && atStart && right, rule.keeps(dx, atStart, right))
}

/** What is no seq, so the value says nothing of a bookmark. */
private val NO_SEQ = listOf("\"5\"", "1.5", "true", "[5]", "{\"seq\":5}")

private fun guardMessage(name: String, read: (JsonElement) -> Bookmark?, key: String, notice: String) {
    fun said(json: String) = read(GatewayJson.parseToJsonElement(json))
    assertEquals("$name: a seq", Bookmark(5), said("""{"$key":5,"other":6}"""))
    assertEquals("$name: null is no bookmark, and one is offered", Bookmark(null), said("""{"$key":null}"""))
    assertNull("$name: no key", said("""{"other":6}"""))
    for (value in NO_SEQ) assertNull("$name: $value", said("""{"$key":$value}"""))
    for (data in listOf("[]", "null", "5")) assertNull("$name: $data", said(data))
    assertEquals("$name: a message, from a gateway that takes notices", Bookmark(5, notices = true), said("""{"$key":5,"$notice":null}"""))
    assertEquals("$name: none of either", Bookmark(null, notices = true), said("""{"$key":null,"$notice":null}"""))
    assertEquals("$name: a notice", Bookmark(7, notices = true), said("""{"$key":null,"$notice":7}"""))
    for (value in NO_SEQ) assertEquals("$name: a notice that is $value", Bookmark(5), said("""{"$key":5,"$notice":$value}"""))
}

/** Mutation guard 4: the snapshot tells the bookmark, that none is set, or nothing at all (an older gateway). */
internal fun guardSnapshot(rule: BookmarkRule) = guardMessage("state.snapshot", rule.snapshot, "bookmark", "bookmarkNotice")

/** Mutation guard 5: the live event tells it under its own key. */
internal fun guardEvent(rule: BookmarkRule) = guardMessage("bookmark.updated", rule.event, "seq", "notice")

/** Mutation guard 6: the chat goes to the message with the stored seq before any card, and stays while neither is loaded. */
internal fun guardRow(rule: BookmarkRule) {
    val items = listOf(
        ChatItem.System("n1", "notice", error = false),
        ChatItem.User("u4", "", "question", voice = false, sourceSeq = 4),
        ChatItem.Bot("live", "", "still written", streaming = true, sourceSeq = 9),
        ChatItem.Bot("b5", "", "answer", streaming = false, sourceSeq = 5),
        ChatItem.Bot("p3", "", "a notice", streaming = false, sourceSeq = 3, precomment = true),
    )
    assertEquals("a notice before the work", 4, rule.row(items, null, 3))
    assertEquals("a message of mine", 1, rule.row(items, null, 4))
    assertEquals("an answer", 3, rule.row(items, null, 5))
    assertEquals("the bookmark goes before a card", 3, rule.row(items, "n1", 5))
    assertEquals("a card", 0, rule.row(items, "n1", null))
    assertEquals("a row by its key", 3, rule.row(items, "b5", null))
    assertEquals("not loaded", -1, rule.row(items, null, 6))
    assertEquals("an answer that is still written has no place yet", -1, rule.row(items, null, 9))
    assertEquals("nothing is asked for", -1, rule.row(items, null, null))
    assertEquals("an empty chat", -1, rule.row(emptyList(), null, 4))
}

/** Mutation guard 7: what either side said is offered under its stored seq, a notice only where the gateway takes one, and nothing else. */
internal fun guardOffer(rule: BookmarkRule) {
    val notice = ChatItem.Bot("p3", "", "a notice", streaming = false, sourceSeq = 3, precomment = true)
    for (marked in listOf(null, 3L)) for (notices in listOf(true, false)) {
        fun offered(item: ChatItem) = rule.offered(Bookmark(marked, notices), item)
        val at = "marked=$marked notices=$notices"
        assertEquals("$at: a notice", if (notices) 3L else null, offered(notice))
        assertEquals("$at: a message of mine", 4L, offered(ChatItem.User("u4", "", "question", voice = false, sourceSeq = 4)))
        assertEquals("$at: an answer", 5L, offered(ChatItem.Bot("b5", "", "answer", streaming = false, sourceSeq = 5)))
        assertNull("$at: an answer that is still written", offered(ChatItem.Bot("live", "", "still written", streaming = true, sourceSeq = 9)))
        assertNull("$at: a line of the gateway", offered(ChatItem.System("n1", "notice", error = false)))
    }
}

private fun callRule(method: Method, vararg args: Any?): Any? = try {
    method.invoke(null, *args)
} catch (e: InvocationTargetException) {
    throw e.targetException
}

/** The in-house bytecode mutator ([CodeMutator]) on the rules for both swipes in `ReferenceSwipeKt`. */
internal object MarkSwipeMutator : CodeMutator("dev.zigmini.app.ui.ReferenceSwipeKt", { it.startsWith("messageSwipe") }, emptyMap()) {
    fun ruleOf(bytes: ByteArray): MarkSwipeRule {
        val methods = load(bytes).declaredMethods
        val end = methods.single { it.name == "messageSwipeEnd" }
        val offset = methods.single { it.name == "messageSwipeOffset" }
        val marks = methods.single { it.name == "messageSwipeMarks" }
        val keeps = methods.single { it.name == "messageSwipeKeeps" }
        return MarkSwipeRule(
            { dx, density, left, right -> callRule(end, dx, density, left, right) as SwipeEnd? },
            { dx, cancelled, density, left, right -> callRule(offset, dx, cancelled, density, left, right) as Float },
            { seq, marked, mark -> (callRule(marks, seq, marked, mark, UiLanguage.KO) as List<*>).map { it as CustomAccessibilityAction } },
            { dx, atStart, right -> callRule(keeps, dx, atStart, right) as Boolean },
        )
    }
}

/** The same on core's `BookmarkKt`. */
internal object BookmarkMutator : CodeMutator(
    "dev.zigmini.core.BookmarkKt", { it in setOf("snapshotBookmark", "bookmarkOf", "bookmarkIn", "seqIn", "rowInFocus", "bookmarkSeq", "offeredOn") }, emptyMap(),
) {
    fun ruleOf(bytes: ByteArray): BookmarkRule {
        val methods = load(bytes).declaredMethods
        val snapshot = methods.single { it.name == "snapshotBookmark" }
        val event = methods.single { it.name == "bookmarkOf" }
        val row = methods.single { it.name == "rowInFocus" }
        val offered = methods.single { it.name == "offeredOn" }
        return BookmarkRule(
            { data -> callRule(snapshot, data) as Bookmark? }, { data -> callRule(event, data) as Bookmark? },
            { items, action, bookmark -> callRule(row, items, action, bookmark) as Int },
            { bookmark, item -> callRule(offered, bookmark, item) as Long? },
        )
    }
}

class BookmarkGuardTest {
    @Test fun eachSideOfTheSwipeDoesItsOwnFrom40Point8Dp() = guardMarkEnd(shippedMarkSwipe)

    @Test fun theRowFollowsEitherSideUpTo64Dp() = guardMarkOffset(shippedMarkSwipe)

    @Test fun talkBackMarksAndRemovesTheMark() = guardMarkActions(shippedMarkSwipe)

    @Test fun aTableAtItsStartLeavesThePullToTheRight() = guardMarkOnTable(shippedMarkSwipe)

    @Test fun theSnapshotTellsTheBookmarkAndAnOlderGatewayNothing() = guardSnapshot(shippedBookmark)

    @Test fun theLiveEventTellsTheBookmark() = guardEvent(shippedBookmark)

    @Test fun theChatFindsTheMessageOfTheBookmarkOrTheCard() = guardRow(shippedBookmark)

    @Test fun theBookmarkIsOfferedOnWhatEitherSideSaid() = guardOffer(shippedBookmark)
}

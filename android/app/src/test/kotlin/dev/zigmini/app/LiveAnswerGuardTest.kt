package dev.zigmini.app

import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.Envelope
import dev.zigmini.core.HistoryPage
import dev.zigmini.core.LiveAnswer
import dev.zigmini.core.historyPage
import dev.zigmini.core.parseEnvelope
import org.junit.Assert.assertEquals
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/**
 * Bug 880: the rows of a chat that got the frames [before], then a page with the stored [page] (null: a page after a reconnect, which adds to
 * the chat) and the answer [live], by the shipped `ChatState.writing` or a code mutant of it.
 */
internal typealias LiveRows = (before: List<Envelope>, page: List<Envelope>?, live: LiveAnswer?) -> List<ChatItem>

internal typealias PageRead = (Envelope) -> HistoryPage

private fun frame(json: String) = parseEnvelope(json)!!
private val asked = frame(liveEvent("message.user", """{"text":"q"}""", seq = 1))
private val earlier = frame(liveEvent("message.final", """{"itemId":"m0","text":"old"}""", seq = 2, ts = "t2"))
private val piece = frame(liveDelta("a", ts = "t3"))

internal val shippedLiveRows: LiveRows = { before, page, live ->
    val seen = before.fold(ChatState()) { s, e -> s.apply(e) }
    (if (page == null) seen else seen.withHistory(page)).writing(live, seen).items
}

/** Mutation guard 1: a new screen gets the answer as the last row, still being written, with the time of the page. */
internal fun guardNewScreenGetsTheAnswer(rows: LiveRows) {
    val shown = rows(emptyList(), listOf(asked, earlier), LiveAnswer("m1", "a b", "t5"))
    assertEquals(listOf("u1", "m0", "m1"), shown.map { it.key })
    assertEquals(ChatItem.Bot("m1", "t5", "a b", streaming = true), shown.last())
}

/** Mutation guard 2: a row with a part of the answer is replaced and keeps its time, whether the page rebuilds the chat or adds to it. */
internal fun guardKnownRowIsReplaced(rows: LiveRows) {
    for (page in listOf(null, listOf(asked, earlier))) {
        val shown = rows(listOf(asked, earlier, piece), page, LiveAnswer("m1", "a b", "t5"))
        assertEquals(listOf("u1", "m0", "m1"), shown.map { it.key })
        assertEquals(ChatItem.Bot("m1", "t3", "a b", streaming = true), shown.last())
    }
}

/** Mutation guard 3: a page without an answer leaves the rows alone. */
internal fun guardPageWithoutAnAnswer(rows: LiveRows) {
    assertEquals(listOf("u1" to null, "m1" to "a"), rows(listOf(asked, piece), null, null).map { it.key to (it as? ChatItem.Bot)?.text })
    assertEquals(listOf("u1"), rows(listOf(asked, piece), listOf(asked), null).map { it.key })
}

/** Mutation guard 4: what a `history` reply says, and what an older gateway leaves out. */
internal fun guardPageRead(read: PageRead) {
    val full = frame("""{"type":"history","conv":"main","ts":"t5","data":{"conv":"c2","mode":"after","hasMore":true,"reset":true,"events":[],"live":{"itemId":"m1","text":"a b"}}}""")
    assertEquals(HistoryPage("c2", "after", emptyList(), hasMore = true, reset = true, live = LiveAnswer("m1", "a b", "t5")), read(full))
    val bare = frame("""{"type":"history","conv":"main","ts":"t5","data":{"events":[]}}""")
    assertEquals(HistoryPage("main", "latest", emptyList(), hasMore = null, reset = false, live = null), read(bare))
}

internal object LiveRowsMutator : CodeMutator("dev.zigmini.core.ChatState", { it == "writing" }, mapOf(
    Regex("""writing@ICONST_0#2:0to(?:1|-1)""") to "the precomment placeholder of a row: mask 112 makes the constructor take its default",
    Regex("""writing@BIPUSH#0:112to11[13]""") to "113 adds the bit of a parameter without a default; 111 drops the one of sourceSeq, whose placeholder is its default, null",
    Regex("""writing@ICONST_0#[67]:0to(?:1|-1)""") to "the running and seq placeholders of copy\$default: mask 4093 replaces both",
)) {
    fun rowsOf(bytes: ByteArray): LiveRows {
        val type = load(bytes)
        val apply = type.getMethod("apply", Envelope::class.java, Boolean::class.javaPrimitiveType)
        val withHistory = type.getMethod("withHistory", List::class.java)
        val writing = type.getMethod("writing", LiveAnswer::class.java, type)
        return { before, page, live ->
            try {
                val seen = before.fold<Envelope, Any>(type.getDeclaredConstructor().newInstance()) { s, e -> apply.invoke(s, e, false)!! }
                val shown = writing.invoke(if (page == null) seen else withHistory.invoke(seen, page), live, seen)!!
                (type.getMethod("getItems").invoke(shown) as List<*>).map { it as ChatItem }
            } catch (e: InvocationTargetException) {
                throw e.targetException
            }
        }
    }
}

internal object PageReadMutator : CodeMutator("dev.zigmini.core.ProtocolKt", { it == "historyPage" }, emptyMap()) {
    fun readOf(bytes: ByteArray): PageRead {
        val method = load(bytes).getMethod("historyPage", Envelope::class.java)
        return { e ->
            try {
                method.invoke(null, e) as HistoryPage
            } catch (x: InvocationTargetException) {
                throw x.targetException
            }
        }
    }
}

class LiveAnswerGuardTest {
    @Test fun aNewScreenGetsTheWholeAnswerSoFar() = guardNewScreenGetsTheAnswer(shippedLiveRows)

    @Test fun aRowWithAPartOfItIsReplacedAndKeepsItsTime() = guardKnownRowIsReplaced(shippedLiveRows)

    @Test fun aPageWithoutAnAnswerLeavesTheRowsAlone() = guardPageWithoutAnAnswer(shippedLiveRows)

    @Test fun aPageIsReadWithAndWithoutAnAnswer() = guardPageRead { it.historyPage() }
}

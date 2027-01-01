package dev.zigmini.app

import android.app.Application
import android.os.Looper
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.MAIN_CONV
import dev.zigmini.core.parseEnvelope
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.Duration

internal fun liveEvent(type: String, data: String, seq: Int? = null, ts: String = "t0", conv: String = MAIN_CONV) =
    """{"v":1,"id":"x","ts":"$ts","conv":"$conv",${seq?.let { """"seq":$it,""" }.orEmpty()}"type":"$type","data":$data}"""

/** A `history` reply with the answer [live] that the gateway is writing, or none. */
internal fun livePage(mode: String, live: String?, vararg events: String, ts: String = "t5", conv: String = MAIN_CONV) = liveEvent(
    "history",
    """{"conv":"$conv","mode":"$mode","hasMore":false,"events":[${events.joinToString(",")}]${live?.let { ""","live":{"itemId":"m1","text":${JsonPrimitive(it)}}""" }.orEmpty()}}""",
    ts = ts, conv = conv,
)

internal fun liveDelta(text: String, ts: String = "t1", conv: String = MAIN_CONV) =
    liveEvent("message.delta", """{"itemId":"m1","delta":${JsonPrimitive(text)}}""", ts = ts, conv = conv)

/** Feeds [frames] as the socket does and lets the held deltas out. */
internal fun AppModel.feedLive(vararg frames: String) {
    frames.forEach { receive(parseEnvelope(it)!!) }
    shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(100))
}

/** Bug 880: a chat that opens, or comes back, while an answer is being written shows that answer from its beginning. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class LiveAnswerTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val question = liveEvent("message.user", """{"text":"질문"}""", seq = 1)
    private val notice = liveEvent("notice", """{"message":"알림"}""", seq = 2)

    private fun model(conv: String = MAIN_CONV) = AppModel(app, AppModelTestHooks(
        initialState = UiState(chat = ChatState(conv = conv), connection = GatewaySocket.State.OPEN),
        decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
    ))

    private val AppModel.rows get() = ui.value.chat.items
    private val AppModel.keys get() = rows.map { it.key }

    private fun writing(text: String, ts: String) = ChatItem.Bot("m1", ts, text, streaming = true)

    @Test
    fun aNewScreenShowsTheBeginningAndThenTheWholeAnswer() {
        val model = model()
        model.feedLive(livePage("latest", "앞부분", question), liveDelta(" 뒷부분"))
        assertEquals(listOf("u1", "m1"), model.keys)
        assertEquals(writing("앞부분 뒷부분", "t5"), model.rows.last())
        model.feedLive(liveEvent("message.final", """{"itemId":"m1","text":"다 쓴 답"}""", seq = 2))
        assertEquals(listOf("u1", "m1"), model.keys)
        assertEquals(writing("다 쓴 답", "t5").copy(streaming = false, sourceSeq = 2), model.rows.last())
    }

    @Test
    fun aPieceThatCameBeforeThePageIsNotShownTwice() {
        val model = model()
        model.feedLive(liveDelta(" 둘"), livePage("latest", "하나 둘", question), liveDelta(" 셋"))
        assertEquals(listOf("u1", "m1"), model.keys)
        assertEquals(writing("하나 둘 셋", "t1"), model.rows.last())
    }

    /** The page after a reconnect, and the same kind of page again, as the request for a spoken report asks for it. */
    @Test
    fun aRowThatMissedPiecesIsMadeWholeAndKeepsItsTime() {
        val model = model()
        model.feedLive(livePage("latest", null, question), liveDelta("하나"))
        model.feedLive(livePage("after", "하나 둘", notice), liveDelta(" 셋", ts = "t6"))
        assertEquals(listOf("u1", "n2", "m1"), model.keys)
        assertEquals(writing("하나 둘 셋", "t1"), model.rows.last())
        model.feedLive(livePage("after", "하나 둘 셋", question, notice, ts = "t7"), liveDelta(" 넷", ts = "t8"))
        assertEquals(listOf("u1", "n2", "m1"), model.keys)
        assertEquals(writing("하나 둘 셋 넷", "t1"), model.rows.last())
    }

    @Test
    fun theConversationOfAnAgentShowsItsOwnAnswerOnly() {
        val model = model("c-agent")
        model.feedLive(livePage("latest", "에이전트의 답", conv = "c-agent"), livePage("latest", "main의 답"), liveDelta(" 끝", conv = "c-agent"))
        assertEquals(listOf(writing("에이전트의 답 끝", "t5")), model.rows)
    }

    @Test
    fun aPageOfAnOlderGatewayChangesNothingOfTheAnswer() {
        val model = model()
        model.feedLive(livePage("latest", null, question), liveDelta("하나"), livePage("after", null, notice), liveDelta(" 셋"))
        assertEquals(listOf("u1", "n2", "m1"), model.keys)
        assertEquals(writing("하나 셋", "t1"), model.rows.last())
        model.feedLive(livePage("latest", null, question))
        assertEquals(listOf("u1"), model.keys)
    }
}

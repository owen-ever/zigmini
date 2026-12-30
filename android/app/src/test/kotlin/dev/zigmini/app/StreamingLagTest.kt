package dev.zigmini.app

import android.app.Application
import android.os.Looper
import dev.zigmini.app.ui.MarkdownLiteCache
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.markdownBlocks
import dev.zigmini.app.ui.markdownLite
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File
import java.time.Duration
import kotlin.random.Random

/** Bug 119: live answer deltas reach the chat in batches, thinking deltas do no work, and the chat ends the same. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class StreamingLagTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val looper get() = shadowOf(Looper.getMainLooper())

    private fun model(chat: ChatState = ChatState()) = AppModel(app, AppModelTestHooks(
        initialState = UiState(chat = chat, connection = GatewaySocket.State.OPEN),
        decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
    )).also { looper.idle() }

    private fun delta(text: String, item: String = "m1") = streamEnvelope("message.delta", item = item, delta = text)

    private fun stored(seq: Long, type: String, data: JsonObject) = Envelope(type, "main", "2026-10-19T00:00:00Z", data, seq)

    private fun final(seq: Long, text: String, item: String = "m1") = stored(seq, "message.final", buildJsonObject { put("itemId", item); put("text", text) })

    private fun answers(model: AppModel) = model.ui.value.chat.items.filterIsInstance<ChatItem.Bot>()

    @Test
    fun fiveHundredDeltasAreAppliedOnceAfterTheBatchWindowWithoutCardWork() {
        val model = model()
        val (applies, binds) = model.chatApplies to model.cardBinds
        val words = (1..500).map { "단어$it " }
        words.forEach { model.receive(delta(it)) }
        looper.idle()
        assertEquals("held until the window ends", applies, model.chatApplies)
        assertTrue(answers(model).isEmpty())

        looper.idleFor(Duration.ofMillis(100))
        assertEquals(applies + 1, model.chatApplies)
        assertEquals("a live delta never rebinds the cards", binds, model.cardBinds)
        assertEquals(words.joinToString(""), answers(model).single().text)
        assertTrue(answers(model).single().streaming)

        model.receive(final(1, words.joinToString("")))
        val answer = answers(model).single()
        assertEquals(words.joinToString(""), answer.text)
        assertFalse(answer.streaming)
        assertEquals(1L, answer.sourceSeq)
        assertEquals(applies + 2, model.chatApplies)
        assertEquals(binds + 1, model.cardBinds)
    }

    @Test
    fun aStoredFrameFirstAppliesTheHeldDeltasSoTheOrderStays() {
        val model = model()
        val notice = stored(2, "notice", buildJsonObject { put("message", "알림") })
        model.receive(delta("앞"))
        model.receive(notice)
        assertEquals(ChatState().apply(delta("앞")).apply(notice).items, model.ui.value.chat.items)
    }

    @Test
    fun thinkingDeltasChangeNothingAndDoNoWork() {
        val model = model()
        val before = model.ui.value
        val (applies, binds) = model.chatApplies to model.cardBinds
        model.receive(streamEnvelope("thinking.delta", delta = "생각"))
        model.handleEnvelope(streamEnvelope("thinking.delta", delta = "더 생각"))
        looper.idleFor(Duration.ofMillis(100))
        assertSame(before, model.ui.value)
        assertEquals(applies, model.chatApplies)
        assertEquals(binds, model.cardBinds)
    }

    @Test
    fun batchedFramesEndInTheSameChatAsFramesAppliedOneByOne() {
        val seed = testSeed("streamingBatches")
        val random = Random(seed)
        val frames = mutableListOf<Envelope>()
        var seq = 0L
        for (answer in 1..3) {
            val item = "m$answer"
            frames += stored(++seq, "turn.started", buildJsonObject {})
            val parts = List(random.nextInt(5, 40)) { "조각${random.nextInt(100)}" + if (random.nextInt(6) == 0) "\n" else " " }
            for (part in parts) {
                frames += delta(part, item)
                if (random.nextInt(4) == 0) frames += streamEnvelope("thinking.delta", item = item, delta = "생각")
            }
            if (answer == 2) frames += stored(++seq, "notice", buildJsonObject { put("message", "중간 알림") })
            if (answer != 3) frames += final(++seq, parts.joinToString(""), item)
            frames += stored(++seq, "turn.completed", buildJsonObject {})
        }
        val model = model()
        for (frame in frames) {
            model.receive(frame)
            if (random.nextInt(5) == 0) looper.idleFor(Duration.ofMillis(random.nextLong(1, 120)))
        }
        looper.idleFor(Duration.ofMillis(100))
        val expected = frames.filter { it.type != "thinking.delta" }.fold(ChatState()) { chat, e -> chat.apply(e) }
        assertEquals("seed=$seed", expected.items, model.ui.value.chat.items)
        assertEquals("seed=$seed", expected.lastAnswer, model.ui.value.chat.lastAnswer)
    }

    /**
     * Before and after numbers for the report (bug 119), written to build/bench/bug119.txt. "Before" repeats what each delta
     * cost the app before this change: one chat apply, two card bindings over the chat and a full parse of the answer. "After"
     * is the batched path with one batch per five deltas. Only the counts are asserted; times depend on the machine.
     */
    @Test
    fun benchFiveHundredDeltasBeforeAndAfter() {
        val cards = (1..20).map { ActionRequest(actionId = "a$it", method = "question", title = "질문 $it") }
        val history = (1..300).fold(ChatState()) { chat, i ->
            chat.apply(if (i % 15 == 0) stored(i.toLong(), "action.request", GatewayJson.encodeToJsonElement(ActionRequest.serializer(), cards[i / 15 - 1]) as JsonObject)
            else stored(i.toLong(), "message.user", buildJsonObject { put("text", "사용자 메시지 $i ".repeat(4)) }))
        }
        val parts = List(500) { i -> if (i % 12 == 11) "**굵게** `코드`\n" else "토큰$i " }
        fun before(): Long {
            var chat = history
            var inbox = InboxState()
            val started = System.nanoTime()
            for (part in parts) {
                chat = chat.apply(delta(part))
                val requests = chat.items.filterIsInstance<ChatItem.Action>().map { it.request }
                inbox = inbox.bindDisplayedCards(requests)
                inbox = inbox.bindDisplayedCards(chat.items.filterIsInstance<ChatItem.Action>().map { it.request })
                val text = (chat.items.last() as ChatItem.Bot).text + " ▍"
                markdownBlocks(text)
                markdownLite(text, ZigColors.Dark)
            }
            return System.nanoTime() - started
        }
        var appliesAfter = 0
        fun after(): Long {
            val model = model(history)
            val cache = MarkdownLiteCache(ZigColors.Dark)
            val start = model.chatApplies
            val started = System.nanoTime()
            parts.forEachIndexed { i, part ->
                model.receive(delta(part))
                if (i % 5 == 4) {
                    looper.idleFor(Duration.ofMillis(70))
                    val text = answers(model).last().text + " ▍"
                    markdownBlocks(text)
                    cache.render(text)
                }
            }
            val ms = System.nanoTime() - started
            appliesAfter = model.chatApplies - start
            assertEquals(parts.joinToString(""), answers(model).last().text)
            return ms
        }
        repeat(2) { before(); after() }
        val beforeNs = (1..3).minOf { before() }
        val afterNs = (1..3).minOf { after() }
        assertEquals(100, appliesAfter)
        val report = "bug119 bench: 500 deltas, chat 300 rows with 20 cards\n" +
            "before: chat applies=500 card bindings=1000 full parses=500 time=${beforeNs / 1_000_000.0} ms\n" +
            "after: chat applies=$appliesAfter card bindings=0 parses=$appliesAfter (cached) time=${afterNs / 1_000_000.0} ms (includes Robolectric looper)\n"
        print(report)
        File("build/bench").apply { mkdirs() }.resolve("bug119.txt").writeText(report)
    }
}

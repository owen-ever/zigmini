package dev.zigmini.core

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Improvement 183: `message.stats` reaches only the matching completed answer, live, from history and on replay. */
class TurnStatsTest {
    private fun stored(seq: Long, type: String, data: String, conv: String = "main") =
        parseEnvelope("""{"v":1,"id":"e$seq","ts":"2026-10-21T06:00:00.000Z","conv":"$conv","type":"$type","seq":$seq,"data":$data}""")!!

    private fun live(type: String, data: String) =
        parseEnvelope("""{"v":1,"id":"l","ts":"2026-10-21T06:00:00.000Z","conv":"main","type":"$type","data":$data}""")!!

    private fun final(seq: Long, item: String, text: String) = stored(seq, "message.final", """{"itemId":"$item","text":"$text"}""")

    private fun stats(seq: Long, item: String, messageSeq: Long, values: String = FULL, conv: String = "main") =
        stored(seq, "message.stats", """{"itemId":"$item","messageSeq":$messageSeq,"turnId":"t-$item","stats":$values}""", conv)

    private fun ChatState.bots() = items.filterIsInstance<ChatItem.Bot>()

    private fun ChatState.statsOf(key: String) = bots().single { it.key == key }.stats

    @Test
    fun liveStatsAfterTheFinalAttachToThatAnswerOnly() {
        val chat = ChatState().withHistory(listOf(final(2, "m1", "앞 답")))
            .apply(live("message.delta", """{"itemId":"m2","delta":"답"}"""))
            .apply(final(4, "m2", "새 답"))
            .apply(stats(5, "m2", 4))
        assertEquals(TurnStats(42.25, 3210.0, 87.5), chat.statsOf("m2"))
        assertNull(chat.statsOf("m1"))
        assertEquals("새 답", chat.lastAnswer)
        assertEquals("새 답", chat.bots().last().reference()?.text)
    }

    @Test
    fun statsThatArriveBeforeTheirFinalWaitForIt() {
        val streaming = ChatState()
            .apply(live("message.delta", """{"itemId":"m2","delta":"답의 앞"}"""))
            .apply(stats(5, "m2", 4))
        assertNull(streaming.statsOf("m2"), "a streaming answer shows no statistics")
        val done = streaming.apply(final(4, "m2", "답"))
        assertEquals(TurnStats(42.25, 3210.0, 87.5), done.statsOf("m2"))
        assertEquals(false, done.bots().single().streaming)
    }

    @Test
    fun duplicateAndReplayedStatsLeaveOneValueAndHistoryRebuildsTheSame() {
        val events = listOf(final(4, "m2", "답"), stats(5, "m2", 4))
        val chat = ChatState().withHistory(events)
            .apply(stats(5, "m2", 4))
            .apply(stats(5, "m2", 4, """{"tokensPerSecond":1}"""))
        assertEquals(TurnStats(42.25, 3210.0, 87.5), chat.statsOf("m2"), "seq 5 applies once")
        val replayed = events.fold(chat) { s, e -> s.apply(e, fromHistory = true) }
        assertEquals(chat.items, replayed.items)
        assertEquals(chat.items, chat.rebuiltFrom(events).items)
        val reversed = ChatState().withHistory(listOf(stats(3, "m2", 4), final(4, "m2", "답")))
        assertEquals(TurnStats(42.25, 3210.0, 87.5), reversed.statsOf("m2"))
    }

    @Test
    fun aWrongOrMissingTargetNeverLandsOnTheLatestAnswer() {
        val chat = ChatState().withHistory(listOf(final(2, "m1", "앞 답"), final(4, "m2", "새 답")))
            .apply(stats(5, "m2", 2))
            .apply(stats(6, "gone", 7))
            .apply(stored(7, "message.stats", """{"messageSeq":4,"turnId":"t","stats":$FULL}"""))
            .apply(stats(8, "m2", 4, conv = "work"))
        assertEquals(listOf(null, null), chat.bots().map { it.stats })
        assertNull(chat.apply(final(9, "m3", "셋째")).statsOf("m3"), "no stored statistics land on a later answer")
    }

    @Test
    fun aPrecommentOrAnUnfinishedTurnGetsNoStatistics() {
        val chat = ChatState()
            .apply(stored(2, "message.precomment", """{"text":"맡길게요"}"""))
            .apply(live("message.delta", """{"itemId":"m3","delta":"멈춘 답"}"""))
            .apply(stored(3, "turn.completed", """{"status":"cancelled"}"""))
            .apply(stats(4, "p2", 2))
            .apply(stats(5, "m3", 3))
        assertEquals(listOf(null, null), chat.bots().map { it.stats })
    }

    @Test
    fun unknownAndInvalidValuesAreLeftOutAndNoneKnownMeansNoStats() {
        fun parsed(values: String) = stats(5, "m2", 4, values).messageStats()?.stats
        assertNull(parsed("{}"))
        assertNull(parsed("""{"tokensPerSecond":0,"modelDurationMs":-1,"cacheHitPercent":100.5}"""))
        assertEquals(TurnStats(null, null, 0.0), parsed("""{"tokensPerSecond":"9","cacheHitPercent":0}"""))
        assertEquals(TurnStats(12.0, null, 100.0), parsed("""{"tokensPerSecond":12,"modelDurationMs":1e999,"cacheHitPercent":100}"""))
        val chat = ChatState().withHistory(listOf(final(4, "m2", "답"), stats(5, "m2", 4, "{}")))
        assertNull(chat.statsOf("m2"))
    }

    private companion object {
        const val FULL = """{"tokensPerSecond":42.25,"modelDurationMs":3210,"cacheHitPercent":87.5}"""
    }
}

package dev.zigmini.app

import dev.zigmini.core.UiLanguage
import dev.zigmini.core.ChatItem
import dev.zigmini.core.Envelope
import dev.zigmini.core.MessageStats
import dev.zigmini.core.TurnStats
import dev.zigmini.core.messageStats
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.statsForFinal
import dev.zigmini.core.statsTargetIndex
import dev.zigmini.core.turnStatsDescription
import dev.zigmini.core.turnStatsLine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/** Improvement 183 answer statistics rules: the shipped functions of `TurnStats.kt`, or a code mutant of them. */
internal class TurnStatsRules(
    val parse: (Envelope) -> MessageStats?,
    val target: (List<ChatItem>, MessageStats) -> Int,
    val forFinal: (MessageStats?, Long?) -> TurnStats?,
    val line: (TurnStats) -> String?,
    val description: (TurnStats) -> String?,
)

private fun statsFrame(type: String = "message.stats", item: String = "\"m1\"", messageSeq: String = "4", turn: String = "\"t1\"", stats: String? = """{"tokensPerSecond":42.25,"modelDurationMs":3210,"cacheHitPercent":87.5}""") =
    parseEnvelope("""{"v":1,"id":"s","ts":"t","conv":"main","type":"$type","seq":9,"data":{"itemId":$item,"messageSeq":$messageSeq,"turnId":$turn${stats?.let { ",\"stats\":$it" }.orEmpty()}}}""")!!

private fun valuesOf(rules: TurnStatsRules, stats: String) = rules.parse(statsFrame(stats = stats))?.stats

/** Mutation guard 1: a valid target and every value bound; a malformed target or no known value gives nothing. */
internal fun guardStatsParse(rules: TurnStatsRules) {
    assertEquals(MessageStats("m1", 4, "t1", TurnStats(42.25, 3210.0, 87.5)), rules.parse(statsFrame()))
    assertEquals(1L, rules.parse(statsFrame(messageSeq = "1"))?.messageSeq)
    for (bad in listOf(statsFrame(type = "message.final"), statsFrame(item = "\" \""), statsFrame(item = "7"), statsFrame(messageSeq = "0"),
        statsFrame(messageSeq = "\"4\""), statsFrame(messageSeq = "4.5"), statsFrame(turn = "\"\""), statsFrame(turn = "1"), statsFrame(stats = null))) {
        assertNull(bad.toString(), rules.parse(bad))
    }
    assertEquals(TurnStats(0.001, 0.5, null), valuesOf(rules, """{"tokensPerSecond":0.001,"modelDurationMs":0.5,"cacheHitPercent":-0.1}"""))
    assertEquals(TurnStats(null, null, 0.0), valuesOf(rules, """{"tokensPerSecond":0,"modelDurationMs":0,"cacheHitPercent":0}"""))
    assertEquals(TurnStats(null, null, 100.0), valuesOf(rules, """{"tokensPerSecond":-3,"cacheHitPercent":100}"""))
    assertEquals(TurnStats(5.0, null, null), valuesOf(rules, """{"tokensPerSecond":5,"modelDurationMs":"9","cacheHitPercent":100.01}"""))
    assertEquals(TurnStats(null, 7.0, null), valuesOf(rules, """{"tokensPerSecond":1e999,"modelDurationMs":7}"""))
    assertEquals(TurnStats(Double.MAX_VALUE, null, null), valuesOf(rules, """{"tokensPerSecond":1.7976931348623157e308}"""))
    assertNull(valuesOf(rules, "{}"))
    assertNull(valuesOf(rules, """{"tokensPerSecond":"5","cacheHitPercent":101}"""))
}

private fun bot(key: String, seq: Long?, streaming: Boolean = false, precomment: Boolean = false) =
    ChatItem.Bot(key, "t", "답 $key", streaming, sourceSeq = seq, precomment = precomment)

private fun target(item: String, seq: Long) = MessageStats(item, seq, "t", TurnStats(1.0, null, null))

/** Mutation guard 2: only the completed answer with the same id and seq is the target; nothing else takes its place. */
internal fun guardStatsTarget(rules: TurnStatsRules) {
    val items = listOf(
        bot("m1", 2), ChatItem.System("n3", "알림", error = false), bot("p4", 4, precomment = true),
        bot("m5", 6), bot("m7", 7, streaming = true),
    )
    assertEquals(0, rules.target(items, target("m1", 2)))
    assertEquals(3, rules.target(items, target("m5", 6)))
    assertEquals(-1, rules.target(items, target("m5", 5)))
    assertEquals(-1, rules.target(items, target("m5", 7)))
    assertEquals(-1, rules.target(items, target("p4", 4)))
    assertEquals(-1, rules.target(items, target("m7", 7)))
    assertEquals(-1, rules.target(items, target("n3", 3)))
    assertEquals(-1, rules.target(items, target("gone", 6)))
    assertEquals(-1, rules.target(emptyList(), target("m1", 2)))
    assertEquals(0, rules.target(listOf(bot("m1", 2)), target("m1", 2)))
}

/** Mutation guard 3: early statistics go to a final only when they name its seq. */
internal fun guardStatsForFinal(rules: TurnStatsRules) {
    val early = target("m1", 4)
    assertEquals(early.stats, rules.forFinal(early, 4))
    assertNull(rules.forFinal(early, 5))
    assertNull(rules.forFinal(early, 3))
    assertNull(rules.forFinal(early, null))
    assertNull(rules.forFinal(null, 4))
}

/** Mutation guard 4: one decimal place, the duration in seconds, unknown values left out, no line when nothing is known. */
internal fun guardStatsLine(rules: TurnStatsRules) {
    val full = TurnStats(42.25, 3210.0, 87.5)
    assertEquals("42.3 tok/s · 모델 처리 3.2초 · 캐시 적중 87.5%", rules.line(full))
    assertEquals("답변 통계: 초당 42.3토큰, 모델 처리 시간 3.2초, 캐시 적중률 87.5퍼센트", rules.description(full))
    assertEquals("캐시 적중 0.0%", rules.line(TurnStats(null, null, 0.0)))
    assertEquals("모델 처리 12.0초", rules.line(TurnStats(null, 12000.0, null)))
    assertEquals("7.0 tok/s · 캐시 적중 100.0%", rules.line(TurnStats(7.0, null, 100.0)))
    assertEquals("답변 통계: 모델 처리 시간 0.5초", rules.description(TurnStats(null, 450.0, null)))
    assertEquals("답변 통계: 초당 1.0토큰, 캐시 적중률 3.0퍼센트", rules.description(TurnStats(1.0, null, 3.0)))
    assertNull(rules.line(TurnStats(null, null, null)))
    assertNull(rules.description(TurnStats(null, null, null)))
}

internal fun guardTurnStats(rules: TurnStatsRules) {
    guardStatsParse(rules)
    guardStatsTarget(rules)
    guardStatsForFinal(rules)
    guardStatsLine(rules)
}

internal val shippedTurnStats = TurnStatsRules({ it.messageStats() }, ::statsTargetIndex, ::statsForFinal,
    { turnStatsLine(it, UiLanguage.KO) }, { turnStatsDescription(it, UiLanguage.KO) },
)

private val TURN_STATS_METHODS = setOf("text", "number", "messageStats", "statsTargetIndex", "statsForFinal", "oneDecimal", "turnStatsLine", "turnStatsDescription")

// Checked against javap -c on the compiled class. These change compiler plumbing,
// not any output. The first failed seed and this rationale remain in the evidence.
private val TURN_STATS_EQUIVALENT = mapOf(
    Regex("messageStats@ARETURN#[0-6]:returnNull") to "these seven early exits already push ACONST_NULL before ARETURN",
    Regex("statsForFinal@ARETURN#0:returnNull") to "the missing-input early exit already returns null",
    Regex("number@ARETURN#0:returnNull") to "the unparseable-number early exit already returns null",
    Regex("messageStats@ICONST_1#[03]:1to2") to "isNotBlank true crosses GOTO and NOP into IFEQ; both 1 and 2 are nonzero",
    Regex("turnStats(?:Line|Description)@ICONST_3#0:3to[24]") to "ArrayList initial capacity changes but all additions and resulting elements are unchanged",
    Regex("turnStats(?:Line|Description)@ICONST_0#3:0to(?:1|-1)") to "joinToString default mask 62 overrides this limit argument with -1",
    Regex("turnStatsDescription@BIPUSH#0:62to63") to "the default joinToString separator is the same comma-space supplied explicitly here",
    Regex("oneDecimal@ICONST_1#0:1to2") to "String.format with one conversion ignores the extra null argument in the enlarged vararg array",
)

internal object TurnStatsMutator : CodeMutator("dev.zigmini.core.TurnStatsKt", { it in TURN_STATS_METHODS }, TURN_STATS_EQUIVALENT) {
    fun rulesOf(bytes: ByteArray): TurnStatsRules {
        val methods = load(bytes).declaredMethods.filter { it.name in TURN_STATS_METHODS }.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? =
            try { methods.getValue(name).invoke(null, *args) } catch (e: InvocationTargetException) { throw e.targetException }
        return TurnStatsRules(
            { call("messageStats", it) as MessageStats? },
            { items, stats -> call("statsTargetIndex", items, stats) as Int },
            { pending, seq -> call("statsForFinal", pending, seq) as TurnStats? },
            { call("turnStatsLine", it, UiLanguage.KO) as String? },
            { call("turnStatsDescription", it, UiLanguage.KO) as String? },
        )
    }
}

class TurnStatsGuardTest {
    @Test fun aValidTargetAndBoundValuesAreReadAndTheRestIsLeftOut() = guardStatsParse(shippedTurnStats)

    @Test fun onlyTheMatchingCompletedAnswerIsTheTarget() = guardStatsTarget(shippedTurnStats)

    @Test fun earlyStatisticsGoOnlyToTheFinalTheyName() = guardStatsForFinal(shippedTurnStats)

    @Test fun theLineHasOneDecimalAndLeavesOutUnknownValues() = guardStatsLine(shippedTurnStats)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = guardTurnStats(TurnStatsMutator.rulesOf(TurnStatsMutator.original))
}

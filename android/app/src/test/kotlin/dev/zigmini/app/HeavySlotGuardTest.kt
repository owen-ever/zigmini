package dev.zigmini.app

import dev.zigmini.app.ui.HeavySlotMark
import dev.zigmini.app.ui.HeavySlotStyle
import dev.zigmini.app.ui.HeavyTextContext
import dev.zigmini.app.ui.heavyCapacityLine
import dev.zigmini.app.ui.heavySlotMark
import dev.zigmini.app.ui.heavyUseLines
import dev.zigmini.core.HeavyBasis
import dev.zigmini.core.HeavyCapacity
import dev.zigmini.core.HeavyEstimate
import dev.zigmini.core.HeavyUse
import dev.zigmini.core.HeavyWorkStatus
import dev.zigmini.core.UiLanguage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

internal typealias HeavySlotRule = (HeavyWorkStatus?) -> HeavySlotMark?
internal typealias HeavyUseText = (HeavyUse, Boolean, HeavyTextContext) -> List<String>
internal typealias HeavyCapacityText = (HeavyCapacity, UiLanguage) -> String

private val held = listOf(HeavyUse("test", null, null), HeavyUse("mutation", null, null))
private val queued = listOf(HeavyUse("android", null, null), HeavyUse("omo-check", null, null), HeavyUse("test", null, null))

internal fun guardHoldingWins(rule: HeavySlotRule) {
    assertEquals(HeavySlotMark("test", HeavySlotStyle.Holding, 5), rule(HeavyWorkStatus(held, queued)))
}

internal fun guardHoldingAloneCountsOnlyHeldUses(rule: HeavySlotRule) {
    assertEquals(HeavySlotMark("test", HeavySlotStyle.Holding, 1), rule(HeavyWorkStatus(held.take(1), emptyList())))
}

internal fun guardWaitingUsesItsOwnCount(rule: HeavySlotRule) {
    assertEquals(HeavySlotMark("android", HeavySlotStyle.Waiting, 3), rule(HeavyWorkStatus(emptyList(), queued)))
    assertNull(rule(HeavyWorkStatus(emptyList(), emptyList())))
    assertNull(rule(null))
}

/** Improvement 514: a fixed clock (2026-12-22 01:20 UTC) shown in a fixed zone (UTC+9), so HH:MM is 9 hours ahead. */
internal val heavyNow: Long = Instant.parse("2026-12-22T01:20:00Z").toEpochMilli()
internal val heavyZone: ZoneId = ZoneId.of("Asia/Seoul")
internal fun heavyContext(lang: UiLanguage) = HeavyTextContext(heavyNow, heavyZone, lang)

internal fun guardFullHoldingAndWaitingLines(rule: HeavyUseText) {
    val holding = HeavyUse(
        "test", "bun test", "2026-12-22T01:00:00Z", listOf("test-1"),
        expectedEnd = HeavyEstimate.At("2026-12-22T01:30:00Z", HeavyBasis.Runs(5)), inputChangedAt = "2026-12-22T01:10:00Z",
    )
    assertEquals(
        listOf("헤비슬롯 사용 중: test", "test-1 · bun test · 20분 전 · 예상 끝 10:30 (지난 5회 중간값) · 입력이 바뀜"),
        rule(holding, true, heavyContext(UiLanguage.KO)),
    )
    val waiting = HeavyUse(
        "build", null, "2026-12-22T01:15:00Z", position = 2,
        expectedStart = HeavyEstimate.At("2026-12-22T05:45:00Z", HeavyBasis.Files(12)), prioritized = true,
    )
    assertEquals(
        listOf("Waiting for a heavy slot, position 2: build", "build · 5 min ago · expected start 14:45 (from 12 changed files) · operator priority"),
        rule(waiting, false, heavyContext(UiLanguage.EN)),
    )
}

internal fun guardUnknownBareAndOldLines(rule: HeavyUseText) {
    assertEquals(
        listOf("헤비슬롯 사용 중: test", "test · 예상 없음"),
        rule(HeavyUse("test", null, null, expectedEnd = HeavyEstimate.Unknown), true, heavyContext(UiLanguage.KO)),
    )
    assertEquals(
        listOf("Waiting for a heavy slot, position 1: test", "test · expected start 10:20"),
        rule(HeavyUse("test", null, null, position = 1, expectedStart = HeavyEstimate.At("2026-12-22T01:20:00Z", null)), false, heavyContext(UiLanguage.EN)),
    )
    val oneFile = HeavyUse("test", null, null, expectedEnd = HeavyEstimate.At("2026-12-22T01:30:00Z", HeavyBasis.Files(1)))
    assertEquals("test · expected end 10:30 (from 1 changed file)", rule(oneFile, true, heavyContext(UiLanguage.EN))[1])
    assertEquals("test · 예상 끝 10:30 (바뀐 파일 1개 기준)", rule(oneFile, true, heavyContext(UiLanguage.KO))[1])
    assertEquals(
        listOf("헤비슬롯 대기 중: android", "android · gradle test · 20분 전"),
        rule(HeavyUse("android", "gradle test", "2026-12-22T01:00:00Z"), false, heavyContext(UiLanguage.KO)),
    )
    assertEquals("a start that is no time adds no part", "test · bun test", rule(HeavyUse("test", "bun test", "soon"), true, heavyContext(UiLanguage.KO))[1])
}

internal fun guardCapacityLine(rule: HeavyCapacityText) {
    assertEquals("헤비슬롯 1/3 · 정상", rule(HeavyCapacity(total = 3, used = 1, reason = "normal"), UiLanguage.KO))
    assertEquals("Heavy slots 2/2 · disk nearly full, new commands held", rule(HeavyCapacity(total = 2, used = 2, reason = "disk_blocked"), UiLanguage.EN))
    assertEquals("헤비슬롯 0/4", rule(HeavyCapacity(total = 4, used = 0, reason = "thermal"), UiLanguage.KO))
}

/** Improvement 993: below the most slots the line says that they can come back or what is lacking, and that running commands go on. */
internal fun guardGrowthLine(rule: HeavyCapacityText) {
    assertEquals(
        "헤비슬롯 2/1 · 최대 4개까지 다시 늘릴 수 있음 · 먼저 시작한 명령은 끝까지 돕니다",
        rule(HeavyCapacity(total = 1, used = 2, reason = "normal", ceiling = 4), UiLanguage.KO),
    )
    assertEquals("Heavy slots 1/1 · can grow back to 2", rule(HeavyCapacity(total = 1, used = 1, reason = "normal", ceiling = 2), UiLanguage.EN))
    assertEquals(
        "Heavy slots 3/3 · CPU too busy to grow back to 4 yet",
        rule(HeavyCapacity(total = 3, used = 3, reason = "normal", ceiling = 4, lacks = "cpu"), UiLanguage.EN),
    )
    assertEquals("헤비슬롯 1/4 · 정상", rule(HeavyCapacity(total = 4, used = 1, reason = "normal", ceiling = 4, lacks = "memory"), UiLanguage.KO))
    assertEquals("a newer word", "헤비슬롯 1/2 · 정상", rule(HeavyCapacity(total = 2, used = 1, reason = "normal", ceiling = 4, lacks = "slots"), UiLanguage.KO))
    assertEquals(
        "Heavy slots 3/2 · low memory · commands that already run go on to their end",
        rule(HeavyCapacity(total = 2, used = 3, reason = "memory_low", ceiling = 4), UiLanguage.EN),
    )
}

class HeavySlotGuardTest {
    @Test fun holdingSuppliesTheKindAndBothGroupsCount() = guardHoldingWins(::heavySlotMark)
    @Test fun singleHoldingUseHasNoAdditionalUse() = guardHoldingAloneCountsOnlyHeldUses(::heavySlotMark)
    @Test fun waitingOnlyHasItsOwnCountAndEmptyDataHasNoMark() = guardWaitingUsesItsOwnCount(::heavySlotMark)
    @Test fun fullHoldingAndWaitingLinesKeepEveryPartInOrder() = guardFullHoldingAndWaitingLines(::heavyUseLines)
    @Test fun unknownBareAndOlderGatewayLinesShowNothingExtra() = guardUnknownBareAndOldLines(::heavyUseLines)
    @Test fun capacityLineShowsCountsAndOnlyKnownReasons() = guardCapacityLine(::heavyCapacityLine)
    @Test fun capacityLineSaysThatSlotsCanComeBackOrWhatIsLacking() = guardGrowthLine(::heavyCapacityLine)
}

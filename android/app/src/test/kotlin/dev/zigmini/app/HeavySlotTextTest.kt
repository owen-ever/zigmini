package dev.zigmini.app

import dev.zigmini.app.ui.heavyCapacityLine
import dev.zigmini.app.ui.heavyUseLines
import dev.zigmini.core.HeavyBasis
import dev.zigmini.core.HeavyCapacity
import dev.zigmini.core.HeavyEstimate
import dev.zigmini.core.HeavyUse
import dev.zigmini.core.UiLanguage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class HeavySlotTextTest {
    private val start = "2026-12-22T01:00:00Z"

    private fun lines(use: HeavyUse, holding: Boolean, lang: UiLanguage) = heavyUseLines(use, holding, heavyContext(lang))

    @Test
    fun everyRowOfTheTextTableInKoreanAndEnglish() {
        val holding = HeavyUse("test", "bun test", start, listOf("test-1"), expectedEnd = HeavyEstimate.At("2026-12-22T01:30:00Z", HeavyBasis.Files(3)), inputChangedAt = start)
        assertEquals(listOf("헤비슬롯 사용 중: test", "test-1 · bun test · 20분 전 · 예상 끝 10:30 (바뀐 파일 3개 기준) · 입력이 바뀜"), lines(holding, true, UiLanguage.KO))
        assertEquals(listOf("Using a heavy slot: test", "test-1 · bun test · 20 min ago · expected end 10:30 (from 3 changed files) · input changed"), lines(holding, true, UiLanguage.EN))
        val waiting = HeavyUse("build", null, start, position = 3, expectedStart = HeavyEstimate.At("2026-12-22T02:00:00Z", HeavyBasis.Runs(4)), prioritized = true)
        assertEquals(listOf("헤비슬롯 대기 3번째: build", "build · 20분 전 · 예상 시작 11:00 (지난 4회 중간값) · 운영자 지정"), lines(waiting, false, UiLanguage.KO))
        assertEquals(listOf("Waiting for a heavy slot, position 3: build", "build · 20 min ago · expected start 11:00 (median of the last 4 runs) · operator priority"), lines(waiting, false, UiLanguage.EN))
        val unknown = waiting.copy(expectedStart = HeavyEstimate.Unknown, prioritized = false)
        assertEquals("build · 20분 전 · 예상 없음", lines(unknown, false, UiLanguage.KO)[1])
        assertEquals("build · 20 min ago · no estimate", lines(unknown, false, UiLanguage.EN)[1])
        val noPosition = HeavyUse("android", null, null)
        assertEquals("헤비슬롯 대기 중: android", lines(noPosition, false, UiLanguage.KO)[0])
        assertEquals("Waiting for a heavy slot: android", lines(noPosition, false, UiLanguage.EN)[0])
    }

    @Test
    fun timesUseTheGivenZoneAndA24HourClock() {
        val midnight = HeavyUse("test", null, null, expectedEnd = HeavyEstimate.At("2026-12-22T15:00:00Z", null))
        assertEquals("test · expected end 00:00", lines(midnight, true, UiLanguage.EN)[1])
        val afternoon = HeavyUse("test", null, null, position = 1, expectedStart = HeavyEstimate.At("2026-12-22T05:45:30Z", null))
        assertEquals("test · 예상 시작 14:45", lines(afternoon, false, UiLanguage.KO)[1])
    }

    @Test
    fun capacityReasonsInKoreanAndEnglish() {
        val reasons = mapOf(
            "normal" to ("normal" to "정상"),
            "cpu_busy" to ("CPU busy" to "CPU 사용 많음"),
            "memory_low" to ("low memory" to "메모리 부족"),
            "memory_pressure" to ("memory pressure" to "메모리 압박"),
            "memory_critical" to ("critically low memory" to "메모리 매우 부족"),
            "swap_growth" to ("swap growing" to "스왑 증가"),
            "disk_low" to ("low disk space" to "디스크 여유 적음"),
            "disk_blocked" to ("disk nearly full, new commands held" to "디스크 부족, 새 명령 멈춤"),
            "default" to ("default" to "기본값"),
        )
        for ((reason, texts) in reasons) {
            val capacity = HeavyCapacity(total = 2, used = 1, reason = reason)
            assertEquals("Heavy slots 1/2 · ${texts.first}", heavyCapacityLine(capacity, UiLanguage.EN))
            assertEquals("헤비슬롯 1/2 · ${texts.second}", heavyCapacityLine(capacity, UiLanguage.KO))
        }
        for (unknown in listOf("overheated", "", "Normal")) {
            assertEquals("Heavy slots 1/2", heavyCapacityLine(HeavyCapacity(total = 2, used = 1, reason = unknown), UiLanguage.EN))
        }
    }

    @Test
    fun missingPartsLeaveNoEmptySeparators() {
        val bare = listOf(
            HeavyUse("test", null, null) to true,
            HeavyUse("test", null, "not a time") to true,
            HeavyUse("test", null, null, position = 1) to false,
            HeavyUse("test", null, null, expectedEnd = HeavyEstimate.Unknown) to true,
        )
        for ((use, holding) in bare) for (lang in listOf(UiLanguage.EN, UiLanguage.KO)) {
            for (line in lines(use, holding, lang) + heavyCapacityLine(HeavyCapacity(total = 2, used = 0, reason = "x"), lang)) {
                assertFalse(line, line.contains("·  ") || line.contains(" · ·") || line.startsWith("·") || line.endsWith("·") || line.endsWith(" "))
            }
        }
    }

    @Test
    fun anOlderGatewayKeepsTheOldRowInBothLanguages() {
        val held = HeavyUse("test", "bun test", start, listOf("test-1", "total-2"))
        assertEquals(listOf("Using a heavy slot: test", "test-1, total-2 · bun test · 20 min ago"), lines(held, true, UiLanguage.EN))
        assertEquals(listOf("헤비슬롯 사용 중: test", "test-1, total-2 · bun test · 20분 전"), lines(held, true, UiLanguage.KO))
        assertEquals(listOf("Waiting for a heavy slot: omo-check", "omo-check"), lines(HeavyUse("omo-check", null, null), false, UiLanguage.EN))
    }
}

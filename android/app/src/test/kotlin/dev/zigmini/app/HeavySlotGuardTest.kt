package dev.zigmini.app

import dev.zigmini.app.ui.HeavySlotMark
import dev.zigmini.app.ui.HeavySlotStyle
import dev.zigmini.app.ui.heavySlotMark
import dev.zigmini.core.HeavyUse
import dev.zigmini.core.HeavyWorkStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

internal typealias HeavySlotRule = (HeavyWorkStatus?) -> HeavySlotMark?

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

class HeavySlotGuardTest {
    @Test fun holdingSuppliesTheKindAndBothGroupsCount() = guardHoldingWins(::heavySlotMark)
    @Test fun singleHoldingUseHasNoAdditionalUse() = guardHoldingAloneCountsOnlyHeldUses(::heavySlotMark)
    @Test fun waitingOnlyHasItsOwnCountAndEmptyDataHasNoMark() = guardWaitingUsesItsOwnCount(::heavySlotMark)
}

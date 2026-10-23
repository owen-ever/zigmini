package dev.zigmini.app

import dev.zigmini.app.ui.headerLeadMaxWidth
import org.junit.Assert.assertEquals
import org.junit.Test
import java.lang.reflect.InvocationTargetException

internal typealias HeaderBudget = (Int, Int, Int?, Boolean, Int, Int) -> Int

/** Exercises the same allocation function called by the actual HeaderLayout measure policy. */
internal fun guardHeaderReservation(budget: HeaderBudget) {
    for (width in listOf(296, 336, 387, 720)) {
        for (inbox in listOf(40, 72, 100)) for (voice in listOf(null, 40, 48)) {
            for (gap in listOf(0, 8, 21)) for (modelMin in listOf(48, 64, 96)) {
                val fixed = inbox + (voice ?: 0) + gap * (if (voice == null) 2 else 3) + modelMin
                assertEquals("width=$width inbox=$inbox voice=$voice gap=$gap model=$modelMin",
                    maxOf(0, width - fixed), budget(width, inbox, voice, true, gap, modelMin))
            }
        }
    }
    assertEquals("no negative constraints when fixed controls exhaust the width", 0, budget(120, 90, 48, true, 8, 64))
    assertEquals("exact boundary", 0, budget(218, 90, 40, true, 8, 64))
    assertEquals("first positive pixel", 1, budget(219, 90, 40, true, 8, 64))
}

internal fun guardHeaderOptionalControls(budget: HeaderBudget) {
    for (width in listOf(0, 120, 336, 720)) for (gap in listOf(0, 8, 21)) {
        for (voice in listOf(null, 40, 48)) {
            val fixed = 72 + (voice ?: 0) + gap * (if (voice == null) 1 else 2)
            assertEquals("absent model reserves neither width nor gap",
                maxOf(0, width - fixed), budget(width, 72, voice, false, gap, 64))
        }
    }
}

internal object HeaderBudgetMutator : CodeMutator("dev.zigmini.app.ui.ScreensKt", { it == "headerLeadMaxWidth" }, emptyMap()) {
    fun budget(bytes: ByteArray): HeaderBudget {
        val method = load(bytes).declaredMethods.single { it.name == "headerLeadMaxWidth" }
        return { width, inbox, voice, model, gap, minimum ->
            try {
                method.invoke(null, width, inbox, voice, model, gap, minimum) as Int
            } catch (e: InvocationTargetException) {
                throw e.targetException
            }
        }
    }
}

class HeaderLayoutGuardTest {
    @Test fun fixedControlsAndModelAreReservedBeforeTheLeadingStatus() = guardHeaderReservation(::headerLeadMaxWidth)
    @Test fun optionalControlsReserveOnlyTheirActualGaps() = guardHeaderOptionalControls(::headerLeadMaxWidth)
}

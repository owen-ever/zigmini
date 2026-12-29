package dev.zigmini.app

import dev.zigmini.app.ui.headerConnectionMaxWidth
import org.junit.Assert.assertEquals
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/** The width, New session, whether a model shows, the gap before the connection, the model's minimum, and its line with the two gaps. */
internal typealias HeaderBudget = (Int, Int, Boolean, Int, Int, Int) -> Int

/** Exercises the same allocation function called by the actual HeaderLayout measure policy. */
internal fun guardHeaderReservation(budget: HeaderBudget) {
    for (width in listOf(296, 336, 387, 720)) {
        for (session in listOf(60, 84, 132)) for (gap in listOf(0, 8, 21)) {
            for (modelMin in listOf(48, 64, 96)) for (divider in listOf(0, 29, 57)) {
                val fixed = session + gap + modelMin + divider
                assertEquals("width=$width session=$session gap=$gap model=$modelMin divider=$divider",
                    maxOf(0, width - fixed), budget(width, session, true, gap, modelMin, divider))
            }
        }
    }
    assertEquals("no negative constraints when the fixed parts exhaust the width", 0, budget(120, 90, true, 8, 64, 29))
    assertEquals("exact boundary", 0, budget(191, 90, true, 8, 64, 29))
    assertEquals("first positive pixel", 1, budget(192, 90, true, 8, 64, 29))
}

internal fun guardHeaderOptionalControls(budget: HeaderBudget) {
    for (width in listOf(0, 120, 336, 720)) for (gap in listOf(0, 8, 21)) {
        for (divider in listOf(0, 29)) {
            assertEquals("absent model reserves neither its minimum nor its line",
                maxOf(0, width - 72 - gap), budget(width, 72, false, gap, 64, divider))
        }
    }
}

internal object HeaderBudgetMutator : CodeMutator("dev.zigmini.app.ui.ChatScreenKt", { it == "headerConnectionMaxWidth" }, emptyMap()) {
    fun budget(bytes: ByteArray): HeaderBudget {
        val method = load(bytes).declaredMethods.single { it.name == "headerConnectionMaxWidth" }
        return { width, session, model, gap, minimum, divider ->
            try {
                method.invoke(null, width, session, model, gap, minimum, divider) as Int
            } catch (e: InvocationTargetException) {
                throw e.targetException
            }
        }
    }
}

class HeaderLayoutGuardTest {
    @Test fun newSessionAndTheModelAreReservedBeforeTheConnection() = guardHeaderReservation(::headerConnectionMaxWidth)
    @Test fun anAbsentModelReservesNothing() = guardHeaderOptionalControls(::headerConnectionMaxWidth)
}

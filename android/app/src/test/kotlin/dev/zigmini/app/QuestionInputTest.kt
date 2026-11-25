package dev.zigmini.app

import dev.zigmini.app.ui.QuestionInputLock
import dev.zigmini.app.ui.questionInputLock
import org.junit.Assert.assertEquals
import org.junit.Test

internal typealias LockRule = (Boolean, List<String>, String?) -> QuestionInputLock

/** Shared with the real-code mutation run: every row of the per-question input rule, on the shipped or a mutated rule. */
internal fun guardQuestionInputLock(rule: LockRule) {
    val rows = listOf(
        Triple(true, emptyList<String>(), null) to QuestionInputLock(choices = false, text = false),
        Triple(true, emptyList<String>(), "") to QuestionInputLock(choices = false, text = false),
        Triple(true, emptyList<String>(), " \t ") to QuestionInputLock(choices = false, text = false),
        Triple(true, emptyList<String>(), " Friday ") to QuestionInputLock(choices = true, text = false),
        Triple(true, listOf("Now"), null) to QuestionInputLock(choices = false, text = true),
        Triple(true, listOf("Web", "App"), "restored") to QuestionInputLock(choices = false, text = true),
        Triple(false, listOf("stale"), "typed") to QuestionInputLock(choices = false, text = false),
        Triple(false, emptyList<String>(), "typed") to QuestionInputLock(choices = false, text = false),
        Triple(false, emptyList<String>(), null) to QuestionInputLock(choices = false, text = false),
    )
    for ((input, expected) in rows) {
        assertEquals("hasOptions=${input.first} selected=${input.second} text=${input.third}", expected, rule(input.first, input.second, input.third))
    }
}

class QuestionInputTest {
    @Test fun theShippedRuleMatchesEveryRow() = guardQuestionInputLock(::questionInputLock)
}

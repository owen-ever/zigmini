package dev.zigmini.app

import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import dev.zigmini.app.ui.BubblePlace
import dev.zigmini.app.ui.bubblePlace
import dev.zigmini.app.ui.markAt
import org.junit.Assert.assertEquals
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/** Where the mark of a usage bar and its bubble stand (`dev.zigmini.app.ui.UsageKt`, improvement 904): the shipped functions or one code mutant of them. */
internal class PaceRules(
    val mark: (pace: Double, width: Float, wide: Float) -> Float,
    val place: (bar: IntRect, mark: Int, size: IntSize, window: IntSize) -> BubblePlace,
)

private const val GAP = 2
private const val MARGIN = 8

internal val shippedPace = PaceRules(::markAt) { bar, mark, size, window -> bubblePlace(bar, mark, size, window, GAP, MARGIN) }

/** Mutation guard 1: the middle of the line stands at its percent of the bar, and the whole line stays on the bar at both ends. */
internal fun guardMarkAt(rules: PaceRules) {
    for ((pace, left) in listOf(50.0 to 99f, 25.0 to 49f, 0.5 to 0f, 99.5 to 198f, 0.0 to 0f, 0.4 to 0f, 100.0 to 198f, 99.8 to 198f)) {
        assertEquals("$pace% of a bar of 200px", left, rules.mark(pace, 200f, 2f), 0.001f)
    }
    assertEquals("a bar thinner than the line", 0f, rules.mark(100.0, 4f, 5f), 0.001f)
}

/** Mutation guard 2: the bubble stands under the bar with its middle on the mark, keeps its margin to the sides of the window, and goes above the bar only where it fits there and not below. */
internal fun guardBubblePlace(rules: PaceRules) {
    fun at(mark: Int, top: Int = 100, width: Int = 120, height: Int = 60) = rules.place(IntRect(20, top, 220, top + 12), mark, IntSize(width, height), IntSize(400, 800))
    assertEquals("its middle on the mark", BubblePlace(IntOffset(90, 114), 60, false), at(150))
    assertEquals("as far left as the margin", BubblePlace(IntOffset(MARGIN, 114), 60, false), at(68))
    assertEquals("the margin at the left", BubblePlace(IntOffset(MARGIN, 114), 22, false), at(30))
    assertEquals("the margin at the right", BubblePlace(IntOffset(272, 114), 118, false), at(390))
    assertEquals("wider than the window", BubblePlace(IntOffset(MARGIN, 114), 142, false), at(150, width = 500))
    assertEquals("fits below to the pixel", BubblePlace(IntOffset(90, 740), 60, false), at(150, top = 726))
    assertEquals("one pixel lower it goes above", BubblePlace(IntOffset(90, 665), 60, true), at(150, top = 727))
    assertEquals("fits above to the pixel", BubblePlace(IntOffset(90, 0), 60, true), at(150, top = 502, height = 500))
    assertEquals("fits on neither side", BubblePlace(IntOffset(90, 515), 60, false), at(150, top = 501, height = 500))
}

internal fun paceGuards(rules: PaceRules) {
    guardMarkAt(rules)
    guardBubblePlace(rules)
}

/** The place of a bubble takes sizes, which Kotlin compiles to a long and to a suffix of the function's name. */
internal object PaceMutator : CodeMutator("dev.zigmini.app.ui.UsageKt", { it == "markAt" || it.startsWith("bubblePlace") }, emptyMap()) {
    private fun packed(size: IntSize): Long = (size.width.toLong() shl 32) or (size.height.toLong() and 0xFFFFFFFFL)

    /** [bytes] as `UsageKt` in its own loader, called through reflection. */
    fun rulesOf(bytes: ByteArray): PaceRules {
        val methods = load(bytes).declaredMethods
        fun call(name: String, vararg args: Any?): Any? =
            try { methods.single { it.name.startsWith(name) }.also { it.isAccessible = true }.invoke(null, *args) } catch (e: InvocationTargetException) { throw e.targetException }
        return PaceRules(
            { pace, width, wide -> call("markAt", pace, width, wide) as Float },
            { bar, mark, size, window -> call("bubblePlace", bar, mark, packed(size), packed(window), GAP, MARGIN) as BubblePlace },
        )
    }
}

class UsagePaceGuardTest {
    @Test fun theLineStandsAtItsPercentAndStaysWholeAtBothEnds() = guardMarkAt(shippedPace)

    @Test fun theBubbleStandsUnderItsMarkInsideTheWindowAndAboveOnlyWhereItMust() = guardBubblePlace(shippedPace)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = paceGuards(PaceMutator.rulesOf(PaceMutator.original))
}

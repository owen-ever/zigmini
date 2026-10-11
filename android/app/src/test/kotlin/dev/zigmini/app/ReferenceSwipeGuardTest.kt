package dev.zigmini.app

import dev.zigmini.app.ui.referenceSwipeAdds
import dev.zigmini.app.ui.referenceSwipeCancels
import dev.zigmini.app.ui.referenceSwipeOffset
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method

/** The left-swipe reference rules: the shipped functions in `ReferenceSwipe.kt` or a code mutant of them. */
internal class SwipeRule(
    val adds: (dx: Float, density: Float) -> Boolean,
    val cancels: (consumed: Boolean, pointers: Int, elapsedMs: Long, longPressMs: Long, dy: Float, touchSlop: Float) -> Boolean,
    val offset: (dx: Float, cancelled: Boolean, density: Float) -> Float,
)

internal val shippedSwipe = SwipeRule(::referenceSwipeAdds, ::referenceSwipeCancels, ::referenceSwipeOffset)

/** Patch 48: the previous 48dp distance lowered by about 15% (48 x 0.85). */
internal const val REFERENCE_SWIPE_DP = 40.8f

/** Mutation guard 1: the release distance adds at exactly 40.8dp and beyond, never short of it or to the right, at each density. */
internal fun guardSwipeDistance(rule: SwipeRule) {
    for (density in listOf(1f, 2f, 2.625f, 3f, 3.5f)) {
        val threshold = -REFERENCE_SWIPE_DP * density
        assertTrue("density=$density: exactly 40.8dp adds", rule.adds(threshold, density))
        assertTrue("density=$density: past 40.8dp adds", rule.adds(threshold - 1f, density))
        assertTrue("density=$density: 44dp, short of the previous 48dp, adds", rule.adds(-44f * density, density))
        assertFalse("density=$density: 40dp does not add", rule.adds(-40f * density, density))
        assertFalse("density=$density: no movement does not add", rule.adds(0f, density))
        assertFalse("density=$density: a right swipe does not add", rule.adds(2 * REFERENCE_SWIPE_DP * density, density))
    }
}

/** Mutation guard 2: consumed events, a second finger, the long-press time and vertical movement past the slop still cancel. */
internal fun guardSwipeCancel(rule: SwipeRule) {
    val slop = 24f
    val longPress = 400L
    assertFalse("a clean horizontal move continues", rule.cancels(false, 1, 0L, longPress, 0f, slop))
    assertFalse("vertical movement up to the slop continues", rule.cancels(false, 1, longPress - 1, longPress, slop, slop))
    assertFalse("upward movement up to the slop continues", rule.cancels(false, 1, 0L, longPress, -slop, slop))
    assertTrue("an event a child consumed cancels", rule.cancels(true, 1, 0L, longPress, 0f, slop))
    assertTrue("a second finger cancels", rule.cancels(false, 2, 0L, longPress, 0f, slop))
    assertTrue("reaching the long-press time cancels", rule.cancels(false, 1, longPress, longPress, 0f, slop))
    assertTrue("passing the long-press time cancels", rule.cancels(false, 1, longPress + 1, longPress, 0f, slop))
    assertTrue("downward movement past the slop cancels", rule.cancels(false, 1, 0L, longPress, slop + 0.5f, slop))
    assertTrue("upward movement past the slop cancels", rule.cancels(false, 1, 0L, longPress, -(slop + 0.5f), slop))
}

/** Mutation guard 3 (patch 34): the row follows a left drag 1:1, stops at 64dp, and rests for right drags or cancelled gestures. */
internal fun guardSwipeOffset(rule: SwipeRule) {
    for (density in listOf(1f, 2.625f, 3f)) {
        val max = 64f * density
        assertEquals("density=$density: rest at no movement", 0f, rule.offset(0f, false, density), 0f)
        assertEquals("density=$density: follows a short left drag", -10f * density, rule.offset(-10f * density, false, density), 0f)
        assertEquals("density=$density: follows at exactly the max", -max, rule.offset(-max, false, density), 0f)
        assertEquals("density=$density: clamps past the max", -max, rule.offset(-max - 50f, false, density), 0f)
        assertEquals("density=$density: a right drag rests", 0f, rule.offset(20f * density, false, density), 0f)
        assertEquals("density=$density: a cancelled left drag rests", 0f, rule.offset(-10f * density, true, density), 0f)
    }
}

/** The in-house bytecode mutator ([CodeMutator]) on the swipe rules in `ReferenceSwipeKt`. */
internal object ReferenceSwipeMutator : CodeMutator(
    "dev.zigmini.app.ui.ReferenceSwipeKt", { it.startsWith("referenceSwipe") },
    mapOf(Regex(".*@FCMP[LG]#.*") to "FCMPL and FCMPG differ only when an operand is NaN; pointer positions and slops are finite"),
) {
    fun ruleOf(bytes: ByteArray): SwipeRule {
        val methods = load(bytes).declaredMethods
        val adds = methods.single { it.name == "referenceSwipeAdds" }
        val cancels = methods.single { it.name == "referenceSwipeCancels" }
        val offset = methods.single { it.name == "referenceSwipeOffset" }
        return SwipeRule(
            { dx, density -> call(adds, dx, density) },
            { consumed, pointers, elapsed, longPress, dy, slop -> call(cancels, consumed, pointers, elapsed, longPress, dy, slop) },
            { dx, cancelled, density -> offset.invoke(null, dx, cancelled, density).unwrapFloat() },
        )
    }

    private fun Any?.unwrapFloat(): Float = this as Float

    private fun call(method: Method, vararg args: Any): Boolean = try {
        method.invoke(null, *args) as Boolean
    } catch (e: InvocationTargetException) {
        throw e.targetException
    }
}

class ReferenceSwipeGuardTest {
    @Test fun releaseDistanceIs40Point8DpAtEveryDensity() = guardSwipeDistance(shippedSwipe)

    @Test fun cancelRulesAreUnchanged() = guardSwipeCancel(shippedSwipe)

    @Test fun rowOffsetFollowsLeftDragUpTo64Dp() = guardSwipeOffset(shippedSwipe)
}

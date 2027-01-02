package dev.zigmini.app

import dev.zigmini.core.UiLanguage
import androidx.compose.ui.semantics.CustomAccessibilityAction
import dev.zigmini.app.ui.referenceSwipeActions
import dev.zigmini.app.ui.referenceSwipeAdds
import dev.zigmini.app.ui.referenceSwipeCancels
import dev.zigmini.app.ui.referenceSwipeOffset
import dev.zigmini.app.ui.referenceSwipeStarted
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method

/** The left-swipe reference rules: the shipped functions in `ReferenceSwipe.kt` or a code mutant of them. */
internal class SwipeRule(
    val adds: (dx: Float, density: Float) -> Boolean,
    val cancels: (consumed: Boolean, pointers: Int, started: Boolean, elapsedMs: Long, longPressMs: Long, dy: Float, touchSlop: Float) -> Boolean,
    val offset: (dx: Float, cancelled: Boolean, density: Float) -> Float,
    val starts: (started: Boolean, elapsedMs: Long, longPressMs: Long, dx: Float, dy: Float, touchSlop: Float) -> Boolean,
    val actions: (seq: Long, enabled: Boolean, add: (Long) -> Unit) -> List<CustomAccessibilityAction>,
)

internal val shippedSwipe =
    SwipeRule(::referenceSwipeAdds, ::referenceSwipeCancels, ::referenceSwipeOffset, ::referenceSwipeStarted,
        { seq, enabled, add -> referenceSwipeActions(seq, enabled, add, UiLanguage.KO) })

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

/**
 * Mutation guard 2: consumed events and a second finger cancel. Before the swipe started, so do the long-press time and vertical movement
 * past the slop; a started swipe outlasts both (bugs 64 and 1120).
 */
internal fun guardSwipeCancel(rule: SwipeRule) {
    val slop = 24f
    val longPress = 400L
    assertFalse("a clean horizontal move continues", rule.cancels(false, 1, false, 0L, longPress, 0f, slop))
    assertFalse("vertical movement up to the slop continues", rule.cancels(false, 1, false, longPress - 1, longPress, slop, slop))
    assertFalse("upward movement up to the slop continues", rule.cancels(false, 1, false, 0L, longPress, -slop, slop))
    assertFalse("a started swipe continues past the long-press time", rule.cancels(false, 1, true, longPress + 1000, longPress, 0f, slop))
    assertTrue("an event a child consumed cancels", rule.cancels(true, 1, false, 0L, longPress, 0f, slop))
    assertTrue("an event a child consumed cancels a started swipe", rule.cancels(true, 1, true, longPress + 1, longPress, 0f, slop))
    assertTrue("a second finger cancels a started swipe", rule.cancels(false, 2, true, 0L, longPress, 0f, slop))
    assertTrue("reaching the long-press time before the swipe started cancels", rule.cancels(false, 1, false, longPress, longPress, 0f, slop))
    assertTrue("passing the long-press time before the swipe started cancels", rule.cancels(false, 1, false, longPress + 1, longPress, 0f, slop))
    for (way in listOf(1f, -1f)) {
        assertTrue("vertical movement past the slop cancels before the start, way=$way", rule.cancels(false, 1, false, 0L, longPress, way * (slop + 0.5f), slop))
        assertFalse("a started swipe holds however far it goes up or down, way=$way", rule.cancels(false, 1, true, 0L, longPress, way * 20 * slop, slop))
    }
}

/** Mutation guard 4 (bug 64): a sideways move past the slop before the long-press time starts the swipe, and it stays started. */
internal fun guardSwipeStart(rule: SwipeRule) {
    val slop = 24f
    val longPress = 400L
    assertTrue("left past the slop just before the long-press time starts", rule.starts(false, longPress - 1, longPress, -(slop + 0.5f), 0f, slop))
    assertTrue("right past the slop starts", rule.starts(false, 0L, longPress, slop + 0.5f, 0f, slop))
    assertFalse("exactly the slop does not start", rule.starts(false, 0L, longPress, -slop, 0f, slop))
    assertFalse("inside the slop does not start", rule.starts(false, 0L, longPress, -1f, 0f, slop))
    assertFalse("past the slop at the long-press time does not start", rule.starts(false, longPress, longPress, -(slop + 0.5f), 0f, slop))
    assertFalse("past the slop after the long-press time does not start", rule.starts(false, longPress + 1, longPress, -(slop + 0.5f), 0f, slop))
    assertTrue("a started swipe stays started, also back inside the slop", rule.starts(true, longPress + 100, longPress, 0f, 0f, slop))
}

/** Mutation guard 6 (bug 1120): the swipe starts only while the finger has gone more sideways than up or down, whichever ways those are. */
internal fun guardSwipeDirection(rule: SwipeRule) {
    val slop = 24f
    for (x in listOf(1f, -1f)) for (y in listOf(1f, -1f)) {
        val at = "x=$x y=$y"
        assertTrue("$at: more sideways starts, also past the slop in height", rule.starts(false, 0L, 400L, x * 60f, y * 59f, slop))
        assertFalse("$at: the same each way is a scroll", rule.starts(false, 0L, 400L, x * 60f, y * 60f, slop))
        assertFalse("$at: more up or down is a scroll", rule.starts(false, 0L, 400L, x * 60f, y * 61f, slop))
        assertTrue("$at: a started swipe may end higher or lower than wide", rule.starts(true, 0L, 400L, x * 10f, y * 90f, slop))
    }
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
        assertEquals("density=$density: a sub-pixel right drag rests", 0f, rule.offset(0.5f, false, density), 0f)
        assertEquals("density=$density: a cancelled left drag rests", 0f, rule.offset(-10f * density, true, density), 0f)
    }
}

/**
 * Mutation guard 5 (improvement 33): with no reference button, TalkBack's single "참조" action adds exactly this message and
 * reports it handled; while references are disabled there is no action.
 */
internal fun guardSwipeAction(rule: SwipeRule) {
    val added = mutableListOf<Long>()
    val action = rule.actions(7L, true) { added += it }.single()
    assertEquals("the action is named 참조", "참조", action.label)
    assertTrue("the action reports it handled the request", action.action())
    assertEquals("the action adds this message once", listOf(7L), added)
    assertTrue("no action while references are disabled", rule.actions(7L, false) { added += it }.isEmpty())
    assertEquals("building the disabled list adds nothing", listOf(7L), added)
}

/** The in-house bytecode mutator ([CodeMutator]) on the swipe rules in `ReferenceSwipeKt`. */
internal object ReferenceSwipeMutator : CodeMutator(
    "dev.zigmini.app.ui.ReferenceSwipeKt", { it.startsWith("referenceSwipe") && !it.endsWith("\$default") },
    mapOf(
        Regex(".*@FCMP[LG]#.*") to "FCMPL and FCMPG differ only when an operand is NaN; pointer positions and slops are finite",
        Regex("referenceSwipeOffset@IFLT#0:boundary") to
            "dx >= 0 and dx > 0 differ only at dx = 0, where the follow branch maxOf(0, -max) also gives 0 (bug 64 run, seed 2674525915231204)",
    ),
) {
    fun ruleOf(bytes: ByteArray): SwipeRule {
        val methods = load(bytes).declaredMethods
        val adds = methods.single { it.name == "referenceSwipeAdds" }
        val cancels = methods.single { it.name == "referenceSwipeCancels" }
        val offset = methods.single { it.name == "referenceSwipeOffset" }
        val starts = methods.single { it.name == "referenceSwipeStarted" }
        val actions = methods.single { it.name == "referenceSwipeActions" }
        return SwipeRule(
            { dx, density -> call(adds, dx, density) },
            { consumed, pointers, started, elapsed, longPress, dy, slop -> call(cancels, consumed, pointers, started, elapsed, longPress, dy, slop) },
            { dx, cancelled, density -> offset.invoke(null, dx, cancelled, density).unwrapFloat() },
            { started, elapsed, longPress, dx, dy, slop -> call(starts, started, elapsed, longPress, dx, dy, slop) },
            { seq, enabled, add -> (invoke(actions, seq, enabled, add, UiLanguage.KO) as List<*>).map { it as CustomAccessibilityAction } },
        )
    }

    private fun Any?.unwrapFloat(): Float = this as Float

    private fun call(method: Method, vararg args: Any): Boolean = invoke(method, *args) as Boolean

    private fun invoke(method: Method, vararg args: Any): Any? = try {
        method.invoke(null, *args)
    } catch (e: InvocationTargetException) {
        throw e.targetException
    }
}

class ReferenceSwipeGuardTest {
    @Test fun releaseDistanceIs40Point8DpAtEveryDensity() = guardSwipeDistance(shippedSwipe)

    @Test fun cancelRulesHoldAndAStartedSwipeOutlastsTheLongPressTimeAndAnArc() = guardSwipeCancel(shippedSwipe)

    @Test fun swipeStartsOnASidewaysMovePastTheSlopBeforeTheLongPressTime() = guardSwipeStart(shippedSwipe)

    @Test fun swipeStartsOnlyOnAMoveMoreSidewaysThanUpOrDown() = guardSwipeDirection(shippedSwipe)

    @Test fun rowOffsetFollowsLeftDragUpTo64Dp() = guardSwipeOffset(shippedSwipe)

    @Test fun talkBackReferenceActionAddsOnlyWhileReferencesAreEnabled() = guardSwipeAction(shippedSwipe)
}

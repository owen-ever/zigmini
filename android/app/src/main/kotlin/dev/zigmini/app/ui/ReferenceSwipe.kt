package dev.zigmini.app.ui

import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.horizontalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.CustomAccessibilityAction
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.strings.ReferenceSwipeStrings
import kotlin.math.abs

/** Released [dx] px from the down position adds the reference when it moved left by at least 40.8dp (48dp lowered by 15%, patch 48). */
internal fun referenceSwipeAdds(dx: Float, density: Float): Boolean = dx <= -40.8f * density

/**
 * Bug 64: the swipe has started once the finger moved [dx] past the touch slop sideways before the long-press time. A started
 * swipe may last longer than the long-press time, so a slow swipe is not released in the middle. Bug 1120: it must have moved more
 * sideways than up or down ([dy]), for from then on the finger is the swipe's until it lifts.
 */
internal fun referenceSwipeStarted(started: Boolean, elapsedMs: Long, longPressMs: Long, dx: Float, dy: Float, touchSlop: Float): Boolean =
    started || (elapsedMs < longPressMs && abs(dx) > touchSlop && abs(dx) > abs(dy))

/**
 * One pointer update cancels the swipe when something else (list scroll, selection, table) [consumed] it or another finger joined. Before
 * the swipe [started], so does the long-press time (bug 64) or a move up or down past the touch slop. A thumb swipes in an arc, so after
 * the start the height no longer counts (bug 1120).
 */
internal fun referenceSwipeCancels(
    consumed: Boolean, pointers: Int, started: Boolean, elapsedMs: Long, longPressMs: Long, dy: Float, touchSlop: Float,
): Boolean = consumed || pointers != 1 || (!started && (elapsedMs >= longPressMs || abs(dy) > touchSlop))

/** Patch 34: the row moves at most 64dp left, past the 40.8dp add distance, so the drag shows it reached the reference point. */
internal const val REFERENCE_SWIPE_MAX_TRAVEL_DP = 64f

/** Row offset in px for a drag [dx] px from the down position: follows a left drag up to the max travel; rest otherwise. */
internal fun referenceSwipeOffset(dx: Float, cancelled: Boolean, density: Float): Float =
    if (cancelled || dx >= 0f) 0f else maxOf(dx, -REFERENCE_SWIPE_MAX_TRAVEL_DP * density)

/**
 * Improvement 33: the app has no reference button, and a screen reader cannot perform the swipe. TalkBack offers this "Reference"
 * (Korean: 참조) action on the message instead. It exists only while a swipe could add the reference, and it adds message [seq].
 */
internal fun referenceSwipeActions(seq: Long, enabled: Boolean, add: (Long) -> Unit, lang: UiLanguage = UiLanguage.EN): List<CustomAccessibilityAction> =
    if (!enabled) emptyList() else listOf(CustomAccessibilityAction(I18n.t(ReferenceSwipeStrings, "swipe.reference", lang)) { add(seq); true })

/** What a released swipe does with its message. */
internal enum class SwipeEnd { None, Reference, Bookmark }

/**
 * The two swipes of a message are one gesture: to the right it is the mirror of the one to the left, with the same distance. [left]: a
 * reference can be added now. [right]: a bookmark is offered. Each side works without the other.
 */
internal fun messageSwipeEnd(dx: Float, density: Float, left: Boolean, right: Boolean): SwipeEnd = when {
    left && referenceSwipeAdds(dx, density) -> SwipeEnd.Reference
    right && referenceSwipeAdds(-dx, density) -> SwipeEnd.Bookmark
    else -> SwipeEnd.None
}

/** Row offset in px of that gesture. [referenceSwipeOffset] rests for a drag the other way, so one of the two parts is always 0. */
internal fun messageSwipeOffset(dx: Float, cancelled: Boolean, density: Float, left: Boolean, right: Boolean): Float {
    val toLeft = if (left) referenceSwipeOffset(dx, cancelled, density) else 0f
    val toRight = if (right) referenceSwipeOffset(-dx, cancelled, density) else 0f
    return toLeft - toRight
}

/**
 * Bug 1105: a table takes every sideways pull on it, also where it has nothing more to show. One that stands at its start ([atStart]) has
 * nothing to show for a pull to the right, so that pull stays the bookmark's ([right]: one is offered). To the left it is the table's, as before.
 */
internal fun messageSwipeKeeps(dx: Float, atStart: Boolean, right: Boolean): Boolean = right && atStart && dx > 0f

/** What scrolls sideways inside a message tells the swipe of that message here that the finger went down on it. */
internal class SideScroll {
    private var touched: ScrollState? = null

    fun touch(state: ScrollState) { touched = state }

    /** Whether the finger that went down just now is on one that stands at its start. Asked once for each finger. */
    fun atStart(): Boolean = (touched?.value == 0).also { touched = null }
}

internal val LocalSideScroll = staticCompositionLocalOf<SideScroll?> { null }

/** [horizontalScroll] for what can stand inside a message of the chat. */
@Composable
internal fun Modifier.scrollsSideways(state: ScrollState): Modifier {
    val message = LocalSideScroll.current ?: return horizontalScroll(state)
    return pointerInput(message, state) {
        awaitEachGesture {
            // Before the message looks at the same finger, which it does in the last pass.
            awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
            message.touch(state)
        }
    }.horizontalScroll(state)
}

/** The right swipe for TalkBack: it marks message [seq], and on the [marked] one it removes the mark. [marked] is null where no bookmark is offered. */
internal fun messageSwipeMarks(seq: Long, marked: Boolean?, mark: (Long?) -> Unit, lang: UiLanguage): List<CustomAccessibilityAction> =
    if (marked == null) emptyList()
    else if (marked) listOf(CustomAccessibilityAction(I18n.t(ReferenceSwipeStrings, "swipe.bookmark.remove", lang)) { mark(null); true })
    else listOf(CustomAccessibilityAction(I18n.t(ReferenceSwipeStrings, "swipe.bookmark", lang)) { mark(seq); true })

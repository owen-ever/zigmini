package dev.zigmini.app.ui

import androidx.compose.ui.semantics.CustomAccessibilityAction
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.strings.ReferenceSwipeStrings
import kotlin.math.abs

/** Released [dx] px from the down position adds the reference when it moved left by at least 40.8dp (48dp lowered by 15%, patch 48). */
internal fun referenceSwipeAdds(dx: Float, density: Float): Boolean = dx <= -40.8f * density

/**
 * Bug 64: the swipe has started once the finger moved [dx] past the touch slop sideways before the long-press time. A started
 * swipe may last longer than the long-press time, so a slow swipe is not released in the middle.
 */
internal fun referenceSwipeStarted(started: Boolean, elapsedMs: Long, longPressMs: Long, dx: Float, touchSlop: Float): Boolean =
    started || (elapsedMs < longPressMs && abs(dx) > touchSlop)

/**
 * One pointer update cancels the swipe when a child (list scroll, selection, table) consumed it, another finger joined, the
 * long-press time passed before the swipe [started] (bug 64), or the finger moved vertically past the touch slop.
 */
internal fun referenceSwipeCancels(
    consumed: Boolean, pointers: Int, started: Boolean, elapsedMs: Long, longPressMs: Long, dy: Float, touchSlop: Float,
): Boolean = consumed || pointers != 1 || (!started && elapsedMs >= longPressMs) || abs(dy) > touchSlop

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

package dev.zigmini.app.ui

import kotlin.math.abs

/** Released [dx] px from the down position adds the reference when it moved left by at least 40.8dp (48dp lowered by 15%, patch 48). */
internal fun referenceSwipeAdds(dx: Float, density: Float): Boolean = dx <= -40.8f * density

/**
 * One pointer update cancels the swipe when a child (list scroll, selection, table) consumed it, another finger joined, the
 * long-press time passed, or the finger moved vertically past the touch slop. These rules are unchanged by patch 48.
 */
internal fun referenceSwipeCancels(consumed: Boolean, pointers: Int, elapsedMs: Long, longPressMs: Long, dy: Float, touchSlop: Float): Boolean =
    consumed || pointers != 1 || elapsedMs >= longPressMs || abs(dy) > touchSlop

package dev.zigmini.app.ui

import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment

/*
 * The hand the user holds the phone with (improvement 900). The buttons of the chat that a thumb reaches for stand on the side of
 * that hand: the tools under the field, the menu of the clip, the radial skill buttons and the two scroll buttons. For the left hand
 * their places are the mirror image of the ones for the right hand, the default. Only places change: the words, the icons and every
 * other page stay as they are, and my messages stay at the right for both hands and only leave the scroll buttons their room on the
 * side of the hand ([mineRoom]). So this is no right-to-left layout, which would turn those too.
 *
 * The choice belongs to the device and not to a gateway, like the theme (ui/Look.kt), and is kept beside it (GatewayStore.KEY_HAND).
 *
 * The rule functions are written without default arguments on purpose: HandMutationTest mutates their bytecode.
 */

/** The two hands, in the order they stand in the choice. [wire] is the word a choice is stored as. */
enum class Hand(val wire: String) {
    Left("left"), Right("right");

    val left: Boolean get() = this == Left
}

/** The hand that holds this device, for what stands deep in the messages. */
internal val LocalHand = staticCompositionLocalOf { Hand.Right }

/** The stored hand. No word, and a word this app does not know, is the right one. */
internal fun handOf(stored: String?): Hand {
    if (stored == Hand.Left.wire) return Hand.Left
    return Hand.Right
}

/** Where something [size] wide stands in a row of [width] when it stands at [x] for the right hand. */
internal fun handX(hand: Hand, x: Int, size: Int, width: Int): Int {
    if (hand.left) return width - x - size
    return x
}

/** The lower corner of the messages on the side of [hand]. */
internal fun handCorner(hand: Hand): Alignment {
    if (hand.left) return Alignment.BottomStart
    return Alignment.BottomEnd
}

/**
 * How far from the edge at one [side] of the chat my messages keep (improvement 919), in dp. On the side of the [hand] stand the scroll
 * buttons, [nav] from the edge and [size] wide, and my messages go to their middle at most. The other side has the edge of the [page].
 */
internal fun mineRoom(hand: Hand, side: Hand, page: Float, nav: Float, size: Float): Float {
    if (hand.left != side.left) return page
    return nav + size / 2
}

/**
 * Where the menu of the clip, [menu] wide, begins in a window of [window]: at the left edge of the clip for the right hand, and for
 * the left hand it ends at the right edge of the clip. Either way it stays inside the window.
 */
internal fun clipMenuX(hand: Hand, clipLeft: Int, clipRight: Int, menu: Int, window: Int): Int {
    val x = if (hand.left) clipRight - menu else clipLeft
    return x.coerceAtMost(window - menu).coerceAtLeast(0)
}

package dev.zigmini.app.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.EaseOut
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusProperties
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import kotlin.math.roundToInt

/*
 * How what opens and closes moves (work 52664c6d), one rule for the app and the web page (web/theme.css --move-open, --move-close):
 * it glides open in 240ms and shut in 180ms, both easing out. It asks for frames only on the way. Pages that change, new messages
 * and pictures that always move are no part of it.
 */

/**
 * How long something takes to open or to close. A [plain] look, the low-spec switch, changes at once; so does everything while
 * Android's own animations are off, which Compose sees to. Written plainly for MotionMutationTest.
 */
internal fun glideMillis(opens: Boolean, plain: Boolean): Int {
    if (plain) return 0
    if (opens) return 240
    return 180
}

/**
 * How much the side column covers what is under it when it is [shown] of its way open: all, but for the last third before the strip.
 * The drawing in it is dark in both looks, and half faded on a light page it is a grey band.
 */
internal fun columnFade(shown: Float): Float = (3 * shown).coerceAtMost(1f)

/** How much of its shadow something that [floats] has when it is [shown] of its way open: none before the last third. See [glidingShadow]. */
internal fun shadowFade(shown: Float): Float = (3 * shown - 2).coerceAtLeast(0f)

/** The way of something that opens or closes, for an animation that can turn back where it stands. */
@Composable
@ReadOnlyComposable
internal fun <T> glide(opens: Boolean): FiniteAnimationSpec<T> = tween(glideMillis(opens, LocalLowSpec.current), easing = EaseOut)

/** Something that is [open] or shut, or on its way there. */
@Stable
internal class Glide(val open: Boolean, private val plain: Boolean, private val way: State<Float>) {
    /** 0 while it is shut and 1 while it is open. Read it where things are measured or drawn, so that a frame composes nothing. */
    val shown: Float get() = if (!plain) way.value else if (open) 1f else 0f

    /** Whether there is anything to draw: what is shut leaves the screen when it has arrived. */
    @Composable
    fun there(): Boolean {
        val left by remember(this) { derivedStateOf { shown > 0f } }
        return open || left
    }

    /** Whether it has come all the way: what it covers can go. */
    @Composable
    fun arrived(): Boolean {
        val full by remember(this) { derivedStateOf { shown >= 1f } }
        return open && full
    }
}

/** What is open when it first shows stands there at once: only a change glides. A second change on the way turns back from where it is. */
@Composable
internal fun rememberGlide(open: Boolean): Glide {
    val way = animateFloatAsState(if (open) 1f else 0f, glide(open), label = "glide")
    val plain = LocalLowSpec.current
    return remember(open, plain) { Glide(open, plain, way) }
}

/**
 * Where the mark of the chosen one in a row or a column stands, counted in items: it glides to [item], and from where it is when that changes
 * on the way. Read it where things are placed or drawn, so that a frame composes nothing.
 */
@Composable
internal fun glidingMark(item: Int): () -> Float {
    val way = animateFloatAsState(item.toFloat(), glide(opens = true), label = "mark")
    return if (LocalLowSpec.current) ({ item.toFloat() }) else ({ way.value })
}

/** The place in px of what stands [at] an item of a row whose items begin [step] px apart. Written plainly for MotionMutationTest. */
internal fun markPlace(at: Float, step: Float): Int = (at * step).roundToInt()

/**
 * The place in px of what stands [at] an item of a row whose items begin at [edges], the last of which is where the row ends: on the way
 * between two items it is as far from the one to the next. A mark that begins there and ends one item further gets its width on the way
 * between items of different widths. Where there is room between the items, their ends are edges of their own: see [markSize]. Written plainly for
 * MotionMutationTest.
 */
internal fun markEdge(at: Float, edges: IntArray): Int {
    val last = edges.size - 1
    if (at >= last) return edges[last]
    val from = at.toInt()
    return edges[from] + ((edges[from + 1] - edges[from]) * (at - from)).roundToInt()
}

/**
 * How long in px a mark [at] an item is when the items of its row or column begin at [starts] and end at [ends], with room between them: it gets
 * the size of the next one on the way there. Written plainly for MotionMutationTest.
 */
internal fun markSize(at: Float, starts: IntArray, ends: IntArray): Int = markEdge(at, ends) - markEdge(at, starts)

/** How much of [item] a mark [at] some place of the row covers, from 0 to 1. Written plainly for MotionMutationTest. */
internal fun markCover(at: Float, item: Int): Float = (1f - abs(at - item)).coerceAtLeast(0f)

/**
 * The room left for a bar of [bar] px while the keyboard stands [keyboard] px over what the system keeps free at the bottom, [tall] px once it is open.
 * The keyboard takes that room before any other, so what stands over the two does not move until it is used up. A keyboard lower than the bar has
 * all of it when it is open. Written plainly for MotionMutationTest.
 */
internal fun barRoom(bar: Int, keyboard: Int, tall: Int): Int {
    if (keyboard <= 0) return bar
    if (keyboard >= tall || keyboard >= bar) return 0
    if (tall >= bar) return bar - keyboard
    return bar - bar * keyboard / tall
}

/** The last [value] from while it was [open]: what is on its way out keeps its words. */
@Composable
internal fun <T> lastWhile(open: Boolean, value: T): T {
    val last = remember { mutableListOf<T>() }
    if (open || last.isEmpty()) {
        last.clear()
        last += value
    }
    return last[0]
}

/** Something that floats open over the page: it fades in on its way up to its place. A shadow around it is not cut off at its edges: see [glidingShadow]. */
internal fun Modifier.floats(glide: Glide): Modifier = graphicsLayer {
    alpha = glide.shown
    translationY = (1f - glide.shown) * 12.dp.toPx()
    compositingStrategy = CompositingStrategy.ModulateAlpha
}.leaving(!glide.open)

/**
 * The shadow of something that [floats]. Android draws it under the whole of its layer, so while that is still faint the shadow shows
 * through as a grey frame. It comes in the last third of the way, when there is hardly anything left to see through.
 */
internal fun Modifier.glidingShadow(glide: Glide, elevation: Dp, around: Shape): Modifier = graphicsLayer {
    val there = shadowFade(glide.shown)
    shadowElevation = elevation.toPx() * there
    ambientShadowColor = Color.Black.copy(alpha = there)
    spotShadowColor = ambientShadowColor
    shape = around
    clip = false
}

@Composable
internal fun Floating(open: Boolean, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val glide = rememberGlide(open)
    if (glide.there()) Box(modifier.floats(glide)) { CopyOnSelect(pane = true, content = content) }
}

/**
 * Cuts off what stands out of its place while [glides] says so, for the eye and for the finger: a press under the edge of what still unfolds must not
 * reach a button in there that nobody sees yet. At rest a shadow or the line of the focus may reach out.
 */
private fun Modifier.cutWhile(glides: () -> Boolean): Modifier = graphicsLayer { clip = glides() }

/** Something that unfolds in place, down from [shut] px: what stands under it moves along. */
internal fun Modifier.unfolds(glide: Glide, shut: () -> Int = { 0 }): Modifier = cutWhile { glide.shown < 1f }.layout { measurable, constraints ->
    val placeable = measurable.measure(constraints)
    val low = shut().coerceAtMost(placeable.height)
    layout(placeable.width, glidedHeight(low, placeable.height, glide.shown)) { placeable.place(0, 0) }
}

/** [content] under what opens it. [gap] is the room between the two, which unfolds with it: put both in one column without a gap of its own. */
@Composable
internal fun Unfolding(open: Boolean, gap: Dp = 0.dp, content: @Composable () -> Unit) {
    val glide = rememberGlide(open)
    if (!glide.there()) return
    Box(Modifier.unfolds(glide).graphicsLayer { alpha = glide.shown }.leaving(!open).padding(top = gap)) { content() }
}

/** One thing in the place of another: the new [target] fades in while the height goes from the old one's to its own. [opens]: it is what a press opened. */
@Composable
internal fun <T> Swapping(target: T, opens: Boolean, modifier: Modifier = Modifier, content: @Composable (T) -> Unit) {
    val height = remember { IntArray(1) }
    val plain = LocalLowSpec.current
    val known = remember { BooleanArray(1) }
    val way = remember(target) { Animatable(if (known[0] && !plain) 0f else 1f) }
    val from = remember(target) { height[0] }
    known[0] = true
    val spec = glide<Float>(opens)
    LaunchedEffect(way) { way.animateTo(1f, spec) }
    Box(
        modifier.cutWhile { way.value < 1f }.layout { measurable, constraints ->
            val placeable = measurable.measure(constraints)
            height[0] = glidedHeight(from, placeable.height, way.value)
            layout(placeable.width, height[0]) { placeable.place(0, 0) }
        }.graphicsLayer { alpha = way.value },
    ) { key(target) { content(target) } }
}

/** What [leaves] still shows for a moment, but no press reaches it and TalkBack does not read it. */
internal fun Modifier.leaving(leaves: Boolean): Modifier = if (!leaves) this else clearAndSetSemantics { }.pointerInput(Unit) {
    awaitPointerEventScope { while (true) awaitPointerEvent(PointerEventPass.Initial).changes.forEach { it.consume() } }
}

/**
 * What [leaves] takes no focus. Of the rest each thing says itself whether it takes one: to say yes for it here would give a button the focus under
 * a finger, and with it the line that is meant for a keyboard. Written plainly for MotionMutationTest.
 */
internal fun FocusProperties.noFocusWhen(leaves: Boolean) {
    if (leaves) canFocus = false
}

/** The place inside a row that stood [offset] deep in it while it was [size] high, once it is [newSize] high. Written plainly for MotionMutationTest. */
internal fun keptOffset(offset: Int, size: Int, newSize: Int): Int {
    if (size <= 0) return 0
    return (offset.toLong() * newSize / size).toInt()
}

/**
 * How far the row at the top of a list that follows its end goes out of sight, [offset] px before, when the list has [lost] px of its height. The end
 * needs just that much, and there the list stops by itself. One that stood a little above its end makes that up on the way, as much again and no
 * more, so it goes along with what takes the room and never jumps. Written plainly for MotionMutationTest.
 */
internal fun endOffset(offset: Int, lost: Int): Int = offset + 2 * lost

/**
 * Where a page that is scrolled [at] px down goes when the part at its top, [before] px high, gets [after] px. Once that part is out of sight the page
 * goes along with it. While some of it shows, the page stays, and what stands under the part moves; a part that shuts takes the page no further
 * than to its own end. At its start a page always stays there. Written plainly for MotionMutationTest.
 */
internal fun keptScroll(at: Int, before: Int, after: Int): Int {
    if (at < before) return minOf(at, after)
    if (at == 0) return 0
    return at + after - before
}

/** The height on the way [from] one [to] another, [shown] of 0 to 1 along. Written plainly for MotionMutationTest. */
internal fun glidedHeight(from: Int, to: Int, shown: Float): Int = from + ((to - from) * shown).roundToInt()

/**
 * Keeps the place of a page that [scroll]s while the part at its top opens or closes out of sight ([keptScroll]), in the very frame that moves it.
 * [top] tells how high that part is, once the page is measured. Put it before the scroll itself.
 */
@Composable
internal fun Modifier.keepsPlace(scroll: ScrollState, top: () -> Int): Modifier {
    val seen = remember(scroll) { intArrayOf(-1) }
    return layout { measurable, constraints ->
        // Nothing here is subscribed to: a new height is the reason to look, a scroll is not.
        val at = Snapshot.withoutReadObservation { scroll.value }
        val placeable = measurable.measure(constraints)
        Snapshot.withoutReadObservation {
            val before = seen[0]
            seen[0] = top()
            // A page that got shorter may have been sent back to its new end already.
            if (before >= 0) scroll.dispatchRawDelta((keptScroll(at, before, seen[0]) - scroll.value).toFloat())
        }
        layout(placeable.width, placeable.height) { placeable.place(0, 0) }
    }
}

/** Further than any chat is long: a list that is sent there stops at its end. */
private const val FAR = 1_000_000

/**
 * Keeps the place of a list that gets another size. By itself a list holds the row at its top. With less room its last words would go behind
 * what took the room (the keyboard, a draft of more lines, a photo, the line of the voice), and in another width, as when the side column opens
 * or closes, its lines break anew, so the same offset would show other words. A list that follows its end stays there, in the very frame that
 * takes the room; any other one keeps the row at its top, as far into it as before. [count] is how many rows the list has.
 */
@Composable
internal fun Modifier.keepsPlace(list: LazyListState, count: Int, follows: () -> Boolean): Modifier {
    // Saved with the list: Android builds the page anew for a phone that folds or unfolds, and the list comes back in another size.
    val seen = rememberSaveable(list) { IntArray(2) }
    return layout { measurable, constraints ->
        val turns = seen[0] != 0 && seen[0] != constraints.maxWidth
        val lost = seen[1] - constraints.maxHeight
        seen[0] = constraints.maxWidth
        seen[1] = constraints.maxHeight
        // Nothing here is subscribed to: a new size is the reason to look, a scroll is not.
        val first = Snapshot.withoutReadObservation { if (turns || lost > 0) list.layoutInfo.visibleItemsInfo.firstOrNull() else null }
        val toEnd = count > 0 && (turns || lost > 0) && Snapshot.withoutReadObservation(follows)
        if (toEnd) {
            if (turns || first == null) list.requestScrollToItem(count - 1, FAR)
            else list.requestScrollToItem(first.index, endOffset(-first.offset, lost))
        }
        val placeable = measurable.measure(constraints)
        if (first != null && turns && !toEnd) {
            val size = Snapshot.withoutReadObservation { list.layoutInfo.visibleItemsInfo.firstOrNull { it.index == first.index }?.size }
            if (size != null) list.requestScrollToItem(first.index, keptOffset(-first.offset, first.size, size))
        }
        layout(placeable.width, placeable.height) { placeable.place(0, 0) }
    }
}

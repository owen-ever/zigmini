package dev.zigmini.app

import androidx.compose.ui.focus.FocusProperties
import dev.zigmini.app.ui.barRoom
import dev.zigmini.app.ui.columnFade
import dev.zigmini.app.ui.endOffset
import dev.zigmini.app.ui.glideMillis
import dev.zigmini.app.ui.glidedHeight
import dev.zigmini.app.ui.keptOffset
import dev.zigmini.app.ui.keptScroll
import dev.zigmini.app.ui.markCover
import dev.zigmini.app.ui.markEdge
import dev.zigmini.app.ui.markPlace
import dev.zigmini.app.ui.markSize
import dev.zigmini.app.ui.noFocusWhen
import dev.zigmini.app.ui.shadowFade
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/** The rules of ui/Motion.kt (work 52664c6d): the shipped functions or a code mutant of them. */
internal class MotionRules(
    val millis: (opens: Boolean, plain: Boolean) -> Int,
    val kept: (offset: Int, size: Int, newSize: Int) -> Int,
    val height: (from: Int, to: Int, shown: Float) -> Int,
    val column: (shown: Float) -> Float,
    val shadow: (shown: Float) -> Float,
    val place: (at: Float, step: Float) -> Int,
    val cover: (at: Float, item: Int) -> Float,
    val edge: (at: Float, edges: IntArray) -> Int,
    val size: (at: Float, starts: IntArray, ends: IntArray) -> Int,
    val room: (bar: Int, keyboard: Int, tall: Int) -> Int,
    val end: (offset: Int, lost: Int) -> Int,
    val focus: (leaves: Boolean, own: Boolean) -> Boolean,
    val scroll: (at: Int, before: Int, after: Int) -> Int,
)

/** Whether something takes the focus that would say [own] itself, after [rule] had its say. */
private fun focusAfter(own: Boolean, rule: (FocusProperties) -> Unit): Boolean =
    object : FocusProperties { override var canFocus = own }.also(rule).canFocus

internal val shippedMotion =
    MotionRules(::glideMillis, ::keptOffset, ::glidedHeight, ::columnFade, ::shadowFade, ::markPlace, ::markCover, ::markEdge, ::markSize, ::barRoom,
        ::endOffset, { leaves, own -> focusAfter(own) { it.noFocusWhen(leaves) } }, ::keptScroll)

/** Mutation guard 1: 240ms open, 180ms shut, as on the web page, and no time at all in the low-spec look. */
internal fun guardGlide(rules: MotionRules) {
    assertEquals("open and shut", listOf(240, 180), listOf(rules.millis(true, false), rules.millis(false, false)))
    assertEquals("the low-spec look", listOf(0, 0), listOf(rules.millis(true, true), rules.millis(false, true)))
}

/** Mutation guard 2: a place keeps its share of a row that gets higher or lower. */
internal fun guardKeptOffset(rules: MotionRules) {
    assertEquals("half way stays half way", listOf(150, 25, 50), listOf(rules.kept(50, 100, 300), rules.kept(50, 100, 50), rules.kept(50, 100, 100)))
    assertEquals("the top stays the top", 0, rules.kept(0, 100, 300))
    assertEquals("a very long answer", 1_500_000, rules.kept(2_000_000, 4_000_000, 3_000_000))
    assertEquals("a row without a height", 0, rules.kept(5, 0, 40))
}

/** Mutation guard 3: what unfolds begins at its first height, ends at its last one and goes evenly between them, up and down. */
internal fun guardGlidedHeight(rules: MotionRules) {
    assertEquals("up", listOf(40, 70, 100), listOf(0f, 0.5f, 1f).map { rules.height(40, 100, it) })
    assertEquals("down", listOf(100, 85, 40), listOf(0f, 0.25f, 1f).map { rules.height(100, 40, it) })
}

/** Mutation guard 4: the side column is whole but for its last third, and a shadow stands only in the last third, when hardly anything shows through. */
internal fun guardFades(rules: MotionRules) {
    val way = listOf(0f, 0.1f, 0.25f, 0.5f, 0.75f, 0.9f, 1f)
    for ((shown, whole) in way.zip(listOf(0f, 0.3f, 0.75f, 1f, 1f, 1f, 1f))) assertEquals("the column at $shown", whole, rules.column(shown), 1e-4f)
    for ((shown, whole) in way.zip(listOf(0f, 0f, 0f, 0f, 0.25f, 0.7f, 1f))) assertEquals("the shadow at $shown", whole, rules.shadow(shown), 1e-4f)
}

/** Mutation guard 5: the mark of the chosen one stands on whole pixels, on each item and on the way between two of them. */
internal fun guardMarkPlace(rules: MotionRules) {
    assertEquals("on the items", listOf(0, 251, 501, 752), listOf(0f, 1f, 2f, 3f).map { rules.place(it, 250.67f) })
    assertEquals("on the way", listOf(125, 376), listOf(0.5f, 1.5f).map { rules.place(it, 250.67f) })
}

/** Mutation guard 6: the mark covers the item it stands on, two items by halves on its way between them, and none that is an item away or more. */
internal fun guardMarkCover(rules: MotionRules) {
    for ((at, covers) in listOf(0f to listOf(1f, 0f, 0f, 0f), 1.25f to listOf(0f, 0.75f, 0.25f, 0f), 2.5f to listOf(0f, 0f, 0.5f, 0.5f), 3f to listOf(0f, 0f, 0f, 1f))) {
        for ((item, cover) in covers.withIndex()) assertEquals("item $item with the mark at $at", cover, rules.cover(at, item), 1e-4f)
    }
}

/** Three words of different widths: where each of them begins, and where the last one ends. */
private fun edges(rules: MotionRules, vararg at: Float) = at.map { rules.edge(it, intArrayOf(0, 135, 486, 621)) }

/** Mutation guard 7: an edge of the mark stands where its word begins. */
internal fun guardMarkEdge(rules: MotionRules) {
    assertEquals("on the words", listOf(0, 135, 486), edges(rules, 0f, 1f, 2f))
}

/** Mutation guard 8: between two words an edge has gone as much of the way from the one to the next as the mark has, on whole pixels. */
internal fun guardMarkEdgeOnTheWay(rules: MotionRules) {
    assertEquals("on the way", listOf(34, 223, 398, 587), edges(rules, 0.25f, 1.25f, 1.75f, 2.75f))
}

/** Mutation guard 9: the mark on the last word ends where the row ends, and never past it. */
internal fun guardMarkEdgeAtTheEnd(rules: MotionRules) {
    assertEquals("the end of the row", listOf(621, 621), edges(rules, 3f, 3.2f))
    assertEquals("a row of one word", listOf(0, 90), listOf(0f, 1f).map { rules.edge(it, intArrayOf(0, 90)) })
}

/** The room of a bar of 100px on the way of a keyboard that is [tall] px once it is open. */
private fun rooms(rules: MotionRules, tall: Int, vararg keyboards: Int) = keyboards.map { rules.room(100, it, tall) }

/** Mutation guard 10: the bar has all its room without a keyboard, and one that gets at least as high as the bar takes it px by px until none is left. */
internal fun guardBarRoom(rules: MotionRules) {
    assertEquals("no keyboard, and none seen before", listOf(100, 100, 100, 100), rooms(rules, 300, -24, 0) + rooms(rules, 0, -24, 0))
    assertEquals("a keyboard higher than the bar", listOf(99, 60, 1, 0, 0, 0, 0), rooms(rules, 300, 1, 40, 99, 100, 150, 300, 320))
    assertEquals("a keyboard as high as the bar", listOf(99, 60, 1, 0, 0), rooms(rules, 100, 1, 40, 99, 100, 120))
}

/** Mutation guard 11: a keyboard lower than the bar takes the room evenly, and has all of it once it is open. */
internal fun guardBarRoomOverALowKeyboard(rules: MotionRules) {
    assertEquals("on the way", listOf(99, 67, 50, 2), rooms(rules, 60, 1, 20, 30, 59))
    assertEquals("open, and higher than it was before", listOf(0, 0, 0), rooms(rules, 60, 60, 80, 120))
}

/** Mutation guard 12: a list that stands at its end gets there again in less room, and stays where it is in the same room. */
internal fun guardEndStays(rules: MotionRules) {
    for ((offset, lost) in listOf(10 to 3, 0 to 5, 100 to 30)) assertTrue("$offset px in, $lost px less", rules.end(offset, lost) >= offset + lost)
    assertEquals("the same room", 7, rules.end(7, 0))
}

/** Mutation guard 13: a list a little above its end goes twice as fast as its room gets lower, and no faster. */
internal fun guardEndWithoutAJump(rules: MotionRules) {
    assertEquals(listOf(16, 10, 160), listOf(rules.end(10, 3), rules.end(0, 5), rules.end(100, 30)))
}

/** Mutation guard 14: what leaves takes no focus, and what is there takes one or not as it says itself. */
internal fun guardFocus(rules: MotionRules) {
    assertEquals("what leaves", listOf(false, false), listOf(true, false).map { rules.focus(true, it) })
    assertEquals("what is there", listOf(true, false), listOf(true, false).map { rules.focus(false, it) })
}

/** Three items of different heights with 12px between them, the mark at each of [at]. */
private fun sizes(rules: MotionRules, vararg at: Float) = at.map { rules.size(it, intArrayOf(0, 66, 152), intArrayOf(54, 140, 206)) }

/** Mutation guard 15: the mark is as high as the item it stands on, and the room between two items is no part of it. */
internal fun guardMarkSize(rules: MotionRules) {
    assertEquals("on the items", listOf(54, 74, 54), sizes(rules, 0f, 1f, 2f))
}

/** Mutation guard 16: between items of different heights the mark gets the height of the next one evenly. */
internal fun guardMarkSizeOnTheWay(rules: MotionRules) {
    assertEquals("on the way", listOf(59, 64, 64, 59), sizes(rules, 0.25f, 0.5f, 1.5f, 1.75f))
}

/** Mutation guard 17: a page that is scrolled past its top part goes along with it, down and up, also when it stands right at the end of that part. */
internal fun guardScrollPastTheTopPart(rules: MotionRules) {
    assertEquals("it opens", listOf(260, 110, 120), listOf(rules.scroll(60, 0, 200), rules.scroll(80, 50, 80), rules.scroll(50, 50, 120)))
    assertEquals("it shuts", listOf(60, 0), listOf(rules.scroll(260, 200, 0), rules.scroll(200, 200, 0)))
}

/** Mutation guard 18: while the top part shows, the page stays and lets it open; one that shuts takes the page back to its own end and no further. */
internal fun guardScrollInTheTopPart(rules: MotionRules) {
    assertEquals("it opens", 50, rules.scroll(50, 100, 200))
    assertEquals("it shuts", listOf(50, 40, 0), listOf(80, 40, 0).map { rules.scroll(50, 100, it) })
}

/** Mutation guard 19: a page at its start stays there, so that what opens at its top is seen. */
internal fun guardScrollAtTheStart(rules: MotionRules) {
    assertEquals(listOf(0, 0, 0), listOf(rules.scroll(0, 0, 200), rules.scroll(0, 50, 200), rules.scroll(0, 200, 0)))
}

internal fun motionGuards(rules: MotionRules) {
    guardGlide(rules)
    guardKeptOffset(rules)
    guardGlidedHeight(rules)
    guardFades(rules)
    guardMarkPlace(rules)
    guardMarkCover(rules)
    guardMarkEdge(rules)
    guardMarkEdgeOnTheWay(rules)
    guardMarkEdgeAtTheEnd(rules)
    guardBarRoom(rules)
    guardBarRoomOverALowKeyboard(rules)
    guardEndStays(rules)
    guardEndWithoutAJump(rules)
    guardFocus(rules)
    guardMarkSize(rules)
    guardMarkSizeOnTheWay(rules)
    guardScrollPastTheTopPart(rules)
    guardScrollInTheTopPart(rules)
    guardScrollAtTheStart(rules)
}

private val MOTION_RULES =
    setOf("glideMillis", "keptOffset", "keptScroll", "glidedHeight", "columnFade", "shadowFade", "markPlace", "markCover", "markEdge", "markSize", "barRoom", "endOffset", "noFocusWhen")

private val MOTION_EQUIVALENT = mapOf(
    Regex("markEdge@FCMPL#.*:toFCMPG") to "FCMPL and FCMPG differ only when an operand is NaN; the place of a mark is finite",
    Regex("barRoom@IF_ICMPGE#0:boundary") to "a keyboard as high as it gets leaves bar - bar * tall / tall = 0 under a higher bar, and the next test gives 0 for a lower one",
    Regex("barRoom@IF_ICMPLT#0:boundary") to "a keyboard as high as the bar gets here only on its way to more, where bar - keyboard is 0 too",
    Regex("barRoom@IF_ICMPLT#1:boundary") to "when the open keyboard is as high as the bar, bar * keyboard / tall is keyboard, so both ways give the same room",
)

internal object MotionMutator : CodeMutator("dev.zigmini.app.ui.MotionKt", { it in MOTION_RULES }, MOTION_EQUIVALENT) {
    fun rules(bytes: ByteArray): MotionRules {
        val methods = load(bytes).declaredMethods.filter { it.name in MOTION_RULES }.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? = try {
            methods.getValue(name).invoke(null, *args)
        } catch (e: InvocationTargetException) {
            throw e.targetException
        }
        return MotionRules(
            { opens, plain -> call("glideMillis", opens, plain) as Int }, { offset, size, newSize -> call("keptOffset", offset, size, newSize) as Int },
            { from, to, shown -> call("glidedHeight", from, to, shown) as Int },
            { shown -> call("columnFade", shown) as Float }, { shown -> call("shadowFade", shown) as Float },
            { at, step -> call("markPlace", at, step) as Int }, { at, item -> call("markCover", at, item) as Float },
            { at, edges -> call("markEdge", at, edges) as Int },
            { at, starts, ends -> call("markSize", at, starts, ends) as Int },
            { bar, keyboard, tall -> call("barRoom", bar, keyboard, tall) as Int },
            { offset, lost -> call("endOffset", offset, lost) as Int },
            { leaves, own -> focusAfter(own) { call("noFocusWhen", it, leaves) } },
            { at, before, after -> call("keptScroll", at, before, after) as Int },
        )
    }
}

class MotionGuardTest {
    @Test fun whatOpensAndClosesTakesOneTimeEverywhereAndNoneInTheLowSpecLook() = guardGlide(shippedMotion)

    @Test fun aPlaceKeepsItsShareOfARowWhoseLinesBreakAnew() = guardKeptOffset(shippedMotion)

    @Test fun whatUnfoldsGoesFromItsFirstHeightToItsLast() = guardGlidedHeight(shippedMotion)

    @Test fun theSideColumnIsNoGreyBandAndAShadowNoGreyFrame() = guardFades(shippedMotion)

    @Test fun theMarkOfTheChosenOneStandsOnItsItemAndGoesEvenlyToTheNext() = guardMarkPlace(shippedMotion)

    @Test fun theMarkCoversWhatItStandsOn() = guardMarkCover(shippedMotion)

    @Test fun anEdgeOfTheMarkStandsWhereItsWordBegins() = guardMarkEdge(shippedMotion)

    @Test fun anEdgeOfTheMarkGoesEvenlyBetweenWordsOfDifferentWidths() = guardMarkEdgeOnTheWay(shippedMotion)

    @Test fun theMarkOfTheLastWordEndsWithTheRow() = guardMarkEdgeAtTheEnd(shippedMotion)

    @Test fun theMarkIsAsHighAsItsItem() = guardMarkSize(shippedMotion)

    @Test fun theMarkGetsTheHeightOfTheNextItemOnTheWay() = guardMarkSizeOnTheWay(shippedMotion)

    @Test fun theKeyboardTakesTheRoomOfTheBarBeforeAnyOther() = guardBarRoom(shippedMotion)

    @Test fun aKeyboardLowerThanTheBarTakesAllOfItsRoomEvenly() = guardBarRoomOverALowKeyboard(shippedMotion)

    @Test fun aListAtItsEndGetsThereAgainInLessRoom() = guardEndStays(shippedMotion)

    @Test fun aListALittleAboveItsEndNeverJumpsThere() = guardEndWithoutAJump(shippedMotion)

    @Test fun whatLeavesTakesNoFocusAndTheRestSaysItself() = guardFocus(shippedMotion)

    @Test fun aPageScrolledPastItsTopPartGoesAlongWithIt() = guardScrollPastTheTopPart(shippedMotion)

    @Test fun aPageThatShowsItsTopPartLetsItOpenAndShut() = guardScrollInTheTopPart(shippedMotion)

    @Test fun aPageAtItsStartShowsWhatOpensThere() = guardScrollAtTheStart(shippedMotion)
}

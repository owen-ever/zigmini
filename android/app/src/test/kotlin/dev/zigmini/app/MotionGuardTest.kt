package dev.zigmini.app

import dev.zigmini.app.ui.columnFade
import dev.zigmini.app.ui.glideMillis
import dev.zigmini.app.ui.glidedHeight
import dev.zigmini.app.ui.keptOffset
import dev.zigmini.app.ui.markCover
import dev.zigmini.app.ui.markEdge
import dev.zigmini.app.ui.markPlace
import dev.zigmini.app.ui.shadowFade
import org.junit.Assert.assertEquals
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
)

internal val shippedMotion = MotionRules(::glideMillis, ::keptOffset, ::glidedHeight, ::columnFade, ::shadowFade, ::markPlace, ::markCover, ::markEdge)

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
}

private val MOTION_RULES = setOf("glideMillis", "keptOffset", "glidedHeight", "columnFade", "shadowFade", "markPlace", "markCover", "markEdge")

private val MOTION_EQUIVALENT = mapOf(
    Regex("markEdge@FCMPL#.*:toFCMPG") to "FCMPL and FCMPG differ only when an operand is NaN; the place of a mark is finite",
)

internal object MotionMutator : CodeMutator("dev.zigmini.app.ui.MotionKt", { it in MOTION_RULES }, MOTION_EQUIVALENT) {
    fun rules(bytes: ByteArray): MotionRules {
        val methods = load(bytes).declaredMethods.filter { it.name in MOTION_RULES }.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any = try {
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
}

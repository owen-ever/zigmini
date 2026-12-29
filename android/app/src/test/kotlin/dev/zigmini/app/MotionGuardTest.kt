package dev.zigmini.app

import dev.zigmini.app.ui.columnFade
import dev.zigmini.app.ui.glideMillis
import dev.zigmini.app.ui.glidedHeight
import dev.zigmini.app.ui.keptOffset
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
)

internal val shippedMotion = MotionRules(::glideMillis, ::keptOffset, ::glidedHeight, ::columnFade, ::shadowFade)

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

internal fun motionGuards(rules: MotionRules) {
    guardGlide(rules)
    guardKeptOffset(rules)
    guardGlidedHeight(rules)
    guardFades(rules)
}

private val MOTION_RULES = setOf("glideMillis", "keptOffset", "glidedHeight", "columnFade", "shadowFade")

internal object MotionMutator : CodeMutator("dev.zigmini.app.ui.MotionKt", { it in MOTION_RULES }, emptyMap()) {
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
        )
    }
}

class MotionGuardTest {
    @Test fun whatOpensAndClosesTakesOneTimeEverywhereAndNoneInTheLowSpecLook() = guardGlide(shippedMotion)

    @Test fun aPlaceKeepsItsShareOfARowWhoseLinesBreakAnew() = guardKeptOffset(shippedMotion)

    @Test fun whatUnfoldsGoesFromItsFirstHeightToItsLast() = guardGlidedHeight(shippedMotion)

    @Test fun theSideColumnIsNoGreyBandAndAShadowNoGreyFrame() = guardFades(shippedMotion)
}

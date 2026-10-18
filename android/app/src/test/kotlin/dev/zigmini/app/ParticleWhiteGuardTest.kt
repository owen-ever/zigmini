package dev.zigmini.app

import dev.zigmini.app.ui.WHITE_LUM
import dev.zigmini.app.ui.WHITE_THIN
import dev.zigmini.app.ui.keepsIconPoint
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.random.Random

/** Improvement 36 rule: the shipped `keepsIconPoint`, or a code mutant of it. */
internal typealias WhiteRule = (Float, Float) -> Boolean

internal val shippedWhiteRule: WhiteRule = { lum, pick -> keepsIconPoint(lum, pick) }

/** Mutation guard 1: only near-white points (lum >= 0.75) with a pick under 0.15 are dropped, at the exact edges. */
internal fun guardOnlyFewWhitePointsAreDropped(rule: WhiteRule) {
    assertFalse("white, low pick: dropped", rule(0.9f, 0.1f))
    assertFalse("edge lum 0.75, pick just under 0.15: dropped", rule(0.75f, 0.1499f))
    assertFalse("pure white, pick 0: dropped", rule(1f, 0f))
    assertTrue("white, pick 0.15: kept", rule(0.9f, 0.15f))
    assertTrue("white, high pick: kept", rule(1f, 0.99f))
    assertTrue("just under the white bucket: kept", rule(0.7499f, 0f))
    assertTrue("dark: kept", rule(0.1f, 0f))
}

/** Mutation guard 2: over many points about 15% of the white ones go and none of the others. */
internal fun guardTheWhiteShareIsSmall(rule: WhiteRule) {
    val random = Random(36)
    var white = 0
    var whiteKept = 0
    repeat(20_000) {
        val lum = random.nextFloat()
        val kept = rule(lum, random.nextFloat())
        if (lum >= 0.75f) { white++; if (kept) whiteKept++ } else assertTrue("non-white $lum kept", kept)
    }
    val dropped = 1f - whiteKept.toFloat() / white
    assertTrue("dropped share $dropped is about 15%", dropped in 0.13f..0.17f)
}

internal object WhiteRuleMutator : CodeMutator(
    "dev.zigmini.app.ui.ParticleHubKt", { it == "keepsIconPoint" },
    mapOf(
        Regex("keepsIconPoint@FCMP[GL]#\\d+:toFCMP[LG]") to "FCMPG and FCMPL differ only when an operand is NaN; lum comes from pixel bytes " +
            "and pick from Random.nextFloat sums, so neither is ever NaN",
    ),
)

internal fun whiteRuleOf(bytes: ByteArray): WhiteRule {
    val method = WhiteRuleMutator.load(bytes).declaredMethods.single { it.name == "keepsIconPoint" }
    return { lum, pick -> invoke(method, lum, pick) as Boolean }
}

internal fun whiteGuards(rule: WhiteRule) {
    guardOnlyFewWhitePointsAreDropped(rule)
    guardTheWhiteShareIsSmall(rule)
}

class ParticleWhiteGuardTest {
    @Test fun onlyAFewNearWhitePointsAreDropped() = guardOnlyFewWhitePointsAreDropped(shippedWhiteRule)

    @Test fun aboutFifteenPercentOfTheWhitePointsGo() = guardTheWhiteShareIsSmall(shippedWhiteRule)

    @Test fun theMutantLoaderReproducesTheShippedRule() = whiteGuards(whiteRuleOf(WhiteRuleMutator.original))

    @Test
    fun theThinningIsSmall() {
        assertEquals(0.75f, WHITE_LUM, 0f)
        assertEquals(0.15f, WHITE_THIN, 0f)
        assertTrue(WhiteRuleMutator.all().isNotEmpty())
    }
}

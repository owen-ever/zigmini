package dev.zigmini.app

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import dev.zigmini.app.ui.CORE_INSET_DP
import dev.zigmini.app.ui.SKILL_DP
import dev.zigmini.app.ui.WAVES_ALPHA
import dev.zigmini.app.ui.WAVE_LAYERS
import dev.zigmini.app.ui.WaveLayer
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.ZigSend
import dev.zigmini.app.ui.coreAlphaAt
import dev.zigmini.app.ui.coreInside
import dev.zigmini.app.ui.glassSpotAlpha
import dev.zigmini.app.ui.ringSoftAlpha
import dev.zigmini.app.ui.settle
import dev.zigmini.app.ui.skillInside
import dev.zigmini.app.ui.skillShadeAlpha
import dev.zigmini.app.ui.swarmGlowAlpha
import dev.zigmini.app.ui.waveInk
import dev.zigmini.app.ui.waveMaskAlpha
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Improvement 696: the look of the two skill buttons as numbers. Whatever message is behind a button shows through
 * its glass, and the water over the glass moves (work 270511de); the label must still read at 4.5:1 (WCAG AA) over the
 * lightest and the darkest message at every moment.
 */
class SendModeLookTest {
    private fun contrast(text: Color, behind: Color): Float {
        val a = text.luminance()
        val b = behind.luminance()
        return (maxOf(a, b) + 0.05f) / (minOf(a, b) + 0.05f)
    }

    private fun Color.under(layer: Color, alpha: Float) = layer.copy(alpha = alpha).compositeOver(this)

    /** A colour of a gradient between two stops, opacity included. */
    private fun Color.mix(to: Color, at: Float): Color {
        val t = at.coerceIn(0f, 1f)
        return Color(red + (to.red - red) * t, green + (to.green - green) * t, blue + (to.blue - blue) * t, alpha + (to.alpha - alpha) * t)
    }

    /**
     * Everything one layer of water can put over a point: nothing, where the layer is ever clear of it, and its water at
     * its faintest and at its strongest there. The layers run on times of their own, so in the long run each of these
     * meets each of the other layers'. The worst case takes them all, and so holds at every moment of the clock, not
     * only at the moments of one sampled minute.
     */
    private fun waterAt(layer: WaveLayer, ultra: Boolean, x: Float, y: Float): List<Color?> {
        var clear = false
        var faint: Color? = null
        var strong: Color? = null
        var ms = 0L
        while (ms < 24_000L) {
            val ink = waveInk(layer, ultra, x, y, ms * 1_000_000L)
            if (ink == null) {
                clear = true
            } else {
                if (faint == null || ink.alpha < faint.alpha) faint = ink
                if (strong == null || ink.alpha > strong.alpha) strong = ink
            }
            ms += 79L
        }
        val water: List<Color?> = listOfNotNull(faint, strong)
        return if (clear) water + null else water
    }

    /** The places from [from] to [to], both ends included, [step] apart. */
    private fun places(from: Float, to: Float, step: Float): List<Float> = generateSequence(from) { it + step }.takeWhile { it < to }.toList() + to

    /**
     * The worst contrast under the two boxes of a button's content, from the rules the drawing itself uses: the clear glass, the dense middle
     * with its soft edge and its corners ([coreInside]), the water as the one group it is drawn
     * as (every layer, the fourth one too as while the button is pressed, then the 80% and the soft edge), the glow of Swarm send, the
     * soft ring of Ultra send in each colour that turns past ([ringSoftAlpha]) and the highlight spot. The boxes are the 20 dp icon and
     * the name under it, as wide as the largest text makes it (44 dp). It looks at every position the layers can take ([waterAt]), over
     * each message colour: white, black, and the page, the deeper block and the accent of both themes.
     */
    private fun worstContrast(ultra: Boolean): Float {
        val text = if (ultra) ZigSend.ultraText else ZigSend.swarmText
        val mat = if (ultra) ZigSend.ultraMat else ZigSend.swarmMat
        val core = if (ultra) ZigSend.ultraCore else ZigSend.swarmCore
        val messages = listOf(Color.White, Color.Black) + listOf(ZigColors.Light, ZigColors.Dark).flatMap { listOf(it.bg, it.deep.compositeOver(it.bg), it.accent) }
        var worst = Float.MAX_VALUE
        val iconBox = places(20f, 40f, 2f) to places(12f, 32f, 1f)
        val nameBox = places(8f, 52f, 2f) to places(35f, 49f, 1f)
        for ((columns, rows) in listOf(iconBox, nameBox)) for (x in columns) for (y in rows) {
            val glass = mat[0].mix(mat[1], y / SKILL_DP)
            val dense = core[0].mix(core[1], (y - CORE_INSET_DP) / (SKILL_DP - 2 * CORE_INSET_DP))
            val denseAlpha = coreAlphaAt(dense.alpha, coreInside(x, y))
            val shown = WAVES_ALPHA * waveMaskAlpha(x, y)
            val glow = if (ultra) 0f else swarmGlowAlpha(x, y)
            // The soft ring of Ultra send turns, so each of its colours passes over every place it reaches.
            val ring = if (ultra) ringSoftAlpha(skillInside(x, y)) else 0f
            val ringColours = if (ultra) ZigSend.rainbowSoft else listOf(Color.Transparent)
            val spot = glassSpotAlpha(x, y)
            val reach = WAVE_LAYERS.map { waterAt(it, ultra, x, y) }
            for (first in reach[0]) for (second in reach[1]) for (third in reach[2]) for (pressed in reach[3]) {
                var water = Color.Transparent
                for (ink in listOf(first, second, third, pressed)) if (ink != null) water = ink.compositeOver(water)
                for (message in messages) {
                    val below = message.under(glass, glass.alpha).under(dense, denseAlpha).under(water, water.alpha * shown).under(ZigSend.swarmGlow, glow)
                    for (ringColour in ringColours) {
                        val seen = below.under(ringColour, ring).under(if (ultra) ZigSend.light else ZigSend.swarmSheen, spot)
                        worst = minOf(worst, contrast(text, seen))
                    }
                }
            }
        }
        return worst
    }

    @Test
    fun theLabelsKeepFourPointFiveToOneOverAnyMessageAtEveryMomentOfTheWaves() {
        val ultra = worstContrast(ultra = true)
        val swarm = worstContrast(ultra = false)
        assertTrue("Ultra at its worst moment: $ultra", ultra >= 4.5f)
        assertTrue("Swarm at its worst moment: $swarm", swarm >= 4.5f)
    }

    /** The low-spec button is opaque: its label only has to read on its own fill, at rest and under a finger, in both themes. */
    @Test
    fun theLabelOfALowSpecButtonKeepsFourPointFiveToOneOnItsFill() {
        for (ultra in listOf(true, false)) for (dark in listOf(false, true)) for (pressed in listOf(false, true)) {
            val found = contrast(ZigSend.plainText, ZigSend.plainFill(ultra, dark, pressed))
            assertTrue("ultra=$ultra dark=$dark pressed=$pressed: $found", found >= 4.5f)
        }
    }

    @Test
    fun theDenseMiddleReachesItsOwnOpacityAndFadesOutSmoothlyAtItsEdge() {
        for (alpha in listOf(0.84f, 0.89f, 0.9f, 0.92f)) {
            assertEquals("well inside, a core of $alpha", alpha, coreAlphaAt(alpha, 12f), 0.01f)
            assertEquals("well outside it", 0f, coreAlphaAt(alpha, -12f), 0.01f)
            assertEquals("half of it at its edge", alpha / 2, coreAlphaAt(alpha, 0f), 1e-4f)
            var last = 0f
            var at = -12f
            while (at <= 12f) {
                val now = coreAlphaAt(alpha, at)
                // A blur of 4 dp rises by a twentieth of the opacity in half a dp at most. The six nested shapes it replaces rose by a sixth at once.
                assertTrue("denser further in, without a step to see: $last then $now at $at", now >= last && now - last <= alpha / 16)
                last = now
                at += 0.5f
            }
        }
    }

    @Test
    fun theEdgeOfAButtonIsRoundAtItsCorners() {
        assertEquals("the middle of a side", 0f, skillInside(30f, 0f), 1e-4f)
        assertEquals("the middle of the button", 30f, skillInside(30f, 30f), 1e-4f)
        assertEquals("the middle of a corner's curve", 0f, skillInside(14f - 14f * 0.70711f, 14f - 14f * 0.70711f), 1e-3f)
        assertTrue("the corner of the square is cut off", skillInside(0f, 0f) < -5f)
        assertEquals("the dense middle begins 5 dp further in", 0f, coreInside(30f, 5f), 1e-4f)
    }

    /** The shadow may not show through the clear glass, and is gone where its picture ends. */
    @Test
    fun theShadowLiesOutsideTheGlassAndEndsWithItsPicture() {
        assertTrue("it is seen under the button", skillShadeAlpha(30f, 62f) > 0.1f)
        for (at in listOf(30f to 30f, 30f to 57f, 10f to 10f)) assertEquals("under the glass at $at", 0f, skillShadeAlpha(at.first, at.second), 0f)
        for (at in listOf(30f to -16f, 30f to 76f, -16f to 30f, 76f to 30f)) assertTrue("gone at $at", skillShadeAlpha(at.first, at.second) < 1f / 255f)
    }

    @Test
    fun theWaterRunsALittlePastItsRestAndSettles() {
        assertEquals(0f, settle(0f), 0f)
        assertEquals(1f, settle(1f), 0f)
        assertEquals(0.16f, settle(0.07f), 1e-6f)
        assertEquals(1.028f, settle(0.54f), 1e-6f)
        assertEquals("half way between two points", 0.355f, settle(0.135f), 1e-4f)
        assertEquals(0f, settle(-1f), 0f)
        assertEquals(1f, settle(2f), 0f)
        assertTrue("it overshoots, by less than 3%", (1..99).maxOf { settle(it / 100f) } in 1.001f..1.03f)
    }
}

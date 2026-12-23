package dev.zigmini.app

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import dev.zigmini.app.ui.GLASS_SPOT_ALPHA
import dev.zigmini.app.ui.SEND_MODE_CLOSE_MS
import dev.zigmini.app.ui.SEND_MODE_OPEN_MS
import dev.zigmini.app.ui.SWARM_BOTTOM_ALPHA
import dev.zigmini.app.ui.SWARM_GLOW_ALPHA
import dev.zigmini.app.ui.SWARM_TOP_ALPHA
import dev.zigmini.app.ui.ULTRA_FILL_ALPHA
import dev.zigmini.app.ui.ULTRA_SHEEN_ALPHA
import dev.zigmini.app.ui.Zig
import dev.zigmini.app.ui.ZigSend
import dev.zigmini.app.ui.pillFade
import dev.zigmini.app.ui.pillLabel
import dev.zigmini.app.ui.pillRise
import dev.zigmini.app.ui.pillWiden
import dev.zigmini.app.ui.settle
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Improvement 696: the look of the two send mode pills as numbers. The pills have no backdrop blur, so whatever message is
 * behind them shows through their fill; the label must still read at 4.5:1 (WCAG AA) over the lightest and the darkest one.
 */
class SendModeLookTest {
    private fun contrast(text: Color, behind: Color): Float {
        val a = text.luminance()
        val b = behind.luminance()
        return (maxOf(a, b) + 0.05f) / (minOf(a, b) + 0.05f)
    }

    private fun Color.under(layer: Color, alpha: Float) = layer.copy(alpha = alpha).compositeOver(this)

    @Test
    fun theLabelsKeepFourPointFiveToOneOverALightAndADarkMessage() {
        for (message in listOf(Color.White, Color.Black, Zig.bg, Zig.deep, Zig.accent)) {
            // The lightest the glass gets: the fill, the top of its sheen and the peak of its highlight, one over the other.
            val ultra = message.under(ZigSend.ultraFill, ULTRA_FILL_ALPHA).under(ZigSend.light, ULTRA_SHEEN_ALPHA).under(ZigSend.light, GLASS_SPOT_ALPHA)
            val swarmTop = message.under(ZigSend.swarmTop, SWARM_TOP_ALPHA).under(ZigSend.swarmSheen, GLASS_SPOT_ALPHA)
            val swarmGlow = message.under(ZigSend.swarmBottom, SWARM_BOTTOM_ALPHA).under(ZigSend.swarmGlow, SWARM_GLOW_ALPHA)
            assertTrue("Ultra over $message: ${contrast(ZigSend.ultraText, ultra)}", contrast(ZigSend.ultraText, ultra) >= 4.5f)
            assertTrue("Swarm over $message: ${contrast(ZigSend.swarmText, swarmTop)}", contrast(ZigSend.swarmText, swarmTop) >= 4.5f)
            assertTrue("Swarm's glow over $message: ${contrast(ZigSend.swarmText, swarmGlow)}", contrast(ZigSend.swarmText, swarmGlow) >= 4.5f)
        }
    }

    @Test
    fun aPillRunsALittlePastItsRestAndSettles() {
        assertEquals(0f, settle(0f), 0f)
        assertEquals(1f, settle(1f), 0f)
        assertEquals(0.16f, settle(0.07f), 1e-6f)
        assertEquals(1.028f, settle(0.54f), 1e-6f)
        assertEquals("half way between two points", 0.355f, settle(0.135f), 1e-4f)
        assertEquals(0f, settle(-1f), 0f)
        assertEquals(1f, settle(2f), 0f)
        assertTrue("it overshoots, by less than 3%", (1..99).maxOf { settle(it / 100f) } in 1.001f..1.03f)
    }

    @Test
    fun oneProgressTakesAPillFromTheDropToItsRest() {
        for (part in listOf(::pillRise, ::pillWiden, ::pillFade, ::pillLabel)) {
            assertEquals(0f, part(0f), 0f)
            assertEquals(1f, part(1f), 1e-4f)
        }
        // 90 ms in: the pill is fully there and well on its way up, but has not started to widen and shows no name yet
        val early = 90f / SEND_MODE_OPEN_MS
        assertEquals(1f, pillFade(early), 1e-4f)
        assertEquals(0f, pillWiden(early), 1e-4f)
        assertEquals(0f, pillLabel(early), 0f)
        assertTrue(pillRise(early) > 0.5f)
        assertTrue("the way back is faster", SEND_MODE_CLOSE_MS < SEND_MODE_OPEN_MS)
    }
}

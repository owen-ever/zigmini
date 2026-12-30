package dev.zigmini.app

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import dev.zigmini.app.ui.ButtonKind
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.ZigSend
import dev.zigmini.app.ui.buttonLook
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The light and the dark palette as numbers (work 52664c6d): words keep 4.5:1 and icons 3:1 (WCAG AA) on every surface
 * they stand on, in both themes and in both button materials.
 */
class LookContrastTest {
    private val palettes = listOf("light" to ZigColors.Light, "dark" to ZigColors.Dark)

    private fun contrast(a: Color, b: Color): Float {
        val x = a.luminance()
        val y = b.luminance()
        return (maxOf(x, y) + 0.05f) / (minOf(x, y) + 0.05f)
    }

    private fun opaque(p: ZigColors) = mapOf("the page" to p.bg, "a field" to p.input, "a floating surface" to p.pop)

    /**
     * What words stand on. A surface that tints lies on the page; a card, a deeper block and the active row of a menu also
     * lie on a floating surface. A chip and a bubble lie on the page only (android/DESIGN.md, section 2).
     */
    private fun grounds(p: ZigColors) = opaque(p) + mapOf(
        "a card" to p.card.compositeOver(p.bg), "a deeper block" to p.deep.compositeOver(p.bg), "a chip" to p.chip.compositeOver(p.bg),
        "a bubble" to p.bubble.compositeOver(p.bg), "an active row" to p.hover.compositeOver(p.bg),
        "a card that floats" to p.card.compositeOver(p.pop), "a deeper block that floats" to p.deep.compositeOver(p.pop),
        "the active row of a menu" to p.hover.compositeOver(p.pop),
    )

    private fun assertReads(what: String, least: Float, ink: Color, ground: Color) {
        val found = contrast(ink, ground)
        assertTrue("$what: $found to 1, at least $least", found >= least)
    }

    @Test
    fun everyInkKeepsFourPointFiveToOneOnEverySurface() {
        for ((theme, p) in palettes) {
            val inks = mapOf(
                "strong" to p.strong, "text" to p.text, "muted" to p.muted, "accentInk" to p.accentInk,
                "okInk" to p.okInk, "warnInk" to p.warnInk, "dangerInk" to p.dangerInk,
            )
            for ((ink, colour) in inks) for ((ground, under) in grounds(p)) assertReads("$theme: $ink on $ground", 4.5f, colour, under)
        }
    }

    @Test
    fun anInkReadsOnTheWashOfItsMeaning() {
        for ((theme, p) in palettes) {
            val pairs = listOf(
                Triple("accentInk on accentWash", p.accentInk, p.accentWash), Triple("okInk on okWash", p.okInk, p.okWash),
                Triple("warnInk on warnWash", p.warnInk, p.warnWash), Triple("dangerInk on dangerWash", p.dangerInk, p.dangerWash),
                // The chosen row of a list keeps its own words on the accent wash.
                Triple("text on accentWash", p.text, p.accentWash), Triple("strong on accentWash", p.strong, p.accentWash),
            )
            for ((pair, ink, wash) in pairs) for ((ground, under) in opaque(p)) assertReads("$theme: $pair over $ground", 4.5f, ink, wash.compositeOver(under))
        }
    }

    @Test
    fun whatStandsOnAFillReads() {
        for ((theme, p) in palettes) {
            for ((fill, colour) in mapOf("accent" to p.accent, "okFill" to p.okFill, "danger" to p.danger)) assertReads("$theme: onFill on $fill", 4.5f, p.onFill, colour)
            // The knob of a switch is a shape, not words: it only has to stand out from its track.
            for ((track, colour) in mapOf("accent" to p.accent, "switchOff" to p.switchOff)) assertReads("$theme: the knob on $track", 3f, p.onFill, colour)
        }
    }

    @Test
    fun iconsAndMarksKeepThreeToOne() {
        for ((theme, p) in palettes) {
            for ((ground, under) in grounds(p)) {
                assertReads("$theme: icon on $ground", 3f, p.icon, under)
                assertReads("$theme: warn on $ground", 3f, p.warn, under)
            }
            // A state dot stands on the page, a field or a floating surface: on a tinted surface it is under 3:1 in the light theme.
            for ((ground, under) in opaque(p)) assertReads("$theme: the ok dot on $ground", 3f, p.ok, under)
        }
    }

    @Test
    fun theLineAroundMyMessageStandsOutFromThePageAndStaysQuieterThanItsWords() {
        for ((theme, p) in palettes) {
            // It is drawn over the bubble, whose colour goes to its outer edge.
            val bubble = p.bubble.compositeOver(p.bg)
            val line = p.bubbleLine.compositeOver(bubble)
            assertReads("$theme: the line of a bubble on the page", 3f, line, p.bg)
            assertTrue("$theme: the words come first", contrast(p.strong, bubble) > 2 * contrast(line, bubble))
        }
    }

    @Test
    fun aSurfaceThatTintsKeepsItsAlpha() {
        for ((theme, p) in palettes) {
            val tints = mapOf(
                "card" to p.card, "deep" to p.deep, "chip" to p.chip, "bubble" to p.bubble, "bubbleLine" to p.bubbleLine, "track" to p.track, "hover" to p.hover, "line" to p.line,
                "neutral" to p.neutral, "accentWash" to p.accentWash, "okWash" to p.okWash, "dangerWash" to p.dangerWash, "dangerLine" to p.dangerLine,
            )
            for ((name, colour) in tints) assertTrue("$theme: $name is see-through (${colour.alpha})", colour.alpha > 0f && colour.alpha < 1f)
        }
    }

    @Test
    fun theWorkStatusDrawingKeepsTheColoursItHadBeforeTheLightTheme() {
        val status = ZigColors.Status
        assertTrue(status.dark)
        assertEquals(
            listOf(
                0xFF313338, 0xFF383A40, 0xFF2B2D31, 0xFF1E1F22, 0xFF404249, 0xFFDBDEE1, 0xFF949BA4, 0xFF4E5058,
                0xFF5865F2, 0xFFA3ACFF, 0xFF23A55A, 0xFFF0B232, 0xFFDA373C, 0xFFF38B8D,
            ).map { Color(it) },
            listOf(
                status.bg, status.input, status.card, status.deep, status.hover, status.text, status.muted, status.neutral,
                status.accent, status.accentInk, status.ok, status.warn, status.danger, status.dangerInk,
            ),
        )
    }

    /**
     * The low-spec button is opaque, so its words are checked against its one colour in every state. The liquid one shows
     * what is under it: its words are checked at rest over each surface a button stands on, where the gloss is strongest
     * (the upper edge), clear (the middle) and where its lower part ends. A press lasts a moment, and a button that is
     * switched off is faded on purpose.
     */
    @Test
    fun theWordsOfAButtonKeepFourPointFiveToOne() {
        for ((theme, p) in palettes) {
            val under = opaque(p) + mapOf("a card" to p.card.compositeOver(p.bg), "a deeper block" to p.deep.compositeOver(p.bg), "a card that floats" to p.card.compositeOver(p.pop))
            for (kind in ButtonKind.entries) {
                for ((state, pressed, enabled) in listOf(Triple("at rest", false, true), Triple("pressed", true, true), Triple("switched off", false, false))) {
                    val plain = buttonLook(kind, p.dark, lowSpec = true, pressed = pressed, enabled = enabled)
                    assertReads("$theme: low-spec $kind $state", 4.5f, plain.ink, plain.fill)
                }
                val glass = buttonLook(kind, p.dark, lowSpec = false, pressed = false, enabled = true)
                for ((ground, colour) in under) {
                    val tinted = glass.fill.compositeOver(colour)
                    for (seen in listOf(glass.g1.compositeOver(tinted), tinted, glass.g3.compositeOver(tinted))) assertReads("$theme: liquid $kind on $ground", 4.5f, glass.ink, seen)
                }
            }
        }
    }

    @Test
    fun theTagOfAnUltraMessageReadsOnALightPageAndOnADarkOne() {
        // The dark page is the tag's ground in the dark theme; on a light page the tag has its own fill.
        for ((ground, under) in mapOf("its fill on a light page" to ZigSend.ultraTagFill, "the dark page" to ZigColors.Dark.bg)) {
            for (colour in ZigSend.ultraTagName + ZigSend.ultraTagIcon) assertReads("the Ultra tag on $ground", 4.5f, colour, under)
        }
        assertTrue("without its fill the tag would not read on a light page", ZigSend.ultraTagName.any { contrast(it, ZigColors.Light.bg) < 3f })
    }
}

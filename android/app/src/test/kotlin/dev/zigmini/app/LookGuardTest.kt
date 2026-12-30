package dev.zigmini.app

import android.app.UiModeManager
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import dev.zigmini.app.ui.ButtonKind
import dev.zigmini.app.ui.ButtonLook
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.ZigSend
import dev.zigmini.app.ui.buttonLook
import dev.zigmini.app.ui.darkThemeOf
import dev.zigmini.app.ui.nightModeOf
import dev.zigmini.app.ui.themeChoiceOf
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method

// The rules of the look (work 52664c6d) as guards: the stored theme choice, the palette it picks, the look of a button in
// each theme, material and state, and the plain fills of the low-spec send mode pills. Each guard runs against the shipped
// function here and against its code mutants in LookMutationTest. The colours are the ones of web/theme.css, written out
// here a second time: the Android build cannot read that file.

/** `buttonLook` of `ui/Buttons.kt`, or a code mutant of it. */
internal fun interface ButtonLooks {
    fun look(kind: ButtonKind, dark: Boolean, lowSpec: Boolean, pressed: Boolean, enabled: Boolean): ButtonLook
}

private val THEMES = listOf(false, true)
private val MATERIALS = listOf(false, true)

/** Mutation guard 1: a stored word is the choice it names; no word and a word this app does not know are the device's own theme. */
internal fun guardThemeChoice(choice: (String?) -> ThemeChoice) {
    assertEquals(ThemeChoice.Light, choice("light"))
    assertEquals(ThemeChoice.Dark, choice("dark"))
    assertEquals(ThemeChoice.System, choice("system"))
    for (word in listOf(null, "", "Light", "DARK", " dark", "light ", "night", "auto", "0")) assertEquals("stored: $word", ThemeChoice.System, choice(word))
    for (kept in ThemeChoice.entries) assertEquals("what was stored reads back", kept, choice(kept.wire))
}

/** Mutation guard 2: the user's choice decides the palette, and the device's own setting only for System. */
internal fun guardDarkTheme(dark: (ThemeChoice, Boolean) -> Boolean) {
    for (device in THEMES) {
        val on = if (device) "a dark device" else "a light device"
        assertFalse("Light on $on", dark(ThemeChoice.Light, device))
        assertTrue("Dark on $on", dark(ThemeChoice.Dark, device))
        assertEquals("System on $on", device, dark(ThemeChoice.System, device))
    }
}

/** Mutation guard 9: the system hears the picked theme for its splash screen, and AUTO, the device's own setting, for System. */
internal fun guardNightMode(mode: (ThemeChoice) -> Int) {
    assertEquals(UiModeManager.MODE_NIGHT_NO, mode(ThemeChoice.Light))
    assertEquals(UiModeManager.MODE_NIGHT_YES, mode(ThemeChoice.Dark))
    assertEquals(UiModeManager.MODE_NIGHT_AUTO, mode(ThemeChoice.System))
}

private fun ButtonLooks.rest(kind: ButtonKind, dark: Boolean, lowSpec: Boolean) = look(kind, dark, lowSpec, pressed = false, enabled = true)
private fun ButtonLooks.pressed(kind: ButtonKind, dark: Boolean, lowSpec: Boolean) = look(kind, dark, lowSpec, pressed = true, enabled = true)
private fun ButtonLooks.off(kind: ButtonKind, dark: Boolean, lowSpec: Boolean) = look(kind, dark, lowSpec, pressed = false, enabled = false)

private fun ButtonLook.plain() = Triple(ink, fill, rim)

private fun row(ink: Long, fill: Long, line: Long) = Triple(Color(ink), Color(fill), Color(line))

/**
 * Mutation guard 3: the low-spec material is the stylesheet's (`:root[data-lite]` in web/theme.css) in each theme and
 * state: one opaque colour, a line, and nothing of the glass.
 */
internal fun guardLowSpecButtons(looks: ButtonLooks) {
    val white = 0xFFFFFFFF
    assertEquals(row(0xFF3A3D47, 0xFFFFFFFF, 0xFFC4C7D0), looks.rest(ButtonKind.Plain, dark = false, lowSpec = true).plain())
    assertEquals(row(0xFF3A3D47, 0xFFE1E3E9, 0xFF9A9FAD), looks.pressed(ButtonKind.Plain, dark = false, lowSpec = true).plain())
    assertEquals(row(0xFF6A6E7B, 0xFFF3F4F6, 0xFFE0E2E8), looks.off(ButtonKind.Plain, dark = false, lowSpec = true).plain())
    assertEquals(row(0xFFDBDEE1, 0xFF3F4149, 0xFF5F626C), looks.rest(ButtonKind.Plain, dark = true, lowSpec = true).plain())
    assertEquals(row(0xFFDBDEE1, 0xFF34363C, 0xFF868A96), looks.pressed(ButtonKind.Plain, dark = true, lowSpec = true).plain())
    assertEquals(row(0xFFA3A8B2, 0xFF383A40, 0xFF4A4C54), looks.off(ButtonKind.Plain, dark = true, lowSpec = true).plain())
    assertEquals(row(white, 0xFF5538D1, 0xFF4527B8), looks.rest(ButtonKind.Main, dark = false, lowSpec = true).plain())
    assertEquals(row(white, 0xFF38219A, 0xFF2B1580), looks.pressed(ButtonKind.Main, dark = false, lowSpec = true).plain())
    assertEquals(row(0xFF665B96, 0xFFE9E5F6, 0xFFD5CDEE), looks.off(ButtonKind.Main, dark = false, lowSpec = true).plain())
    assertEquals(row(white, 0xFF6649E0, 0xFF8A72F0), looks.rest(ButtonKind.Main, dark = true, lowSpec = true).plain())
    assertEquals(row(white, 0xFF5538D1, 0xFF8A72F0), looks.pressed(ButtonKind.Main, dark = true, lowSpec = true).plain())
    assertEquals(row(0xFFACA4CC, 0xFF3F3B52, 0xFF524C6B), looks.off(ButtonKind.Main, dark = true, lowSpec = true).plain())
    assertEquals(row(white, 0xFFB4474F, 0xFF9C3A42), looks.rest(ButtonKind.Stop, dark = false, lowSpec = true).plain())
    assertEquals(row(white, 0xFF842E36, 0xFF6E242B), looks.pressed(ButtonKind.Stop, dark = false, lowSpec = true).plain())
    assertEquals(row(0xFF8A4D52, 0xFFF5E4E5, 0xFFE8CBCD), looks.off(ButtonKind.Stop, dark = false, lowSpec = true).plain())
    assertEquals(row(white, 0xFFB4474F, 0xFFD4777D), looks.rest(ButtonKind.Stop, dark = true, lowSpec = true).plain())
    assertEquals(row(white, 0xFF8C3239, 0xFFC4666D), looks.pressed(ButtonKind.Stop, dark = true, lowSpec = true).plain())
    assertEquals(row(0xFFCFA3A6, 0xFF4A393C, 0xFF5F484C), looks.off(ButtonKind.Stop, dark = true, lowSpec = true).plain())
    for (kind in ButtonKind.entries) for (dark in THEMES) {
        for (look in listOf(looks.rest(kind, dark, lowSpec = true), looks.pressed(kind, dark, lowSpec = true), looks.off(kind, dark, lowSpec = true))) {
            val at = "$kind dark=$dark $look"
            assertEquals("$at: the fill and the line are opaque", 1f to 1f, look.fill.alpha to look.rim.alpha)
            assertEquals("$at: no gloss, highlight, glow, shadow or shade", List(6) { Color.Transparent }, listOf(look.g1, look.g3, look.top, look.glow, look.drop, look.sink))
        }
    }
}

/** A colour of the glass: [rgb] at [alpha], as the stylesheet writes `rgb(r g b / alpha)`. */
private fun assertTint(at: String, rgb: Long, alpha: Float, actual: Color) {
    assertEquals("$at: colour", Color(rgb), actual.copy(alpha = 1f))
    assertEquals("$at: alpha", alpha, actual.alpha, 0.002f)
}

/**
 * Mutation guard 4: the liquid material is the stylesheet's in each theme: the words in the ink of the kind, on a tint
 * under a gloss, with a rim, a highlight, a glow and a shadow. A press keeps the tint, the rim and a shade under the upper
 * edge; switched off, the words fade to 42% and the shadow goes.
 */
internal fun guardLiquidButtons(looks: ButtonLooks) {
    assertEquals(Color(0xFF3A3D47), looks.rest(ButtonKind.Plain, dark = false, lowSpec = false).ink)
    assertEquals(Color(0xFFDBDEE1), looks.rest(ButtonKind.Plain, dark = true, lowSpec = false).ink)
    assertEquals(Color(0xFF3E22B0), looks.rest(ButtonKind.Main, dark = false, lowSpec = false).ink)
    assertEquals(Color(0xFFF1EDFF), looks.rest(ButtonKind.Main, dark = true, lowSpec = false).ink)
    assertEquals(Color(0xFF9A3239), looks.rest(ButtonKind.Stop, dark = false, lowSpec = false).ink)
    assertEquals(Color(0xFFFFDFE0), looks.rest(ButtonKind.Stop, dark = true, lowSpec = false).ink)
    assertTint("Plain, light", 0xFF2A2C35, 0.047f, looks.rest(ButtonKind.Plain, dark = false, lowSpec = false).fill)
    assertTint("Plain, dark", 0xFFFFFFFF, 0.051f, looks.rest(ButtonKind.Plain, dark = true, lowSpec = false).fill)
    assertTint("Main, light", 0xFF6D4AE0, 0.302f, looks.rest(ButtonKind.Main, dark = false, lowSpec = false).fill)
    assertTint("Main, dark", 0xFF7F62F2, 0.361f, looks.rest(ButtonKind.Main, dark = true, lowSpec = false).fill)
    assertTint("Stop, light", 0xFFB4474F, 0.2f, looks.rest(ButtonKind.Stop, dark = false, lowSpec = false).fill)
    assertTint("Stop, dark", 0xFFE0606A, 0.271f, looks.rest(ButtonKind.Stop, dark = true, lowSpec = false).fill)
    assertTint("Main pressed, light", 0xFF6D4AE0, 0.482f, looks.pressed(ButtonKind.Main, dark = false, lowSpec = false).fill)
    assertTint("Main pressed, dark", 0xFF7F62F2, 0.576f, looks.pressed(ButtonKind.Main, dark = true, lowSpec = false).fill)
    assertTint("Main switched off, light", 0xFF6D4AE0, 0.149f, looks.off(ButtonKind.Main, dark = false, lowSpec = false).fill)
    assertTint("Main switched off, dark", 0xFF7F62F2, 0.18f, looks.off(ButtonKind.Main, dark = true, lowSpec = false).fill)
    for (kind in ButtonKind.entries) for (dark in THEMES) {
        val at = "$kind dark=$dark"
        val rest = looks.rest(kind, dark, lowSpec = false)
        val pressed = looks.pressed(kind, dark, lowSpec = false)
        val off = looks.off(kind, dark, lowSpec = false)
        assertTrue("$at at rest: every part of the glass is there: $rest", listOf(rest.fill, rest.rim, rest.g1, rest.g3, rest.top, rest.glow, rest.drop).all { it.alpha > 0f } && rest.fill.alpha < 1f)
        assertEquals("$at at rest: no shade of a press", Color.Transparent, rest.sink)
        assertEquals("$at pressed: the words stay", rest.ink, pressed.ink)
        // The danger line stays as it is under a finger; every other rim gets denser.
        val rimShows = if (kind == ButtonKind.Danger) pressed.rim == rest.rim else pressed.rim.alpha > rest.rim.alpha
        assertTrue("$at pressed: a denser tint and rim under a shade: $pressed", pressed.fill.alpha > rest.fill.alpha && rimShows && pressed.sink.alpha > 0f)
        assertEquals("$at pressed: no gloss, highlight, glow or shadow", List(5) { Color.Transparent }, listOf(pressed.g1, pressed.g3, pressed.top, pressed.glow, pressed.drop))
        assertEquals("$at switched off: the words fade by their colour", 0.42f, off.ink.alpha, 0.005f)
        assertTrue("$at switched off: a fainter glass without a shadow: $off", off.fill.alpha < rest.fill.alpha && off.rim.alpha < rest.rim.alpha && off.drop.alpha == 0f)
        assertEquals("$at switched off: the gloss stays", rest.g1 to rest.g3, off.g1 to off.g3)
    }
}

/** Mutation guard 5: a button that is switched off shows that also under a finger, and a press shows on one that is on. */
internal fun guardButtonStates(looks: ButtonLooks) {
    for (kind in ButtonKind.entries) for (dark in THEMES) for (lowSpec in MATERIALS) {
        val at = "$kind dark=$dark lowSpec=$lowSpec"
        val rest = looks.rest(kind, dark, lowSpec)
        val pressed = looks.pressed(kind, dark, lowSpec)
        val off = looks.off(kind, dark, lowSpec)
        assertNotEquals("$at: a press shows", rest, pressed)
        assertNotEquals("$at: switched off shows", rest, off)
        assertNotEquals("$at: switched off is no press", pressed, off)
        assertEquals("$at: switched off, a finger changes nothing", off, looks.look(kind, dark, lowSpec, pressed = true, enabled = false))
    }
}

/**
 * Mutation guard 6: Danger is Plain with the danger ink and the danger line. Switched off it has the line of a Plain that
 * is switched off; its words are the faded danger ink on the glass and the grey of a Plain in the low-spec material.
 */
internal fun guardDangerButton(looks: ButtonLooks) {
    for (dark in THEMES) for (lowSpec in MATERIALS) {
        val at = "dark=$dark lowSpec=$lowSpec"
        val palette = if (dark) ZigColors.Dark else ZigColors.Light
        val line = when {
            !lowSpec -> palette.dangerLine
            dark -> Color(0xFFA9696F)
            else -> Color(0xFFD9A3A7)
        }
        for ((plain, danger) in listOf(
            looks.rest(ButtonKind.Plain, dark, lowSpec) to looks.rest(ButtonKind.Danger, dark, lowSpec),
            looks.pressed(ButtonKind.Plain, dark, lowSpec) to looks.pressed(ButtonKind.Danger, dark, lowSpec),
        )) {
            assertEquals("$at: the danger ink and the danger line", palette.dangerInk to line, danger.ink to danger.rim)
            assertEquals("$at: everything else is Plain", plain, danger.copy(ink = plain.ink, rim = plain.rim))
        }
        val plainOff = looks.off(ButtonKind.Plain, dark, lowSpec)
        val dangerOff = looks.off(ButtonKind.Danger, dark, lowSpec)
        assertEquals("$at: switched off, only the words differ from Plain", plainOff, dangerOff.copy(ink = plainOff.ink))
        assertEquals("$at: the words of a Danger that is switched off", if (lowSpec) plainOff.ink else palette.dangerInk.copy(alpha = 0.42f), dangerOff.ink)
    }
}

/** Mutation guard 7: the one fill of each low-spec pill (`.send-mode` under `data-lite` in web/theme.css), a step darker under a finger. */
internal fun guardPlainPillFills(fill: (ultra: Boolean, dark: Boolean, pressed: Boolean) -> Color) {
    for (dark in THEMES) {
        assertEquals("Ultra at rest, dark=$dark", Color(0xFF4326B5), fill(true, dark, false))
        assertEquals("Swarm at rest, dark=$dark", Color(0xFF8F1F2D), fill(false, dark, false))
    }
    assertEquals("Ultra pressed on a light page", Color(0xFF2B1580), fill(true, false, true))
    assertEquals("Ultra pressed on a dark page", Color(0xFF371D9B), fill(true, true, true))
    assertEquals("Swarm pressed on a light page", Color(0xFF62111B), fill(false, false, true))
    assertEquals("Swarm pressed on a dark page", Color(0xFF781824), fill(false, true, true))
    for (ultra in listOf(true, false)) for (dark in THEMES) {
        assertTrue("ultra=$ultra dark=$dark: a press darkens the fill", fill(ultra, dark, true).luminance() < fill(ultra, dark, false).luminance())
    }
}

/** Mutation guard 8: the 1dp line of each low-spec pill: darker than its fill on a light page, lighter on a dark one. */
internal fun guardPlainPillLines(line: (ultra: Boolean, dark: Boolean) -> Color) {
    assertEquals("Ultra on a light page", Color(0xFF2F1890), line(true, false))
    assertEquals("Ultra on a dark page", Color(0xFF7E64E8), line(true, true))
    assertEquals("Swarm on a light page", Color(0xFF6B1420), line(false, false))
    assertEquals("Swarm on a dark page", Color(0xFFC4525E), line(false, true))
}

private fun call(method: Method, target: Any?, vararg args: Any?): Any? =
    try { method.invoke(target, *args) } catch (e: InvocationTargetException) { throw e.targetException }

private val LOOK_RULES = setOf("themeChoiceOf", "darkThemeOf", "nightModeOf")
private val BUTTON_RULES = setOf("buttonLook", "buttonStates")
private val PILL_RULES = listOf("plainFill", "plainLine")

/** Code mutants of the rules of `ui/Look.kt`, for [LookMutationTest]. */
internal object LookChoiceMutator : CodeMutator("dev.zigmini.app.ui.LookKt", { it in LOOK_RULES }, emptyMap()) {
    fun choiceOf(bytes: ByteArray): (String?) -> ThemeChoice {
        val method = load(bytes).getDeclaredMethod("themeChoiceOf", String::class.java)
        return { stored -> call(method, null, stored) as ThemeChoice }
    }

    fun darkOf(bytes: ByteArray): (ThemeChoice, Boolean) -> Boolean {
        val method = load(bytes).getDeclaredMethod("darkThemeOf", ThemeChoice::class.java, Boolean::class.java)
        return { choice, device -> call(method, null, choice, device) as Boolean }
    }

    fun nightModeOf(bytes: ByteArray): (ThemeChoice) -> Int {
        val method = load(bytes).getDeclaredMethod("nightModeOf", ThemeChoice::class.java)
        return { choice -> call(method, null, choice) as Int }
    }
}

/** Code mutants of `buttonLook` and of the table choice behind it in `ui/Buttons.kt`. */
internal object ButtonLookMutator : CodeMutator("dev.zigmini.app.ui.ButtonsKt", { it in BUTTON_RULES }, emptyMap()) {
    fun looksOf(bytes: ByteArray): ButtonLooks {
        val flag = Boolean::class.java
        val method = load(bytes).getDeclaredMethod("buttonLook", ButtonKind::class.java, flag, flag, flag, flag)
        return ButtonLooks { kind, dark, lowSpec, pressed, enabled -> call(method, null, kind, dark, lowSpec, pressed, enabled) as ButtonLook }
    }
}

/**
 * Code mutants of the two colour rules of the low-spec pills in `ZigSend`. A member that returns a colour has a compiled
 * name with a suffix and returns the colour's packed value, so both are found by the start of their names.
 */
internal object PlainPillMutator : CodeMutator("dev.zigmini.app.ui.ZigSend", { name -> PILL_RULES.any { name.startsWith(it) } }, emptyMap()) {
    private fun rule(bytes: ByteArray, name: String): (Array<Any?>) -> Color {
        val loaded = load(bytes)
        val send = loaded.getField("INSTANCE").get(null)
        val method = loaded.declaredMethods.single { it.name.startsWith(name) }
        return { args -> Color((call(method, send, *args) as Long).toULong()) }
    }

    fun fillOf(bytes: ByteArray): (Boolean, Boolean, Boolean) -> Color {
        val fill = rule(bytes, "plainFill")
        return { ultra, dark, pressed -> fill(arrayOf(ultra, dark, pressed)) }
    }

    fun lineOf(bytes: ByteArray): (Boolean, Boolean) -> Color {
        val line = rule(bytes, "plainLine")
        return { ultra, dark -> line(arrayOf(ultra, dark)) }
    }
}

internal fun lookChoiceGuards(bytes: ByteArray) {
    guardThemeChoice(LookChoiceMutator.choiceOf(bytes))
    guardDarkTheme(LookChoiceMutator.darkOf(bytes))
    guardNightMode(LookChoiceMutator.nightModeOf(bytes))
}

internal fun buttonLookGuards(bytes: ByteArray) {
    val looks = ButtonLookMutator.looksOf(bytes)
    guardLowSpecButtons(looks)
    guardLiquidButtons(looks)
    guardButtonStates(looks)
    guardDangerButton(looks)
}

internal fun plainPillGuards(bytes: ByteArray) {
    guardPlainPillFills(PlainPillMutator.fillOf(bytes))
    guardPlainPillLines(PlainPillMutator.lineOf(bytes))
}

class LookGuardTest {
    private val shipped = ButtonLooks(::buttonLook)

    @Test fun aStoredWordIsItsChoiceAndAnyOtherWordIsTheDevicesOwnTheme() = guardThemeChoice(::themeChoiceOf)

    @Test fun theChoiceDecidesThePaletteAndTheDeviceOnlyForSystem() = guardDarkTheme(::darkThemeOf)

    @Test fun theSystemHearsThePickedThemeForItsSplashScreen() = guardNightMode(::nightModeOf)

    @Test fun theLowSpecButtonIsOneOpaqueColourAndALineInTheStylesheetsValues() = guardLowSpecButtons(shipped)

    @Test fun theLiquidButtonHasEveryPartOfTheGlassInTheStylesheetsValues() = guardLiquidButtons(shipped)

    @Test fun aButtonThatIsSwitchedOffShowsThatAlsoUnderAFinger() = guardButtonStates(shipped)

    @Test fun dangerIsPlainWithTheDangerInkAndTheDangerLine() = guardDangerButton(shipped)

    @Test fun aLowSpecPillHasItsOnePlainFillAndAPressDarkensIt() = guardPlainPillFills(ZigSend::plainFill)

    @Test fun theLineOfALowSpecPillFollowsThePage() = guardPlainPillLines(ZigSend::plainLine)

    @Test
    fun theUnmutatedClassesLoadedApartPassEveryGuard() {
        lookChoiceGuards(LookChoiceMutator.original)
        buttonLookGuards(ButtonLookMutator.original)
        plainPillGuards(PlainPillMutator.original)
    }

    @Test
    fun theMutatorsFindMutantsInEveryRule() {
        val choice = LookChoiceMutator.all().map { it.method.substringBefore('(') }.toSet()
        val button = ButtonLookMutator.all().map { it.method.substringBefore('(') }.toSet()
        val pill = PlainPillMutator.all().map { it.method.substringBefore('(').substringBefore('-') }.toSet()
        assertEquals(LOOK_RULES, choice)
        assertEquals(BUTTON_RULES, button)
        assertEquals(PILL_RULES.toSet(), pill)
    }
}

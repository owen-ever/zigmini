package dev.zigmini.app

import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.InsetDrawable
import android.view.Window
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.font.FontFamily
import androidx.core.view.WindowCompat
import dev.zigmini.app.ui.AnswerMarkdown
import dev.zigmini.app.ui.LocalLowSpec
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.Zig
import dev.zigmini.app.ui.ZigColors
import dev.zigmini.app.ui.ZigTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private const val ANSWER = "`코드`와 [글](https://example.com/a)"
private const val SHOWN = "코드와 글"

/** The colour of the window behind the screen. The window may keep it inside a drawable that leaves room for the system bars. */
internal fun pageBehind(window: Window): Int = (window.decorView.background.let { (it as? InsetDrawable)?.drawable ?: it } as ColorDrawable).color

/**
 * The theme at run time (work 52664c6d): a new choice reaches what is on the screen, the text of an answer, which is
 * built outside the composition, and the window, and the activity stays the one it was.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ThemeSwitchTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private var seen: ZigColors? = null
    private var plainButtons = false
    private var composedAnew = 0

    private fun show(choice: () -> ThemeChoice, lowSpec: () -> Boolean = { false }) {
        rule.setContent {
            ZigTheme(choice(), lowSpec()) {
                remember { composedAnew++ }
                seen = Zig
                plainButtons = LocalLowSpec.current
                Box(Modifier.fillMaxSize().background(Zig.bg)) { AnswerMarkdown(ANSWER) }
            }
        }
    }

    private fun answer(): AnnotatedString = rule.onNodeWithText(SHOWN).fetchSemanticsNode().config[SemanticsProperties.Text].single()

    private fun assertAnswerIn(colors: ZigColors) {
        val text = answer()
        val link = (text.getLinkAnnotations(0, text.length).single().item as LinkAnnotation.Url).styles!!.style!!
        val code = text.spanStyles.single { it.item.fontFamily == FontFamily.Monospace }.item
        assertEquals("the link of the answer", colors.accentInk, link.color)
        assertEquals("the code of the answer and its ground", colors.warnInk to colors.deep, code.color to code.background)
    }

    private fun assertWindowIn(colors: ZigColors) = rule.runOnIdle {
        val window = rule.activity.window
        assertEquals("the window behind the screen has the page colour", colors.bg.toArgb(), pageBehind(window))
        val bars = WindowCompat.getInsetsController(window, window.decorView)
        assertEquals("dark icons on a light status bar, light ones on a dark one", !colors.dark, bars.isAppearanceLightStatusBars)
        assertEquals("dark icons on a light navigation bar, light ones on a dark one", !colors.dark, bars.isAppearanceLightNavigationBars)
        assertFalse("no veil of Android's over the page behind them: it keeps the colour of the look before", window.isNavigationBarContrastEnforced)
    }

    @Test
    fun aNewChoiceShowsAtOnceOnTheScreenInAnAnswerAndOnTheWindowWithoutANewActivity() {
        var choice by mutableStateOf(ThemeChoice.Light)
        val activity = rule.activity
        show({ choice })
        rule.runOnIdle { assertSame(ZigColors.Light, seen) }
        assertAnswerIn(ZigColors.Light)
        assertWindowIn(ZigColors.Light)
        choice = ThemeChoice.Dark
        rule.runOnIdle { assertSame(ZigColors.Dark, seen) }
        assertAnswerIn(ZigColors.Dark)
        assertWindowIn(ZigColors.Dark)
        choice = ThemeChoice.Light
        rule.runOnIdle { assertSame(ZigColors.Light, seen) }
        assertAnswerIn(ZigColors.Light)
        assertWindowIn(ZigColors.Light)
        assertEquals("the screen was never composed anew", 1, composedAnew)
        assertSame("the activity is the one that started", activity, rule.activity)
    }

    private fun followsTheDevice(device: ZigColors) {
        var choice by mutableStateOf(ThemeChoice.System)
        show({ choice })
        rule.runOnIdle { assertSame("System is the device's own theme", device, seen) }
        assertAnswerIn(device)
        assertWindowIn(device)
        choice = ThemeChoice.Light
        rule.runOnIdle { assertSame("the user's choice wins over the device", ZigColors.Light, seen) }
        choice = ThemeChoice.Dark
        rule.runOnIdle { assertSame("the user's choice wins over the device", ZigColors.Dark, seen) }
        choice = ThemeChoice.System
        rule.runOnIdle { assertSame("back to the device's own theme", device, seen) }
        assertWindowIn(device)
    }

    @Test
    @Config(qualifiers = "w390dp-h844dp-notnight-xxhdpi")
    fun onALightDeviceTheSystemChoiceIsTheLightPalette() = followsTheDevice(ZigColors.Light)

    @Test
    @Config(qualifiers = "w390dp-h844dp-night-xxhdpi")
    fun onADarkDeviceTheSystemChoiceIsTheDarkPalette() = followsTheDevice(ZigColors.Dark)

    @Test
    fun theLowSpecSwitchReachesTheScreenAtOnce() {
        var lowSpec by mutableStateOf(false)
        show({ ThemeChoice.System }, { lowSpec })
        rule.runOnIdle { assertFalse(plainButtons) }
        lowSpec = true
        rule.runOnIdle { assertTrue(plainButtons) }
        lowSpec = false
        rule.runOnIdle { assertFalse(plainButtons) }
        assertEquals("the screen was never composed anew", 1, composedAnew)
    }
}

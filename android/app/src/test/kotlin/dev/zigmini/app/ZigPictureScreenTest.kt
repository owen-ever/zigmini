package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import dev.zigmini.app.ui.AgentAvatar
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.roundToInt

private const val BOLT_ON_LIGHT = 0xFFF5B700.toInt()
private const val BOLT_ON_DARK = 0xFFFFD02E.toInt()
private const val SKIN = 0xFFA99CFF.toInt()
private const val EYES = 0xFF1E1838.toInt()
private const val OWN = 0xFF1F7A4D.toInt()

/** Improvement 933: what [AgentAvatar] draws, read from its pixels. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ZigPictureScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val choice = mutableStateOf(ThemeChoice.System)
    private val size = mutableStateOf(64)

    private fun show(image: ImageBitmap?) = rule.setContent {
        ZigTheme(choice.value) { AgentAvatar(image, "Zig", Modifier.testTag("picture"), size = size.value) }
    }

    /** The colours of the pixels where the picture stands, in the theme [theme] at [dp]. */
    private fun colours(theme: ThemeChoice, dp: Int = 64): Set<Int> {
        rule.runOnIdle {
            choice.value = theme
            size.value = dp
        }
        rule.waitForIdle()
        val at = rule.onNodeWithTag("picture").fetchSemanticsNode().boundsInWindow
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        val width = at.width.roundToInt()
        val height = at.height.roundToInt()
        val pixels = IntArray(width * height)
        bitmap.getPixels(pixels, 0, width, at.left.roundToInt(), at.top.roundToInt(), width, height)
        return pixels.toSet()
    }

    private fun assertBolt(theme: ThemeChoice, dark: Boolean) {
        for (dp in listOf(24, 64)) {
            val seen = colours(theme, dp)
            val (shown, other) = if (dark) BOLT_ON_DARK to BOLT_ON_LIGHT else BOLT_ON_LIGHT to BOLT_ON_DARK
            assertTrue("$theme at ${dp}dp draws its bolt", shown in seen)
            assertTrue("$theme at ${dp}dp has no bolt of the other theme", other !in seen)
            assertTrue("$theme at ${dp}dp draws Zig's body", SKIN in seen)
        }
    }

    @Test
    @Config(qualifiers = "w390dp-h844dp-notnight-xxhdpi")
    fun onALightDeviceTheBoltFollowsTheThemeTheUserChose() {
        show(null)
        assertBolt(ThemeChoice.System, dark = false)
        assertBolt(ThemeChoice.Dark, dark = true)
        assertBolt(ThemeChoice.Light, dark = false)
    }

    @Test
    @Config(qualifiers = "w390dp-h844dp-night-xxhdpi")
    fun onADarkDeviceTheBoltFollowsTheThemeTheUserChose() {
        show(null)
        assertBolt(ThemeChoice.System, dark = true)
        assertBolt(ThemeChoice.Light, dark = false)
        assertBolt(ThemeChoice.Dark, dark = true)
    }

    @Test
    fun aPictureOfTheUsersOwnIsDrawnWithNothingOfZig() {
        show(Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888).apply { eraseColor(OWN) }.asImageBitmap())
        for (theme in listOf(ThemeChoice.Light, ThemeChoice.Dark)) {
            val seen = colours(theme)
            assertTrue("$theme draws the picture", OWN in seen)
            assertEquals("$theme draws none of Zig's colours", emptySet<Int>(), seen intersect setOf(BOLT_ON_LIGHT, BOLT_ON_DARK, SKIN, EYES))
        }
    }
}

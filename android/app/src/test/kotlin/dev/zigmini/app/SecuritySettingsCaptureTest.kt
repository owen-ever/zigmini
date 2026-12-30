package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.FormalSettings
import dev.zigmini.app.ui.FormalTool
import dev.zigmini.app.ui.SecuritySettingsState
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowDialog
import java.io.File

/** Improvement 252 QA: renders the security settings section (switches on/off, info dialog) in English and Korean to build/screenshots. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
open class SecuritySettingsCaptureTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    protected open val width = 390
    private val a = GatewayEntry("a".repeat(32), "https://a.example", 1, name = "Zig")

    private fun settings(on: Boolean) = SecuritySettingsState(
        engineCheck = on, outputCheck = on,
        formal = FormalSettings(on, false, null, listOf(FormalTool("tla-tlc", "TLA+ (TLC 1.7.4)", "server text", on, if (on) "installed" else "not_installed", null))),
    )

    private fun show(lang: UiLanguage, on: Boolean) {
        val state = UiState(
            screen = Screen.Chat, page = AppPage.More, morePage = MorePage.Security, activeGateway = a.gatewayId, gateways = listOf(a),
            connection = GatewaySocket.State.OPEN, uiLanguage = lang, securitySettings = settings(on),
        )
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        rule.onNodeWithTag("security-settings").performScrollTo().assertIsDisplayed()
        // The language choice went to the language screen of More (SecuritySettingsScreenTest saves a choice there).
        rule.onNodeWithTag("setting-language").assertDoesNotExist()
        for (tag in listOf("setting-engine-check-switch", "setting-output-check-switch")) {
            val node = rule.onNodeWithTag(tag).performScrollTo().assertIsDisplayed()
            if (on) node.assertIsOn() else node.assertIsOff()
        }
        // Bug 377: the formal verification group is hidden (FORMAL_SETTINGS_SHOWN) even when the gateway sends its state,
        // so its title, tool switch and Install button are gone; improvement 375 shows them again.
        for (tag in listOf("setting-formal-group", "setting-formal-tool-tla-tlc-switch", "setting-formal-install-tla-tlc")) {
            rule.onNodeWithTag(tag).assertDoesNotExist()
        }
        rule.onNodeWithTag("security-settings").performScrollTo()
    }

    private fun screen(): Bitmap {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        return Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
    }

    private fun save(bitmap: Bitmap, name: String) {
        val file = File("build/screenshots/security-settings-$name-$width.png")
        file.parentFile!!.mkdirs()
        file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun englishSwitchesOn() { show(UiLanguage.EN, true); save(screen(), "en-on") }
    @Test fun englishSwitchesOff() { show(UiLanguage.EN, false); save(screen(), "en-off") }
    @Test fun koreanSwitchesOn() { show(UiLanguage.KO, true); save(screen(), "ko-on") }
    @Test fun koreanSwitchesOff() { show(UiLanguage.KO, false); save(screen(), "ko-off") }
    @Test fun englishInfoDialog() = dialog(UiLanguage.EN)
    @Test fun koreanInfoDialog() = dialog(UiLanguage.KO)

    private fun dialog(lang: UiLanguage) {
        show(lang, true)
        rule.onNodeWithTag("setting-engine-check-info").performScrollTo().performClick()
        rule.onNodeWithTag("setting-engine-check-detail").assertIsDisplayed()
        val base = screen()
        val decor = ShadowDialog.getLatestDialog()!!.window!!.decorView
        assertTrue("dialog window must be laid out", decor.width > 0 && decor.height > 0)
        val canvas = Canvas(base)
        canvas.drawColor(Color.argb(0x99, 0, 0, 0))
        canvas.save()
        canvas.translate((base.width - decor.width) / 2f, (base.height - decor.height) / 2f)
        decor.draw(canvas)
        canvas.restore()
        save(base, "${lang.wire}-dialog")
    }
}

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w320dp-h700dp-xxhdpi")
class SecuritySettingsNarrowCaptureTest : SecuritySettingsCaptureTest() {
    override val width = 320
}

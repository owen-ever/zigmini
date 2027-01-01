package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performScrollTo
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.VoiceInstallStatus
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/*
 * Pictures for bug 1072, not part of the app's tests: run-app.sh copies this file beside them, and into the code before the change, where it compiles too.
 * The gateways are invented. Both answer that voice cannot be installed: the PC because it has none, the Mac because its own scripts set it up.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xhdpi")
class VoiceRowCaptureTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val entry = GatewayEntry("a".repeat(32), "https://gateway.example.com", 1, name = "지그")
    private val windows = UiState(
        screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), uiLanguage = UiLanguage.KO, agentName = "지그", lowSpec = true,
        gateways = listOf(entry), activeGateway = entry.gatewayId, gatewayVersion = "4.3.0-beta", page = AppPage.More, notificationMode = null,
        voiceInstall = VoiceInstallStatus(false, false, 0, null), voiceAvailable = false, onWindows = true,
    )
    private var state by mutableStateOf(windows)
    private var theme by mutableStateOf(ThemeChoice.Light)

    private fun save(name: String) {
        shadowOf(Looper.getMainLooper()).idle()
        rule.waitForIdle()
        val root = rule.activity.window.decorView
        val picture = Bitmap.createBitmap(root.width, root.height, Bitmap.Config.ARGB_8888)
        root.draw(Canvas(picture))
        File("build/voice-row").apply { mkdirs() }.resolve("$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test
    fun theScreensThatShowTheVoiceOfTheGateway() {
        rule.setContent { ZigTheme(theme, lowSpec = true) { ZigApp(state, AppActions()) } }
        for ((page, near) in mapOf(MorePage.Gateway to "gateways-version", MorePage.Language to "theme-settings")) {
            val name = page.toString().substringAfterLast('.').substringBefore('@').lowercase()
            for (look in listOf(ThemeChoice.Light, ThemeChoice.Dark)) {
                theme = look
                state = windows.copy(morePage = page)
                rule.onNodeWithTag(near).performScrollTo()
                save("$name-windows-${look.name.lowercase()}")
            }
            theme = ThemeChoice.Light
            state = windows.copy(morePage = page, onWindows = false)
            rule.onNodeWithTag(if (page == MorePage.Gateway) "voice-status-hint" else near).performScrollTo()
            save("$name-mac-light")
        }
    }
}

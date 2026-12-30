package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.click
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTouchInput
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.parseEnvelope
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class AppVersionTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private var state by mutableStateOf(UiState())

    /** The version is a screen of the More page (work 52664c6d), so the test follows the page actions as AppModel applies them. */
    private val actions = AppActions(
        openPage = { state = state.copy(page = it) },
        openMore = { state = state.copy(page = AppPage.More, morePage = it) },
    )

    private fun show(connected: Boolean = true, more: MorePage? = null, gatewayVersion: String? = null) {
        state = UiState(
            screen = Screen.Chat, page = if (more == null) AppPage.Chat else AppPage.More, morePage = more, gatewayVersion = gatewayVersion,
            connection = if (connected) GatewaySocket.State.OPEN else GatewaySocket.State.CLOSED,
            chat = ChatState(omo = "ready").withHistory((1..30).map { index ->
                checkNotNull(parseEnvelope("""{"v":1,"id":"v$index","ts":"2026-10-08T02:00:00Z","conv":"main","type":"message.user","data":{"text":"메시지 $index","trust":"owner"}}"""))
            }),
        )
        rule.setContent { ZigTheme { ZigApp(state, actions) } }
    }

    private fun openAndCapture(name: String) {
        rule.onNodeWithTag("connection-status").performTouchInput { longClick() }
        rule.onNodeWithTag("app-version").assertIsDisplayed()
        rule.onNodeWithTag("app-version-name").assertTextEquals(BuildConfig.VERSION_NAME).assertIsDisplayed()
        rule.onNodeWithTag("app-version-code").assertTextEquals(BuildConfig.VERSION_CODE.toString()).assertIsDisplayed()
        rule.onNodeWithTag("app-version-close").assertIsDisplayed()
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        val dir = File("build/screenshots").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test
    fun longPressOpensVersionAndCloseAndBackPreserveDraft() {
        show()
        rule.onNodeWithTag("input").performTextInput("작성 중인 메시지")
        rule.onNodeWithTag("messages").performScrollToNode(hasText("메시지 5"))
        val before = rule.onNodeWithText("메시지 5").getBoundsInRoot()
        // A tap opens the gateway screen of More, not the version.
        rule.onNodeWithTag("connection-status").performTouchInput { click() }
        rule.onNodeWithTag("gateway-page").assertIsDisplayed()
        rule.onNodeWithTag("app-version").assertDoesNotExist()
        rule.onNodeWithTag("page-chat").performClick()
        openAndCapture("app-version-390")
        // The arrow of the version leads to the list of More; the chat is as it was left.
        rule.onNodeWithTag("app-version-close").performClick()
        rule.onNodeWithTag("more").assertIsDisplayed()
        rule.onNodeWithTag("page-chat").performClick()
        rule.onNodeWithTag("input").assertTextEquals("작성 중인 메시지")
        assertEquals(before, rule.onNodeWithText("메시지 5").getBoundsInRoot())
        // Back does the same: the list of More, then the chat.
        rule.onNodeWithTag("connection-status").performTouchInput { longClick() }
        rule.runOnIdle { rule.activity.onBackPressedDispatcher.onBackPressed() }
        rule.onNodeWithTag("app-version").assertDoesNotExist()
        rule.onNodeWithTag("more").assertIsDisplayed()
        rule.runOnIdle { rule.activity.onBackPressedDispatcher.onBackPressed() }
        rule.onNodeWithTag("input").assertTextEquals("작성 중인 메시지")
        assertEquals(before, rule.onNodeWithText("메시지 5").getBoundsInRoot())
    }

    @Test
    @Config(qualifiers = "w320dp-h640dp-xxhdpi")
    fun versionFitsNarrowPhone() {
        show()
        openAndCapture("app-version-320")
    }

    @Test
    @Config(qualifiers = "w1024dp-h768dp-mdpi")
    fun versionFitsLargeWindow() {
        show()
        openAndCapture("app-version-1024")
    }

    private fun capture(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        val dir = File("build/screenshots").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    // Improvement 114: the gateway screen a short tap opens shows the app and the active gateway versions. Its arrow stands in its heading.
    @Test
    fun connectionScreenShowsAppAndGatewayVersions() {
        show(more = MorePage.Gateway, gatewayVersion = "0.8.0-beta.1")
        rule.onNodeWithTag("close-gateways").assertIsDisplayed()
        rule.onNodeWithTag("gateways-app-version").performScrollTo()
            .assertTextEquals("${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})").assertIsDisplayed()
        rule.onNodeWithTag("gateways-gateway-version").performScrollTo().assertTextEquals("0.8.0-beta.1").assertIsDisplayed()
        capture("gateways-version-390")
    }

    @Test
    fun connectionScreenSaysUnknownWithoutAGatewayVersion() {
        show(more = MorePage.Gateway)
        rule.onNodeWithTag("gateways-gateway-version").performScrollTo().assertTextEquals("Unknown")
    }

    @Test
    fun versionIsAvailableWhileDisconnected() {
        show(connected = false)
        openAndCapture("app-version-offline")
    }
}

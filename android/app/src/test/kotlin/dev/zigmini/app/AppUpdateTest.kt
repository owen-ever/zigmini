package dev.zigmini.app

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.ServedApp
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

private val SHA = "0123456789abcdef".repeat(4)
private const val LINK = "http://192.168.0.7:8701/app/zigmini.apk?t=Zig1Zig1Zig1Zig1Zig1"

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AppUpdateTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val app: Application get() = RuntimeEnvironment.getApplication()

    private fun drainMain() = org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()

    private fun model(version: suspend () -> ServedApp?, link: suspend () -> String = { LINK }, opened: MutableList<String> = mutableListOf()) =
        AppModel(app, AppModelTestHooks(
            initialState = UiState(screen = Screen.Chat, chat = ChatState(omo = "ready")),
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, _ -> null },
            appVersion = version,
            appDownloadLink = link,
            openUrl = { opened += it },
        ))

    @Test
    fun aHigherServedVersionShowsTheNoticeAndItsButtonOpensAFreshLinkInTheBrowser() {
        val opened = mutableListOf<String>()
        val served = ServedApp(BuildConfig.VERSION_CODE + 1, "9.9.9", SHA)
        val model = model({ served }, opened = opened)
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        assertEquals(served, model.ui.value.appUpdate)
        model.downloadApp()
        drainMain()
        assertEquals(listOf(LINK), opened)
        assertFalse(model.ui.value.appDownloadBusy)
        model.onSocketState(GatewaySocket.State.UNAUTHORIZED)
        assertNull("a dropped gateway takes its notice with it", model.ui.value.appUpdate)
    }

    @Test
    fun theSameOrAnOlderVersionNoServedAppOrAFailedReadShowsNothing() {
        for (answer in listOf<suspend () -> ServedApp?>(
            { ServedApp(BuildConfig.VERSION_CODE, "same", SHA) },
            { ServedApp(BuildConfig.VERSION_CODE - 1, "older", SHA) },
            { null },
            { throw GatewayException(500, "boom") },
        )) {
            val model = model(answer)
            model.onSocketState(GatewaySocket.State.OPEN)
            drainMain()
            assertNull(model.ui.value.appUpdate)
            model.downloadApp()
            drainMain()
            assertFalse("no notice, no download", model.ui.value.appDownloadBusy)
        }
    }

    @Test
    fun aFailedLinkShowsTheErrorAndAPressWhileOneIsInFlightIsIgnored() {
        val gate = CompletableDeferred<String>()
        var asked = 0
        val opened = mutableListOf<String>()
        val model = model({ ServedApp(BuildConfig.VERSION_CODE + 1, "9.9.9", SHA) }, { asked++; gate.await() }, opened)
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        model.downloadApp()
        drainMain()
        assertTrue(model.ui.value.appDownloadBusy)
        model.downloadApp()
        drainMain()
        assertEquals(1, asked)
        gate.completeExceptionally(GatewayException(404, "apk_unavailable"))
        drainMain()
        assertFalse(model.ui.value.appDownloadBusy)
        assertTrue(opened.isEmpty())
        assertTrue(model.ui.value.errorNotice.orEmpty(), model.ui.value.errorNotice.orEmpty().contains("App download"))
    }

    @Test
    fun theNoticeRowShowsTheVersionAndTheUnknownSourcesHintAndItsButtonDownloads() {
        var pressed = 0
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), appUpdate = ServedApp(99, "0.7.0-beta.15", SHA))
        rule.setContent { ZigTheme { ZigApp(state, AppActions(downloadApp = { pressed++ })) } }
        rule.onNodeWithTag("app-update").assertIsDisplayed()
        rule.onNodeWithTag("app-update-version").assertTextEquals("New app version 0.7.0-beta.15")
        rule.onNodeWithText("Permission to install unknown apps is needed").assertIsDisplayed()
        rule.onNodeWithTag("app-update-download").performClick()
        assertEquals(1, pressed)
    }

    @Test
    fun theButtonWaitsWhileALinkIsRequestedAndTheRowIsAbsentWithoutAnUpdate() {
        val busy = UiState(screen = Screen.Chat, chat = ChatState(omo = "ready"), appUpdate = ServedApp(99, "1", SHA), appDownloadBusy = true)
        val state = androidx.compose.runtime.mutableStateOf(busy)
        rule.setContent { ZigTheme { ZigApp(state.value, AppActions()) } }
        rule.onNodeWithTag("app-update-download").assertIsNotEnabled()
        state.value = busy.copy(appUpdate = null)
        rule.onNodeWithTag("app-update").assertDoesNotExist()
    }
}

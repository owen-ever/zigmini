package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.Density
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.NotificationMode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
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
open class NotificationSettingsScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val a = GatewayEntry("a".repeat(32), "https://a.example", 1, name = "지그")
    private val b = GatewayEntry("b".repeat(32), "https://b.example", 2, name = "오피스")
    private val picked = mutableListOf<NotificationMode>()
    private val switched = mutableListOf<String>()
    private var retried = 0
    protected open val width = 390
    private var state by mutableStateOf(UiState())

    /** The notification choices are on the language screen of the More page (work 52664c6d). */
    private fun show(mode: NotificationMode, multiple: Boolean, saving: Boolean = false, loading: Boolean = false, error: String? = null, fontScale: Float = 1f) {
        state = UiState(screen = Screen.Chat, page = AppPage.More, morePage = MorePage.Language, activeGateway = a.gatewayId,
            gateways = if (multiple) listOf(a, b) else listOf(a), connection = GatewaySocket.State.OPEN,
            notificationMode = mode, notificationsSaving = saving, notificationsLoading = loading, notificationsError = error)
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, fontScale)) {
                ZigTheme { ZigApp(state, AppActions(setNotificationMode = { picked += it }, selectGateway = { switched += it }, reloadNotifications = { retried++ })) }
            }
        }
        rule.onNodeWithTag("notification-settings").performScrollTo()
    }

    private fun capture(mode: NotificationMode, multiple: Boolean, suffix: String = "") {
        // The gateways to switch to are on the gateway screen of More.
        state = state.copy(morePage = MorePage.Gateway)
        if (multiple) {
            rule.onNodeWithTag("gateway-${b.gatewayId}").assertExists()
            rule.onNodeWithTag("select-${b.gatewayId}").performScrollTo().performClick()
            rule.runOnIdle { assertEquals(listOf(b.gatewayId), switched) }
        } else {
            rule.onNodeWithTag("gateway-${a.gatewayId}").assertExists()
            rule.onNodeWithTag("select-${a.gatewayId}").assertDoesNotExist()
        }
        // The list of More: the row of the language screen says the chosen notifications and stands above the manual.
        state = state.copy(morePage = null)
        val chosen = if (mode == NotificationMode.INBOX_ONLY) "Inbox notifications only" else "All reply notifications"
        val row = rule.onNodeWithTag("more-language").performScrollTo().assert(hasText(chosen, substring = true)).fetchSemanticsNode()
        val manual = rule.onNodeWithTag("gateways-manual").fetchSemanticsNode()
        assertTrue("Language and notifications must precede Manual", row.positionInRoot.y + row.size.height <= manual.positionInRoot.y)
        rule.onNodeWithTag("gateways-manual").performScrollTo().assertIsDisplayed()
        state = state.copy(morePage = MorePage.Language)
        rule.onNodeWithTag("notification-settings").performScrollTo()
        rule.onNodeWithTag("notification-settings").assertIsDisplayed()
        rule.onNodeWithText("Inbox notifications only").assertIsDisplayed()
        rule.onNodeWithText("All reply notifications").assertIsDisplayed()
        rule.onNodeWithTag("notification-${mode.wire}").assertIsSelected()
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        val file = File("build/screenshots/notifications-${mode.wire}-${if (multiple) "multi" else "single"}-$width$suffix.png")
        file.parentFile!!.mkdirs()
        file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun inboxModeWithOneGateway() { show(NotificationMode.INBOX_ONLY, false); capture(NotificationMode.INBOX_ONLY, false) }
    @Test fun allRepliesWithOneGateway() { show(NotificationMode.ALL_REPLIES, false); capture(NotificationMode.ALL_REPLIES, false) }
    @Test fun inboxModeWithMultipleGateways() { show(NotificationMode.INBOX_ONLY, true); capture(NotificationMode.INBOX_ONLY, true) }
    @Test fun allRepliesWithMultipleGateways() { show(NotificationMode.ALL_REPLIES, true); capture(NotificationMode.ALL_REPLIES, true) }
    @Test fun enlargedFontKeepsBothChoicesAndTheirRowAboveManual() {
        show(NotificationMode.ALL_REPLIES, true, fontScale = 1.5f)
        capture(NotificationMode.ALL_REPLIES, true, "-font150")
    }
    @Test fun workStatusHasNeitherNotificationChoice() {
        val work = UiState(screen = Screen.Chat, page = AppPage.Work, activeGateway = a.gatewayId,
            gateways = listOf(a, b), connection = GatewaySocket.State.OPEN, notificationMode = NotificationMode.ALL_REPLIES)
        rule.setContent { ZigTheme { ZigApp(work, AppActions()) } }
        rule.onNodeWithTag("notification-settings").assertDoesNotExist()
        rule.onNodeWithTag("notification-inbox-only").assertDoesNotExist()
        rule.onNodeWithTag("notification-all-replies").assertDoesNotExist()
    }
    @Test fun modeSelectionUsesTheSharedSettingsAction() {
        show(NotificationMode.INBOX_ONLY, false)
        rule.onNodeWithTag("notification-all-replies").performClick()
        rule.runOnIdle { assertEquals(listOf(NotificationMode.ALL_REPLIES), picked) }
    }
    @Test fun savingDisablesBothChoicesAndShowsStatus() {
        show(NotificationMode.INBOX_ONLY, false, saving = true)
        rule.onNodeWithTag("notification-inbox-only").assertIsNotEnabled()
        rule.onNodeWithTag("notification-all-replies").assertIsNotEnabled()
        rule.onNodeWithText("Saving").assertIsDisplayed()
    }
    @Test fun loadingDisablesChoicesAndShowsStatus() {
        show(NotificationMode.INBOX_ONLY, false, loading = true)
        rule.onNodeWithTag("notification-inbox-only").assertIsNotEnabled()
        rule.onNodeWithTag("notification-all-replies").assertIsNotEnabled()
        rule.onNodeWithText("Loading").assertIsDisplayed()
    }
    @Test fun errorsAreVisibleWithARetryAction() {
        show(NotificationMode.INBOX_ONLY, false, error = "알림 설정 읽기 실패")
        rule.onNodeWithText("알림 설정 읽기 실패").assertIsDisplayed()
        rule.onNodeWithText("Try again").assertIsDisplayed()
        rule.onNodeWithTag("notification-retry").performClick()
        rule.runOnIdle { assertEquals(1, retried) }
    }
}

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w320dp-h700dp-xxhdpi")
class NotificationSettingsNarrowScreenTest : NotificationSettingsScreenTest() {
    override val width = 320
}

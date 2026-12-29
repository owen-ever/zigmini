package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.WorkStatus
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** Improvement 173: the work status screen lists the gateways and a tap switches the chat with the connection screen's switch. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class StatusGatewaysScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val home = GatewayEntry("a".repeat(32), "https://home.example", 1, name = "지그")
    private val office = GatewayEntry("b".repeat(32), "https://office.example", 2, name = "오피스")
    private val picked = mutableListOf<String>()

    private fun show(gateways: List<GatewayEntry>) {
        val state = UiState(
            screen = Screen.Chat, page = AppPage.Work, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"),
            workStatus = WorkStatus(1, emptyList()), gateways = gateways, activeGateway = home.gatewayId,
        )
        rule.setContent { ZigTheme { ZigApp(state, AppActions(selectGateway = { picked.add(it) })) } }
    }

    private fun capture(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        val dir = File("build/screenshots").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test
    fun theStatusScreenListsTheGatewaysAndMarksTheActiveOne() {
        show(listOf(home, office))
        rule.onNodeWithTag("status-gateways").assertIsDisplayed()
        rule.onNodeWithTag("status-gateway-${home.gatewayId}").assertIsSelected()
        rule.onNodeWithTag("status-gateway-${office.gatewayId}").assertIsNotSelected()
        rule.onNodeWithText("In use · connected").assertIsDisplayed()
        rule.onNodeWithText("오피스").assertIsDisplayed()
        capture("status-gateways-390")
    }

    @Test
    fun aTapOnAnotherGatewaySwitchesToIt() {
        show(listOf(home, office))
        rule.onNodeWithTag("status-gateway-${office.gatewayId}").performClick()
        rule.runOnIdle { assertEquals(listOf(office.gatewayId), picked) }
    }

    @Test
    fun aTapOnTheActiveGatewayChangesNothing() {
        show(listOf(home, office))
        rule.onNodeWithTag("status-gateway-${home.gatewayId}").performClick()
        rule.runOnIdle { assertEquals(emptyList<String>(), picked) }
    }

    @Test
    fun oneGatewayHidesTheList() {
        show(listOf(home))
        rule.onNodeWithTag("status-gateways").assertDoesNotExist()
        capture("status-gateways-single-390")
    }
}

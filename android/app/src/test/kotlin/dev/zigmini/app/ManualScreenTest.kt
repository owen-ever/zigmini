package dev.zigmini.app

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.MANUAL_MISSING_TEXT
import dev.zigmini.core.ManualLang
import dev.zigmini.core.ManualResult
import dev.zigmini.core.ManualView
import dev.zigmini.core.manualBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ManualScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val opened = mutableListOf<ManualLang>()
    private var closed = 0

    private fun show(manual: ManualView? = null) {
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), gatewaysOpen = true, manual = manual)
        rule.setContent { ZigTheme { ZigApp(state, AppActions(openManual = { opened += it }, closeManual = { closed++ })) } }
    }

    private fun capture(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        val dir = File("build/screenshots").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun theConnectionScreenHasTheManualButtonThatAsksForKorean() {
        show()
        rule.onNodeWithTag("gateways-manual").performScrollTo().assertIsDisplayed().performClick()
        assertEquals(listOf(ManualLang.Ko), opened)
        capture("manual-button-390")
    }

    @Test fun theShippedManualRendersWithTablesAndTheSwitchAndCloseWork() {
        val text = manualBody(File("../../docs/manual.ko.md").readText())
        show(ManualView(ManualLang.Ko, text = text))
        rule.onNodeWithTag("manual-body").assertIsDisplayed()
        rule.onNodeWithTag("close-gateways").assertDoesNotExist()
        rule.onNodeWithTag("md-table", useUnmergedTree = true).assertExists()
        capture("manual-ko-390")
        rule.onNodeWithTag("manual-lang").performClick()
        assertEquals(listOf(ManualLang.En), opened)
        rule.onNodeWithTag("manual-close").performClick()
        rule.runOnIdle { rule.activity.onBackPressedDispatcher.onBackPressed() }
        assertEquals(2, closed)
    }

    @Test fun theEnglishManualOffersKorean() {
        show(ManualView(ManualLang.En, text = manualBody(File("../../docs/manual.md").readText())))
        rule.onNodeWithTag("manual-lang").assertTextEquals("한국어")
        capture("manual-en-390")
    }

    @Test fun anOlderGatewayShowsTheMissingNotice() {
        show(ManualView(ManualLang.Ko, message = MANUAL_MISSING_TEXT))
        rule.onNodeWithTag("manual-message").assertTextEquals(MANUAL_MISSING_TEXT)
        rule.onNodeWithTag("manual-body").assertDoesNotExist()
        capture("manual-missing-390")
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ManualModelTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()

    private fun drainMain() = shadowOf(Looper.getMainLooper()).idle()

    private fun model(manual: suspend (ManualLang) -> ManualResult) = AppModel(app, AppModelTestHooks(
        initialState = UiState(screen = Screen.Chat, gatewaysOpen = true),
        decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
        manual = manual,
    ))

    @Test fun aLoadedManualReplacesTheLoadingViewInTheAskedLanguage() {
        val asked = mutableListOf<ManualLang>()
        val model = model { asked += it; ManualResult.Loaded("# 설명서") }
        model.openManual(ManualLang.En)
        drainMain()
        assertEquals(ManualView(ManualLang.En, text = "# 설명서"), model.ui.value.manual)
        assertEquals(listOf(ManualLang.En), asked)
    }

    @Test fun anOlderGatewayAndAFailureShowALine() {
        val missing = model { ManualResult.Missing }
        missing.openManual(ManualLang.Ko)
        drainMain()
        assertEquals(ManualView(ManualLang.Ko, message = MANUAL_MISSING_TEXT), missing.ui.value.manual)
        val failed = model { error("offline") }
        failed.openManual(ManualLang.Ko)
        drainMain()
        assertNotNull(failed.ui.value.manual?.message)
        assertNull(failed.ui.value.manual?.text)
    }

    @Test fun closingTheManualOrTheConnectionScreenDropsIt() {
        val model = model { ManualResult.Loaded("# 설명서") }
        model.openManual(ManualLang.Ko)
        drainMain()
        model.closeManual()
        assertNull(model.ui.value.manual)
        model.openManual(ManualLang.Ko)
        drainMain()
        model.setGatewaysOpen(false)
        assertNull(model.ui.value.manual)
    }
}

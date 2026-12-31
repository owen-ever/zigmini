package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.parseEnvelope
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * Bug 630: without a nickname and an agent name, the chat names the user and the agent in the gateway's UI language
 * ("나"/"지그" in Korean, "Me"/"Zig" in English), and so do the work status screen's gateway rows. Each chat test saves
 * build/screenshots/profile-language-chat-<lang>.png before it checks the names, so a failing run still leaves its picture.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ProfileLanguageScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private fun stored(seq: Int, type: String, data: String) =
        parseEnvelope("""{"v":1,"id":"e$seq","seq":$seq,"ts":"2026-12-18T01:00:00.000Z","conv":"main","type":"$type","data":$data}""")!!

    private fun showChat(lang: UiLanguage) {
        val history = listOf(
            stored(1, "message.user", """{"text":"오늘 일정 알려 주세요.","trust":"owner"}"""),
            stored(2, "message.final", """{"itemId":"m2","text":"오늘은 일정이 없습니다."}"""),
        )
        val state = UiState(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = lang,
            chat = ChatState(omo = "ready", lang = lang).withHistory(history),
        )
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
    }

    private fun capture(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        File("build/screenshots").apply { mkdirs() }.resolve("$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun shows(text: String): Boolean = rule.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    @Test
    fun theKoreanChatNamesTheUserNaAndTheAgentJigWithoutAProfile() {
        showChat(UiLanguage.KO)
        capture("profile-language-chat-ko")
        assertTrue("the user's row is named 나", shows("나"))
        assertTrue("the agent's row is named 지그", shows("지그"))
        rule.onAllNodesWithText("Me").assertCountEquals(0)
        rule.onAllNodesWithText("Zig").assertCountEquals(0)
    }

    @Test
    fun theEnglishChatNamesTheUserMeAndTheAgentZigWithoutAProfile() {
        showChat(UiLanguage.EN)
        capture("profile-language-chat-en")
        assertTrue("the user's row is named Me", shows("Me"))
        assertTrue("the agent's row is named Zig", shows("Zig"))
        rule.onAllNodesWithText("나").assertCountEquals(0)
        rule.onAllNodesWithText("지그").assertCountEquals(0)
    }

    @Test
    fun aKoreanGatewayRowWithoutANameDescribesItsPictureAsJig() {
        val unnamed = GatewayEntry("a".repeat(32), "https://home.example", 1)
        val office = GatewayEntry("b".repeat(32), "https://office.example", 2, name = "오피스")
        val state = UiState(
            screen = Screen.Chat, page = AppPage.Work, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.KO,
            chat = ChatState(omo = "ready", lang = UiLanguage.KO), workStatus = WorkStatus(1, emptyList()),
            gateways = listOf(unnamed, office), activeGateway = unnamed.gatewayId,
        )
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        rule.onNodeWithTag("status-gateways").performClick()
        val row = hasAnyAncestor(hasTestTag("status-gateway-${unnamed.gatewayId}"))
        rule.onAllNodes(row and hasContentDescription("지그"), useUnmergedTree = true).assertCountEquals(1)
        rule.onAllNodes(row and hasContentDescription("Zig"), useUnmergedTree = true).assertCountEquals(0)
    }
}

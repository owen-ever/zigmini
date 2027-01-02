package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.view.inspector.WindowInspector
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import dev.zigmini.app.ui.AccountProvider
import dev.zigmini.app.ui.AccountsListing
import dev.zigmini.app.ui.AccountsState
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.parseEnvelope
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowToast
import java.io.File

/*
 * Pictures for notes 1067 and 1071, not part of the app's tests: run-app.sh copies this file beside them, and into the code before the change, where it
 * compiles too. The chat and the accounts are invented. The pictures go to build/app-texts, the words of each toast to build/app-texts/words.txt.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xhdpi", shadows = [ChatCopyTest.NoMagnifierPopup::class])
class AppTextsCaptureTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val entry = GatewayEntry("a".repeat(32), "https://gateway.example.com", 1, name = "지그")
    private fun event(seq: Int, type: String, data: String) =
        parseEnvelope("""{"v":1,"id":"c$seq","seq":$seq,"ts":"2027-01-01T14:2$seq:00.000Z","conv":"main","type":"$type","data":$data}""")!!
    private val talk = ChatState(omo = "ready", lang = UiLanguage.KO).withHistory(listOf(
        event(1, "message.user", """{"text":"이번 주 일정을 정리해 줘","trust":"owner"}"""),
        event(2, "message.final", """{"itemId":"b2","text":"정리했습니다. 회의는 화요일과 목요일에 있습니다."}"""),
    ))

    private val base = UiState(
        screen = Screen.Chat, chat = talk, uiLanguage = UiLanguage.KO, agentName = "지그", lowSpec = true, gateways = listOf(entry), activeGateway = entry.gatewayId,
    )
    private var state by mutableStateOf(base)
    private var theme by mutableStateOf(ThemeChoice.Light)
    private val folder get() = File("build/app-texts").apply { mkdirs() }

    private fun show() = rule.setContent { ZigTheme(theme, lowSpec = true) { ZigApp(state, AppActions()) } }

    private fun settle() {
        shadowOf(Looper.getMainLooper()).idle()
        rule.waitForIdle()
    }

    /** The activity with the menu of the clip over it, where the window manager places it. */
    private fun save(name: String) {
        settle()
        val root = rule.activity.window.decorView
        val picture = Bitmap.createBitmap(root.width, root.height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(picture)
        root.draw(canvas)
        for (view in WindowInspector.getGlobalWindowViews().filter { it !== root && it.width > 0 && it.visibility == View.VISIBLE }) {
            val at = view.layoutParams as android.view.WindowManager.LayoutParams
            canvas.save()
            canvas.translate(at.x.toFloat(), at.y.toFloat())
            view.draw(canvas)
            canvas.restore()
        }
        folder.resolve("$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun press(name: String) {
        ShadowToast.reset()
        rule.onNodeWithTag("attach-file").performClick()
        settle()
        folder.resolve("words.txt").appendText("$name: ${ShadowToast.getTextOfLatestToast() ?: "(nothing)"}\n")
    }

    @Test
    fun theComposerAndItsMenu() {
        show()
        val parts = mapOf(
            "lost" to base.copy(connection = GatewaySocket.State.CONNECTING),
            "no-files" to base.copy(connection = GatewaySocket.State.OPEN),
            "windows" to base.copy(connection = GatewaySocket.State.OPEN, onWindows = true),
        )
        for ((name, part) in parts) for (look in listOf(ThemeChoice.Light, ThemeChoice.Dark)) {
            state = part
            theme = look
            save("1067-$name-${look.name.lowercase()}")
            rule.onNodeWithTag("attach-open").performClick()
            save("1067-$name-menu-${look.name.lowercase()}")
            press("$name, ${look.name}")
            if (rule.onAllNodesWithTag("attach-menu").fetchSemanticsNodes().isNotEmpty()) rule.onNodeWithTag("attach-ref").performClick()
            settle()
        }
    }

    @Test
    fun theTextsThatNamedTheMac() {
        val onlyThere = AccountProvider("example-oauth", "Example", "oauth", false, null, false, false, emptyList())
        val key = AccountProvider("example-key", "Example Key", "api_key", false, null, false, false, emptyList())
        state = base.copy(
            connection = GatewaySocket.State.OPEN, hostSupported = true, page = AppPage.More, morePage = MorePage.Accounts,
            accounts = AccountsState(open = true, supported = true, ready = true, listing = AccountsListing(listOf(onlyThere, key), false, null)),
        )
        show()
        settle()
        rule.onNodeWithTag("accounts-other-toggle").performScrollTo().performClick()
        rule.onNodeWithTag("account-help-example-oauth").performScrollTo()
        save("1071-accounts")
    }
}

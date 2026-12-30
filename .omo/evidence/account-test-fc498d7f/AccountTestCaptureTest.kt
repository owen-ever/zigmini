package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import dev.zigmini.app.ui.AccountCheck
import dev.zigmini.app.ui.AccountEntry
import dev.zigmini.app.ui.AccountProvider
import dev.zigmini.app.ui.AccountTest
import dev.zigmini.app.ui.AccountsListing
import dev.zigmini.app.ui.AccountsState
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.app.ui.accountErrorText
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/*
 * Evidence tool of work fc498d7f, not a test of the repository: copied beside the app tests for one run. It draws the model accounts
 * screen with invented accounts: a test that runs, one that passed, one that failed and one that was refused. To build/account-test.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class AccountTestCaptureTest {
    private val still = object : MotionDurationScale { override val scaleFactor = 0f }
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = still)

    private fun all(device: String, lang: UiLanguage, theme: ThemeChoice) {
        val gateway = GatewayEntry("a".repeat(32), "https://gateway.example.com", 1, name = "Zig")
        val claude = "anthropic-subscription"
        val chatgpt = "chatgpt-subscription"
        val listing = AccountsListing(
            listOf(
                AccountProvider(
                    claude, "Claude Pro/Max", "oauth", true, null, false, true,
                    listOf(AccountEntry("studio", false, true, true, true, canTest = true), AccountEntry("library", false, true, false, true, canTest = true)),
                ),
                AccountProvider(chatgpt, "ChatGPT Plus/Pro", "oauth", true, null, false, true, listOf(AccountEntry("garden", false, true, false, true, canTest = true))),
                AccountProvider("openrouter", "OpenRouter", "api_key", false, null, false, false, emptyList()),
            ),
            true, null,
        )
        fun state(test: AccountTest?, busy: Boolean = false) = UiState(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), uiLanguage = lang, page = AppPage.More,
            morePage = MorePage.Accounts, activeGateway = gateway.gatewayId, gateways = listOf(gateway), themeChoice = theme,
            accounts = AccountsState(open = true, supported = true, ready = true, listing = listing, busy = busy, test = test),
        )
        val shown = mutableStateOf(state(null))
        rule.setContent { ZigTheme(shown.value.themeChoice, shown.value.lowSpec) { ZigApp(shown.value, AppActions(), keyboardOpen = false) } }
        fun shoot(name: String, next: UiState) {
            shown.value = next
            rule.waitForIdle()
            val view = rule.activity.window.decorView
            val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
            view.draw(Canvas(bitmap))
            File("build/account-test").apply { mkdirs() }.resolve("$device-${theme.wire}-${lang.name.lowercase()}-$name.png").outputStream()
                .use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
        shoot("1-before", state(null))
        shoot("2-running", state(AccountTest(claude, "studio"), busy = true))
        shoot("3-ok", state(AccountTest(claude, "studio", AccountCheck("ok", null))))
        shoot("4-failed", state(AccountTest(chatgpt, "garden", AccountCheck("failed", "auth_error"))))
        shoot("5-refused", state(AccountTest(claude, "library", null, accountErrorText("accounts_busy", null, lang))))
    }

    @Test fun phoneLightKorean() = all("phone", UiLanguage.KO, ThemeChoice.Light)
    @Test fun phoneDarkKorean() = all("phone", UiLanguage.KO, ThemeChoice.Dark)
    @Test fun phoneLightEnglish() = all("phone", UiLanguage.EN, ThemeChoice.Light)
    @Test fun phoneDarkEnglish() = all("phone", UiLanguage.EN, ThemeChoice.Dark)
    @Test @Config(qualifiers = "w805dp-h967dp-360dpi") fun foldLightKorean() = all("fold", UiLanguage.KO, ThemeChoice.Light)
    @Test @Config(qualifiers = "w805dp-h967dp-360dpi") fun foldDarkKorean() = all("fold", UiLanguage.KO, ThemeChoice.Dark)
    @Test @Config(qualifiers = "w805dp-h967dp-360dpi") fun foldLightEnglish() = all("fold", UiLanguage.EN, ThemeChoice.Light)
    @Test @Config(qualifiers = "w805dp-h967dp-360dpi") fun foldDarkEnglish() = all("fold", UiLanguage.EN, ThemeChoice.Dark)
}

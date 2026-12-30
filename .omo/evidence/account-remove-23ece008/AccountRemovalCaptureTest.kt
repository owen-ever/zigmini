package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.unit.Density
import dev.zigmini.app.ui.AccountEntry
import dev.zigmini.app.ui.AccountProvider
import dev.zigmini.app.ui.AccountRemoval
import dev.zigmini.app.ui.AccountRemovalStep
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
 * Evidence tool of work 23ece008, not a test of the repository: copied beside the app tests for one run. It draws the model accounts
 * screen with invented accounts: the button, the question, the question for the last account, the end and a refusal. To build/account-remove.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class AccountRemovalCaptureTest {
    private val still = object : MotionDurationScale { override val scaleFactor = 0f }
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = still)

    private fun all(device: String, lang: UiLanguage, theme: ThemeChoice, fontScale: Float = 1f) {
        val gateway = GatewayEntry("a".repeat(32), "https://gateway.example.com", 1, name = "Zig")
        val claude = "anthropic-subscription"
        val chatgpt = "chatgpt-subscription"
        val studio = AccountEntry("studio", false, true, true, true, canTest = true, canRemove = true)
        val library = AccountEntry("library", false, true, false, true, canTest = true, canRemove = true)
        val garden = AccountEntry("garden", true, false, false, true, canTest = true, canRemove = true)
        fun state(claudes: List<AccountEntry>, chatgpts: List<AccountEntry>, removal: AccountRemoval?) = UiState(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), uiLanguage = lang, page = AppPage.More,
            morePage = MorePage.Accounts, activeGateway = gateway.gatewayId, gateways = listOf(gateway), themeChoice = theme,
            accounts = AccountsState(
                open = true, supported = true, ready = true, removal = removal,
                listing = AccountsListing(
                    listOf(
                        AccountProvider(claude, "Claude Pro/Max", "oauth", true, null, false, true, claudes),
                        AccountProvider(chatgpt, "ChatGPT Plus/Pro", "oauth", chatgpts.isNotEmpty(), null, false, true, chatgpts),
                        AccountProvider("openrouter", "OpenRouter", "api_key", false, null, false, false, emptyList()),
                    ),
                    true, null,
                ),
                states = mapOf(claude to "ok", chatgpt to if (chatgpts.isEmpty()) "none" else "needs_attention"),
            ),
        )
        val both = listOf(studio, library)
        val shown = mutableStateOf(state(both, listOf(garden), null))
        rule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, fontScale)) {
                ZigTheme(shown.value.themeChoice, shown.value.lowSpec) { ZigApp(shown.value, AppActions(), keyboardOpen = false) }
            }
        }
        val size = if (fontScale == 1f) "" else "-large"
        fun shoot(name: String, next: UiState) {
            shown.value = next
            rule.waitForIdle()
            val view = rule.activity.window.decorView
            val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
            view.draw(Canvas(bitmap))
            File("build/account-remove").apply { mkdirs() }.resolve("$device-${theme.wire}-${lang.name.lowercase()}$size-$name.png").outputStream()
                .use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
        shoot("1-button", state(both, listOf(garden), null))
        shoot("2-question", state(both, listOf(garden), AccountRemoval(claude, "library")))
        shoot("3-last", state(listOf(studio), listOf(garden), AccountRemoval(claude, "studio")))
        shoot("4-removed", state(listOf(studio), listOf(garden), AccountRemoval(claude, "library", AccountRemovalStep.REMOVED)))
        shoot("5-refused", state(both, listOf(garden), AccountRemoval(claude, "library", AccountRemovalStep.REFUSED, accountErrorText("accounts_busy", null, lang))))
    }

    @Test fun phoneLightKorean() = all("phone", UiLanguage.KO, ThemeChoice.Light)
    @Test fun phoneDarkKorean() = all("phone", UiLanguage.KO, ThemeChoice.Dark)
    @Test fun phoneLightEnglish() = all("phone", UiLanguage.EN, ThemeChoice.Light)
    @Test fun phoneLightKoreanLarge() = all("phone", UiLanguage.KO, ThemeChoice.Light, 1.5f)
    @Test fun phoneDarkEnglishLarge() = all("phone", UiLanguage.EN, ThemeChoice.Dark, 1.5f)
    @Test @Config(qualifiers = "w805dp-h967dp-360dpi") fun foldLightKorean() = all("fold", UiLanguage.KO, ThemeChoice.Light)
    @Test @Config(qualifiers = "w805dp-h967dp-360dpi") fun foldDarkKorean() = all("fold", UiLanguage.KO, ThemeChoice.Dark)
    @Test @Config(qualifiers = "w805dp-h967dp-360dpi") fun foldLightEnglishLarge() = all("fold", UiLanguage.EN, ThemeChoice.Light, 1.5f)
}

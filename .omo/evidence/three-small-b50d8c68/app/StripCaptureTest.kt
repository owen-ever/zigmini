package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.UsageView
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.ModelChoice
import dev.zigmini.core.ModelInfo
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.Usage
import dev.zigmini.core.UsageAccount
import dev.zigmini.core.UsageProvider
import dev.zigmini.core.UsageState
import dev.zigmini.core.UsageWindow
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Instant

/*
 * Pictures for improvement 1062, not part of the app's tests: copy this file beside them, and into the code before the change (f7cfe929d), which it compiles on
 * too. The accounts are invented. none: nobody is at the five-hour limit. reached: the ChatGPT account is. The pictures go to build/strip. The strip shows no
 * time and the line of the chat is too old for "Yesterday", so those of "none" have to be the same bytes before and after the change.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w805dp-h967dp-xhdpi")
class StripCaptureTest {
    private val still = object : MotionDurationScale { override val scaleFactor = 0f }
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = still)

    private fun window(label: String, used: Int, seconds: Long) = UsageWindow(label, null, seconds, used, Instant.now().plusSeconds(7_200).toString())
    private fun account(provider: UsageProvider, number: Int, session: Int, week: Int) = UsageAccount(
        provider, number, if (number == 1) "default" else "login-$number", provider == UsageProvider.Claude && number == 1, UsageState.Ok,
        listOf(window("5h", session, 18_000), window("7d", week, 604_800)), null,
    )
    private fun answer(chatGpt: Int) = UsageView(
        supported = true,
        usage = Usage(listOf(account(UsageProvider.Claude, 1, 20, 58), account(UsageProvider.Claude, 2, 34, 9), account(UsageProvider.ChatGpt, 1, chatGpt, 16)), null),
    )

    private fun shoot(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val picture = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
        File("build/strip").apply { mkdirs() }.resolve("$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun all(lang: UiLanguage, theme: ThemeChoice) {
        val look = "${lang.name.lowercase()}-${theme.wire}"
        val gateway = GatewayEntry("1".repeat(32), "https://gateway-1.example", 1, name = "집")
        val state = mutableStateOf(
            UiState(
                screen = Screen.Chat, page = AppPage.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = lang, themeChoice = theme, gateways = listOf(gateway),
                activeGateway = gateway.gatewayId, sideFolded = true, lowSpec = true, models = ModelInfo(current = ModelChoice("anthropic-subscription", "opus", "Opus")),
                chat = ChatState(items = listOf(ChatItem.Bot("b1", "2026-12-20T08:01:30.000Z", "로그인 화면을 고쳤습니다.", streaming = false, sourceSeq = 2))),
                usage = answer(48),
            ),
        )
        rule.setContent { ZigTheme(state.value.themeChoice, lowSpec = state.value.lowSpec) { ZigApp(state.value, AppActions()) } }
        shoot("$look-none")
        state.value = state.value.copy(usage = answer(100))
        shoot("$look-reached")
    }

    @Test fun koreanLight() = all(UiLanguage.KO, ThemeChoice.Light)
    @Test fun koreanDark() = all(UiLanguage.KO, ThemeChoice.Dark)
    @Test fun englishLight() = all(UiLanguage.EN, ThemeChoice.Light)
    @Test fun englishDark() = all(UiLanguage.EN, ThemeChoice.Dark)
}

package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.performClick
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.UsageView
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.Usage
import dev.zigmini.core.UsageAccount
import dev.zigmini.core.UsageProvider
import dev.zigmini.core.UsageState
import dev.zigmini.core.UsageWindow
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Instant

/*
 * Pictures for improvement 1060, not part of the app's tests: run-app.sh copies this file beside them, and into the code before the change.
 * The accounts are invented. none: nobody has a five-hour limit. reached: the ChatGPT account has reached its own. many: eight accounts,
 * of which one has none. The pictures go to build/usage-session.
 */
abstract class UsageSessionCapture(private val device: String, private val page: AppPage) {
    private val still = object : MotionDurationScale { override val scaleFactor = 0f }
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>(effectContext = still)

    private fun window(label: String, used: Int, minutes: Long, model: String? = null, seconds: Long = 604_800) =
        UsageWindow(label, model, seconds, used, Instant.now().plusSeconds(minutes * 60 + 30).toString())
    private fun account(provider: UsageProvider, number: Int, windows: List<UsageWindow>) =
        UsageAccount(provider, number, if (number == 1) "default" else "login-$number", false, UsageState.Ok, windows, Instant.now().toString())
    private fun session(number: Int, used: Int?) = listOfNotNull(used?.let { window("5h", it, 25L + number * 55, seconds = 18_000) })
    private fun claude(number: Int, week: Int, fable: Int, session: Int? = null) =
        account(UsageProvider.Claude, number, session(number, session) + window("7d", week, number * 1_440L + 300) + window("7d fable", fable, number * 1_440L + 300, "fable"))
    private fun chatGpt(number: Int, week: Int, session: Int? = null) = account(UsageProvider.ChatGpt, number, session(number, session) + window("7d", week, 8_640L - number * 600))

    private val cases = listOf(
        "none" to listOf(claude(1, 95, 24), claude(2, 9, 3), chatGpt(1, 16)),
        "reached" to listOf(claude(1, 95, 24), claude(2, 9, 3), chatGpt(1, 16, 100)),
        "many" to listOf(claude(1, 58, 72, 20), claude(2, 36, 49, 34), claude(3, 24, 38, 0)) +
            listOf(chatGpt(1, 100, 12), chatGpt(2, 65, 21), chatGpt(3, 42), chatGpt(4, 28, 100), chatGpt(5, 9, 48)),
    )

    private fun shoot(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val picture = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
        File("build/usage-session").apply { mkdirs() }.resolve("$device-$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun all(lang: UiLanguage, theme: ThemeChoice) {
        val look = "${lang.name.lowercase()}-${theme.wire}"
        val gateway = GatewayEntry("1".repeat(32), "https://gateway-1.example", 1, name = "집")
        val works = listOf(WorkStatusItem(WorkItemKind.Work, "w1", "main", "문서 정리", WorkItemState.Running, "2026-12-31T00:00:00.000Z"))
        val state = mutableStateOf(
            UiState(
                screen = Screen.Chat, page = page, connection = GatewaySocket.State.OPEN, uiLanguage = lang, themeChoice = theme, gateways = listOf(gateway),
                activeGateway = gateway.gatewayId, workStatus = WorkStatus(1, works, works + List(5) { null }), sideFolded = false,
                chat = ChatState(items = listOf(ChatItem.Bot("b1", "2026-12-31T08:01:30.000Z", "로그인 화면을 고쳤습니다.", streaming = false, sourceSeq = 2))),
            ),
        )
        rule.setContent { ZigTheme(state.value.themeChoice) { ZigApp(state.value, AppActions()) } }
        for ((name, accounts) in cases) {
            state.value = state.value.copy(usage = UsageView(supported = true, usage = Usage(accounts, Instant.now().toString())))
            shoot("$look-$name")
        }
        rule.onAllNodesWithTag("usage-details-chatgpt")[0].performClick()
        shoot("$look-many-details")
    }

    @Test fun koreanLight() = all(UiLanguage.KO, ThemeChoice.Light)
    @Test fun koreanDark() = all(UiLanguage.KO, ThemeChoice.Dark)
    @Test fun englishLight() = all(UiLanguage.EN, ThemeChoice.Light)
    @Test fun englishDark() = all(UiLanguage.EN, ThemeChoice.Dark)
}

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xhdpi")
class UsageSessionPhoneCaptureTest : UsageSessionCapture("phone", AppPage.Work)

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w320dp-h844dp-xhdpi")
class UsageSessionNarrowCaptureTest : UsageSessionCapture("narrow", AppPage.Work)

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w805dp-h967dp-xhdpi")
class UsageSessionFoldCaptureTest : UsageSessionCapture("fold", AppPage.Chat)

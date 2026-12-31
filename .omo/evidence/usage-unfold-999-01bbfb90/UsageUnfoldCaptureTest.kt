package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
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
import dev.zigmini.core.UsageFailure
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

/**
 * Pictures for improvement 999, not part of the app's tests: run-app.sh copies this file beside them. Each sheet is one way in the order of time, ten
 * frames in two rows with the milliseconds since the answer, and a line in usage-unfold-places.txt with the place of what stands under the usage on every frame.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class UsageUnfoldCaptureTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val home = GatewayEntry("1".repeat(32), "https://gateway-1.example", 1, name = "집")
    private val office = GatewayEntry("2".repeat(32), "https://gateway-2.example", 2, name = "사무실")
    private fun work(id: String, title: String, state: WorkItemState) = WorkStatusItem(WorkItemKind.Work, id, "main", title, state, "2026-12-31T00:00:00.000Z")
    private val works = listOf(work("w1", "문서 정리", WorkItemState.Running), work("w2", "빌드 확인", WorkItemState.Waiting))

    private var theme by mutableStateOf(ThemeChoice.Light)
    private var state by mutableStateOf(
        UiState(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.KO, gateways = listOf(home, office), activeGateway = home.gatewayId,
            workStatus = WorkStatus(1, works, works + List(4) { null }),
            chat = ChatState(items = listOf(
                ChatItem.User("u1", "2026-12-31T08:01:00.000Z", "오늘 바뀐 점을 알려 줘", voice = false, sourceSeq = 1),
                ChatItem.Bot("b1", "2026-12-31T08:01:30.000Z", "로그인 화면을 고쳤습니다. 검색 속도는 확인하고 있습니다.", streaming = false, sourceSeq = 2),
            )),
        ),
    )

    private fun values(used: Int): UsageView {
        fun week(hours: Long, more: Int = 0, model: String? = null) =
            UsageWindow(if (model == null) "7d" else "7d $model", model, 604_800, used + more, Instant.now().plusSeconds(hours * 3600).toString())
        fun account(provider: UsageProvider, number: Int, vararg windows: UsageWindow) =
            UsageAccount(provider, number, "login-$number", number == 1, UsageState.Ok, windows.toList(), Instant.now().toString())
        val accounts = listOf(
            account(UsageProvider.Claude, 1, week(42), week(42, 14, "fable")), account(UsageProvider.Claude, 2, week(84, -20)), account(UsageProvider.ChatGpt, 1, week(120, -5)),
        )
        return UsageView(supported = true, usage = Usage(accounts, Instant.now().toString()))
    }

    private val actions = AppActions(
        readUsage = { if (state.usage.usage == null && state.usage.supported == null) state = state.copy(usage = state.usage.copy(loading = true)) },
    )

    private fun frame() {
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeByFrame()
    }

    private fun picture(): Bitmap {
        val view = rule.activity.window.decorView
        return Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
    }

    private fun place(tag: String) = rule.onNodeWithTag(tag).getUnclippedBoundsInRoot().top.value

    /** The frames before the answer, the answer and the frames after it, at the times where most happens. */
    private fun sheet(name: String, under: String, before: Int = 0, open: () -> Unit = {}, answer: () -> Unit) {
        rule.mainClock.autoAdvance = false
        val shots = mutableListOf<Pair<String, Bitmap>>()
        val places = mutableListOf<Float>()
        open()
        frame()
        frame()
        shots += "열림" to picture()
        places += place(under)
        repeat(before / 16) {
            frame()
            places += place(under)
        }
        shots += "답 직전" to picture()
        answer()
        for (step in 1..24) {
            frame()
            places += place(under)
            if (step in setOf(1, 3, 5, 7, 9, 11, 14, 18)) shots += "+${step * 16}ms" to picture()
        }
        File("build/screenshots").mkdirs()
        val (wide, high) = shots.first().second.let { it.width to it.height }
        val scale = 380f / minOf(wide, 1170)
        val (w, h) = (wide * scale).toInt() to (minOf(high, 2160) * scale).toInt()
        val text = Paint().apply { color = Color.BLACK; textSize = 24f; isAntiAlias = true }
        val sheet = Bitmap.createBitmap(5 * (w + 10), 2 * (h + 40), Bitmap.Config.ARGB_8888)
        val canvas = Canvas(sheet).apply { drawColor(Color.WHITE) }
        val smooth = Paint(Paint.FILTER_BITMAP_FLAG)
        for ((index, shot) in shots.withIndex()) {
            val (x, y) = (index % 5) * (w + 10) to (index / 5) * (h + 40)
            canvas.drawText(shot.first, x + 6f, y + 28f, text)
            canvas.drawBitmap(shot.second, Rect(0, 0, wide, minOf(high, 2160)), Rect(x, y + 36, x + w, y + 36 + h), smooth)
        }
        File("build/screenshots/usage-unfold-$name.png").outputStream().use { sheet.compress(Bitmap.CompressFormat.PNG, 100, it) }
        File("build/screenshots/usage-unfold-places.txt").appendText("$name $under ${places.joinToString(" ") { "%.1f".format(it) }}\n")
        rule.mainClock.autoAdvance = true
        rule.waitForIdle()
    }

    private fun start(page: AppPage, usage: UsageView = UsageView()) {
        state = state.copy(page = page, usage = usage)
        rule.setContent { ZigTheme(theme) { ZigApp(state, actions) } }
        rule.waitForIdle()
    }

    private fun opened(name: String, wait: Int, look: ThemeChoice = ThemeChoice.Light, answer: UsageView = values(58)) {
        theme = look
        state = state.copy(page = AppPage.Chat, usage = UsageView())
        rule.waitForIdle()
        sheet(name, "status-gateways", wait, { state = state.copy(page = AppPage.Work) }) { state = state.copy(usage = answer) }
    }

    @Test
    fun narrow() {
        start(AppPage.Chat)
        opened("narrow-light-0100ms", 100)
        opened("narrow-light-0500ms", 500)
        opened("narrow-light-3000ms", 3000)
        opened("narrow-dark-0500ms", 500, ThemeChoice.Dark)
        opened("narrow-light-no-usage", 500, answer = UsageView(supported = false))
        for ((name, failure) in listOf("fails" to UsageFailure.Failed, "refused" to UsageFailure.Held)) {
            opened("narrow-light-$name", 500, answer = UsageView(failure = failure))
            sheet("narrow-light-$name-then-answers", "status-gateways", 500, { state = state.copy(usage = state.usage.copy(loading = true)) }) { state = state.copy(usage = values(58)) }
        }
        theme = ThemeChoice.Light
        state = state.copy(usage = values(58))
        rule.waitForIdle()
        sheet("narrow-light-switch-folds", "status-gateways") { state = state.copy(usage = UsageView(), activeGateway = office.gatewayId) }
        sheet("narrow-light-switch-unfolds", "status-gateways", 300) { state = state.copy(usage = values(30)) }
        state = state.copy(usage = UsageView())
        rule.waitForIdle()
        rule.onNode(hasScrollAction() and hasAnyAncestor(hasTestTag("work-page"))).performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, 240f) }
        rule.waitForIdle()
        sheet("narrow-light-scrolled", "work-status", 100) { state = state.copy(usage = values(58)) }
    }

    @Test
    @Config(qualifiers = "w800dp-h720dp-xhdpi")
    fun unfolded() {
        start(AppPage.Chat)
        opened("unfolded-light-0500ms", 500)
        opened("unfolded-dark-0500ms", 500, ThemeChoice.Dark)
        for (look in listOf(ThemeChoice.Light, ThemeChoice.Dark)) {
            theme = look
            state = state.copy(page = AppPage.Chat, usage = UsageView(), sideFolded = false)
            rule.waitForIdle()
            sheet("side-${look.name.lowercase()}", "work-status", 100) { state = state.copy(usage = values(58)) }
            state = state.copy(usage = UsageView(), sideFolded = true)
            rule.waitForIdle()
            sheet("strip-${look.name.lowercase()}", "side-works", 100) { state = state.copy(usage = values(58)) }
        }
    }
}

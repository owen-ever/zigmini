package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

private const val BEGINNING = "**여행 준비를 세 가지로 나누어 정리했습니다.**\n\n첫째, 숙소는 역에서 걸어서 5분 거리인 곳으로 골랐습니다. 아침 식사가 나오고 짐도 맡길 수 있습니다.\n\n" +
    "둘째, 이동은 기차로 잡았습니다. 오전 9시에 출발하면 점심 전에 도착합니다. 돌아오는 표는 저녁 7시입니다.\n\n"
private const val MIDDLE = "셋째, 비가 오는 날에는 박물관과 시장을 먼저 둘러보는 것이 좋습니다. 두 곳은"
private const val END = " 걸어서 10분 거리입니다.\n\n예약은 아직 하지 않았습니다. 날짜를 알려 주시면 이어서 진행하겠습니다."
private const val TIME = "2026-12-30T01:24:00.000Z"

/** Bug 880, as the user sees it: the chat of a screen that opened in the middle of an answer, and the same chat when the answer is done. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w416dp-h900dp-xhdpi")
class LiveAnswerScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private var state by mutableStateOf(UiState())

    private fun picture(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val picture = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
        File("build/screenshots").apply { mkdirs() }.resolve("$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test
    fun aScreenOpenedInTheMiddleOfAnAnswerDrawsItsBeginning() {
        val model = AppModel(rule.activity.application, AppModelTestHooks(
            initialState = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.KO, chat = ChatState(omo = "ready", lang = UiLanguage.KO)),
            decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
        ))
        model.feedLive(
            livePage(
                "latest", BEGINNING, ts = TIME,
                events = arrayOf(liveEvent("message.user", """{"text":"다음 주 여행 준비를 정리해 줘"}""", seq = 1, ts = TIME), liveEvent("turn.started", "{}", seq = 2, ts = TIME)),
            ),
            liveDelta(MIDDLE, ts = TIME),
        )
        state = model.ui.value
        rule.setContent { ZigTheme(ThemeChoice.Light) { ZigApp(state, AppActions()) } }
        picture("live-answer-opened")
        val opened = (state.chat.items.last() as ChatItem.Bot).text
        model.feedLive(
            liveEvent("message.final", """{"itemId":"m1","text":${JsonPrimitive(BEGINNING + MIDDLE + END)}}""", seq = 3, ts = TIME),
            liveEvent("turn.completed", """{"status":"completed"}""", seq = 4, ts = TIME),
        )
        state = model.ui.value
        picture("live-answer-finished")
        assertEquals(BEGINNING + MIDDLE, opened)
    }
}

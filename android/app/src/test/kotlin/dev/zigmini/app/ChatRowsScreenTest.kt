package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.HEAD_PICTURE
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.app.ui.clock
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.parseEnvelope
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import android.graphics.Color as PixelColor

/** The heads of the agent's messages on a phone, a closed and an open fold: the picture, the name and the time, again where the time has changed (improvements 936 and 937). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xhdpi")
class ChatRowsScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private var theme by mutableStateOf(ThemeChoice.Light)

    private fun at(minute: Int) = "2026-12-30T14:$minute:00.000Z"
    private fun event(seq: Int, minute: Int, type: String, data: String) =
        parseEnvelope("""{"v":1,"id":"h$seq","seq":$seq,"ts":"${at(minute)}","conv":"main","type":"$type","data":$data}""")!!
    private fun mine(seq: Int, minute: Int, text: String) = event(seq, minute, "message.user", """{"text":"$text","trust":"owner"}""")
    private fun answer(seq: Int, minute: Int, text: String) = event(seq, minute, "message.final", """{"itemId":"b$seq","text":"$text"}""")

    private val replies = ChatState(omo = "ready", lang = UiLanguage.KO).withHistory(listOf(
        mine(1, 20, "이번 주에 바뀐 점을 표로 정리해 줘"),
        answer(2, 21, "정리했습니다.\\n\\n| 항목 | 상태 |\\n| --- | --- |\\n| 로그인 화면 | 끝남 |\\n| 검색 속도 | 확인 중 |"),
        answer(3, 21, "검색 속도는 **측정이 끝나면** 다시 알려 드립니다."),
        answer(4, 25, "첫 측정이 끝났습니다. 지난주보다 빨라졌습니다."),
        mine(5, 26, "남은 측정은 작업으로 맡겨 줘"),
        answer(6, 27, "작업을 시작했습니다. 진행은 작업 화면에서 볼 수 있습니다."),
    ))

    private var chat by mutableStateOf(replies)

    private fun show(name: String = "지그", fontScale: Float = 1f, picture: Bitmap? = null) {
        rule.setContent {
            val state = UiState(
                screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.KO, chat = chat, agentName = name, agentAvatar = picture?.asImageBitmap(),
            )
            ZigTheme(theme) { CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, fontScale)) { ZigApp(state, AppActions()) } }
        }
    }

    private fun screen(name: String): Bitmap {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val picture = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
        File("build/screenshots").apply { mkdirs() }.resolve("$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
        return picture
    }

    /** What stands in the head of an answer. */
    private fun inHead(seq: Int, what: androidx.compose.ui.test.SemanticsMatcher): SemanticsNodeInteraction =
        rule.onNode(what and hasAnyAncestor(hasTestTag("reference-action-$seq")), useUnmergedTree = true)

    private fun guardHeads(size: String, name: String = "지그", fontScale: Float = 1f, look: String = "") {
        show(name, fontScale)
        val right = rule.onRoot().getBoundsInRoot().right
        for (choice in listOf(ThemeChoice.Light, ThemeChoice.Dark)) {
            theme = choice
            rule.onAllNodesWithTag("bot-avatar", useUnmergedTree = true).assertCountEquals(3)
            for ((seq, minute) in listOf(2 to 21, 4 to 25, 6 to 27)) {
                val picture = inHead(seq, hasTestTag("bot-avatar")).assertIsDisplayed().getBoundsInRoot()
                val words = inHead(seq, hasText(name)).assertIsDisplayed().getBoundsInRoot()
                val time = inHead(seq, hasText(clock(at(minute)))).assertIsDisplayed().getBoundsInRoot()
                assertEquals("picture of answer $seq", HEAD_PICTURE.dp to HEAD_PICTURE.dp, picture.width to picture.height)
                assertTrue("answer $seq: $picture, $words, $time side by side", picture.right < words.left && words.right < time.left && time.right < right)
                val middle = (picture.top + picture.bottom) / 2
                assertTrue("answer $seq: the name stands beside the middle of the picture", words.top < middle && middle < words.bottom)
                if (fontScale == 1f) assertTrue("the picture makes the head no higher than 28dp", picture.height <= 28.dp)
            }
            screen("chat-heads-$size$look-${choice.name.lowercase()}")
        }
    }

    @Test fun aPhoneShowsThePictureTheNameAndTheTimeAgainInANewMinute() = guardHeads("phone390")

    @Test @Config(qualifiers = "w416dp-h844dp-xhdpi")
    fun aClosedFoldShowsThem() = guardHeads("foldc416")

    @Test @Config(qualifiers = "w932dp-h927dp-xhdpi")
    fun anOpenFoldWithTheRightColumnShowsThem() = guardHeads("foldo932")

    @Test @Config(qualifiers = "w390dp-h1200dp-xhdpi")
    fun aLongNameInLargeTextGivesWayToTheTime() = guardHeads("phone390", "아주 긴 이름을 가진 우리 집의 여러 가지 일을 돌보는 에이전트", 1.5f, "-large-long")

    /** A notice, a step and the answer four minutes later: the answer has a head of its own, right above its words. */
    @Test fun theAnswerMinutesBehindItsNoticeHasAHeadOfItsOwn() {
        chat = ChatState(omo = "ready", lang = UiLanguage.KO).withHistory(listOf(
            mine(1, 26, "남은 측정은 어떻게 됐어?"),
            event(2, 27, "message.precomment", """{"text":"측정 결과를 읽고 있습니다."}"""),
            event(3, 28, "progress.update", """{"itemId":"s3","kind":"read","status":"completed","summary":"측정 기록"}"""),
            answer(4, 31, "측정이 모두 끝났습니다. 지난주보다 12% 빨라졌습니다."),
        ))
        show()
        for (choice in listOf(ThemeChoice.Light, ThemeChoice.Dark)) {
            theme = choice
            rule.onAllNodesWithTag("bot-avatar", useUnmergedTree = true).assertCountEquals(2)
            val notice = rule.onNode(hasTestTag("precomment-p2")).getBoundsInRoot()
            val head = inHead(4, hasText(clock(at(31)))).assertIsDisplayed().getBoundsInRoot()
            assertTrue("the head $head stands under the notice $notice", head.top > notice.bottom)
            screen("chat-heads-phone390-notice-answer-${choice.name.lowercase()}")
        }
    }

    /** An answer that begins at 14:40:58 and ends at 14:41:20 keeps its time: no head comes with its end. */
    @Test fun noHeadComesWithTheEndOfAnAnswer() {
        fun frame(seq: String, time: String, type: String, data: String) = parseEnvelope("""{"v":1,"id":"l",$seq"ts":"2026-12-30T14:$time.000Z","conv":"main","type":"$type","data":$data}""")!!
        val writing = ChatState(omo = "ready", lang = UiLanguage.KO).withHistory(listOf(mine(1, 40, "어디까지 됐어?"), answer(2, 40, "거의 끝났습니다.")))
            .apply(frame("", "40:58", "message.delta", """{"itemId":"b3","delta":"모두 "}"""))
        chat = writing
        show()
        rule.onAllNodesWithTag("bot-avatar", useUnmergedTree = true).assertCountEquals(1)
        chat = writing.apply(frame("\"seq\":3,", "41:20", "message.final", """{"itemId":"b3","text":"모두 끝났습니다."}"""))
        rule.onAllNodesWithTag("bot-avatar", useUnmergedTree = true).assertCountEquals(1)
    }

    /** A picture of the user's own has no part of Zig: its middle shows as it is, and it is round, so its corner is the page. */
    @Test fun aPictureOfTheUsersOwnShowsRoundAndUnchanged() {
        val green = 0xFF1F7A4D.toInt()
        show(picture = Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888).apply { eraseColor(green) })
        rule.onAllNodesWithTag("agent-avatar-custom", useUnmergedTree = true).assertCountEquals(3)
        rule.onAllNodesWithTag("agent-avatar-default", useUnmergedTree = true).assertCountEquals(0)
        val drawn = screen("chat-heads-phone390-own-picture")
        val box = inHead(2, hasTestTag("bot-avatar")).fetchSemanticsNode().boundsInWindow
        val page = drawn.getPixel(box.left.toInt() - 6, box.top.toInt())
        assertEquals("the middle", green, drawn.getPixel(box.center.x.toInt(), box.center.y.toInt()))
        assertEquals("the corner", page, drawn.getPixel(box.left.toInt() + 1, box.top.toInt() + 1))
        assertTrue("the page is no green", PixelColor.red(page) > 200)
    }
}

package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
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
import kotlin.math.abs

/** The thin line at the left of a reply (work b71092bc): every message that is one of its own has a piece of it, 18dp from the next. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w416dp-h1600dp-xhdpi")
class ChatThreadScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private var theme by mutableStateOf(ThemeChoice.Light)
    private var state by mutableStateOf(UiState())

    private fun event(seq: Int, type: String, data: String, minute: Int = 24) =
        parseEnvelope("""{"v":1,"id":"t$seq","seq":$seq,"ts":"2026-12-30T01:$minute:00.000Z","conv":"main","type":"$type","data":$data}""")!!
    private fun note(seq: Int, text: String, minute: Int = 24) = event(seq, "message.precomment", """{"text":"$text"}""", minute)
    private fun answer(seq: Int, text: String, minute: Int = 24) = event(seq, "message.final", """{"itemId":"b$seq","text":"$text"}""", minute)

    private val stored = ChatState(omo = "ready", lang = UiLanguage.KO).withHistory(listOf(
        event(1, "message.user", """{"text":"사진 정리는 어디까지 됐어? 번역도 알려 줘","trust":"owner"}"""),
        note(2, "사진을 세고 있습니다. 곧 알려 드리겠습니다."),
        answer(3, "**사진을 모두 정리했습니다.** 폴더 9개에 214장이 있습니다.\\n\\n- 겹치는 사진 12장은 따로 모았습니다.\\n- 날짜가 없는 사진 3장은 그대로 두었습니다.\\n\\n지울 사진은 없습니다."),
        note(4, "번역 작업의 보고를 읽고 있습니다."),
        answer(5, "**번역이 끝났습니다.** 설명서 4쪽을 영어로 옮겼습니다.\\n\\n이름과 숫자는 원문과 맞춰 보았습니다."),
        answer(6, "번역본은 오늘 폴더에 올렸습니다."),
        answer(7, "두 작업을 모두 마쳤습니다. 지금 하실 일은 없습니다."),
        event(8, "action.request", """{"actionId":"q8","method":"question","title":"파일 확인","questions":[{"id":"q","header":"순서","question":"어떤 파일부터 볼까요?","options":[{"label":"문서"},{"label":"사진"}]}]}"""),
    ))
    private val writing = ChatItem.Bot("b9", "2026-12-30T01:25:00.000Z", "답을 주시면 확인하겠습니다.", streaming = true)

    private fun chat(chat: ChatState) = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.KO, chat = chat)

    private fun show(fontScale: Float = 1f) {
        state = chat(stored.copy(items = stored.items + writing))
        rule.setContent {
            ZigTheme(theme) { CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, fontScale)) { ZigApp(state, AppActions()) } }
        }
    }

    private fun picture(name: String): Bitmap {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val picture = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
        File("build/screenshots").apply { mkdirs() }.resolve("$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
        return picture
    }

    /** The gaps in the line from its first piece to its last, in dp, as the pixels of the screen say. */
    private fun gaps(picture: Bitmap): List<Float> {
        val list = rule.onNodeWithTag("messages").fetchSemanticsNode().boundsInWindow
        // From under my message on: in the largest text it is as wide as the chat, so its bubble stands where the line would.
        val top = rule.onNodeWithTag("reference-action-1").fetchSemanticsNode().boundsInWindow.bottom
        val density = rule.density.density
        val line = (list.left + 19 * density).toInt()
        val ground = (list.left + 9 * density).toInt()
        fun drawn(y: Int) = listOf(16, 8, 0).sumOf { abs((picture.getPixel(line, y) shr it and 255) - (picture.getPixel(ground, y) shr it and 255)) } > 12
        val pieces = mutableListOf<IntRange>()
        var from = -1
        for (y in top.toInt()..list.bottom.toInt()) {
            val on = y < list.bottom.toInt() && drawn(y)
            if (on && from < 0) from = y
            if (!on && from >= 0) {
                pieces += from until y
                from = -1
            }
        }
        return pieces.zipWithNext { one, next -> (next.first - one.last - 1) / density }
    }

    private fun broken(name: String) {
        for (look in listOf(ThemeChoice.Light, ThemeChoice.Dark)) {
            theme = look
            // Each note goes with the answer behind it: eight rows, six pieces.
            assertEquals("$name $look", List(5) { 18f }, gaps(picture("chat-thread-$name-${look.name.lowercase()}")))
        }
    }

    @Test fun theLineBreaksBehindEachMessageOnTheFoldedPhone() {
        show()
        broken("folded")
    }

    @Test @Config(qualifiers = "w932dp-h1300dp-xhdpi")
    fun theLineBreaksBehindEachMessageOnTheUnfoldedPhone() {
        show()
        broken("unfolded")
    }

    @Test @Config(qualifiers = "w416dp-h3200dp-xhdpi")
    fun theLineBreaksBehindEachMessageInTheLargestText() {
        show(fontScale = 2f)
        broken("large-text")
    }

    /** Improvement 936: the line runs on beside a head between a notice and its answer, and breaks behind a finished message, where a head follows and where none does. */
    @Test fun aHeadInsideAPieceDoesNotSplitTheLine() {
        show()
        state = chat(ChatState(omo = "ready", lang = UiLanguage.KO).withHistory(listOf(
            event(1, "message.user", """{"text":"어디까지 됐어?","trust":"owner"}"""),
            note(2, "보고를 읽고 있습니다."), answer(3, "모두 끝났습니다.", 25), answer(4, "지금 하실 일은 없습니다.", 25), answer(5, "다음 작업을 시작했습니다.", 26),
        )))
        for (look in listOf(ThemeChoice.Light, ThemeChoice.Dark)) {
            theme = look
            assertEquals("$look", listOf(18f, 18f), gaps(picture("chat-thread-heads-${look.name.lowercase()}")))
        }
        assertEquals(3, rule.onAllNodesWithTag("bot-avatar", useUnmergedTree = true).fetchSemanticsNodes().size)
    }

    @Test fun talkBackFindsTheNameAndTheReferenceInTheGap() {
        show()
        fun gap(seq: Int) = rule.onNodeWithTag("reference-action-$seq")
        for ((seq, height) in listOf(3 to 10.dp, 5 to 10.dp, 6 to 18.dp, 7 to 18.dp)) {
            assertEquals("answer $seq", height, gap(seq).getUnclippedBoundsInRoot().height)
            val said = gap(seq).fetchSemanticsNode().config
            assertTrue("answer $seq has a name", said.getOrNull(SemanticsProperties.Text).orEmpty().any { it.text.isNotEmpty() })
            assertTrue("answer $seq can be referred to", said.getOrNull(SemanticsActions.CustomActions).orEmpty().isNotEmpty())
        }
    }

    private fun tops(answers: List<Int>) = answers.map { rule.onNodeWithTag("reference-message-b$it").getUnclippedBoundsInRoot().top }

    /** On a screen that holds the whole chat: where it does not, a list at its end goes on with it, and every row moves. */
    @Test fun nothingThatIsBeingReadMovesWhileTheNextAnswerIsWritten() {
        show()
        for (button in listOf("nav-up", "nav-down")) rule.onNodeWithTag(button).assertIsNotEnabled()
        fun written() = tops(listOf(3, 5, 6, 7))
        fun next() = rule.onNodeWithText(writing.text, substring = true).getUnclippedBoundsInRoot().top
        state = chat(stored)
        rule.waitForIdle()
        val before = written()
        state = chat(stored.copy(items = stored.items + writing))
        rule.waitForIdle()
        assertEquals("the row and its gap come together", before, written())
        val whileWriting = next()
        state = chat(stored.copy(items = stored.items + writing.copy(streaming = false, sourceSeq = 9)))
        rule.waitForIdle()
        assertEquals("the answer is finished", before + whileWriting, written() + next())
    }

    /** On a screen that the chat is longer than, for whoever pulled the list up from its end. */
    @Test @Config(qualifiers = "w416dp-h900dp-xhdpi")
    fun nothingMovesForAReaderFurtherUpWhenTheNextAnswerBegins() {
        show()
        state = chat(stored)
        rule.waitForIdle()
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
        rule.onNodeWithTag("messages").performTouchInput { swipeDown(startY = 100f, endY = 500f) }
        rule.waitForIdle()
        rule.onNodeWithTag("nav-down").assertIsEnabled()
        val before = tops(listOf(5, 6, 7))
        for (answer in listOf(writing, writing.copy(streaming = false, sourceSeq = 9))) {
            state = chat(stored.copy(items = stored.items + answer))
            rule.waitForIdle()
            assertEquals("streaming=${answer.streaming}", before, tops(listOf(5, 6, 7)))
        }
    }
}

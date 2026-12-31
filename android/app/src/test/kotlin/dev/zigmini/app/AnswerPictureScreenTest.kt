package dev.zigmini.app

import android.content.ClipboardManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AnswerDiagramText
import dev.zigmini.app.ui.AnswerMarkdown
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ImageLoader
import dev.zigmini.app.ui.LocalImageLoader
import dev.zigmini.app.ui.Zig
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.parseEnvelope
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

private const val SERVER = "http://127.0.0.1:8701"
private const val CODE = "앞 줄\n![설명](https://example.com/a.png)\n뒤 줄"
private const val ANSWER = "그림은 이렇게 넣습니다.\n\n```markdown\n$CODE\n```\n\n줄 안에서는 `![설명](https://example.com/b.png)`처럼 씁니다.\n\n" +
    "![진짜 그림](/api/media/real.png)\n\n**굵게 `bun test`와 [안내](https://example.com/c)**를 봅니다."
private const val PICTURES = "첫째 글\n\n![하나](/api/media/1.png)\n\n둘째 글\n- 항목\n\n![둘](/api/media/2.png)\n![셋](/api/media/3.png)\n앞 ![넷](/api/media/4.png) 뒤\n\n끝 글"

/** The pictures of an answer on the screen: those outside code in their place and size, and those in code as the text they are (bug 977). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xhdpi")
class AnswerPictureScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val asked = mutableListOf<String>()
    private val photo = Bitmap.createBitmap(320, 80, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.rgb(90, 140, 200)) }.asImageBitmap()

    private fun show(content: @Composable () -> Unit) {
        rule.setContent { CompositionLocalProvider(LocalImageLoader provides ImageLoader { asked += it; photo }) { ZigTheme(content = content) } }
        rule.waitForIdle()
    }

    private fun showInTheChat(text: String) {
        val answer = parseEnvelope("""{"v":1,"id":"x","ts":"2026-12-31T06:10:00.000Z","conv":"main","type":"message.final","data":{"itemId":"m1","text":${JsonPrimitive(text)}}}""")!!
        val state = UiState(screen = Screen.Chat, serverUrl = SERVER, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready").withHistory(listOf(answer.copy(seq = 1))))
        show { ZigApp(state, AppActions()) }
    }

    private fun shoot(name: String) {
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        File("build/screenshots").apply { mkdirs() }.resolve("answer-picture-$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun placeOf(text: String): Rect = rule.onNodeWithText(text, substring = true).fetchSemanticsNode().boundsInRoot

    @Test
    fun aPictureMarkInCodeStaysThereAndItsAddressIsNotAskedFor() {
        showInTheChat(ANSWER)
        shoot("in-code")
        assertEquals(listOf("$SERVER/api/media/real.png"), asked)
        rule.onAllNodesWithTag("md-code").assertCountEquals(1)
        rule.onNodeWithText(CODE).assertExists()
        rule.onNodeWithText("줄 안에서는 ![설명](https://example.com/b.png)처럼 씁니다.").assertExists()
        rule.onNodeWithText("굵게 bun test와 안내를 봅니다.").assertExists()
        rule.onNodeWithTag("md-copy-code").performClick()
        rule.waitForIdle()
        assertEquals(CODE, rule.activity.getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.text?.toString())
    }

    @Test
    fun anExampleIsNotAskedForWhileTheAnswerIsWritten() {
        var text by mutableStateOf("")
        show { AnswerDiagramText(text, SERVER, streaming = true) }
        for (end in 1..ANSWER.length) {
            text = ANSWER.substring(0, end)
            rule.waitForIdle()
        }
        assertEquals(setOf("$SERVER/api/media/real.png"), asked.toSet())
    }

    @Test
    fun picturesStandBetweenTheirTextsAtTheirSize() {
        showInTheChat(PICTURES)
        shoot("places")
        val pictures = rule.onAllNodesWithTag("chat-image").fetchSemanticsNodes().map { it.boundsInRoot }
        val (one, two, three, four) = pictures
        val rows = listOf(placeOf("첫째 글"), one, placeOf("둘째 글"), two, three, placeOf("앞 "), four, placeOf("끝 글"))
        for ((above, below) in rows.zipWithNext()) assertTrue("$below is under $above", below.top >= above.bottom)
        val dp = rule.activity.resources.displayMetrics.density
        for (picture in pictures) assertEquals(280f to 70f, picture.width / dp to picture.height / dp)
        assertEquals("two pictures have their two margins between them", 12.dp.value, (three.top - two.bottom) / dp, 0.5f)
        assertEquals((1..4).map { "$SERVER/api/media/$it.png" }, asked)
    }

    /** A table and a quote end at a picture, and the cursor of an answer that ends in one stands under it. */
    @Test
    fun aPictureInATableOrAQuoteShowsWhileTheAnswerIsWritten() {
        val text = "| 전 | 후 |\n| - | - |\n| ![전](/api/media/1.png) | 글 |\n\n> 앞\n> ![후](/api/media/2.png)"
        show { Box(Modifier.fillMaxSize().background(Zig.bg)) { AnswerDiagramText(text, SERVER, streaming = true) } }
        shoot("growing")
        rule.onAllNodesWithTag("chat-image").assertCountEquals(2)
        val last = rule.onAllNodesWithTag("chat-image").fetchSemanticsNodes().last().boundsInRoot
        assertTrue("the cursor is under the picture", placeOf("▍").top >= last.bottom)
    }

    @Test
    fun aQuestionCardAndTheWordsOfAWorkOnTheirWayShowNoPicture() {
        val mark = "![설명](https://example.com/a.png)"
        show { Box { AnswerMarkdown("하나 $mark"); AnswerMarkdown("둘 $mark", copyable = true) } }
        rule.onNodeWithText("하나 $mark").assertExists()
        rule.onNodeWithText("둘 $mark").assertExists()
        assertEquals(emptyList<String>(), asked)
    }
}

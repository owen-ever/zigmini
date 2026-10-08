package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.text.TextLayoutResult
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.parseEnvelope
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * Korean chat prose wraps between words (eojeol), not between syllables, at the narrowest and the common phone width,
 * while a long URL and a code line still wrap inside the bubble (patch notes bug 6). Screenshots go to build/screenshots.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi", shadows = [ChatCopyTest.NoMagnifierPopup::class])
class KoreanWrapTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private var ids = 0

    private fun env(type: String, data: String) =
        parseEnvelope("""{"v":1,"id":"e${ids++}","ts":"2026-10-06T06:10:00.000Z","conv":"main","type":"$type","data":$data}""")!!

    private val prose = "모델을 바꿀까요? 지금 진행 중인 작업이 끝나면 게이트웨이 컨테이너를 다시 올리고 결과를 정리해서 알려 드릴게요. 확인이 필요하면 말씀해 주세요."
    private val url = "https://github.com/zigmini/zigmini-gateway/actions/runs/37165670284/job/105012345678?check_suite_focus=true"
    private val code = "```\nval veryLongIdentifierForWrappingCheck = computeTheLineBreakConfigurationForKoreanParagraphs(text)\n```"
    private val table = "| 항목 | 설명 |\n| --- | --- |\n| 줄바꿈 | 한국어 문장은 어절 단위로 줄을 바꾸고 단어 중간에서 끊지 않아야 합니다. |"

    private fun show() {
        val history = listOf(
            env("message.user", """{"text":"상태 알려 줘","trust":"owner"}"""),
            env("message.final", """{"itemId":"m1","text":${JsonPrimitive(prose)}}"""),
            env("message.final", """{"itemId":"m2","text":${JsonPrimitive("$url\n$code")}}"""),
            env("message.final", """{"itemId":"m3","text":${JsonPrimitive(table)}}"""),
        )
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready").withHistory(history))
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
        rule.waitForIdle()
    }

    private fun shoot(name: String) {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        val dir = File("build/screenshots").apply { mkdirs() }
        File(dir, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun textLayout(node: SemanticsNodeInteraction): TextLayoutResult {
        val layouts = mutableListOf<TextLayoutResult>()
        checkNotNull(node.fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action).invoke(layouts)
        return layouts.single()
    }

    /** Every soft line break in [layout] falls next to a space, so no Korean word is split across lines. */
    private fun assertBreaksBetweenWords(layout: TextLayoutResult) {
        val text = layout.layoutInput.text.text
        assertTrue("the paragraph wraps at this width", layout.lineCount > 1)
        for (line in 0 until layout.lineCount - 1) {
            val end = layout.getLineEnd(line)
            val atSpace = text[end - 1].isWhitespace() || text.getOrNull(end)?.isWhitespace() == true
            assertTrue("line $line ends mid-word: '${text.substring(layout.getLineStart(line), end)}'", atSpace)
        }
    }

    /** Long tokens with no space still wrap inside the bubble instead of running off the screen. */
    private fun assertStaysInside(node: SemanticsNodeInteraction) {
        val layout = textLayout(node)
        val width = node.fetchSemanticsNode().size.width
        assertTrue("the long token wraps", layout.lineCount > 1)
        for (line in 0 until layout.lineCount) assertTrue("line $line overflows", layout.getLineRight(line) <= width + 1f)
        val screen = rule.onNodeWithTag("messages").getBoundsInRoot()
        assertTrue("the text stays inside the chat list", node.getBoundsInRoot().right <= screen.right)
    }

    private fun check(name: String) {
        show()
        rule.onNodeWithTag("messages").performScrollToNode(hasText(prose))
        shoot(name)
        val proseLayout = textLayout(rule.onNodeWithText(prose))
        val urlNode = rule.onNodeWithText(url, substring = true)
        assertStaysInside(urlNode)
        rule.onNodeWithTag("messages").performScrollToNode(hasText("줄바꿈"))
        shoot("$name-table")
        assertBreaksBetweenWords(textLayout(rule.onNodeWithText("한국어 문장은", substring = true)))
        assertBreaksBetweenWords(proseLayout)
    }

    @Test
    fun koreanProseWrapsByWordAtCommonWidth() = check("korean-wrap-390")

    @Test
    @Config(qualifiers = "w320dp-h640dp-xxhdpi")
    fun koreanProseWrapsByWordAtNarrowestWidth() = check("korean-wrap-320")
}

package dev.zigmini.app

import android.content.ClipboardManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Build
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.text.selection.LocalTextClassifierCoroutineContext
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.Clipboard
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import dev.zigmini.app.ui.AnswerMarkdown
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.COPIED_TOAST
import dev.zigmini.app.ui.CopyButton
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.Dispatchers
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowToast
import org.robolectric.util.ReflectionHelpers
import java.io.File

/**
 * The copy buttons of code blocks and quotes in zigmini answers (DESIGN.md 5, Copy buttons of an answer), on the real chat route:
 * what a tap puts on the clipboard, the notices, an answer that is still written, and a text selection across a button.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi", shadows = [ChatCopyTest.NoMagnifierPopup::class])
class AnswerCopyTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val command = "bun run heavy check -- \\\n\tbun test"
    private val quote = "1. first\n2. second\n   - inner\n\nnext paragraph"
    private val answer = "Pass this on.\n\n${quote.lines().joinToString("\n") { "> $it" }}\n\nThen run this.\n\n```sh\n$command\n```\n\nThat is `all`."

    private fun env(type: String, data: String) =
        parseEnvelope("""{"v":1,"id":"x","ts":"2026-12-28T06:10:00.000Z","conv":"main","type":"$type","data":$data}""")!!

    private fun show(text: String) {
        val history = listOf(env("message.user", """{"text":"question","trust":"owner"}"""), env("message.final", """{"itemId":"m1","text":${JsonPrimitive(text)}}"""))
            .mapIndexed { i, e -> e.copy(seq = i + 1L) }
        val state = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready").withHistory(history))
        rule.setContent {
            CompositionLocalProvider(LocalTextClassifierCoroutineContext provides Dispatchers.Unconfined) { ZigTheme { ZigApp(state, AppActions()) } }
        }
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

    private fun clipboardText(): String? =
        rule.activity.getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.text?.toString()

    @Test
    fun eachBlockHasAButtonThatCopiesOnlyItsOwnText() {
        show(answer)
        for ((tag, action, text) in listOf(Triple("md-copy-quote", "Copy quote", quote), Triple("md-copy-code", "Copy code", command))) {
            rule.onAllNodesWithTag(tag).assertCountEquals(1)
            val button = rule.onNodeWithTag(tag).assertIsDisplayed().assertTextEquals("Copy")
            button.assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Button))
            assertEquals("TalkBack says what the tap copies", action, button.fetchSemanticsNode().config[SemanticsActions.OnClick].label)
            button.performClick()
            rule.waitForIdle()
            assertEquals(text, clipboardText())
        }
        assertEquals("Android 13+ shows its own notice (bug 84)", 0, ShadowToast.shownToastCount())
        shoot("chat-copy-blocks-390")
    }

    @Test
    @Config(qualifiers = "w320dp-h640dp-xxhdpi")
    fun theButtonsStandUnderTheirBlockOnTheNarrowestPhone() {
        show(answer)
        val code = rule.onNodeWithTag("md-code").getBoundsInRoot()
        val button = rule.onNodeWithTag("md-copy-code").getBoundsInRoot()
        assertTrue("the button is below the code", button.top >= code.bottom)
        assertEquals("the button starts where the code starts", code.left.value, button.left.value, 0.5f)
        val chat = rule.onNodeWithTag("messages").getBoundsInRoot()
        assertEquals("the code keeps the width of the answer: 18dp of the chat and 8dp of its box at the end", chat.right.value - 26f, code.right.value, 1f)
        shoot("chat-copy-blocks-320")
    }

    @Test
    fun belowAndroid13TheAppSaysThatItCopied() {
        val sdk = Build.VERSION.SDK_INT
        ReflectionHelpers.setStaticField(Build.VERSION::class.java, "SDK_INT", Build.VERSION_CODES.S_V2)
        try {
            show(answer)
            rule.onNodeWithTag("md-copy-code").performClick()
            rule.waitForIdle()
            assertEquals(command, clipboardText())
            assertEquals(1, ShadowToast.shownToastCount())
            assertEquals(COPIED_TOAST, ShadowToast.getTextOfLatestToast())
        } finally {
            ReflectionHelpers.setStaticField(Build.VERSION::class.java, "SDK_INT", sdk)
        }
    }

    @Test
    fun aCopyThatAndroidRefusesIsSaidOnEveryVersion() {
        val refusing = object : Clipboard {
            override val nativeClipboard get() = rule.activity.getSystemService(ClipboardManager::class.java)
            override suspend fun getClipEntry(): ClipEntry? = null
            override suspend fun setClipEntry(clipEntry: ClipEntry?): Unit = throw RuntimeException("too large")
        }
        rule.setContent {
            CompositionLocalProvider(LocalClipboard provides refusing) { ZigTheme { CopyButton("Copy", "Copy code", "Copy code", "text", "Copied") } }
        }
        rule.onNodeWithText("Copy").performClick()
        rule.waitForIdle()
        assertEquals("Could not copy", ShadowToast.getTextOfLatestToast())
    }

    @Test
    fun aBlockThatIsStillWrittenKeepsThePlaceOfItsButtonAndShowsNone() {
        var text by mutableStateOf("```sh\nbun")
        var streaming by mutableStateOf(true)
        rule.setContent { ZigTheme { Column { AnswerMarkdown(text, streaming, copyable = true) } } }
        rule.onAllNodesWithTag("md-copy-code").assertCountEquals(0)
        text = "```sh\nbun test\n```"
        rule.waitForIdle()
        rule.onAllNodesWithTag("md-copy-code").assertCountEquals(0)
        text = "```sh\nbun test\n```\n\n> quoted\n\nlast line"
        rule.waitForIdle()
        rule.onNodeWithTag("md-copy-code").assertIsDisplayed()
        text = "```sh\nbun test\n```\n\n> quoted"
        rule.waitForIdle()
        rule.onAllNodesWithTag("md-copy-quote").assertCountEquals(0)
        val before = rule.onNodeWithText("quoted").getBoundsInRoot()
        streaming = false
        rule.waitForIdle()
        rule.onNodeWithTag("md-copy-quote").assertIsDisplayed()
        assertEquals("nothing moves when the button comes", before, rule.onNodeWithText("quoted").getBoundsInRoot())
    }

    @Test
    fun theManualAndTheQuestionCardsHaveNoButton() {
        rule.setContent { ZigTheme { AnswerMarkdown(answer) } }
        rule.onAllNodesWithTag("md-copy-code").assertCountEquals(0)
        rule.onAllNodesWithTag("md-copy-quote").assertCountEquals(0)
    }

    @Test
    fun aSelectionAcrossAButtonLeavesItsWordOut() {
        show("first words\n\n> quoted words\n\nlast words")
        val first = rule.onNodeWithText("first words").fetchSemanticsNode().boundsInRoot
        val last = rule.onNodeWithText("last words").fetchSemanticsNode().boundsInRoot
        rule.onRoot().performTouchInput {
            down(Offset(first.left + 4f, first.center.y))
            advanceEventTime(viewConfiguration.longPressTimeoutMillis + 100)
            for (step in 1..10) moveTo(Offset(first.left + 4f + (last.right - first.left - 8f) * step / 10f, first.center.y + (last.center.y - first.center.y) * step / 10f))
            up()
        }
        rule.waitForIdle()
        val copied = clipboardText().orEmpty()
        assertTrue("copied <$copied> spans the quote", "first words" in copied && "quoted words" in copied)
        assertFalse("the button's word is not in <$copied>", "Copy" in copied)
    }
}

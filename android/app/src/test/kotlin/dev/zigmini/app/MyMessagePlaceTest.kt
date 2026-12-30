package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.Hand
import dev.zigmini.app.ui.ImageLoader
import dev.zigmini.app.ui.LocalImageLoader
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.MessageReference
import dev.zigmini.core.Outbox
import dev.zigmini.core.OutboxEntry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Instant

/**
 * My messages beside the scroll buttons (improvement 919): for the right hand everything of mine ends at the middle of the two buttons,
 * and the words and the time end where a button begins. For the left hand the buttons stand at the other side, and my messages end with
 * the page. The screens are tall, so every message shows and none lies under a button.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w416dp-h1600dp-xxhdpi")
class MyMessagePlaceTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val short = "사진 정리는 어디까지 됐어?"
    private val long = "좋아. 날짜가 없는 사진 3장은 폴더 하나로 모으고, 그건 지우지 말고 그대로 둬. 끝나면 드라이브에 올려 두고 나한테 알려 줘"
    private val waits = "올린 뒤에 링크도 보내 줘"

    private fun show(hand: Hand, fontScale: Float = 1f) {
        val state = UiState(
            screen = Screen.Chat, serverUrl = "http://127.0.0.1:8701", connection = GatewaySocket.State.OPEN, hand = hand,
            chat = ChatState(
                items = listOf(
                    ChatItem.User("u1", "2026-12-30T01:23:00.000Z", short, false, sourceSeq = 1),
                    ChatItem.User(
                        "u2", "2026-12-30T01:26:00.000Z", long, false, listOf("photo.png"), sourceSeq = 2,
                        references = listOf(MessageReference(1, "user", short)), documents = listOf(SENT_DOCUMENT),
                    ),
                ),
                omo = "ready",
            ),
            outbox = Outbox(listOf(OutboxEntry("o1", "main", waits, emptyList(), emptyList(), null, Instant.parse("2026-12-30T01:27:00.000Z").toEpochMilli()))),
        )
        val photo = Bitmap.createBitmap(400, 200, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.RED) }.asImageBitmap()
        rule.setContent {
            ZigTheme {
                CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, fontScale), LocalImageLoader provides ImageLoader { photo }) {
                    ZigApp(state, AppActions(), keyboardOpen = false)
                }
            }
        }
    }

    private fun dp(value: Int): Float = value * rule.density.density

    private fun SemanticsNodeInteraction.shown(): SemanticsNode = assertIsDisplayed().fetchSemanticsNode()

    private fun place(tag: String): Rect = rule.onNodeWithTag(tag).shown().boundsInRoot

    private fun words(text: String): Rect = rule.onNodeWithText(text).shown().boundsInRoot

    /** Where each thing of mine ends in the picture of the screen: the last pixel of the row through its middle that is not the page. */
    private fun ends(): Map<String, Float> {
        val chat = place("messages")
        val view = rule.activity.window.decorView
        val picture = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
        val mine = listOf(short, long, waits).associateWith { rule.onNodeWithText(it).shown() } +
            listOf("sent-reference-1", "chat-image", "sent-host-${SENT_DOCUMENT.id}").associateWith { rule.onNodeWithTag(it).shown() }
        return mine.mapValues { (_, node) ->
            val y = node.boundsInWindow.center.y.toInt()
            // The side column's line stands inside the edge of the chat, so the bare page is read 8dp before it.
            val bare = (chat.right - dp(8)).toInt()
            val page = picture.getPixel(bare, y)
            (node.boundsInWindow.center.x.toInt() until bare).last { picture.getPixel(it, y) != page } + 1f
        }
    }

    private fun besideTheButtons(fontScale: Float = 1f) {
        show(Hand.Right, fontScale)
        val button = place("nav-up")
        assertEquals("the two buttons stand under each other", button.center.x, place("nav-down").center.x, 0f)
        for ((what, end) in ends()) assertEquals("$what ends at the middle of the buttons", button.center.x, end, 1f)
        for (text in listOf(short, long, waits)) assertEquals("the words end 2dp under the rim of a button: $text", button.left + dp(2), words(text).right, 1f)
        for ((seq, text) in listOf(1 to short, 2 to long)) assertEquals("the time ends with the words: $text", words(text).right, place("reference-action-$seq").right, 1f)
        val chat = place("messages")
        assertTrue("a long bubble keeps most of the chat for its words: ${words(long)} of $chat", words(long).width >= chat.width * 0.7f)
        val read = mutableListOf<TextLayoutResult>()
        rule.onNodeWithTag("read-u2", useUnmergedTree = true).shown().config[SemanticsActions.GetTextLayoutResult].action!!(read)
        assertEquals("the last word under the message stands whole on its line", 1 to false, read.single().run { lineCount to hasVisualOverflow })
    }

    @Test fun forTheRightHandMyMessagesEndAtTheMiddleOfTheScrollButtons() = besideTheButtons()

    @Test
    @Config(qualifiers = "w320dp-h2400dp-xxhdpi")
    fun theyDoSoWithTheLargestTextOnTheNarrowestPhone() = besideTheButtons(fontScale = 2f)

    @Test
    @Config(qualifiers = "w932dp-h1600dp-xhdpi")
    fun theyDoSoBesideTheColumnOfAnUnfoldedPhone() = besideTheButtons()

    @Test
    fun forTheLeftHandMyMessagesEndWithThePage() {
        show(Hand.Left)
        val edge = place("messages").right - dp(18)
        for ((what, end) in ends()) assertEquals("$what ends 18dp before the edge", edge, end, 1f)
        for (text in listOf(short, long, waits)) assertEquals("the words end 16dp before the line: $text", edge - dp(16), words(text).right, 1f)
        for (seq in 1..2) assertEquals("the time ends at the line", edge, place("reference-action-$seq").right, 1f)
    }
}

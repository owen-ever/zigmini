package dev.zigmini.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.roundToIntRect
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ThemeChoice
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.HeldValue
import dev.zigmini.core.Outbox
import dev.zigmini.core.OutboxEntry
import dev.zigmini.core.OutboxState
import dev.zigmini.core.UiLanguage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs
import kotlin.math.sign

/** Improvement 914 (work 5454b5f2): under the head of a phone the messages fade into the page, and what the chat goes to stands clear of that. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ChatEdgeScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val resent = mutableListOf<String>()
    private var state by mutableStateOf(chat())

    /** Two days, each with a message of mine that is longer than the screen, then a card that the security check holds. */
    private fun chat(sent: List<OutboxEntry> = emptyList()) = UiState(
        screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.EN, outbox = Outbox(sent),
        chat = ChatState(items = (1..2).flatMap { n ->
            listOf(
                ChatItem.User("u$n", "2026-12-2${n}T08:00:00.000Z", List(60) { "Line ${it + 1} of text $n." }.joinToString("\n"), voice = false, sourceSeq = n.toLong()),
                ChatItem.Bot("b$n", "2026-12-2${n}T08:01:00.000Z", "Answer $n.", streaming = false),
                ChatItem.Held("h$n", "message", listOf(HeldValue("rule", "value $n", 1, 1)), resolved = "dropped"),
            )
        }),
    )

    private fun open() {
        rule.setContent {
            ZigTheme(state.themeChoice, state.lowSpec) {
                ZigApp(state, AppActions(resendText = { resent += it }, focusHandled = { state = state.copy(focusAction = null) }))
            }
        }
        rule.waitForIdle()
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
    }

    private fun px(size: Dp) = with(rule.density) { size.roundToPx() }

    private fun place(tag: String): IntRect = rule.onNodeWithTag(tag).fetchSemanticsNode().boundsInWindow.roundToIntRect()

    private fun picture(): Bitmap {
        rule.waitForIdle()
        val view = rule.activity.window.decorView
        return Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) }
    }

    private fun channels(color: Int) = listOf(16, 8, 0).map { color shr it and 255 }

    private fun apart(a: Int, b: Int) = channels(a).zip(channels(b)).maxOf { (x, y) -> abs(x - y) }

    /** What the upper edge of the messages shows in one column of pixels: the page beside my message, and my message where it has no words. */
    private class Edge(val page: Int, val message: Int, val column: List<Int>, val firstRow: List<Int>)

    private fun edge(): Edge {
        val list = place("messages")
        val picture = picture()
        // My message ends 38dp before the edge of the page, and its words 20dp before that.
        val x = list.right - px(48.dp)
        return Edge(
            page = picture.getPixel(list.left + px(4.dp), list.top + px(60.dp)), message = picture.getPixel(x, list.top + px(60.dp)),
            column = (0 until px(60.dp)).map { picture.getPixel(x, list.top + it) }, firstRow = (list.left until list.right).map { picture.getPixel(it, list.top) },
        )
    }

    private fun below(top: Dp) = top - rule.onNodeWithTag("messages").getUnclippedBoundsInRoot().top

    /** The top of my message [n]: its bubble begins 11dp above its words. */
    private fun messageAt(n: Int) = below(rule.onNodeWithText("Line 1 of text $n.", substring = true).getUnclippedBoundsInRoot().top) - 11.dp

    /** The date nearest to the head. */
    private fun dayLineAt() = below(rule.onAllNodesWithTag("day-line")[0].getUnclippedBoundsInRoot().top)

    /** The finger goes down [from] under the head and pulls by this many dp, down with a plus. It rests before it leaves, so nothing glides on. */
    private fun pull(down: Float, from: Dp = 300.dp) {
        rule.onNodeWithTag("messages").performTouchInput {
            down(Offset(centerX, from.toPx()))
            moveBy(Offset(0f, sign(down) * viewConfiguration.touchSlop))
            repeat(5) { moveBy(Offset(0f, (down / 5).dp.toPx())) }
            advanceEventTime(300)
            up()
        }
        rule.waitForIdle()
    }

    @Test fun aMessageFadesIntoThePageUnderTheHead() {
        open()
        for (theme in listOf(ThemeChoice.Light, ThemeChoice.Dark)) for (lowSpec in listOf(false, true)) {
            state = state.copy(themeChoice = theme, lowSpec = lowSpec)
            val edge = edge()
            val look = "$theme, low-spec $lowSpec"
            val way = apart(edge.page, edge.message)
            assertTrue("$look: my message has a ground of its own: $way", way > 8)
            assertTrue("$look: no word and no message is cut at the head", edge.firstRow.all { apart(it, edge.page) <= 1 })
            assertTrue("$look: the message is as it was from 24dp on", edge.column.drop(px(24.dp)).all { apart(it, edge.message) <= 1 })
            val shown = edge.column.take(px(24.dp)).map { apart(it, edge.page) }
            assertTrue("$look: halfway down about half of it shows: ${shown[px(12.dp)]} of $way", shown[px(12.dp)] in way / 3..way * 2 / 3 + 1)
            for ((above, under) in shown.zipWithNext()) assertTrue("$look: it only gets clearer, and in no step: $shown", under >= above - 1 && under - above <= way / 8 + 1)
            // No colour of its own, as a grey band would be: every channel lies between the page and the message.
            for (pixel in edge.column) channels(pixel).forEachIndexed { i, value ->
                val ends = listOf(channels(edge.page)[i], channels(edge.message)[i])
                assertTrue("$look: $value between $ends", value in ends.min() - 1..ends.max() + 1)
            }
        }
    }

    @Test fun atTheStartOfTheChatNothingStandsInTheFade() {
        open()
        repeat(2) {
            rule.onNodeWithTag("nav-up").assertIsEnabled().performClick()
            rule.waitForIdle()
        }
        rule.onNodeWithTag("nav-up").assertIsNotEnabled()
        assertTrue("the first date stands under the fade: ${dayLineAt()}", dayLineAt() >= 24.dp)
        assertTrue("and so does the first message: ${messageAt(1)}", messageAt(1) >= 24.dp)
    }

    @Test fun aMessageThatTheChatGoesToStandsClearOfTheFade() {
        open()
        rule.onNodeWithTag("nav-up").performClick()
        rule.waitForIdle()
        assertTrue("the date above the message before: ${dayLineAt()}", dayLineAt() in 24.dp..40.dp)
        state = state.copy(focusAction = "h1")
        rule.waitForIdle()
        // The title of a card stands 13dp under its upper edge.
        val card = below(rule.onNodeWithText("Security check result").getUnclippedBoundsInRoot().top) - 13.dp
        assertTrue("the card that the inbox asked for: $card", card in 24.dp..40.dp)
    }

    @Test fun aNoticeAboveTheMessagesDoesNotFade() {
        state = state.copy(updateLine = "The gateway is updating.")
        open()
        val box = place("notices")
        assertEquals("the messages begin where the notice ends", box.bottom, place("messages").top)
        fun notice(picture: Bitmap) = IntArray(box.width * box.height).also { picture.getPixels(it, 0, box.width, box.left, box.top, box.width, box.height) }
        val scrolled = picture()
        val edge = edge()
        assertTrue("under the notice the messages fade", edge.firstRow.all { apart(it, edge.page) <= 1 })
        repeat(2) {
            rule.onNodeWithTag("nav-up").performClick()
            rule.waitForIdle()
        }
        assertTrue("the notice is the same with and without messages under it", notice(scrolled).contentEquals(notice(picture())))
    }

    @Test fun whatStandsInTheFadeIsStillPressedAndPulled() {
        state = chat(List(12) { OutboxEntry("o$it", "main", "waiting text $it", emptyList(), emptyList(), null, 1_766_970_000_000, OutboxState.Failed) })
        open()
        pull(down = 200f)
        fun button(n: Int) = rule.onNodeWithTag("outbox-resend-o$n").fetchSemanticsNode().boundsInRoot
        val top = rule.onNodeWithTag("messages").fetchSemanticsNode().boundsInRoot.top
        val n = (0..11).first { n ->
            val rows = rule.onAllNodesWithTag("outbox-o$n")
            rows.fetchSemanticsNodes().isNotEmpty() && below(rows[0].getUnclippedBoundsInRoot().top) > 40.dp
        }
        pull(down = -with(rule.density) { (button(n).center.y - top).toDp().value - 12 })
        val target = button(n)
        assertTrue("the button stands in the fade: ${target.center.y - top}", target.center.y - top in 0f..px(20.dp).toFloat())
        rule.onNodeWithTag("messages").performTouchInput {
            down(Offset(target.center.x, target.center.y - top))
            up()
        }
        rule.waitForIdle()
        assertEquals(listOf("o$n"), resent)
        // The head cuts the button off here, so its place is read as it would be without that.
        fun buttonAt() = rule.onNodeWithTag("outbox-resend-o$n").getUnclippedBoundsInRoot().top
        val at = buttonAt()
        pull(down = 60f, from = 6.dp)
        assertEquals("the list follows a finger that comes down in the fade", 60f, (buttonAt() - at).value, 2f)
    }

    @Test
    @Config(qualifiers = "w1000dp-h800dp-xxhdpi")
    fun besideTheRailALineDividesTheMessagesFromTheHeadAndNothingFades() {
        open()
        val edge = edge()
        assertTrue("my message has a ground of its own", apart(edge.page, edge.message) > 8)
        assertTrue("my message goes on up to the line", edge.column.all { apart(it, edge.message) <= 1 })
        rule.onNodeWithTag("nav-up").performClick()
        rule.waitForIdle()
        assertEquals("the message before stands where it stood", 16f, dayLineAt().value, 1f)
    }
}

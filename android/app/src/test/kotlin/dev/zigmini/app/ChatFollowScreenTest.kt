package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.MessageReference
import dev.zigmini.core.Outbox
import dev.zigmini.core.OutboxEntry
import dev.zigmini.core.UiLanguage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.sign

/**
 * Bugs 894 and 895 (work 52664c6d): the chat follows the answer that comes until a button or the user takes it away from its end. While it follows,
 * its last line stands over the composer, whatever takes room from the chat (work 78761c5e).
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ChatFollowScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private var pieces = 0
    private var first = 1
    /** The answer that still comes, in parts with an empty line between them. */
    private var answer = { List(40 + pieces) { line(it) } }
    private var height by mutableStateOf(844.dp)
    private var state by mutableStateOf(chat())

    private fun line(n: Int) = "Line ${n + 1} of answer 3."

    /** Three questions, each with an answer longer than the screen. The last one still comes. */
    private fun chat(sent: List<OutboxEntry> = emptyList()) = UiState(
        screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.EN, outbox = Outbox(sent),
        chat = ChatState(items = (first..3).flatMap { n ->
            val lines = if (n == 3) answer() else List(40) { "Line ${it + 1} of answer $n." }
            listOf(
                ChatItem.User("u$n", "2026-12-29T08:0$n:00.000Z", "question $n", voice = false, sourceSeq = n.toLong()),
                ChatItem.Bot("b$n", "2026-12-29T08:0$n:30.000Z", lines.joinToString("\n\n"), streaming = n == 3),
            )
        }),
    )

    private fun open() {
        state = chat()
        rule.setContent { ZigTheme { Box(Modifier.height(height)) { ZigApp(state, AppActions()) } } }
        rule.waitForIdle()
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
    }

    private fun piecesCome() = repeat(3) {
        pieces += 2
        state = chat()
        rule.waitForIdle()
    }

    /** The button down waits for a second press before it takes the first one: the test's clock goes past that. */
    private fun press(tag: String) {
        rule.onNodeWithTag(tag).performClick()
        rule.mainClock.advanceTimeBy(500)
        rule.waitForIdle()
    }

    /** The finger pulls by this many dp, down and to the right with a plus. It rests before it leaves, so nothing glides on. */
    private fun pull(down: Float, right: Float = 0f, tag: String = "messages") {
        rule.onNodeWithTag(tag).performTouchInput {
            down(center)
            moveBy(Offset(sign(right), sign(down)) * viewConfiguration.touchSlop)
            repeat(5) { moveBy(Offset((right / 5).dp.toPx(), (down / 5).dp.toPx())) }
            advanceEventTime(300)
            up()
        }
        rule.waitForIdle()
    }

    /** Where the start of the last answer stands, above the screen too. */
    private fun answerAt() = rule.onNodeWithText(line(0), substring = true).getUnclippedBoundsInRoot().top

    private fun follows() {
        piecesCome()
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
    }

    /** From the start of the last answer to the composer: always the same while the chat stands at its end. */
    private fun room() = (rule.onNodeWithTag("messages").getUnclippedBoundsInRoot().bottom - answerAt()).value

    /** The chat gets this height on the next frame, as with one step of the keyboard. */
    private fun frame(high: Dp) {
        height = high
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeByFrame()
    }

    private fun top(key: String) = rule.onNodeWithTag("reference-message-$key").assertIsDisplayed().getBoundsInRoot().top

    @Test fun theButtonToTheMessageBeforeHoldsWhileTheAnswerStillComes() {
        open()
        piecesCome()
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
        press("nav-up")
        val at = top("u3")
        piecesCome()
        assertEquals(at, top("u3"))
        press("nav-up")
        val before = top("u2")
        piecesCome()
        assertEquals(before, top("u2"))
    }

    @Test fun theButtonDownLeadsBackToTheEndAndTheChatFollowsAgain() {
        open()
        press("nav-up")
        press("nav-up")
        press("nav-down")
        val at = top("u3")
        piecesCome()
        assertEquals("a message on the way is not the end", at, top("u3"))
        press("nav-down")
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
        piecesCome()
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
    }

    @Test fun theUsersOwnHandDecidesToo() {
        open()
        press("nav-up")
        rule.onNodeWithTag("messages").performTouchInput { swipeDown(startY = centerY, endY = centerY + 300f) }
        rule.waitForIdle()
        val at = top("u3")
        piecesCome()
        assertEquals(at, top("u3"))
        repeat(12) { rule.onNodeWithTag("messages").performTouchInput { swipeUp() } }
        rule.waitForIdle()
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
        piecesCome()
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
    }

    @Test fun aTextTheUserSendsBringsTheChatToItsEnd() {
        open()
        press("nav-up")
        rule.onNodeWithTag("nav-down").assertIsEnabled()
        state = chat(listOf(OutboxEntry("o1", "main", "one more thing", emptyList(), emptyList(), null, 1)))
        rule.waitForIdle()
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
    }

    @Test fun aSlowPullUpHoldsAlsoWhileTheEndIsNear() {
        open()
        val end = answerAt()
        pull(down = 20f)
        val at = answerAt()
        assertTrue("the list went up by less than the slack: ${at - end}", at - end > 15.dp && at - end < 25.dp)
        piecesCome()
        assertEquals(at, answerAt())
    }

    @Test fun aPullBackTowardsTheEndFollowsAgain() {
        open()
        pull(down = 30f)
        pull(down = -15f)
        rule.onNodeWithTag("nav-down").assertIsEnabled()
        follows()
    }

    @Test fun aDiagramOrATableThatScrollsInsideAMessageDecidesNothing() {
        answer = { List(40) { line(it) } + TABLE + DIAGRAM + List(pieces) { line(40 + it) } }
        open()
        pull(down = 0f, right = -80f, tag = "md-table")
        pull(down = -80f, tag = "md-diagram")
        pull(down = 40f, tag = "md-diagram")
        val inside = rule.onNodeWithTag("md-diagram").fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange]
        assertTrue("the diagram itself went down and part of the way back: ${inside.value()} of ${inside.maxValue()}", inside.value() > 0f)
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
        follows()
    }

    @Test fun aSmallerScreenAndAShorterAnswerAreNoPullUp() {
        open()
        height = 500.dp
        rule.waitForIdle()
        follows()
        height = 844.dp
        rule.waitForIdle()
        pieces = 0
        state = chat()
        rule.waitForIdle()
        follows()
    }

    @Test fun aChatShorterThanTheScreenStillFollowsAfterAPull() {
        first = 3
        answer = { List(2 + 20 * pieces) { line(it) } }
        open()
        pull(down = 40f)
        follows()
    }

    @Test fun theLastLineGoesWithTheComposerOnEveryFrameWhileTheKeyboardComesAndGoes() {
        open()
        val rest = room()
        rule.mainClock.autoAdvance = false
        for (high in (1..12).map { 844 - 28 * it } + (1..12).map { 508 + 28 * it }) {
            frame(high.dp)
            assertEquals("at a height of $high", rest, room(), 0.5f)
        }
    }

    @Test fun aComposerThatGrowsLeavesTheLastLineInSight() {
        open()
        val rest = room()
        fun grows(what: String, change: () -> Unit) {
            val before = rule.onNodeWithTag("messages").getBoundsInRoot().bottom
            change()
            rule.waitForIdle()
            assertTrue("$what takes room", rule.onNodeWithTag("messages").getBoundsInRoot().bottom < before)
            assertEquals(what, rest, room(), 0.5f)
        }
        grows("a draft of five lines") { rule.onNodeWithTag("input").performTextInput("a\nb\nc\nd\ne") }
        grows("a photo") { state = state.copy(attachments = listOf(Attachment("p1", ImageBitmap(8, 8), ByteArray(1), "image/png", "one.png"))) }
        grows("a reference") { state = state.copy(draftReferences = listOf(MessageReference(2, "assistant", "an earlier answer")), referenceConv = state.chat.conv) }
        grows("the line of the voice") { state = state.copy(recording = true) }
    }

    @Test fun aChatThatDoesNotFollowKeepsItsPlaceInLessRoomAndInMore() {
        open()
        for (up in listOf(20f, 300f)) {
            pull(down = up)
            val at = answerAt()
            for (high in listOf(500, 844)) {
                height = high.dp
                rule.waitForIdle()
                assertEquals("pulled up by $up, at a height of $high", at, answerAt())
            }
        }
    }

    @Test fun aChatALittleAboveItsEndMakesThatUpWithoutAJump() {
        open()
        val end = answerAt()
        pull(down = 30f)
        pull(down = -15f)
        assertTrue("it stands a little above its end", answerAt() - end > 8.dp)
        rule.mainClock.autoAdvance = false
        repeat(12) {
            val before = answerAt()
            frame(height - 6.dp)
            val step = (before - answerAt()).value
            assertTrue("step $it went by $step", step in 5.5f..12.5f)
        }
        rule.onNodeWithTag("nav-down").assertIsNotEnabled()
    }

    @Test fun aPhoneThatFoldsBringsTheChatBackAtItsEnd() {
        var size = DpSize(390.dp, 844.dp)
        val phone = StateRestorationTester(rule)
        state = chat()
        phone.setContent { ZigTheme { Box(Modifier.size(size)) { ZigApp(state, AppActions()) } } }
        rule.waitForIdle()
        val rest = room()
        for (next in listOf(DpSize(390.dp, 500.dp), DpSize(320.dp, 460.dp))) {
            // Android builds the page anew in the other size.
            size = next
            phone.emulateSavedInstanceStateRestore()
            rule.waitForIdle()
            assertEquals("in $next", rest, room(), 0.5f)
        }
    }

    private companion object {
        val TABLE = "| ${List(9) { "A wide heading $it" }.joinToString(" | ")} |\n|${"---|".repeat(9)}\n| ${List(9) { "cell $it" }.joinToString(" | ")} |"
        val DIAGRAM = (1..12).let { ends ->
            "```zigmini-diagram\n{\"version\":2,\"nodes\":[{\"id\":\"n0\",\"label\":\"Start\"},${ends.joinToString(",") { "{\"id\":\"n$it\",\"label\":\"Step $it\"}" }}]," +
                "\"edges\":[${ends.joinToString(",") { "{\"from\":\"n${it - 1}\",\"to\":\"n$it\"}" }}]}\n```"
        }
    }
}

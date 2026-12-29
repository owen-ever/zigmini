package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.compose.ui.test.swipeUp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.Outbox
import dev.zigmini.core.OutboxEntry
import dev.zigmini.core.UiLanguage
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Bug 894 (work 52664c6d): the chat follows the answer that comes until a button or the user takes it away from its end. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class ChatFollowScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private var pieces = 0
    private var state by mutableStateOf(chat())

    /** Three questions, each with an answer longer than the screen. The last one still comes. */
    private fun chat(sent: List<OutboxEntry> = emptyList()) = UiState(
        screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.EN, outbox = Outbox(sent),
        chat = ChatState(items = (1..3).flatMap { n ->
            val lines = List(40 + if (n == 3) pieces else 0) { "Line ${it + 1} of answer $n." }
            listOf(
                ChatItem.User("u$n", "2026-12-29T08:0$n:00.000Z", "question $n", voice = false, sourceSeq = n.toLong()),
                ChatItem.Bot("b$n", "2026-12-29T08:0$n:30.000Z", lines.joinToString("\n\n"), streaming = n == 3),
            )
        }),
    )

    private fun open() {
        rule.setContent { ZigTheme { ZigApp(state, AppActions()) } }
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
}

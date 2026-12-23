package dev.zigmini.app

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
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

/** Bug 717: the unconfirmed texts under the stored messages. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi")
class OutboxScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private fun entry(id: String, text: String, state: OutboxState, conv: String = "main") =
        OutboxEntry(id, conv, text, emptyList(), emptyList(), null, 1_766_451_600_000, state)

    @Test
    fun eachStateIsNamedAndOnlyAFailedTextHasTheTwoActions() {
        val pressed = mutableListOf<String>()
        val state = UiState(
            screen = Screen.Chat, connection = GatewaySocket.State.OPEN, uiLanguage = UiLanguage.KO,
            chat = ChatState(items = listOf(ChatItem.User("u1", "2026-12-23T01:00:00.000Z", "저장된 글", false, sourceSeq = 1)), omo = "ready"),
            outbox = Outbox(listOf(
                entry("s", "가는 글", OutboxState.Sending), entry("f", "거절된 글", OutboxState.Failed),
                entry("u", "모르는 글", OutboxState.Unknown), entry("x", "다른 대화의 글", OutboxState.Failed, conv = "other"),
            )),
        )
        rule.setContent { ZigTheme { ZigApp(state, AppActions(resendText = { pressed += "resend $it" }, discardText = { pressed += "discard $it" })) } }
        for (text in listOf("가는 글", "보내는 중", "거절된 글", "전해지지 않음", "모르는 글", "전해졌는지 모름")) rule.onNodeWithText(text).assertIsDisplayed()
        val stored = rule.onNodeWithText("저장된 글").fetchSemanticsNode().positionInRoot.y
        assertTrue("an unconfirmed text stands under the stored ones", rule.onNodeWithText("가는 글").fetchSemanticsNode().positionInRoot.y > stored)
        rule.onAllNodesWithTag("outbox-resend-s").assertCountEquals(0)
        rule.onAllNodesWithTag("outbox-x").assertCountEquals(0)
        rule.onNodeWithTag("outbox-resend-f").performClick()
        rule.onNodeWithTag("outbox-discard-u").performClick()
        assertEquals(listOf("resend f", "discard u"), pressed)
    }
}

package dev.zigmini.app

import android.content.ClipboardManager
import android.widget.Magnifier
import androidx.activity.ComponentActivity
import androidx.compose.foundation.text.selection.LocalTextClassifierCoroutineContext
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.Dispatchers
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Improvement 183 on the chat screen: one small accessible line under the matching completed answer, outside its text. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xxhdpi", shadows = [ChatCopyTest.NoMagnifierPopup::class])
class TurnStatsScreenTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private fun stored(seq: Long, type: String, data: String) =
        parseEnvelope("""{"v":1,"id":"e$seq","ts":"2026-10-21T06:10:00.000Z","conv":"main","type":"$type","seq":$seq,"data":$data}""")!!

    private fun show(chat: ChatState) {
        rule.setContent {
            CompositionLocalProvider(LocalTextClassifierCoroutineContext provides Dispatchers.Unconfined) {
                ZigTheme { ZigApp(UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = chat), AppActions()) }
            }
        }
        rule.waitForIdle()
    }

    private val answer = "first second third fourth fifth"

    private fun history() = ChatState(omo = "ready").withHistory(listOf(
        stored(1, "message.user", """{"text":"질문","trust":"owner"}"""),
        stored(2, "message.final", """{"itemId":"m1","text":"앞 답"}"""),
        stored(3, "message.user", """{"text":"다음 질문","trust":"owner"}"""),
        stored(4, "message.final", """{"itemId":"m2","text":"$answer"}"""),
        stored(5, "message.stats", """{"itemId":"m2","messageSeq":4,"turnId":"t2","stats":{"tokensPerSecond":42.25,"modelDurationMs":3210,"cacheHitPercent":87.5}}"""),
        stored(6, "message.stats", """{"itemId":"m1","messageSeq":2,"turnId":"t1","stats":{"cacheHitPercent":12}}"""),
    ))

    @Test
    fun theLineSitsUnderItsAnswerWithOnlyTheKnownValuesAndASpokenLabel() {
        show(history())
        rule.onNodeWithTag("answer-stats-m2").assertIsDisplayed()
            .assertTextEquals("42.3 tok/s · model 3.2 s · cache hit 87.5%")
            .assertContentDescriptionEquals("Answer statistics: 42.3 tokens per second, model processing time 3.2 seconds, cache hit rate 87.5 percent")
        rule.onNodeWithTag("answer-stats-m1").assertTextEquals("cache hit 12.0%")
        val text = rule.onNodeWithText(answer).getBoundsInRoot()
        val line = rule.onNodeWithTag("answer-stats-m2").getBoundsInRoot()
        assertTrue("the line is below the answer", line.top >= text.bottom)
        assertTrue("the line stays inside the 390dp screen", line.right <= rule.onRoot().getBoundsInRoot().right && line.right > 0.dp)
    }

    @Test
    fun noStatisticsNoRowAndAStreamingAnswerShowsNone() {
        val chat = ChatState(omo = "ready").withHistory(listOf(stored(2, "message.final", """{"itemId":"m1","text":"앞 답"}""")))
            .apply(parseEnvelope("""{"type":"message.delta","conv":"main","ts":"t","data":{"itemId":"m3","delta":"쓰는 중"}}""")!!)
            .apply(stored(7, "message.stats", """{"itemId":"m3","messageSeq":8,"turnId":"t3","stats":{"tokensPerSecond":5}}"""))
            .apply(stored(9, "message.stats", """{"itemId":"m1","messageSeq":2,"turnId":"t1","stats":{}}"""))
        show(chat)
        rule.onAllNodesWithTag("answer-stats-m1").assertCountEquals(0)
        rule.onAllNodesWithTag("answer-stats-m3").assertCountEquals(0)
        rule.onAllNodesWithText("tok/s", substring = true).assertCountEquals(0)
    }

    @Test
    fun selectingTheAnswerCopiesOnlyTheModelText() {
        show(history())
        rule.onNodeWithText(answer).performTouchInput {
            down(Offset(4f, height / 2f))
            advanceEventTime(viewConfiguration.longPressTimeoutMillis + 100)
            for (step in 1..10) moveTo(Offset(width * step / 10f - 4f, height / 2f))
            up()
        }
        rule.waitForIdle()
        val copied = rule.activity.getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.text?.toString()
        assertTrue("copied <$copied> is part of the answer", copied != null && answer.startsWith(copied) && copied.contains("third"))
        assertTrue("the statistics are not in the answer's text node", rule.onAllNodesWithText(answer).fetchSemanticsNodes().size == 1)
        rule.onAllNodesWithTag("answer-stats-m2").assertCountEquals(1)
    }
}

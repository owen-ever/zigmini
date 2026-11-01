package dev.zigmini.app

import android.app.Application
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.InboxState
import dev.zigmini.core.parseEnvelope
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** GAP-12: the app shows main only; an agent conversation in the snapshot or its events never reaches the displayed chat. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AgentConversationAppTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()

    private fun frame(json: String) = parseEnvelope(json)!!

    private fun snapshot(agentId: String) = frame(
        """{"v":1,"id":"s","ts":"2026-10-30T06:00:00.000Z","conv":"*","type":"state.snapshot","data":{"conversations":[""" +
            """{"id":"main","title":"메인","threadId":null,"createdAt":"2026-10-01T00:00:00.000Z","agentId":null},""" +
            """{"id":"c-agent","title":"코치","threadId":null,"createdAt":"2026-10-02T00:00:00.000Z","agentId":$agentId}],""" +
            """"activity":{"main":{"main":true,"works":0,"state":"idle","rev":1}},"approvals":[],"omo":"ready"}}""",
    )

    private fun stored(conv: String, seq: Int, text: String) =
        frame("""{"v":1,"id":"h$seq","seq":$seq,"ts":"2026-10-30T06:00:00.000Z","conv":"$conv","type":"message.user","data":{"text":"$text"}}""")

    private fun model() = AppModel(
        app,
        AppModelTestHooks(
            initialState = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(omo = "ready"), inbox = InboxState()),
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, _ -> error("answer is not used") },
        ),
    )

    @Test
    fun anAgentConversationInTheSnapshotLeavesTheDisplayedMessagesMainOnly() {
        val model = model()
        model.handleEnvelope(snapshot("\"coach\""))
        model.handleEnvelope(stored("c-agent", 1, "에이전트 질문"))
        model.handleEnvelope(stored("main", 2, "메인 질문"))
        model.handleEnvelope(stored("c-agent", 3, "에이전트 후속"))
        model.handleEnvelope(frame("""{"v":1,"id":"d","ts":"t","conv":"c-agent","type":"message.delta","data":{"itemId":"p1","delta":"agent answer"}}"""))
        model.handleEnvelope(frame("""{"v":1,"id":"f","ts":"t","seq":4,"conv":"c-agent","type":"message.final","data":{"itemId":"p1","text":"agent answer"}}"""))
        assertEquals("main", model.ui.value.chat.conv)
        assertEquals(listOf("u2"), model.ui.value.chat.items.map { it.key })
        assertEquals("only the main message signals a new user message", 1L, model.ui.value.userMessageSignal)
    }

    @Test
    fun malformedAgentIdsInTheSnapshotAreTolerated() {
        val model = model()
        for (raw in listOf("null", "7", "{}")) model.handleEnvelope(snapshot(raw))
        model.handleEnvelope(stored("main", 2, "메인 질문"))
        assertEquals(listOf("u2"), model.ui.value.chat.items.map { it.key })
    }
}

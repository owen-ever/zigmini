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

/** GAP-12: the app shows main only; a persona conversation in the snapshot or its events never reaches the displayed chat. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PersonaConversationAppTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()

    private fun frame(json: String) = parseEnvelope(json)!!

    private fun snapshot(personaId: String) = frame(
        """{"v":1,"id":"s","ts":"2026-10-30T06:00:00.000Z","conv":"*","type":"state.snapshot","data":{"conversations":[""" +
            """{"id":"main","title":"메인","threadId":null,"createdAt":"2026-10-01T00:00:00.000Z","personaId":null},""" +
            """{"id":"c-persona","title":"코치","threadId":null,"createdAt":"2026-10-02T00:00:00.000Z","personaId":$personaId}],""" +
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
    fun aPersonaConversationInTheSnapshotLeavesTheDisplayedMessagesMainOnly() {
        val model = model()
        model.handleEnvelope(snapshot("\"coach\""))
        model.handleEnvelope(stored("c-persona", 1, "페르소나 질문"))
        model.handleEnvelope(stored("main", 2, "메인 질문"))
        model.handleEnvelope(stored("c-persona", 3, "페르소나 후속"))
        model.handleEnvelope(frame("""{"v":1,"id":"d","ts":"t","conv":"c-persona","type":"message.delta","data":{"itemId":"p1","delta":"persona answer"}}"""))
        model.handleEnvelope(frame("""{"v":1,"id":"f","ts":"t","seq":4,"conv":"c-persona","type":"message.final","data":{"itemId":"p1","text":"persona answer"}}"""))
        assertEquals("main", model.ui.value.chat.conv)
        assertEquals(listOf("u2"), model.ui.value.chat.items.map { it.key })
        assertEquals("only the main message signals a new user message", 1L, model.ui.value.userMessageSignal)
    }

    @Test
    fun malformedPersonaIdsInTheSnapshotAreTolerated() {
        val model = model()
        for (raw in listOf("null", "7", "{}")) model.handleEnvelope(snapshot(raw))
        model.handleEnvelope(stored("main", 2, "메인 질문"))
        assertEquals(listOf("u2"), model.ui.value.chat.items.map { it.key })
    }
}

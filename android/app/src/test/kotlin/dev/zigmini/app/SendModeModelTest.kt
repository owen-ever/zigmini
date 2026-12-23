package dev.zigmini.app

import android.app.Application
import android.os.Looper
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.ClientMessages
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.HostDraft
import dev.zigmini.core.SendMode
import dev.zigmini.core.SlashCommand
import dev.zigmini.core.offeredModes
import dev.zigmini.core.parseEnvelope
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Improvement 696: what the app model keeps for Ultra send and Swarm send, and the mode on each of its ways out. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SendModeModelTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val frames = mutableListOf<String>()

    private fun model(
        initial: UiState = UiState(connection = GatewaySocket.State.OPEN, chat = ChatState()),
        commands: suspend (String) -> List<SlashCommand> = { emptyList() },
    ) = AppModel(app, AppModelTestHooks(
        initialState = initial, decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null }, commands = commands,
        sendFrame = { frames += it; true },
    ))

    private fun frame(type: String, conv: String, data: String) = parseEnvelope("""{"type":"$type","conv":"$conv","data":$data}""")!!

    @Test
    fun theGatewaysAnswerAndARunningSessionChangeLastAsLongAsTheirConnection() {
        val model = model()
        assertFalse(model.ui.value.sendModes)
        val snapshot = frame("state.snapshot", "*", """{"capabilities":{"sendModes":1},"sessionTransitions":["main"]}""")
        model.receive(snapshot)
        assertTrue(model.ui.value.sendModes)
        assertEquals(setOf("main"), model.ui.value.sessionChanges)
        model.receive(frame("session.transition", "main", """{"active":false,"label":null}"""))
        assertEquals(emptySet<String>(), model.ui.value.sessionChanges)
        model.receive(frame("session.transition", "main", """{"active":true,"label":"Switching session"}"""))
        assertEquals(setOf("main"), model.ui.value.sessionChanges)
        // an older gateway's snapshot answers nothing and lists nothing
        model.receive(frame("state.snapshot", "*", """{"omo":"disconnected"}"""))
        assertFalse(model.ui.value.sendModes)
        assertEquals(emptySet<String>(), model.ui.value.sessionChanges)
        // both belong to the connection that reported them
        model.receive(snapshot)
        model.onSocketState(GatewaySocket.State.CLOSED)
        assertFalse(model.ui.value.sendModes)
        assertEquals(emptySet<String>(), model.ui.value.sessionChanges)
    }

    @Test
    fun aGatewayWithoutTheCommandListOffersNoModeShowsNoNoticeAndIsAskedAgain() {
        val asked = mutableListOf<String>()
        val model = model { conv ->
            asked += conv
            if (asked.size == 1) throw GatewayException(404, "http_404") else listOf(SlashCommand("skill:ultrawork", "", "skill"))
        }
        fun offered() = offeredModes("고쳐 줘", model.ui.value.commands, false, false, true)
        model.loadCommands()
        shadowOf(Looper.getMainLooper()).idle()
        assertNull(model.ui.value.commands)
        assertNull("a list that could not be read is no notice over the chat", model.ui.value.notice)
        assertEquals(emptyList<SendMode>(), offered())
        model.loadCommands()
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(listOf(SendMode.Ultra), offered())
        assertEquals(listOf("main", "main"), asked)
    }

    @Test
    fun aModeGoesBesideTheTrimmedTextAndARefusalShowsAsTheChatsErrorLine() {
        val model = model()
        var sent = 0
        model.sendWithMode("  고쳐 줘 ", SendMode.Ultra) { sent++ }
        assertEquals(listOf(ClientMessages.text("main", "고쳐 줘", mode = SendMode.Ultra)), frames)
        // the gateway refuses the mode: an error event like any other send error, shown as the chat's error line with its code
        model.receive(frame("error", "main", """{"message":"invalid_send_mode","code":"invalid_send_mode"}"""))
        val line = model.ui.value.chat.items.single() as ChatItem.System
        assertTrue(line.text, line.error && line.text.endsWith("invalid_send_mode"))
        // the plain sends stay without a mode
        model.sendWithImages("그냥 글") { sent++ }
        assertTrue(model.sendText("이것도 그냥"))
        assertEquals(2, sent)
        assertEquals(listOf(ClientMessages.text("main", "그냥 글"), ClientMessages.text("main", "이것도 그냥")), frames.drop(1))
    }

    @Test
    fun withAMacDocumentTheModeIsPartOfTheSubmissionAndARefusalReleasesItWithTheDraft() {
        val document = readyHostDocument()
        val model = model(UiState(
            connection = GatewaySocket.State.OPEN, chat = ChatState(), hostSupported = true,
            hostDrafts = mapOf("main" to HostDraft("main", documents = listOf(document))),
        ))
        model.sendWithMode("나눠서 해 줘", SendMode.Swarm) { fail("the gateway has not taken the submission yet") }
        shadowOf(Looper.getMainLooper()).idle()
        val data = parseEnvelope(frames.single())!!.obj
        assertEquals(JsonPrimitive("swarm"), data["mode"])
        assertEquals(JsonPrimitive("나눠서 해 줘"), data["text"])
        assertEquals(JsonArray(listOf(JsonPrimitive(document.id))), data["attachments"])
        model.retryHostSubmission()
        assertEquals(listOf(frames[0], frames[0]), frames)
        // the gateway refuses the mode: the submission is released with the code, as any refused submission is, and the draft stays
        val id = model.ui.value.hostDraft!!.submission!!.id
        model.receive(frame("error", "main", """{"message":"send_mode_unavailable","code":"send_mode_unavailable","submissionId":"$id"}"""))
        val draft = model.ui.value.hostDraft!!
        assertNull(draft.submission)
        assertEquals("send_mode_unavailable", draft.error)
        assertEquals(listOf(document), draft.documents)
    }
}

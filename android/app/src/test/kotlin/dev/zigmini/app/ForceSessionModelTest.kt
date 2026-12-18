package dev.zigmini.app

import android.app.Application
import dev.zigmini.core.ChatItem
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.ForcePreview
import dev.zigmini.core.ForceState
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.sessionForceLine
import dev.zigmini.core.strings.AppStrings
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

private const val PREVIEW_FRAME = """{"type":"conversation.force.preview","conv":"main"}"""
private const val ROTATE_FRAME = """{"type":"conversation.rotate","conv":"main"}"""
private const val FORCE_FRAME = """{"type":"conversation.rotate","conv":"main","force":true}"""
private const val AGENT_ROTATE_FRAME = """{"type":"conversation.rotate","conv":"c-agent"}"""

/** A preview of a change the gateway holds: a turn runs. */
private const val HELD = """{"available":true,"turnRunning":true,"waitMs":300000,"blockers":["main_turn"]}"""

/** A preview with nothing that holds the plain change. */
private const val CLEAR = """{"available":true,"waitMs":300000,"blockers":[]}"""

/** New session in the model (plan force-rotate-6f7ef2d9, command 2): the three frames it sends and the live frames it keeps. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ForceSessionModelTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val frames = mutableListOf<String>()
    private var online = true
    private val held = ForcePreview(available = true, turnRunning = true, waitMs = 300_000, blockers = listOf("main_turn"))

    private fun model(conv: String = "main") = AppModel(
        app,
        AppModelTestHooks(
            initialState = UiState(screen = Screen.Chat, connection = GatewaySocket.State.OPEN, chat = ChatState(conv = conv, omo = "ready")),
            sendFrame = { if (online) frames += it; online },
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, _ -> null },
        ),
    )

    private fun frame(type: String, conv: String, data: String) =
        parseEnvelope("""{"v":1,"id":"f","ts":"2026-12-18T01:05:00.000Z","conv":"$conv","type":"$type","data":$data}""")!!

    private fun preview(conv: String, data: String = HELD) = frame("conversation.force.preview", conv, data)

    private fun force(conv: String, data: String) = frame("session.force", conv, data)

    private fun errorRows(model: AppModel) = model.ui.value.chat.items.filterIsInstance<ChatItem.System>()

    @Test
    fun thePreviewIsKeptOnlyForTheConversationAskedAbout() {
        val model = model()
        model.handleEnvelope(preview("main"))
        assertNull("an answer nobody asked for opens nothing", model.ui.value.newSessionRequest)
        model.openNewSession()
        assertEquals(listOf(PREVIEW_FRAME), frames)
        assertEquals("the dialog waits for the answer", NewSessionRequest("main"), model.ui.value.newSessionRequest)
        model.handleEnvelope(preview("c-agent"))
        assertEquals("another conversation's answer is dropped", NewSessionRequest("main"), model.ui.value.newSessionRequest)
        model.handleEnvelope(preview("main"))
        assertEquals(NewSessionRequest("main", held), model.ui.value.newSessionRequest)
        model.handleEnvelope(preview("main", "\"broken\""))
        assertEquals("malformed data is the empty preview, which is not available", NewSessionRequest("main", ForcePreview()), model.ui.value.newSessionRequest)
        model.closeNewSession()
        assertNull(model.ui.value.newSessionRequest)
        assertEquals("closing sends nothing", listOf(PREVIEW_FRAME), frames)
    }

    @Test
    fun aHeldPreviewConfirmsWithTheForceFrameOnce() {
        val model = model()
        model.confirmNewSession()
        model.openNewSession()
        model.confirmNewSession()
        assertEquals("nothing is confirmed before the gateway answers", listOf(PREVIEW_FRAME), frames)
        assertEquals(NewSessionRequest("main"), model.ui.value.newSessionRequest)
        model.handleEnvelope(preview("main", """{"available":false,"reason":"maintenance","blockers":["main_turn"]}"""))
        model.confirmNewSession()
        assertEquals("a refused preview cannot be confirmed", listOf(PREVIEW_FRAME), frames)
        assertEquals(NewSessionRequest("main", ForcePreview(reason = "maintenance", blockers = listOf("main_turn"))), model.ui.value.newSessionRequest)
        model.handleEnvelope(preview("main"))
        model.confirmNewSession()
        assertEquals(listOf(PREVIEW_FRAME, FORCE_FRAME), frames)
        assertNull("the dialog closes", model.ui.value.newSessionRequest)
        model.confirmNewSession()
        assertEquals("a second press sends nothing", listOf(PREVIEW_FRAME, FORCE_FRAME), frames)
    }

    @Test
    fun aPreviewWithoutBlockersConfirmsWithThePlainRotate() {
        val model = model()
        model.openNewSession()
        model.handleEnvelope(preview("main", CLEAR))
        assertEquals(NewSessionRequest("main", ForcePreview(available = true, waitMs = 300_000)), model.ui.value.newSessionRequest)
        model.confirmNewSession()
        assertEquals(listOf(PREVIEW_FRAME, ROTATE_FRAME), frames)
        assertNull("the dialog closes", model.ui.value.newSessionRequest)
        model.confirmNewSession()
        assertEquals("a second press sends nothing", listOf(PREVIEW_FRAME, ROTATE_FRAME), frames)
    }

    @Test
    fun anAgentConversationConfirmsWithoutAPreviewAndSendsThePlainRotate() {
        val model = model(conv = "c-agent")
        model.openNewSession()
        assertEquals("an agent conversation asks the gateway nothing", emptyList<String>(), frames)
        assertEquals(NewSessionRequest("c-agent"), model.ui.value.newSessionRequest)
        model.closeNewSession()
        assertNull(model.ui.value.newSessionRequest)
        assertEquals("closing sends nothing", emptyList<String>(), frames)
        model.openNewSession()
        model.confirmNewSession()
        assertEquals(listOf(AGENT_ROTATE_FRAME), frames)
        assertNull("the dialog closes", model.ui.value.newSessionRequest)
        model.confirmNewSession()
        assertEquals("a second press sends nothing", listOf(AGENT_ROTATE_FRAME), frames)
    }

    @Test
    fun nothingOpensForMainWhenThePreviewRequestIsNotSent() {
        online = false
        val offline = model()
        offline.openNewSession()
        assertNull(offline.ui.value.newSessionRequest)
        assertEquals(I18n.t(AppStrings, "app.offlineSendShort", UiLanguage.EN), offline.ui.value.notice)
        assertEquals(emptyList<String>(), frames)
    }

    @Test
    fun aPlainRotateTheGatewayHeldAsksThePreviewAgainAndItsAnswerOpensTheHeldDialog() {
        for (code in listOf("turn_running", "rotation_held")) {
            frames.clear()
            val model = model()
            model.openNewSession()
            model.handleEnvelope(preview("main", CLEAR))
            model.confirmNewSession()
            assertEquals(code, listOf(PREVIEW_FRAME, ROTATE_FRAME), frames)
            // the race: something began to hold the session after the preview said nothing does
            model.handleEnvelope(frame("error", "main", """{"message":"The session is held.","code":"$code"}"""))
            assertEquals(code, listOf(PREVIEW_FRAME, ROTATE_FRAME, PREVIEW_FRAME), frames)
            assertNull("$code: nothing opens before the gateway answers", model.ui.value.newSessionRequest)
            model.handleEnvelope(preview("c-agent"))
            assertNull("$code: another conversation's answer opens nothing", model.ui.value.newSessionRequest)
            model.handleEnvelope(preview("main"))
            assertEquals("$code: the answer names what holds the change", NewSessionRequest("main", held), model.ui.value.newSessionRequest)
            model.confirmNewSession()
            assertEquals(code, listOf(PREVIEW_FRAME, ROTATE_FRAME, PREVIEW_FRAME, FORCE_FRAME), frames)
            model.handleEnvelope(preview("main"))
            assertNull("$code: one refusal opens the dialog once", model.ui.value.newSessionRequest)
            assertEquals("$code: the refusal still shows as the gateway worded it", listOf("Error: The session is held."), errorRows(model).map { it.text })
        }
    }

    @Test
    fun afterARefusalAnAnswerWithoutBlockersAsksNoSecondPlainConfirm() {
        val model = model()
        model.handleEnvelope(frame("error", "main", """{"message":"The session is held.","code":"turn_running"}"""))
        assertEquals(listOf(PREVIEW_FRAME), frames)
        model.handleEnvelope(preview("main", CLEAR))
        assertNull("the chat's error line already answered the press", model.ui.value.newSessionRequest)
        model.confirmNewSession()
        assertEquals("nothing is open, so nothing is confirmed", listOf(PREVIEW_FRAME), frames)
        // the next press starts over: its answer without blockers is the plain confirm
        model.openNewSession()
        model.handleEnvelope(preview("main", CLEAR))
        assertEquals(NewSessionRequest("main", ForcePreview(available = true, waitMs = 300_000)), model.ui.value.newSessionRequest)
    }

    @Test
    fun afterARefusalAnAnswerThatIsNotAvailableOpensWithItsReason() {
        val model = model()
        model.handleEnvelope(frame("error", "main", """{"message":"The session is held.","code":"rotation_held"}"""))
        model.handleEnvelope(preview("main", """{"available":false,"reason":"maintenance"}"""))
        assertEquals(NewSessionRequest("main", ForcePreview(reason = "maintenance")), model.ui.value.newSessionRequest)
    }

    @Test
    fun aLostConnectionOrANewPressEndsTheWaitThatFollowsARefusal() {
        val refusal = frame("error", "main", """{"message":"The session is held.","code":"turn_running"}""")
        val dropped = model()
        dropped.handleEnvelope(refusal)
        dropped.onSocketState(GatewaySocket.State.CLOSED)
        dropped.handleEnvelope(preview("main"))
        assertNull("the preview answers one socket", dropped.ui.value.newSessionRequest)
        // a press asks for itself: its answer without blockers is the plain confirm, not the silence that follows a refusal
        val pressed = model()
        pressed.handleEnvelope(refusal)
        pressed.openNewSession()
        pressed.handleEnvelope(preview("main", CLEAR))
        assertEquals(NewSessionRequest("main", ForcePreview(available = true, waitMs = 300_000)), pressed.ui.value.newSessionRequest)
    }

    @Test
    fun otherErrorsAndOtherConversationsOpenNothing() {
        val model = model()
        model.handleEnvelope(frame("error", "main", """{"message":"An agent conversation cannot be forced.","code":"force_agent_unsupported"}"""))
        model.handleEnvelope(frame("error", "main", """{"message":"invalid_open"}"""))
        assertEquals(listOf("Error: An agent conversation cannot be forced.", "Error: invalid_open"), errorRows(model).map { it.text })
        assertTrue(errorRows(model).all { it.error })
        model.handleEnvelope(frame("error", "c-agent", """{"message":"A turn is running.","code":"turn_running"}"""))
        assertNull(model.ui.value.newSessionRequest)
        val agent = model(conv = "c-agent")
        agent.handleEnvelope(frame("error", "c-agent", """{"message":"A turn is running.","code":"turn_running"}"""))
        agent.handleEnvelope(frame("error", "main", """{"message":"A turn is running.","code":"rotation_held"}"""))
        assertNull("an agent conversation has no forced change, and main is not on screen", agent.ui.value.newSessionRequest)
        assertEquals("no preview is asked", emptyList<String>(), frames)
    }

    @Test
    fun theSessionForceStatusOfThisConversationIsKeptAndALostConnectionClearsIt() {
        val model = model()
        model.handleEnvelope(force("main", """{"state":"scheduled","requestedAt":"2026-12-18T01:05:00.000Z"}"""))
        assertEquals(ForceState.Scheduled, model.ui.value.forceStatus?.state)
        model.handleEnvelope(force("c-agent", """{"state":"waiting","requestedAt":"2026-12-18T01:05:00.000Z","waitUntil":"2026-12-18T01:10:00.000Z"}"""))
        model.handleEnvelope(force("main", """{"state":"paused"}"""))
        assertEquals("another conversation's status and an unknown state change nothing", ForceState.Scheduled, model.ui.value.forceStatus?.state)
        model.handleEnvelope(force("main", """{"state":"waiting","requestedAt":"2026-12-18T01:05:00.000Z","waitUntil":"2026-12-18T01:10:00.000Z","waiting":["cell-1"]}"""))
        assertEquals(ForceState.Waiting, model.ui.value.forceStatus?.state)
        assertEquals("2026-12-18T01:10:00.000Z", model.ui.value.forceStatus?.waitUntil)
        for (ended in listOf("done", "failed")) {
            model.handleEnvelope(force("main", """{"state":"$ended","requestedAt":"2026-12-18T01:05:00.000Z"}"""))
            assertNull("$ended shows no line", sessionForceLine(model.ui.value.forceStatus))
        }
        model.handleEnvelope(force("main", """{"state":"scheduled","requestedAt":"2026-12-18T01:20:00.000Z"}"""))
        model.openNewSession()
        model.onSocketState(GatewaySocket.State.CLOSED)
        assertNull("the status is live only", model.ui.value.forceStatus)
        assertNull("the preview answers one socket", model.ui.value.newSessionRequest)
    }
}

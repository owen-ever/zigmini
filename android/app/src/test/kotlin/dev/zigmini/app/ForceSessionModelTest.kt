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
private const val FORCE_FRAME = """{"type":"conversation.rotate","conv":"main","force":true}"""

/** Forced new session in the model (plan force-rotate-6f7ef2d9): the two frames it sends and the two live frames it keeps. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ForceSessionModelTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val frames = mutableListOf<String>()
    private var online = true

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

    private fun preview(conv: String, data: String = """{"available":true,"turnRunning":true,"waitMs":300000}""") = frame("conversation.force.preview", conv, data)

    private fun force(conv: String, data: String) = frame("session.force", conv, data)

    @Test
    fun thePreviewIsKeptOnlyForTheConversationAskedAbout() {
        val model = model()
        model.handleEnvelope(preview("main"))
        assertNull("an answer nobody asked for opens nothing", model.ui.value.forceRequest)
        model.openForceSession()
        assertEquals(listOf(PREVIEW_FRAME), frames)
        assertEquals("the dialog waits for the answer", ForceRequest("main"), model.ui.value.forceRequest)
        model.handleEnvelope(preview("c-agent"))
        assertEquals("another conversation's answer is dropped", ForceRequest("main"), model.ui.value.forceRequest)
        model.handleEnvelope(preview("main"))
        assertEquals(ForceRequest("main", ForcePreview(available = true, turnRunning = true, waitMs = 300_000)), model.ui.value.forceRequest)
        model.handleEnvelope(preview("main", "\"broken\""))
        assertEquals("malformed data is the empty preview, which is not available", ForceRequest("main", ForcePreview()), model.ui.value.forceRequest)
        model.closeForceSession()
        assertNull(model.ui.value.forceRequest)
        assertEquals("closing sends nothing", listOf(PREVIEW_FRAME), frames)
    }

    @Test
    fun confirmSendsTheForceFrameOnceAndOnlyForAPreviewThatAllowsIt() {
        val model = model()
        model.confirmForceSession()
        model.openForceSession()
        model.confirmForceSession()
        assertEquals("nothing is confirmed before the gateway answers", listOf(PREVIEW_FRAME), frames)
        assertEquals(ForceRequest("main"), model.ui.value.forceRequest)
        model.handleEnvelope(preview("main", """{"available":false,"reason":"maintenance"}"""))
        model.confirmForceSession()
        assertEquals("a refused preview cannot be confirmed", listOf(PREVIEW_FRAME), frames)
        assertEquals(ForceRequest("main", ForcePreview(reason = "maintenance")), model.ui.value.forceRequest)
        model.handleEnvelope(preview("main"))
        model.confirmForceSession()
        assertEquals(listOf(PREVIEW_FRAME, FORCE_FRAME), frames)
        assertNull("the dialog closes", model.ui.value.forceRequest)
        model.confirmForceSession()
        assertEquals("a second press sends nothing", listOf(PREVIEW_FRAME, FORCE_FRAME), frames)
    }

    @Test
    fun nothingOpensWhenTheRequestIsNotSentOrTheConversationIsNotMain() {
        online = false
        val offline = model()
        offline.openForceSession()
        assertNull(offline.ui.value.forceRequest)
        assertEquals(I18n.t(AppStrings, "app.offlineSendShort", UiLanguage.EN), offline.ui.value.notice)
        online = true
        val agent = model(conv = "c-agent")
        agent.openForceSession()
        assertNull(agent.ui.value.forceRequest)
        assertEquals(emptyList<String>(), frames)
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
        model.openForceSession()
        model.onSocketState(GatewaySocket.State.CLOSED)
        assertNull("the status is live only", model.ui.value.forceStatus)
        assertNull("the preview answers one socket", model.ui.value.forceRequest)
    }

    @Test
    fun aRefusedForceShowsItsErrorLikeAnyOtherError() {
        val model = model()
        model.handleEnvelope(frame("error", "main", """{"message":"An agent conversation cannot be forced.","code":"force_agent_unsupported"}"""))
        model.handleEnvelope(frame("error", "main", """{"message":"invalid_open"}"""))
        val rows = model.ui.value.chat.items.filterIsInstance<ChatItem.System>()
        assertEquals(listOf("Error: An agent conversation cannot be forced.", "Error: invalid_open"), rows.map { it.text })
        assertTrue(rows.all { it.error })
    }
}

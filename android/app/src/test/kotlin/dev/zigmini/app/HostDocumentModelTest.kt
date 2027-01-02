package dev.zigmini.app

import android.app.Application
import android.os.Looper
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.DocumentPreparation
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.HostDocument
import dev.zigmini.core.HostDraft
import dev.zigmini.core.parseEnvelope
import kotlinx.serialization.json.jsonObject
import dev.zigmini.core.GatewayJson
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

internal fun readyHostDocument(id: String = "00000000-0000-4000-8000-000000000001") =
    HostDocument(id, "note.txt", "txt", 1, "a".repeat(64), "ready", 3, DocumentPreparation(1, "ready"), "text")

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class HostDocumentModelTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val frames = mutableListOf<String>()
    private fun model(draft: HostDraft = HostDraft("main", documents = listOf(readyHostDocument()))): AppModel =
        AppModel(app, AppModelTestHooks(
            initialState = UiState(connection = GatewaySocket.State.OPEN, chat = ChatState(),
                hostSupported = true, hostDrafts = mapOf("main" to draft)),
            decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
            sendFrame = { frames += it; true },
        ))

    @Test
    fun enqueueIsNotAcceptanceAndRetryReusesExactSubmission() {
        var accepted = 0
        val model = model()
        model.sendWithImages("  owner text  ") { accepted++ }
        shadowOf(Looper.getMainLooper()).idle()
        val first = frames.single()
        val pending = model.ui.value.hostDraft!!.submission!!
        assertEquals(first, pending.frame)
        assertEquals("  owner text  ", GatewayJson.parseToJsonElement(first).jsonObject["data"]!!.jsonObject["text"]!!.toString().removeSurrounding("\""))
        assertEquals(0, accepted)
        model.sendWithImages("different") { fail("double send") }
        model.retryHostSubmission()
        assertEquals(listOf(first, first), frames)
        model.receive(parseEnvelope("""{"type":"message.user","conv":"other","data":{"submissionId":"${pending.id}","text":"x"}}""")!!)
        assertEquals(0, accepted)
        model.receive(parseEnvelope("""{"type":"message.user","conv":"main","data":{"submissionId":"wrong","text":"x"}}""")!!)
        assertEquals(0, accepted)
        model.receive(parseEnvelope("""{"seq":8,"type":"message.user","conv":"main","data":{"submissionId":"${pending.id}","origin":"owner-attachment","text":"owner text","attachments":[{"id":"00000000-0000-4000-8000-000000000001","grantId":"10000000-0000-4000-8000-000000000001","name":"note.txt","format":"txt","bytes":1,"sha256":"${"a".repeat(64)}","readMode":"text"}]}}""")!!)
        assertEquals(1, accepted)
        assertTrue(model.ui.value.hostDraft!!.documents.isEmpty())
        model.receive(parseEnvelope("""{"seq":8,"type":"message.user","conv":"main","data":{"submissionId":"${pending.id}"}}""")!!)
        assertEquals(1, accepted)
    }

    @Test
    fun incompletePreparationAndOldServerCannotSendDocuments() {
        val document = readyHostDocument().copy(state = "preparing", readMode = null, preparation = DocumentPreparation(1, "pending"))
        val model = model(HostDraft("main", documents = listOf(document)))
        model.sendWithImages("") { fail("unready document") }
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(frames.isEmpty())
        model.receive(parseEnvelope("""{"type":"state.snapshot","conv":"*","data":{"omo":"disconnected"}}""")!!)
        assertFalse(model.ui.value.hostSupported)
        model.openHostFiles()
        assertFalse(model.ui.value.hostDraft!!.open)
        assertNull("a typed @ is only text there", model.ui.value.notice)
    }

    @Test
    fun disconnectClosesPickerAndCannotRetryUntilRenegotiated() {
        val model = model()
        model.sendWithImages("") {}
        shadowOf(Looper.getMainLooper()).idle()
        val pending = model.ui.value.hostDraft!!.submission
        model.onSocketState(GatewaySocket.State.CLOSED)
        assertFalse(model.ui.value.hostSupported)
        assertFalse(model.ui.value.hostDraft!!.open)
        assertEquals(pending, model.ui.value.hostDraft!!.submission)
        model.retryHostSubmission()
        assertEquals(1, frames.size)
    }

    @Test
    fun differentDraftAndConversationUpdatesNeverAddDocuments() {
        val model = model()
        val before = model.ui.value.hostDraft
        model.receive(parseEnvelope("""{"type":"attachment.updated","conv":"other","data":{"draftId":"x","attachmentId":"file","revision":99}}""")!!)
        model.receive(parseEnvelope("""{"type":"attachment.updated","conv":"main","data":{"draftId":"other","attachmentId":"file","revision":99}}""")!!)
        assertEquals(before, model.ui.value.hostDraft)
        assertTrue(model.sendText("plain").not())
        assertTrue(frames.isEmpty())
    }
}

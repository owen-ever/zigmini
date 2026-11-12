package dev.zigmini.app

import android.app.Application
import android.os.Looper
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.DocumentPreparation
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.HostDocument
import dev.zigmini.core.HostRevocation
import dev.zigmini.core.MessageDocument
import dev.zigmini.core.SENT_ACTIVE
import dev.zigmini.core.SENT_NOT_OWNED
import dev.zigmini.core.SENT_REVOKED
import dev.zigmini.core.SENT_UNAVAILABLE
import dev.zigmini.core.parseEnvelope
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

internal val SENT_DOCUMENT = MessageDocument("00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002",
    "note.txt", "txt", 5, "a".repeat(64), "text")

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class HostDocumentRevokeTest {
    private val calls = mutableListOf<Triple<String, String, Long>>()
    private var statusState: String? = "bound"
    private var statusFailure: Exception? = null
    private var revokeFailure: Exception? = null

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()

    private fun model() = AppModel(RuntimeEnvironment.getApplication() as Application, AppModelTestHooks(
        initialState = UiState(connection = GatewaySocket.State.OPEN, chat = ChatState(), hostSupported = true),
        decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null }, sendFrame = { true },
        hostStatus = { id ->
            statusFailure?.let { throw it }
            HostDocument(id, "note.txt", "txt", 5, "a".repeat(64), statusState!!, 4, DocumentPreparation(1, "ready"), "text")
        },
        hostRevoke = { id, grant, revision ->
            calls += Triple(id, grant, revision)
            revokeFailure?.let { throw it }
            HostRevocation(grant, revision + 1, "consumed", listOf("downloaded_copies"))
        },
    ))

    private fun loaded(): AppModel = model().also { it.loadSentDocument(SENT_DOCUMENT); idle() }
    private fun AppModel.sent() = ui.value.sentDocuments[SENT_DOCUMENT.grantId]

    @Test
    fun revokeSendsTheGrantAndItsFirstRevisionThenShowsTheReceipt() {
        val model = loaded()
        assertEquals(SENT_ACTIVE, model.sent()?.status)
        model.revokeHostDocument(SENT_DOCUMENT)
        idle()
        assertEquals(listOf(Triple(SENT_DOCUMENT.id, SENT_DOCUMENT.grantId, 1L)), calls)
        assertEquals(SENT_REVOKED, model.sent()?.status)
        assertEquals("consumed", model.sent()?.pendingDelivery)
        assertNull(model.sent()?.error)
        model.revokeHostDocument(SENT_DOCUMENT)
        idle()
        assertEquals("a revoked grant is not revoked twice", 1, calls.size)
    }

    @Test
    fun aRevisionConflictMeansTheGrantWasAlreadyRevoked() {
        val model = loaded()
        revokeFailure = GatewayException(409, "attachment_cas_conflict")
        model.revokeHostDocument(SENT_DOCUMENT)
        idle()
        assertEquals(SENT_REVOKED, model.sent()?.status)
        assertNull(model.sent()?.error)
    }

    @Test
    fun otherRevokeErrorsKeepOrCloseTheActionByKind() {
        for ((failure, status) in listOf(
            GatewayException(410, "attachment_tombstoned") to SENT_UNAVAILABLE,
            GatewayException(410, "attachment_reference_unavailable") to SENT_UNAVAILABLE,
            GatewayException(403, "attachment_owner_inactive") to SENT_ACTIVE,
            GatewayException(503, "attachment_provider_invalid") to SENT_ACTIVE,
        )) {
            val model = loaded()
            revokeFailure = failure
            model.revokeHostDocument(SENT_DOCUMENT)
            idle()
            assertEquals(failure.error, status, model.sent()?.status)
            assertEquals(failure.error, model.sent()?.error)
            revokeFailure = null
        }
    }

    @Test
    fun loadedStateAndLiveUpdatesShowTheGatewayRecord() {
        statusState = "revoked"
        assertEquals(SENT_REVOKED, loaded().sent()?.status)
        statusFailure = GatewayException(404, "attachment_not_found")
        assertEquals(SENT_NOT_OWNED, loaded().sent()?.status)
        statusFailure = GatewayException(410, "attachment_tombstoned")
        assertEquals(SENT_UNAVAILABLE, loaded().sent()?.status)
        statusFailure = java.io.IOException("offline")
        assertNull("a connection failure stays unknown so it can load again", loaded().sent())
        statusFailure = null
        statusState = "bound"
        val model = loaded()
        model.receive(parseEnvelope("""{"type":"attachment.updated","conv":"main","data":{"draftId":"d","attachmentId":"${SENT_DOCUMENT.id}","revision":9,"state":"revoked"}}""")!!)
        assertEquals(SENT_REVOKED, model.sent()?.status)
    }
}

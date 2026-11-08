package dev.zigmini.app

import android.app.Application
import android.os.Looper
import androidx.lifecycle.ViewModelStore
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.DocumentPreparation
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.HostDocument
import dev.zigmini.core.HostDraft
import dev.zigmini.core.HostEntry
import dev.zigmini.core.HostListing
import dev.zigmini.core.HostPicker
import dev.zigmini.core.HostSelection
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * Independent consumer-only probe. Copy into the verifier's disposable Android
 * snapshot, never into producer sources. The actual AppModel performs all state
 * transitions; only the HTTP response boundary is paused.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class HostDocumentIndependentTest {
    @Test
    fun closeBeforeSelectionReplyDiscardsTheCancelledSelection() = cancelledReply(reopen = false)

    @Test
    fun reopeningPickerDoesNotResurrectTheEarlierCancelledSelection() = cancelledReply(reopen = true)

    private fun cancelledReply(reopen: Boolean) {
        val id = "00000000-0000-4000-8000-000000000001"
        val entry = HostEntry("entry-A", "file", "note.txt", "Downloads", true, 1)
        val picker = HostPicker("picker-A", emptyList(), "directory-A", 1)
        val document = HostDocument(
            id, "note.txt", "txt", 1, "a".repeat(64), "ready", 3,
            DocumentPreparation(1, "ready"), "text",
        )
        val entered = CompletableDeferred<Unit>()
        val reply = CompletableDeferred<HostSelection>()
        val discarded = mutableListOf<Pair<String, Long>>()
        var selectedCallbacks = 0
        val app: Application = RuntimeEnvironment.getApplication()
        val model = AppModel(app, AppModelTestHooks(
            initialState = UiState(
                connection = GatewaySocket.State.OPEN,
                chat = ChatState(),
                hostSupported = true,
                hostDrafts = mapOf("main" to HostDraft(
                    "main", open = true, picker = picker,
                    listing = HostListing(listOf(entry)),
                )),
            ),
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, _ -> null },
            hostList = { _, _, _, _, _ -> HostListing(listOf(entry)) },
            hostSelect = { _, _, _ -> entered.complete(Unit); reply.await() },
            hostStatus = { document },
            hostDiscard = { attachmentId, revision -> discarded += attachmentId to revision },
        ))
        val models = ViewModelStore()
        models.put("independent-host-document", model)
        try {
            model.selectHostFile(entry) { selectedCallbacks++ }
            shadowOf(Looper.getMainLooper()).idle()
            assertTrue("selection reached the explicit response barrier", entered.isCompleted)
            model.closeHostFiles()
            if (reopen) {
                model.openHostFiles()
                shadowOf(Looper.getMainLooper()).idle()
                assertTrue("the later explicit picker is open", model.ui.value.hostDraft!!.open)
            }
            reply.complete(HostSelection(id, "snapshotting", 1))
            shadowOf(Looper.getMainLooper()).idle()
            val draft = model.ui.value.hostDraft!!
            println(
                "CANCEL_REOPEN reopen=$reopen documents=${draft.documents.size} " +
                    "operations=${draft.operations.size} discarded=${discarded.size} callbacks=$selectedCallbacks",
            )
            assertEquals("cancelled operation must be discarded", listOf(id to 3L), discarded)
            assertTrue("cancelled selection must not append a chip", draft.documents.isEmpty())
            assertTrue("cancelled operation must not block the draft", draft.operations.isEmpty())
            assertEquals("cancelled selection must not edit composer text", 0, selectedCallbacks)
        } finally {
            reply.cancel()
            models.clear()
            shadowOf(Looper.getMainLooper()).idle()
        }
    }
}

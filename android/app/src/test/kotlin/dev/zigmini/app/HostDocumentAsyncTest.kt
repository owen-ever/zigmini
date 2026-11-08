package dev.zigmini.app

import android.app.Application
import android.os.Looper
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.HostDraft
import dev.zigmini.core.HostEntry
import dev.zigmini.core.HostListing
import dev.zigmini.core.HostPicker
import dev.zigmini.core.HostSelection
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.IOException

/** Deferred transport replies are explicit barriers; core HTTP tests separately verify actual request formation. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class HostDocumentAsyncTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val picker = HostPicker("picker-A", emptyList(), "dir-A", 1)
    private val entry = HostEntry("entry-A", "file", "note.txt", "Downloads", true)
    private val initial get() = UiState(connection = GatewaySocket.State.OPEN, hostSupported = true,
        hostDrafts = mapOf("main" to HostDraft("main", open = true, picker = picker)))
    private fun drain() = shadowOf(Looper.getMainLooper()).idle()

    @Test
    fun outOfOrderQueriesAndClosingNeverPublishStaleRows() {
        val old = CompletableDeferred<HostListing>()
        val latest = CompletableDeferred<HostListing>()
        val calls = mutableListOf<String>()
        val model = AppModel(app, AppModelTestHooks(
            initialState = initial, decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
            hostList = { pickerId, directory, query, hidden, cursor ->
                assertEquals("picker-A", pickerId); assertEquals("dir-A", directory)
                assertFalse(hidden); assertNull(cursor); calls += query
                if (query == "old") old.await() else latest.await()
            },
        ))
        model.loadHostFiles(query = "old")
        drain()
        model.loadHostFiles(query = "latest")
        drain()
        latest.complete(HostListing(listOf(entry)))
        drain()
        old.complete(HostListing(listOf(entry.copy(entryToken = "stale"))))
        drain()
        assertEquals(listOf("old", "latest"), calls)
        assertEquals("entry-A", model.ui.value.hostDraft!!.listing.entries.single().entryToken)
        model.closeHostFiles()
        assertFalse(model.ui.value.hostDraft!!.open)
        assertFalse(model.ui.value.hostDraft!!.busy)
    }

    @Test
    fun cancellingDuringSelectionDiscardsTheExactLateReceiptWithoutAChipOrQueryCallback() {
        val receipt = CompletableDeferred<HostSelection>()
        val discards = mutableListOf<Pair<String, Long>>()
        var callbacks = 0
        val document = readyHostDocument()
        val model = AppModel(app, AppModelTestHooks(
            initialState = initial, decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
            hostSelect = { pickerId, token, _ ->
                assertEquals("picker-A", pickerId); assertEquals(entry.entryToken, token); receipt.await()
            },
            hostStatus = { assertEquals(document.id, it); document },
            hostDiscard = { id, revision -> discards += id to revision },
        ))
        model.selectHostFile(entry) { callbacks++ }
        drain()
        assertTrue(model.ui.value.hostDraft!!.busy)
        model.closeHostFiles()
        receipt.complete(HostSelection(document.id, "ready", document.revision))
        drain()
        assertEquals(listOf(document.id to document.revision), discards)
        assertTrue(model.ui.value.hostDraft!!.documents.isEmpty())
        assertTrue(model.ui.value.hostDraft!!.operations.isEmpty())
        assertEquals(0, callbacks)
    }

    @Test
    fun reopeningBeforeTheLateReceiptStillDiscardsTheCancelledSelection() {
        val receipt = CompletableDeferred<HostSelection>()
        val reopened = CompletableDeferred<HostListing>()
        val discards = mutableListOf<Pair<String, Long>>()
        var callbacks = 0
        val document = readyHostDocument()
        val model = AppModel(app, AppModelTestHooks(
            initialState = initial, decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
            hostList = { _, _, _, _, _ -> reopened.await() },
            hostSelect = { _, _, _ -> receipt.await() },
            hostStatus = { document },
            hostDiscard = { id, revision -> discards += id to revision },
        ))
        model.selectHostFile(entry) { callbacks++ }
        drain()
        model.closeHostFiles()
        model.openHostFiles()
        drain()
        assertTrue(model.ui.value.hostDraft!!.busy)
        receipt.complete(HostSelection(document.id, "ready", document.revision))
        drain()
        assertEquals(listOf(document.id to document.revision), discards)
        assertTrue(model.ui.value.hostDraft!!.documents.isEmpty())
        assertTrue(model.ui.value.hostDraft!!.operations.isEmpty())
        assertEquals(0, callbacks)
        assertTrue(model.ui.value.hostDraft!!.open)
        assertTrue("the discard must not end the reopened listing", model.ui.value.hostDraft!!.busy)
        reopened.complete(HostListing(listOf(entry)))
        drain()
        assertFalse(model.ui.value.hostDraft!!.busy)
        assertEquals("entry-A", model.ui.value.hostDraft!!.listing.entries.single().entryToken)
    }

    @Test
    fun explicitRetryAfterACancelledFailureKeepsTheNewSelection() {
        val first = CompletableDeferred<HostSelection>()
        val selections = mutableListOf<String>()
        val discards = mutableListOf<Pair<String, Long>>()
        val document = readyHostDocument()
        val model = AppModel(app, AppModelTestHooks(
            initialState = initial, decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
            hostList = { _, _, _, _, _ -> HostListing(listOf(entry)) },
            hostSelect = { _, _, operation ->
                selections += operation
                if (selections.size == 1) first.await() else HostSelection(document.id, "ready", document.revision)
            },
            hostStatus = { document },
            hostDiscard = { id, revision -> discards += id to revision },
        ))
        model.selectHostFile(entry)
        drain()
        model.closeHostFiles()
        first.completeExceptionally(IOException("uncertain"))
        drain()
        model.openHostFiles()
        drain()
        model.retryHostSelection(entry.entryToken)
        drain()
        assertEquals(2, selections.size)
        assertEquals(selections[0], selections[1])
        assertTrue(discards.isEmpty())
        assertEquals(document.id, model.ui.value.hostDraft!!.documents.single().id)
    }

    @Test
    fun uncertainSelectionAndPreparationKeepOperationKeysAcrossReconnectAndRetry() {
        val selections = mutableListOf<Triple<String, String, String>>()
        val preparations = mutableListOf<Triple<Long, String, String>>()
        var document = readyHostDocument()
        val model = AppModel(app, AppModelTestHooks(
            initialState = initial, decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
            hostSelect = { pickerId, token, operation ->
                selections += Triple(pickerId, token, operation)
                if (selections.size == 1) throw IOException("uncertain")
                HostSelection(document.id, "ready", document.revision)
            },
            hostStatus = { document },
            hostPrepare = { id, revision, operation, encoding ->
                assertEquals(document.id, id)
                preparations += Triple(revision, operation, encoding)
                if (preparations.size == 1) throw IOException("uncertain")
                document = document.copy(revision = 4)
            },
        ))
        model.selectHostFile(entry)
        drain()
        assertNotNull(model.ui.value.hostDraft!!.operations.single().operationId)
        assertTrue(model.ui.value.hostDraft!!.documents.isEmpty())
        model.onSocketState(GatewaySocket.State.CLOSED)
        model.onSocketState(GatewaySocket.State.OPEN)
        model.receive(parseEnvelope("""{"type":"state.snapshot","conv":"*","data":{"capabilities":{"hostFileAttachments":1}}}""")!!)
        model.retryHostSelection(entry.entryToken)
        drain()
        assertEquals(2, selections.size)
        assertEquals(selections[0], selections[1])
        assertEquals(document.id, model.ui.value.hostDraft!!.documents.single().id)
        model.prepareHostDocument(document.id, "cp949")
        drain()
        model.prepareHostDocument(document.id, "utf-8")
        drain()
        assertEquals(1, preparations.size)
        model.prepareHostDocument(document.id, "cp949")
        drain()
        assertEquals(2, preparations.size)
        assertEquals(preparations[0], preparations[1])
        assertEquals(3L, preparations[0].first)
        assertNull(model.ui.value.hostDraft!!.preparationOperation)
        assertEquals(4L, model.ui.value.hostDraft!!.documents.single().revision)
    }
}

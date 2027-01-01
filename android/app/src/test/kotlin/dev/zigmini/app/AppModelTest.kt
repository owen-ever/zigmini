package dev.zigmini.app

import android.app.Application
import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.os.Looper
import androidx.compose.ui.graphics.asImageBitmap
import dev.zigmini.core.ActionAnswer
import dev.zigmini.core.ActivityState
import dev.zigmini.core.ConversationActivity
import dev.zigmini.core.GatewayException
import dev.zigmini.core.Memo
import dev.zigmini.core.SlashCommand
import dev.zigmini.core.ActionRequest
import dev.zigmini.core.CardGate
import dev.zigmini.core.ChatState
import dev.zigmini.core.DecisionAnswerRequest
import dev.zigmini.core.DecisionAnswerResult
import dev.zigmini.core.DecisionCounters
import dev.zigmini.core.DecisionDraft
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.DecisionKind
import dev.zigmini.core.DecisionResponse
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.INBOX_PAGE
import dev.zigmini.core.InboxState
import dev.zigmini.core.SubmitVia
import dev.zigmini.core.WorkStatus
import dev.zigmini.core.WorkStatusItem
import dev.zigmini.core.WorkItemKind
import dev.zigmini.core.WorkItemState
import dev.zigmini.core.asActionRequest
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.toJson
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.File
import java.io.IOException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.Duration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AppModelTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()

    @Test
    fun freshInstallOpensPairingWithoutTryingAnUnconfiguredGateway() {
        app.getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE).edit().clear().commit()

        assertNull(GatewayStore(app).list().activeEntry)
        val model = AppModel(app)
        assertEquals(Screen.Pairing, model.ui.value.screen)
        assertFalse(model.ui.value.busy)

        model.refresh()
        drainMain()
        assertEquals(Screen.Pairing, model.ui.value.screen)
        assertFalse(model.ui.value.busy)
        assertNull(model.ui.value.errorNotice)
    }

    private fun referenceChat(): ChatState = ChatState(items = (1L..5L).map {
        dev.zigmini.core.ChatItem.User("u$it", "", "source $it", false, sourceSeq = it)
    } + listOf(
        dev.zigmini.core.ChatItem.Bot("delta", "", "unfinished", true),
        dev.zigmini.core.ChatItem.Bot("empty", "", " ", false, sourceSeq = 6),
        dev.zigmini.core.ChatItem.User("image", "", "", false, images = listOf("one.png"), sourceSeq = 7),
        dev.zigmini.core.ChatItem.Bot("final", "", "answer", false, sourceSeq = 8),
    ))

    @Test
    fun imageUploadSnapshotsReferencesLocksMutationsAndClearsOnlyAfterEnqueue() {
        val photo = Attachment("photo", Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888).asImageBitmap(), byteArrayOf(1), "image/png", "photo.png")
        val gate = CompletableDeferred<String>()
        val frames = mutableListOf<String>()
        var callbacks = 0
        val model = AppModel(app, AppModelTestHooks(
            initialState = UiState(chat = referenceChat(), connection = GatewaySocket.State.OPEN, attachments = listOf(photo)),
            decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
            upload = { gate.await() },
            sendFrame = { frames.add(it); true },
        ))
        model.addReference(1)
        model.sendWithImages("/new") { callbacks++ }
        drainMain()
        assertTrue(model.ui.value.sendingImages)
        assertTrue(frames.isEmpty())
        model.addReference(2)
        model.removeReference(1)
        assertEquals(listOf(1L), model.ui.value.references.map { it.seq })
        gate.complete("uploaded.png")
        drainMain()
        assertEquals(1, callbacks)
        val data = parseEnvelope(frames.single())!!.obj
        assertEquals(JsonPrimitive("/new"), data["text"])
        assertEquals(JsonArray(listOf(JsonPrimitive(1L))), data["references"])
        assertEquals(JsonArray(listOf(JsonPrimitive("uploaded.png"))), data["images"])
        assertTrue(model.ui.value.references.isEmpty())
        assertTrue(model.ui.value.attachments.isEmpty())
        assertFalse(model.ui.value.sendingImages)
    }

    @Test
    fun imageUploadOfflineUploadAndEnqueueFailuresKeepReferencesAndPhotos() {
        val photo = Attachment("photo", Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888).asImageBitmap(), byteArrayOf(1), "image/png", "photo.png")
        for (failure in listOf("offline", "upload", "enqueue")) {
            var uploaded = false
            var sent = false
            val model = AppModel(app, AppModelTestHooks(
                initialState = UiState(chat = referenceChat(), attachments = listOf(photo),
                    connection = if (failure == "offline") GatewaySocket.State.CLOSED else GatewaySocket.State.OPEN),
                decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
                upload = { uploaded = true; if (failure == "upload") throw IOException("upload failed"); "uploaded.png" },
                sendFrame = { sent = true; false },
            ))
            model.addReference(1)
            model.sendWithImages("draft") { error("failure must not clear draft") }
            drainMain()
            assertEquals(listOf(1L), model.ui.value.references.map { it.seq })
            assertEquals(listOf(photo), model.ui.value.attachments)
            assertFalse(model.ui.value.sendingImages)
            assertNotNull(model.ui.value.notice)
            assertEquals(failure != "offline", uploaded)
            assertEquals(failure == "enqueue", sent)
        }
    }

    @Test
    fun imageUpload413KeepsCompositionStopsSequentialUploadsAndResetsBusy() {
        val photos = (1..3).map {
            Attachment("photo-$it", Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888).asImageBitmap(),
                byteArrayOf(it.toByte()), "image/png", "photo-$it.png")
        }
        for (code in listOf("prepared_image_too_large", "too_large", "http_413")) {
            for (rejectAt in listOf(0, 1)) {
                val gate = CompletableDeferred<Unit>()
                val uploads = mutableListOf<Attachment>()
                val frames = mutableListOf<String>()
                var callbacks = 0
                val model = AppModel(app, AppModelTestHooks(
                    initialState = UiState(chat = referenceChat(), connection = GatewaySocket.State.OPEN,
                        attachments = photos, busy = true),
                    decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
                    upload = { photo ->
                        uploads.add(photo)
                        if (uploads.size == rejectAt + 1) {
                            gate.await()
                            throw GatewayException(413, code)
                        }
                        "uploaded-${photo.filename}"
                    },
                    sendFrame = { frames.add(it); true },
                ))
                model.addReference(1)
                val original = model.ui.value
                model.sendWithImages("original draft") { callbacks++ }
                drainMain()
                assertTrue(model.ui.value.sendingImages)
                assertEquals(photos.take(rejectAt + 1), uploads)
                assertTrue(frames.isEmpty())

                gate.complete(Unit)
                drainMain()
                assertEquals(original.draftReferences, model.ui.value.draftReferences)
                assertEquals(original.referenceConv, model.ui.value.referenceConv)
                assertEquals(photos, model.ui.value.attachments)
                assertEquals(original.chat, model.ui.value.chat)
                assertFalse(model.ui.value.sendingImages)
                assertFalse(model.ui.value.busy)
                assertNotNull(model.ui.value.notice)
                assertTrue(frames.isEmpty())
                assertEquals(0, callbacks) // The composer keeps its original text.
                // A previous upload may already exist on the server; no retry or later upload starts.
                assertEquals(photos.take(rejectAt + 1), uploads)
            }
        }
    }

    @Test
    fun referenceImageLimitRejectsBeforeEnqueueOrUploadAndRetainsDraftState() {
        val photo = Attachment("photo", Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888).asImageBitmap(), byteArrayOf(1), "image/png", "photo.png")
        val first = dev.zigmini.core.MessageReference(1, "user", "", listOf("1.png", "2.png", "3.png", "4.png"))
        for (withAttachment in listOf(false, true)) {
            val refs = if (withAttachment) listOf(first) else listOf(first, first.copy(seq = 2, images = listOf("5.png")))
            val model = AppModel(app, AppModelTestHooks(
                initialState = UiState(
                    chat = referenceChat(), referenceConv = "main", draftReferences = refs,
                    attachments = if (withAttachment) listOf(photo) else emptyList(),
                    connection = GatewaySocket.State.OPEN,
                ),
                decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
                upload = { error("over-limit upload must not start") },
                sendFrame = { error("over-limit input must not enqueue") },
            ))
            if (withAttachment) model.sendWithImages("draft") { error("draft must remain") }
            else assertFalse(model.sendText("draft"))
            drainMain()
            assertEquals(refs, model.ui.value.references)
            assertEquals(if (withAttachment) listOf(photo) else emptyList<Attachment>(), model.ui.value.attachments)
            assertNotNull(model.ui.value.notice)
        }
    }

    @Test
    fun referencesResolveEligibleIdentityDedupeCapRemoveAndPreserveBody() {
        val sent = mutableListOf<String>()
        val model = AppModel(app, AppModelTestHooks(
            initialState = UiState(chat = referenceChat()),
            decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
            sendFrame = { sent.add(it); true },
        ))
        for (seq in listOf(99L, 6L)) model.addReference(seq)
        assertTrue(model.ui.value.references.isEmpty())
        model.addReference(7)
        model.addReference(7)
        assertEquals("[1 image]", model.ui.value.references.single().preview)
        for (seq in listOf(8L, 1L, 2L, 3L)) model.addReference(seq)
        assertEquals(listOf(7L, 8L, 1L, 2L), model.ui.value.references.map { it.seq })
        assertNotNull(model.ui.value.notice)
        model.removeReference(1)
        model.addReference(3)
        assertTrue(model.sendText("/new"))
        val data = parseEnvelope(sent.single())!!.obj
        assertEquals(JsonPrimitive("/new"), data["text"])
        assertEquals(JsonArray(listOf(7L, 8L, 2L, 3L).map(::JsonPrimitive)), data["references"])
        assertTrue(model.ui.value.references.isEmpty())
        assertEquals(referenceChat().items, model.ui.value.chat.items) // no fabricated server acknowledgement
    }

    @Test
    fun offlineReferenceOnlySendRetainsReferencesAndServerErrorRemainsVisible() {
        var online = false
        val sent = mutableListOf<String>()
        val model = AppModel(app, AppModelTestHooks(
            initialState = UiState(chat = referenceChat()),
            decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
            sendFrame = { if (online) sent.add(it); online },
        ))
        model.addReference(1)
        assertFalse(model.sendText(""))
        assertEquals(listOf(1L), model.ui.value.references.map { it.seq })
        assertNotNull(model.ui.value.notice)
        online = true
        assertTrue(model.sendText(""))
        assertEquals(JsonPrimitive(""), parseEnvelope(sent.single())!!.obj["text"])
        assertTrue(model.ui.value.references.isEmpty())
        model.handleEnvelope(parseEnvelope("""{"type":"error","conv":"main","data":{"message":"invalid_reference"}}""")!!)
        val error = model.ui.value.chat.items.last() as dev.zigmini.core.ChatItem.System
        assertTrue(error.error)
        assertTrue(error.text.contains("invalid_reference"))
    }

    @Test
    fun referencesFromAnotherConversationNeverAppearOrSendAndSendingLocksChanges() {
        val sent = mutableListOf<String>()
        val reference = dev.zigmini.core.MessageReference(1, "user", "old")
        val model = AppModel(app, AppModelTestHooks(
            initialState = UiState(chat = referenceChat().copy(conv = "other"), referenceConv = "main", draftReferences = listOf(reference)),
            decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
            sendFrame = { sent.add(it); true },
        ))
        assertTrue(model.ui.value.references.isEmpty())
        assertFalse(model.sendText(""))
        assertTrue(model.sendText("body"))
        assertFalse(parseEnvelope(sent.single())!!.obj.containsKey("references"))
        model.addReference(2)
        assertEquals("other", model.ui.value.referenceConv)
        assertEquals(listOf(2L), model.ui.value.references.map { it.seq })
        val locked = AppModel(app, AppModelTestHooks(
            initialState = UiState(chat = referenceChat(), referenceConv = "main", draftReferences = listOf(reference), sendingImages = true),
            decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
        ))
        locked.addReference(2)
        locked.removeReference(1)
        assertFalse(locked.sendText("body"))
        assertEquals(listOf(reference), locked.ui.value.references)
    }

    @Test
    fun dismissAppliesOnlyNewerRepliesAndIgnoresInvalidOrInFlightIds() {
        val finished = WorkStatusItem(WorkItemKind.Work, "done", "main", "완료 작업", WorkItemState.Completed, "2026-10-03T00:00:00Z")
        val running = finished.copy(id = "run", state = WorkItemState.Running)
        val status = WorkStatus(4, listOf(finished, running))
        val calls = mutableListOf<String>()
        val gate = CompletableDeferred<WorkStatus>()
        val model = AppModel(app, AppModelTestHooks(
            initialState = UiState(workStatus = status),
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, _ -> null },
            dismissWork = { id -> calls.add(id); gate.await() },
        ))
        model.dismissWorkSlot("run")
        model.dismissWorkSlot("missing")
        assertTrue(calls.isEmpty())
        model.dismissWorkSlot("done")
        drainMain()
        model.dismissWorkSlot("done")
        assertEquals(listOf("done"), calls)
        val newer = WorkStatus(5, listOf(running))
        gate.complete(newer)
        drainMain()
        assertEquals(newer, model.ui.value.workStatus)

        for (revision in listOf(3L, 4L)) {
            val stale = AppModel(app, AppModelTestHooks(
                initialState = UiState(workStatus = status),
                decisions = { _, _ -> DecisionsPage() },
                answerDecision = { _, _ -> null },
                dismissWork = { WorkStatus(revision, emptyList()) },
            ))
            stale.dismissWorkSlot("done")
            drainMain()
            assertEquals(status, stale.ui.value.workStatus)
        }
    }

    @Test
    fun brokenFailedUnresponsiveAndUnknownSlotsCannotBeDismissedButCompletedAndCancelledOnesCan() {
        val broken = WorkStatusItem(WorkItemKind.Work, "broken", "main", "고장 작업", WorkItemState.Broken, "2026-10-03T00:00:00Z")
        val failed = broken.copy(id = "failed", state = WorkItemState.Failed)
        val unresponsive = broken.copy(id = "unresponsive", state = WorkItemState.Unresponsive)
        val unknown = broken.copy(id = "unknown", state = WorkItemState.Unknown)
        val done = broken.copy(id = "done", state = WorkItemState.Completed)
        val stopped = broken.copy(id = "stopped", state = WorkItemState.Cancelled)
        val status = WorkStatus(4, listOf(broken, failed, unresponsive, unknown, done, stopped))
        val afterDone = WorkStatus(5, listOf(broken, failed, unresponsive, unknown, stopped), listOf(broken, failed, unresponsive, unknown, null, stopped))
        val reply = WorkStatus(6, listOf(broken, failed, unresponsive, unknown), listOf(broken, failed, unresponsive, unknown, null, null))
        val calls = mutableListOf<String>()
        val model = AppModel(app, AppModelTestHooks(
            initialState = UiState(workStatus = status),
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, _ -> null },
            dismissWork = { id -> calls.add(id); if (id == "done") afterDone else reply },
        ))
        model.dismissWorkSlot("broken")
        model.dismissWorkSlot("failed")
        model.dismissWorkSlot("unresponsive")
        model.dismissWorkSlot("unknown")
        drainMain()
        assertTrue("a failed slot is not cleared (bug 624), like a broken one (bug 597)", calls.isEmpty())
        assertEquals(status, model.ui.value.workStatus)
        model.dismissWorkSlot("done")
        model.dismissWorkSlot("stopped")
        drainMain()
        assertEquals(listOf("done", "stopped"), calls)
        assertEquals(reply, model.ui.value.workStatus)
    }

    @Test
    fun dismissFailureKeepsTheSlotAndShowsTheNotice() {
        val finished = WorkStatusItem(WorkItemKind.Work, "done", "main", "완료 작업", WorkItemState.Completed, "2026-10-03T00:00:00Z")
        val status = WorkStatus(4, listOf(finished))
        var calls = 0
        val model = AppModel(app, AppModelTestHooks(
            initialState = UiState(workStatus = status),
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, _ -> null },
            dismissWork = { calls++; throw GatewayException(409, "not_finished") },
        ))
        model.dismissWorkSlot("done")
        drainMain()
        assertEquals(status, model.ui.value.workStatus)
        assertEquals("Could not clear the slot. Tap again in a moment.", model.ui.value.notice)
        model.dismissWorkSlot("done")
        drainMain()
        assertEquals("failure releases the in-flight guard", 2, calls)
    }

    private fun decision(
        id: String,
        revision: Int,
        legacy: String = "card-$id",
        status: String = "pending",
        options: List<String> = listOf("A", "B"),
        createdAt: String = "2026-09-30T03:00:00.000Z",
        binding: String = "live",
        allowed: List<String> = if (status == "pending") listOf("answer") else emptyList(),
    ) = DecisionInfo(
        id = id,
        revision = revision,
        scope = "conv:main",
        sourceRequestId = "src-$id",
        legacyActionId = legacy,
        method = "select",
        payload = buildJsonObject {
            put("title", "질문 $id")
            put("options", JsonArray(options.map(::JsonPrimitive)))
        },
        bindingState = binding,
        status = status,
        createdAt = createdAt,
        allowedActions = allowed,
    )

    private fun actionEnvelope(request: ActionRequest, seq: Long = 1) = Envelope(
        type = "action.request",
        conv = "main",
        ts = "2026-09-30T03:00:00.000Z",
        data = GatewayJson.encodeToJsonElement(ActionRequest.serializer(), request),
        seq = seq,
    )

    private fun decisionUpdateEnvelope(decision: DecisionInfo, counters: DecisionCounters) = Envelope(
        type = "decision.updated",
        conv = "main",
        ts = "2026-09-30T03:00:01.000Z",
        data = buildJsonObject {
            put("decision", GatewayJson.encodeToJsonElement(DecisionInfo.serializer(), decision))
            put("counters", GatewayJson.encodeToJsonElement(DecisionCounters.serializer(), counters))
        },
        seq = null,
    )

    private fun initialState(
        chat: ChatState,
        inbox: InboxState,
        tts: Boolean = false,
    ) = UiState(
        screen = Screen.Chat,
        connection = GatewaySocket.State.OPEN,
        chat = chat,
        inbox = inbox.bindDisplayedCards(chat.pendingActions.map { it.request }),
        ttsEnabled = tts,
    )

    private fun drainMain() = shadowOf(Looper.getMainLooper()).idle()

    private fun omoStatus(status: String) = Envelope(
        type = "omo.status",
        conv = "*",
        ts = "2026-10-01T00:00:00.000Z",
        data = buildJsonObject { put("status", status) },
    )

    private fun memoUpdated(text: String, images: List<String>, clientId: String) = Envelope(
        type = "memo.updated",
        conv = "*",
        ts = "2026-10-01T00:00:00.000Z",
        data = buildJsonObject {
            put("text", text)
            put("images", JsonArray(images.map(::JsonPrimitive)))
            put("updatedAt", "2026-10-01T00:00:00.000Z")
            put("clientId", clientId)
        },
    )

    @Test
    fun slashCommandsLoadOncePerSessionAndAgainAfterAFailureOrAFreshOmo() {
        val todo = SlashCommand("todo", "Show or edit the todo list", "extension")
        val asked = mutableListOf<String>()
        val model = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(ChatState(omo = "ready"), InboxState()),
                decisions = { _, _ -> DecisionsPage() },
                answerDecision = { _, _ -> error("answer is not used") },
                commands = { conv ->
                    asked += conv
                    if (asked.size == 1) throw GatewayException(503, "omo_not_ready") else listOf(todo)
                },
            ),
        )
        // the first ask fails: the menu shows the error and the list stays unknown
        model.loadCommands()
        drainMain()
        assertNull(model.ui.value.commands)
        assertFalse(model.ui.value.commandsLoading)
        assertNotNull(model.ui.value.commandsError)
        // the next ask (the retry button or the next "/") fetches again, then the list is cached for the session
        model.loadCommands()
        drainMain()
        assertEquals(listOf(todo), model.ui.value.commands)
        assertNull(model.ui.value.commandsError)
        model.loadCommands()
        drainMain()
        assertEquals(listOf("main", "main"), asked)
        // a fresh omo session may offer other commands: the cache is dropped and the next ask fetches again
        model.handleEnvelope(omoStatus("disconnected"))
        model.handleEnvelope(omoStatus("ready"))
        assertNull(model.ui.value.commands)
        model.loadCommands()
        drainMain()
        assertEquals(3, asked.size)
        assertEquals(listOf(todo), model.ui.value.commands)
    }

    @Test
    fun memoPhotosGoUpThenOntoTheMemoAndAFailureKeepsTheTextAndTheOldPhotos() {
        val thumb = Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888).asImageBitmap()
        val saves = mutableListOf<Pair<String?, List<String>?>>()
        var failUpload = false
        var failSave = false
        var stored = Memo(text = "쪽지 본문", images = listOf("up-old.jpg"))
        val model = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(ChatState(omo = "ready"), InboxState()),
                decisions = { _, _ -> DecisionsPage() },
                answerDecision = { _, _ -> error("answer is not used") },
                memo = { stored },
                saveMemo = { text, images ->
                    saves += text to images
                    if (failSave) throw GatewayException(503, "memo_unavailable")
                    stored = Memo(text = text ?: stored.text, images = images ?: stored.images)
                    stored
                },
                upload = { if (failUpload) throw GatewayException(413, "too_large") else "up-${it.id}" },
                prepare = { uri -> Attachment(uri.lastPathSegment!!, thumb, ByteArray(3), "image/jpeg", "${uri.lastPathSegment}.jpg") },
            ),
        )
        model.setMemoOpen(true)
        drainMain()
        assertEquals("쪽지 본문", model.ui.value.memoText)
        assertEquals(listOf("up-old.jpg"), model.ui.value.memoImages)

        // one of two picked photos fits: it goes up and is saved as a photo-only patch, with a notice about the other
        model.addMemoImages(listOf(Uri.parse("content://pick/a"), Uri.parse("content://pick/b")))
        drainMain()
        assertEquals(listOf<Pair<String?, List<String>?>>(null to listOf("up-old.jpg", "up-a")), saves)
        assertEquals(listOf("up-old.jpg", "up-a"), model.ui.value.memoImages)
        assertTrue(model.ui.value.memoUploads.isEmpty())
        assertFalse(model.ui.value.memoImagesBusy)
        assertNotNull(model.ui.value.notice)

        // the memo is full: a third photo is refused before any upload or save
        model.dismissNotice()
        model.addMemoImages(listOf(Uri.parse("content://pick/c")))
        drainMain()
        assertEquals(1, saves.size)
        assertNotNull(model.ui.value.notice)
        assertEquals(listOf("up-old.jpg", "up-a"), model.ui.value.memoImages)

        // removing one frees a slot; the gateway's answer is the list shown
        model.dismissNotice()
        model.removeMemoImage("up-old.jpg")
        drainMain()
        assertEquals(null to listOf("up-a"), saves.last())
        assertEquals(listOf("up-a"), model.ui.value.memoImages)

        // a failed upload changes nothing on the memo and drops the pending tile
        failUpload = true
        model.addMemoImages(listOf(Uri.parse("content://pick/d")))
        drainMain()
        assertEquals(2, saves.size)
        assertNotNull(model.ui.value.notice)
        assertEquals(listOf("up-a"), model.ui.value.memoImages)
        assertTrue(model.ui.value.memoUploads.isEmpty())
        assertFalse(model.ui.value.memoImagesBusy)

        // a save the gateway refuses after a good upload also keeps the old list
        failUpload = false
        failSave = true
        model.dismissNotice()
        model.addMemoImages(listOf(Uri.parse("content://pick/e")))
        drainMain()
        assertEquals(null to listOf("up-a", "up-e"), saves.last())
        assertEquals(listOf("up-a"), model.ui.value.memoImages)
        assertNotNull(model.ui.value.notice)
        assertEquals("쪽지 본문", model.ui.value.memoText)

        // typing saves the text alone, never the photos
        failSave = false
        model.editMemo("고친 쪽지")
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(1))
        assertEquals("고친 쪽지" to null, saves.last())
        assertEquals(listOf("up-a"), model.ui.value.memoImages)

        // another client's memo.updated brings both fields
        model.handleEnvelope(memoUpdated("웹에서 고침", listOf("up-web.png"), clientId = "web-1"))
        assertEquals("웹에서 고침", model.ui.value.memoText)
        assertEquals(listOf("up-web.png"), model.ui.value.memoImages)
    }

    @Test
    fun boundAliasUsesHttpAndRequiresReviewAfterConflictOrChangedContents() {
        val shown = decision("d", 2, legacy = "card-d", options = listOf("main", "release"))
        // No explicit ID, but the exact canonical alias is still bound and must use HTTP.
        val card = shown.asActionRequest().copy(decisionId = null)
        val action = actionEnvelope(card)
        val chat = ChatState(omo = "ready").withHistory(listOf(action))
        val latest = shown.copy(
            revision = 3,
            payload = buildJsonObject {
                put("title", "질문 d")
                put("options", JsonArray(listOf("main", "release", "hotfix").map(::JsonPrimitive)))
            },
        )
        val frames = mutableListOf<String>()
        val requests = mutableListOf<DecisionAnswerRequest>()
        val reply = CompletableDeferred<DecisionAnswerResult?>()
        val reload = CountDownLatch(1)
        val model = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(chat, InboxState().applyDecision(shown)),
                initialHistory = listOf(action),
                sendFrame = { frames += it; true },
                decisions = { _, _ ->
                    reload.countDown()
                    DecisionsPage(listOf(latest), DecisionCounters(pending = 1))
                },
                answerDecision = { id, request ->
                    assertEquals(shown.id, id)
                    requests += request
                    reply.await()
                },
            ),
        )

        model.answer(ActionAnswer.Value(card.actionId, "release"))
        assertTrue(frames.isEmpty())
        assertEquals(2, requests.single().expectedRevision)
        assertEquals(SubmitVia.Http, model.ui.value.inbox.inflight[shown.id])
        val draft = model.ui.value.inbox.drafts.getValue(shown.id)
        assertEquals(DecisionDraft(2, "answer", DecisionResponse.Value("release"), draft.submissionId), draft)

        reply.complete(DecisionAnswerResult.Conflict("decision_conflict", latest))
        drainMain()
        assertTrue(reload.await(5, TimeUnit.SECONDS))
        val conflicted = model.ui.value.inbox
        assertEquals(draft, conflicted.references[shown.id])
        assertEquals(CardGate.Elsewhere(DecisionKind.Live), conflicted.cardGate(card.actionId))
        model.answer(ActionAnswer.Value(card.actionId, "hotfix"))
        assertEquals(1, requests.size)
        model.confirmLatest(shown.id)
        model.answer(ActionAnswer.Value(card.actionId, "hotfix"))
        assertEquals(2, requests.size)
        assertEquals(3, requests.last().expectedRevision)
        assertEquals(DecisionResponse.Value("hotfix"), requests.last().response)
        assertFalse(draft.submissionId == requests.last().submissionId)
        assertTrue(frames.isEmpty())

        val plainFrames = mutableListOf<String>()
        val plain = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(chat, InboxState().applyDecision(shown)),
                initialHistory = listOf(action),
                sendFrame = { plainFrames += it; true },
                decisions = { _, _ -> DecisionsPage(listOf(latest), DecisionCounters(pending = 1)) },
                answerDecision = { _, _ -> error("HTTP answer is not used") },
            ),
        )
        plain.handleEnvelope(decisionUpdateEnvelope(latest, DecisionCounters(pending = 1)))
        plain.answer(ActionAnswer.Value(card.actionId, "release"))
        assertTrue(plainFrames.isEmpty())
        assertEquals(CardGate.Elsewhere(DecisionKind.Live), plain.ui.value.inbox.cardGate(card.actionId))

        val coldFrames = mutableListOf<String>()
        val cold = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(chat, InboxState().applyDecision(latest)),
                initialHistory = listOf(action),
                sendFrame = { coldFrames += it; true },
                decisions = { _, _ -> DecisionsPage(listOf(latest), DecisionCounters(pending = 1)) },
                answerDecision = { _, _ -> error("HTTP answer is not used") },
            ),
        )
        assertNull(cold.ui.value.inbox.displayedRevisions[card.actionId])
        cold.answer(ActionAnswer.Value(card.actionId, "release"))
        assertTrue(coldFrames.isEmpty())
        assertEquals(CardGate.Elsewhere(DecisionKind.Live), cold.ui.value.inbox.cardGate(card.actionId))
    }

    @Test
    fun submissionIdentitySurvivesPagingInBothChatAndInboxDirections() {
        val target = decision("old", 1, legacy = "old-card", createdAt = "2026-09-29T00:00:00.000Z")
        // Keep this exact canonical alias fixture: both directions must share HTTP, despite its absent explicit ID.
        val action = actionEnvelope(target.asActionRequest().copy(decisionId = null))
        val chat = ChatState(omo = "ready").withHistory(listOf(action))
        val firstPage = (1..INBOX_PAGE).map { i ->
            decision("new-$i", 1, createdAt = "2026-09-30T${i.toString().padStart(2, '0')}:00:00.000Z")
        }
        val all = InboxState().withPage(
            DecisionsPage(firstPage, DecisionCounters(pending = INBOX_PAGE + 1), nextCursor = "page-2"),
            reset = true,
        ).withPage(
            DecisionsPage(listOf(target), DecisionCounters(pending = INBOX_PAGE + 1)),
            reset = false,
        )
        val answerGate = CompletableDeferred<DecisionAnswerResult?>()
        val pageReturned = CountDownLatch(1)
        val socketFrames = mutableListOf<String>()
        val request = DecisionAnswerRequest(1, "sub-http", "answer", DecisionResponse.Value("A"))
        val model = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(chat, all),
                initialHistory = listOf(action),
                sendFrame = { socketFrames += it; true },
                decisions = { _, _ ->
                    pageReturned.countDown()
                    DecisionsPage(firstPage, DecisionCounters(pending = INBOX_PAGE + 1), nextCursor = "page-2")
                },
                answerDecision = { _, _ -> answerGate.await() },
            ),
        )

        model.submitDecision(target.id, request)
        assertEquals(SubmitVia.Http, model.ui.value.inbox.inflight[target.id])
        model.openPage(AppPage.Inbox)
        drainMain()
        assertTrue(pageReturned.await(5, TimeUnit.SECONDS))
        assertFalse(model.ui.value.inboxLoading)
        assertFalse(target.id in model.ui.value.inbox.items)
        assertEquals(CardGate.Busy, model.ui.value.inbox.cardGate(target.originalActionId))
        model.answer(ActionAnswer.Value(target.originalActionId, "A"))
        assertTrue(socketFrames.isEmpty())
        answerGate.complete(DecisionAnswerResult.Accepted(target.copy(revision = 2, status = "submitted", allowedActions = emptyList())))
        drainMain()
        assertFalse(target.id in model.ui.value.inbox.inflight)

        var httpCalls = 0
        val reverseReply = CompletableDeferred<DecisionAnswerResult?>()
        val reverseFrames = mutableListOf<String>()
        val reverse = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(chat, all),
                initialHistory = listOf(action),
                sendFrame = { reverseFrames += it; true },
                decisions = { _, cursor ->
                    if (cursor == null) {
                        DecisionsPage(firstPage, DecisionCounters(pending = INBOX_PAGE + 1), nextCursor = "page-2")
                    } else {
                        DecisionsPage(listOf(target), DecisionCounters(pending = INBOX_PAGE + 1))
                    }
                },
                answerDecision = { _, _ -> httpCalls++; reverseReply.await() },
            ),
        )
        reverse.answer(ActionAnswer.Value(target.originalActionId, "A"))
        reverse.openPage(AppPage.Inbox)
        drainMain()
        assertFalse(target.id in reverse.ui.value.inbox.items)
        reverse.loadMoreDecisions()
        drainMain()
        assertTrue(target.id in reverse.ui.value.inbox.items)
        reverse.submitDecision(target.id, request)
        assertTrue(reverseFrames.isEmpty())
        assertEquals(1, httpCalls)
        assertEquals(SubmitVia.Http, reverse.ui.value.inbox.inflight[target.id])
        reverseReply.complete(DecisionAnswerResult.Accepted(target.copy(revision = 2, status = "submitted", allowedActions = emptyList())))
        drainMain()
        assertTrue(reverse.ui.value.inbox.inflight.isEmpty())
    }

    @Test
    fun deletingAnInboxItemHoldsItsSlotAndTheClosedDecisionLeavesTheInbox() {
        val d = decision("d", 2)
        val closed = d.copy(revision = 3, status = "closed", bindingState = "closed", reason = "user_cancelled", allowedActions = emptyList())
        val gate = CompletableDeferred<DecisionAnswerResult?>()
        val calls = mutableListOf<Pair<String, Int>>()
        val model = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(ChatState(omo = "ready"), InboxState().withPage(
                    DecisionsPage(listOf(d), DecisionCounters(pending = 1, unresolved = 1)),
                    reset = true,
                )),
                decisions = { _, _ -> DecisionsPage() },
                answerDecision = { _, _ -> error("answer is not used") },
                dismissDecision = { id, revision -> calls += id to revision; gate.await() },
            ),
        )
        model.dismissDecision(d.id)
        assertEquals(SubmitVia.Http, model.ui.value.inbox.inflight[d.id])
        model.dismissDecision(d.id)
        gate.complete(DecisionAnswerResult.Accepted(closed))
        drainMain()
        assertEquals(listOf("d" to 2), calls)
        assertFalse(d.id in model.ui.value.inbox.items)
        assertTrue(model.ui.value.inbox.inflight.isEmpty())
        assertEquals(3, model.ui.value.inbox.revisions[d.id])
    }

    @Test
    fun toolAccessIsListedAndRevokedThroughTheGatewayAtTheShownRevision() {
        val grant = dev.zigmini.core.AgentToolGrant(id = "g1", agentId = "agent-1", originDecisionId = "t1", revision = 3)
        val others = (0 until 50).map { dev.zigmini.core.AgentToolGrant(id = "f$it", agentId = "agent-1", originDecisionId = "d$it") }
        val policy = dev.zigmini.core.AgentAccessInfo(agentId = "agent-1", policyRevision = 7)
        val listed = mutableListOf<Pair<String, String?>>()
        val revoked = mutableListOf<List<Any>>()
        val model = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(ChatState(omo = "ready"), InboxState()),
                decisions = { _, _ -> DecisionsPage() },
                answerDecision = { _, _ -> error("answer is not used") },
                toolPermissions = { agentId, cursor ->
                    listed += agentId to cursor
                    if (cursor == null) dev.zigmini.core.AgentToolPermissions(others, policy, nextCursor = "page-2")
                    else dev.zigmini.core.AgentToolPermissions(listOf(grant), policy)
                },
                revokeToolGrant = { agentId, grantId, operationId, revision ->
                    revoked += listOf(agentId, grantId, operationId, revision)
                    dev.zigmini.core.ToolGrantRevokeResult.Revoked(grant.copy(state = "revoked", revision = 4), emptyList())
                },
            ),
        )
        val proposal = dev.zigmini.core.ToolGrantProposal("agent_tool_grant", "agent-1", "read", "read", kotlinx.serialization.json.JsonNull, "a".repeat(64), "direct", null)
        val lookup = kotlinx.coroutines.runBlocking { model.toolGrant("t1", proposal) }
        assertEquals(dev.zigmini.core.ToolGrantLookup.Found(grant, 7), lookup)
        assertEquals(listOf("agent-1" to null, "agent-1" to "page-2"), listed)
        val result = kotlinx.coroutines.runBlocking { model.revokeToolGrant("agent-1", "g1", "op-1", 3) }
        assertTrue(result is dev.zigmini.core.ToolGrantRevokeResult.Revoked)
        assertEquals(listOf(listOf<Any>("agent-1", "g1", "op-1", 3)), revoked)
    }

    @Test
    fun sameRevisionCountersAndOvertakenPageSnapshotsConvergeThroughAppModel() {
        val answered = decision("answered", 2)
        val request = DecisionAnswerRequest(2, "sub-accepted", "answer", DecisionResponse.Value("A"))
        val accepted = answered.copy(revision = 3, status = "submitted", allowedActions = emptyList())
        val model = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(ChatState(omo = "ready"), InboxState().withPage(
                    DecisionsPage(listOf(answered), DecisionCounters(pending = 1, unresolved = 1)),
                    reset = true,
                )),
                decisions = { _, _ -> DecisionsPage(listOf(accepted), DecisionCounters(submitted = 1, unresolved = 1)) },
                answerDecision = { _, _ -> DecisionAnswerResult.Accepted(accepted) },
            ),
        )
        model.submitDecision(answered.id, request)
        drainMain()
        assertEquals(3, model.ui.value.inbox.revisions[answered.id])
        model.handleEnvelope(decisionUpdateEnvelope(accepted, DecisionCounters(submitted = 1, unresolved = 1)))
        assertEquals(DecisionCounters(submitted = 1, unresolved = 1), model.ui.value.inbox.counters)

        val target = decision("old", 1, createdAt = "2026-09-29T00:00:00.000Z")
        val firstPage = (1..INBOX_PAGE).map { i ->
            decision("new-$i", 1, createdAt = "2026-09-30T${i.toString().padStart(2, '0')}:00:00.000Z")
        }
        val initial = InboxState().withPage(
            DecisionsPage(firstPage, DecisionCounters(pending = INBOX_PAGE + 1), nextCursor = "page-2"),
            reset = true,
        ).withPage(DecisionsPage(listOf(target), DecisionCounters(pending = INBOX_PAGE + 1)), reset = false)
        val pageGate = CompletableDeferred<DecisionsPage>()
        val requested = CountDownLatch(1)
        val raced = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(ChatState(omo = "ready"), initial),
                decisions = { _, _ -> requested.countDown(); pageGate.await() },
                answerDecision = { _, _ -> error("answer is not used") },
            ),
        )
        raced.openPage(AppPage.Inbox)
        drainMain()
        assertTrue(requested.await(5, TimeUnit.SECONDS))
        raced.handleEnvelope(
            decisionUpdateEnvelope(target.copy(revision = 2, status = "delivered"), DecisionCounters(pending = INBOX_PAGE)),
        )
        pageGate.complete(DecisionsPage(firstPage, DecisionCounters(pending = INBOX_PAGE + 1), nextCursor = "page-2"))
        drainMain()
        assertFalse(raced.ui.value.inboxLoading)
        assertEquals(DecisionCounters(pending = INBOX_PAGE), raced.ui.value.inbox.counters)
        assertFalse(target.id in raced.ui.value.inbox.items)
    }

    @Test
    fun uncertainRequestCannotBeReplacedThroughTheInboxCallerBeforeExplicitReview() {
        // Given: the actual model has an uncertain A request, then current authority advances to resume.
        val d = decision("d", 2)
        val requests = mutableListOf<DecisionAnswerRequest>()
        val model = AppModel(app, AppModelTestHooks(
            initialState = initialState(ChatState(omo = "disconnected"), InboxState().applyDecision(d)),
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, request -> requests += request; null },
        ))
        val first = DecisionAnswerRequest(2, "original", "answer", DecisionResponse.Value("A"))
        model.submitDecision(d.id, first)
        drainMain()
        val latest = d.copy(revision = 3, bindingState = "expired", allowedActions = listOf("resume"))
        model.handleEnvelope(decisionUpdateEnvelope(latest, DecisionCounters(pending = 1)))

        // When: a sibling caller bypasses the UI builder with changed bodies or a different retry UUID.
        model.submitDecision(d.id, DecisionAnswerRequest(3, "changed", "resume", DecisionResponse.Value("B")))
        model.submitDecision(d.id, first.copy(submissionId = "not-the-original"))

        // Then: nothing replaces or replays A, and no slot is acquired.
        assertEquals(listOf(first), requests)
        assertTrue(model.ui.value.inbox.inflight.isEmpty())
        assertEquals("original", model.ui.value.inbox.drafts.getValue(d.id).submissionId)

        // Explicit review is the separate transition that permits a new current-state answer.
        model.confirmLatest(d.id)
        assertTrue(model.ui.value.inbox.drafts.isEmpty())
        assertEquals(listOf(first), requests)
        val fresh = DecisionAnswerRequest(3, "reviewed", "resume", DecisionResponse.Value("B"))
        model.submitDecision(d.id, fresh)
        drainMain()
        assertEquals(listOf(first, fresh), requests)
    }

    @Test
    fun permissionControlCannotCarryAResponseThroughTheInboxCaller() {
        // Given: current canonical permission only authorizes renewed approval.
        val d = decision("p", 3, binding = "expired", allowed = listOf("request_permission", "recheck")).copy(permission = true)
        val requests = mutableListOf<DecisionAnswerRequest>()
        val model = AppModel(app, AppModelTestHooks(
            initialState = initialState(ChatState(omo = "disconnected"), InboxState().applyDecision(d)),
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, request -> requests += request; null },
        ))

        assertEquals(d, model.ui.value.inbox.decision(d.id))
        // When: an alternate caller supplies an old approval body for either control.
        for (mode in listOf("request_permission", "recheck")) {
            model.submitDecision(d.id, DecisionAnswerRequest(3, mode, mode, DecisionResponse.Confirmed(true)))
        }

        // Then: the malformed control requests are blocked before acquiring a slot or crossing HTTP.
        assertTrue(requests.isEmpty())
        assertTrue(model.ui.value.inbox.inflight.isEmpty())
        assertTrue(model.ui.value.inbox.drafts.isEmpty())
    }

    @Test
    fun genuinelyUnboundLegacyStillSendsItsOriginalSocketBody() {
        // Given: no explicit ID and no canonical decision exists for this card.
        val card = ActionRequest("old", method = "select", options = listOf("A"))
        val event = actionEnvelope(card)
        val frames = mutableListOf<String>()
        val model = AppModel(app, AppModelTestHooks(
            initialState = initialState(ChatState(omo = "disconnected").withHistory(listOf(event)), InboxState()),
            initialHistory = listOf(event),
            sendFrame = { frames += it; true },
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, _ -> error("unbound legacy must not invent a canonical HTTP ID") },
        ))

        // When: the legacy card is answered.
        model.answer(ActionAnswer.Value("old", "A"))

        // Then: compatibility retains the exact socket body and its legacy slot.
        assertEquals(listOf("""{"type":"input.action","conv":"main","data":{"actionId":"old","value":"A"}}"""), frames)
        assertEquals(mapOf("action:old" to SubmitVia.Socket), model.ui.value.inbox.inflight)
    }

    @Test
    fun mountedDecisionDetailSubmitsAndRetriesTheExactOriginalRequest() {
        val shown = decision("d-resume", 2, binding = "expired", allowed = listOf("resume"))
        val card = shown.asActionRequest()
        val action = actionEnvelope(card)
        val chat = ChatState(omo = "ready").withHistory(listOf(action))
        val detailRequested = CountDownLatch(1)
        val detailResult = CompletableDeferred<DecisionInfo>()
        val firstAnswer = CompletableDeferred<DecisionAnswerResult?>()
        val requests = mutableListOf<Pair<String, DecisionAnswerRequest>>()
        val answerRequests = java.util.concurrent.LinkedBlockingQueue<Pair<String, DecisionAnswerRequest>>()
        val socketFrames = mutableListOf<String>()
        val model = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(
                    chat,
                    InboxState().withPage(DecisionsPage(counters = DecisionCounters(pending = 7)), reset = true),
                ),
                initialHistory = listOf(action),
                sendFrame = { socketFrames += it; true },
                decisions = { _, _ -> DecisionsPage(counters = DecisionCounters(pending = 7)) },
                decision = {
                    detailRequested.countDown()
                    detailResult.await()
                },
                answerDecision = { id, request ->
                    requests += id to request
                    answerRequests.add(id to request)
                    if (requests.size == 1) firstAnswer.await()
                    else DecisionAnswerResult.Accepted(shown.copy(revision = 4, status = "submitted", allowedActions = emptyList()))
                },
            ),
        )

        assertTrue(detailRequested.await(5, TimeUnit.SECONDS))
        assertEquals(CardGate.Busy, model.ui.value.inbox.cardGate(card))
        model.answer(ActionAnswer.Value(card.actionId, "A"))
        assertTrue(requests.isEmpty())
        detailResult.complete(shown)
        drainMain()
        assertEquals(shown, model.ui.value.inbox.details[shown.id])
        assertFalse(shown.id in model.ui.value.inbox.items)
        assertEquals(DecisionCounters(pending = 7), model.ui.value.inbox.counters)

        model.answer(ActionAnswer.Value(card.actionId, "A"))
        val firstCaptured: Pair<String, DecisionAnswerRequest> =
            answerRequests.poll(5, TimeUnit.SECONDS) ?: throw AssertionError("first decision request was not sent")
        val original = firstCaptured.second
        assertEquals(DecisionAnswerRequest(2, original.submissionId, "resume", DecisionResponse.Value("A")), original)
        assertEquals(SubmitVia.Http, model.ui.value.inbox.inflight[shown.id])
        assertEquals(CardGate.Busy, model.ui.value.inbox.cardGate(card))
        assertTrue(socketFrames.isEmpty())

        firstAnswer.completeExceptionally(IOException("reply lost"))
        drainMain()
        val newer = shown.copy(revision = 3, status = "needs_review", allowedActions = listOf("resume"))
        model.handleEnvelope(decisionUpdateEnvelope(newer, DecisionCounters(needsReview = 1)))
        model.answer(ActionAnswer.Value(card.actionId, "A"))
        val secondCaptured: Pair<String, DecisionAnswerRequest> =
            answerRequests.poll(5, TimeUnit.SECONDS) ?: throw AssertionError("retry decision request was not sent")
        drainMain()

        assertEquals(listOf(shown.id, shown.id), listOf(firstCaptured.first, secondCaptured.first))
        assertEquals(original, secondCaptured.second)
        assertEquals(4, model.ui.value.inbox.details.getValue(shown.id).revision)
        assertTrue(socketFrames.isEmpty())

        File("build/qa").mkdirs()
        File("build/qa/task4-detail-retry.json").writeText(
            Json { prettyPrint = true }.encodeToString(
                JsonObject.serializer(),
                buildJsonObject {
                    put("decisionId", shown.id)
                    put("detailRevision", shown.revision)
                    put("detailMode", original.mode)
                    put("selected", "A")
                    put("submissionId", original.submissionId)
                    put("firstBody", original.toJson().toString())
                    put("retryBody", secondCaptured.second.toJson().toString())
                    put("identicalRetry", original == secondCaptured.second)
                    put("pendingVia", SubmitVia.Http.name)
                    put("socketFrames", socketFrames.size)
                    put("finalRevision", model.ui.value.inbox.details.getValue(shown.id).revision)
                },
            ),
        )
    }

    /** A card answered elsewhere while this client was disconnected shows that answer after the reconnect, not its old controls. */
    @Test
    fun reconnectRefreshesAMountedDecisionAnsweredElsewhereWhileDisconnected() {
        val shown = decision("d-away", 1)
        val card = shown.asActionRequest().copy(decisionId = shown.id)
        val action = actionEnvelope(card)
        val chat = ChatState(omo = "ready").withHistory(listOf(action))
        val delivered = shown.copy(revision = 2, status = "delivered", allowedActions = emptyList())
        var current = shown
        val model = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(
                    chat,
                    InboxState().withPage(DecisionsPage(listOf(shown), DecisionCounters(pending = 1)), reset = true),
                ),
                initialHistory = listOf(action),
                sendFrame = { error("a modern decision card must not use input.action") },
                decisions = { _, _ ->
                    if (current.unresolved) DecisionsPage(listOf(current), DecisionCounters(pending = 1)) else DecisionsPage(counters = DecisionCounters())
                },
                decision = { current },
                answerDecision = { _, _ -> error("this test sends no answer") },
            ),
        )
        drainMain()
        assertEquals(CardGate.Open, model.ui.value.inbox.cardGate(card))

        model.onSocketState(GatewaySocket.State.CLOSED)
        current = delivered
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        drainMain()

        assertFalse(shown.id in model.ui.value.inbox.items)
        assertEquals(delivered, model.ui.value.inbox.details[shown.id])
        assertEquals(CardGate.Elsewhere(DecisionKind.Terminal), model.ui.value.inbox.cardGate(card))
    }

    @Test
    fun detailFailureConflictAndDiscardedGenerationNeverReopenTerminalDecision() {
        val shown = decision("d-fail", 2)
        val wrong = decision("wrong", 2)
        val card = shown.asActionRequest()
        val action = actionEnvelope(card)
        val chat = ChatState(omo = "ready").withHistory(listOf(action))
        val wrongGate = CompletableDeferred<Unit>()
        val oldGenerationGate = CompletableDeferred<Unit>()
        val detailCalls = CountDownLatch(3)
        var detailCall = 0
        val requests = mutableListOf<DecisionAnswerRequest>()
        val latest = shown.copy(
            revision = 3,
            payload = buildJsonObject {
                put("title", "질문 ${shown.id}")
                put("options", JsonArray(listOf("A", "C").map(::JsonPrimitive)))
            },
        )
        val model = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(
                    chat,
                    InboxState().withPage(DecisionsPage(counters = DecisionCounters(pending = 9)), reset = true),
                ),
                initialHistory = listOf(action),
                sendFrame = { error("a modern decision card must not use input.action") },
                decisions = { _, _ -> DecisionsPage(counters = DecisionCounters(pending = 9)) },
                decision = {
                    detailCalls.countDown()
                    when (++detailCall) {
                        1 -> {
                            wrongGate.await()
                            wrong
                        }
                        2 -> withContext(NonCancellable) {
                            oldGenerationGate.await()
                            shown
                        }
                        else -> shown
                    }
                },
                answerDecision = { _, request ->
                    requests += request
                    DecisionAnswerResult.Conflict("decision_conflict", latest)
                },
            ),
        )

        model.answer(ActionAnswer.Value(card.actionId, "A"))
        assertTrue(requests.isEmpty())
        wrongGate.complete(Unit)
        drainMain()
        assertTrue(shown.id in model.ui.value.inbox.detailFailures)
        assertFalse(wrong.id in model.ui.value.inbox.details)
        assertEquals(CardGate.Busy, model.ui.value.inbox.cardGate(card))

        model.retryDecisionDetail(shown.id)
        model.onSocketState(GatewaySocket.State.CLOSED)
        model.onSocketState(GatewaySocket.State.OPEN)
        assertTrue(detailCalls.await(5, TimeUnit.SECONDS))
        drainMain()
        assertEquals(shown, model.ui.value.inbox.details[shown.id])
        assertFalse(shown.id in model.ui.value.inbox.items)

        val request = requireNotNull(model.ui.value.inbox.requestFor(shown, "answer", DecisionResponse.Value("A")) { "lost-id" })
        model.submitDecision(shown.id, request)
        drainMain()
        assertEquals(listOf(request), requests)
        val conflictState = model.ui.value.inbox
        val lostReference = DecisionDraft(2, "answer", DecisionResponse.Value("A"), "lost-id")
        assertEquals(lostReference, conflictState.references[shown.id])
        assertFalse(shown.id in conflictState.drafts)
        assertEquals(latest, conflictState.details[shown.id])
        assertFalse(shown.id in conflictState.items)

        val delivered = latest.copy(revision = 4, status = "delivered", allowedActions = emptyList())
        model.handleEnvelope(decisionUpdateEnvelope(delivered, DecisionCounters(pending = 8)))
        oldGenerationGate.complete(Unit)
        drainMain()
        model.handleEnvelope(decisionUpdateEnvelope(shown, DecisionCounters(pending = 99)))

        assertEquals(delivered, model.ui.value.inbox.details[shown.id])
        assertEquals(DecisionCounters(pending = 8), model.ui.value.inbox.counters)
        assertEquals(CardGate.Elsewhere(DecisionKind.Terminal), model.ui.value.inbox.cardGate(card))

        File("build/qa").mkdirs()
        File("build/qa/task4-stale-conflict.json").writeText(
            Json { prettyPrint = true }.encodeToString(
                JsonObject.serializer(),
                buildJsonObject {
                    put("decisionId", shown.id)
                    put("heldDetailBlockedSubmission", true)
                    put("wrongReturnedIdRejected", wrong.id !in model.ui.value.inbox.details)
                    put("discardedGenerationIgnored", model.ui.value.inbox.details[shown.id] == delivered)
                    put("pageResetKeptDetailOnly", shown.id !in conflictState.items && conflictState.details[shown.id] == latest)
                    put("globalCountersAfterDetail", 9)
                    put("conflictRevision", latest.revision)
                    put("conflictOptions", JsonArray(listOf("A", "C").map(::JsonPrimitive)))
                    put("lostReferenceRevision", lostReference.revision)
                    put("editableDraftCleared", shown.id !in conflictState.drafts)
                    put("terminalRevision", delivered.revision)
                    put("staleRevisionIgnored", model.ui.value.inbox.details[shown.id] == delivered)
                    put("finalPendingCounter", model.ui.value.inbox.counters?.pending)
                    put("actionResolvedObserved", false)
                },
            ),
        )
    }

    @Test
    fun missingNamedReportLoadsHistoryBeforeVoiceAndNeverFallsBack() {
        val previous = Envelope(
            type = "message.final",
            conv = "main",
            ts = "2026-09-30T03:00:00.000Z",
            data = buildJsonObject { put("itemId", "previous"); put("text", "관련 없는 직전 답") },
            seq = 30,
        )
        val spoken = mutableListOf<String>()
        val reportSpoken = CountDownLatch(1)
        val ordinarySpoken = CountDownLatch(1)
        val frames = mutableListOf<String>()
        val model = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(
                    ChatState(omo = "ready").withHistory(listOf(previous)),
                    InboxState(),
                    tts = true,
                ),
                initialHistory = listOf(previous),
                sendFrame = { frames += it; true },
                decisions = { _, _ -> DecisionsPage() },
                answerDecision = { _, _ -> error("answer is not used") },
                speak = {
                    spoken += it
                    if (spoken.size == 1) reportSpoken.countDown() else ordinarySpoken.countDown()
                },
            ),
        )
        model.handleEnvelope(
            Envelope(
                type = "turn.completed",
                conv = "main",
                ts = "2026-09-30T03:00:02.000Z",
                data = buildJsonObject { put("status", "completed"); put("report_event_seq", 41) },
                seq = 42,
            ),
        )
        assertTrue(spoken.isEmpty())
        assertTrue(frames.single().contains(""""after":40"""))

        val reportRoot = buildJsonObject {
            put("type", "message.final")
            put("conv", "main")
            put("ts", "2026-09-30T03:00:01.000Z")
            put("seq", 41)
            put("data", buildJsonObject { put("itemId", "report"); put("text", "지정된 작업 보고") })
        }
        model.handleEnvelope(
            Envelope(
                type = "history",
                conv = "main",
                ts = "2026-09-30T03:00:03.000Z",
                data = buildJsonObject {
                    put("conv", "main")
                    put("mode", "after")
                    put("events", buildJsonArray { add(reportRoot) })
                    put("reset", false)
                },
            ),
        )
        assertTrue(reportSpoken.await(5, TimeUnit.SECONDS))
        assertEquals(listOf("지정된 작업 보고"), spoken)

        model.handleEnvelope(
            Envelope(
                type = "turn.completed",
                conv = "main",
                ts = "2026-09-30T03:00:04.000Z",
                data = buildJsonObject { put("status", "completed") },
                seq = 44,
            ),
        )
        assertTrue(ordinarySpoken.await(5, TimeUnit.SECONDS))
        // Bug 82: the missed report final (seq 41) is now applied to the chat, so it is the newest answer (as after a reload).
        assertEquals(listOf("지정된 작업 보고", "지정된 작업 보고"), spoken)
        assertNull(model.ui.value.notice)
    }

    @Test
    fun pendingNamedReportIsRequestedAgainAfterReconnectAndSpokenOnce() {
        val spoken = mutableListOf<String>()
        val frames = mutableListOf<String>()
        val model = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(ChatState(omo = "ready"), InboxState(), tts = true),
                sendFrame = { frames += it; true },
                decisions = { _, _ -> DecisionsPage() },
                answerDecision = { _, _ -> error("answer is not used") },
                speak = { spoken += it },
            ),
        )
        val completed = Envelope(
            type = "turn.completed",
            conv = "main",
            ts = "2026-09-30T03:00:02.000Z",
            data = buildJsonObject { put("status", "completed"); put("report_event_seq", 41) },
            seq = 42,
        )
        model.handleEnvelope(completed)
        assertEquals(1, frames.count { """"after":40""" in it })
        model.onSocketState(GatewaySocket.State.CLOSED)
        model.onSocketState(GatewaySocket.State.OPEN)
        assertEquals(2, frames.count { """"after":40""" in it })
        assertTrue(spoken.isEmpty())

        val reportRoot = buildJsonObject {
            put("type", "message.final")
            put("conv", "main")
            put("ts", "2026-09-30T03:00:01.000Z")
            put("seq", 41)
            put("data", buildJsonObject { put("itemId", "report"); put("text", "재연결 뒤 작업 보고") })
        }
        val history = Envelope(
            type = "history",
            conv = "main",
            ts = "2026-09-30T03:00:03.000Z",
            data = buildJsonObject {
                put("conv", "main")
                put("mode", "after")
                put("events", buildJsonArray { add(reportRoot) })
                put("reset", false)
            },
        )
        model.handleEnvelope(history)
        drainMain()
        assertEquals(listOf("재연결 뒤 작업 보고"), spoken)

        model.onSocketState(GatewaySocket.State.CLOSED)
        model.onSocketState(GatewaySocket.State.OPEN)
        model.handleEnvelope(history)
        drainMain()
        assertEquals(2, frames.count { """"after":40""" in it })
        assertEquals(listOf("재연결 뒤 작업 보고"), spoken)
    }

    @Test
    fun turningTtsOffBeforeNamedReportHistoryArrivesSuppressesSpeech() {
        val spoken = mutableListOf<String>()
        val frames = mutableListOf<String>()
        val model = AppModel(
            app,
            AppModelTestHooks(
                initialState = initialState(ChatState(omo = "ready"), InboxState(), tts = true),
                sendFrame = { frames += it; true },
                decisions = { _, _ -> DecisionsPage() },
                answerDecision = { _, _ -> error("answer is not used") },
                speak = { spoken += it },
            ),
        )
        model.handleEnvelope(
            Envelope(
                type = "turn.completed",
                conv = "main",
                ts = "2026-09-30T03:00:02.000Z",
                data = buildJsonObject { put("status", "completed"); put("report_event_seq", 41) },
                seq = 42,
            ),
        )
        assertEquals(1, frames.count { """"after":40""" in it })
        model.setTts(false)

        val reportRoot = buildJsonObject {
            put("type", "message.final")
            put("conv", "main")
            put("ts", "2026-09-30T03:00:01.000Z")
            put("seq", 41)
            put("data", buildJsonObject { put("itemId", "report"); put("text", "말하면 안 되는 보고") })
        }
        model.handleEnvelope(
            Envelope(
                type = "history",
                conv = "main",
                ts = "2026-09-30T03:00:03.000Z",
                data = buildJsonObject {
                    put("conv", "main")
                    put("mode", "after")
                    put("events", buildJsonArray { add(reportRoot) })
                    put("reset", false)
                },
            ),
        )
        drainMain()
        assertTrue(spoken.isEmpty())
        model.onSocketState(GatewaySocket.State.OPEN)
        assertEquals(1, frames.count { """"after":40""" in it })
    }

    private fun frame(json: String) = parseEnvelope(json)!!

    /** The gateway's `state.snapshot`; [mainActivity] is the main conversation's activity entry, or null for an older gateway. */
    private fun snapshotFrame(mainActivity: String?) = frame(
        """{"v":1,"id":"s","ts":"2026-10-02T06:00:00.000Z","conv":"*","type":"state.snapshot","data":{"conversations":[],${mainActivity?.let { """"activity":{"main":$it},""" }.orEmpty()}"approvals":[],"omo":"ready"}}""",
    )

    private fun activityFrame(data: String, conv: String = "main") =
        frame("""{"v":1,"id":"a","ts":"2026-10-02T06:00:00.000Z","conv":"$conv","type":"activity.updated","data":$data}""")

    private fun activityModel() = AppModel(
        app,
        AppModelTestHooks(
            initialState = initialState(ChatState(omo = "ready"), InboxState()),
            decisions = { _, _ -> DecisionsPage() },
            answerDecision = { _, _ -> error("answer is not used") },
        ),
    )

    private fun storedTurn(seq: Long, type: String) =
        """{"v":1,"id":"h$seq","ts":"2026-10-02T05:00:00.000Z","conv":"main","type":"$type","seq":$seq,"data":{"status":"completed"}}"""

    private fun latestPage(vararg events: String) = frame(
        """{"v":1,"id":"p","ts":"2026-10-02T06:00:00.000Z","conv":"main","type":"history","data":{"conv":"main","mode":"latest","hasMore":false,"events":[${events.joinToString(",")}]}}""",
    )

    private fun storedEvent(seq: Long, type: String, data: String) =
        """{"v":1,"id":"h$seq","ts":"2026-10-14T06:06:59.000Z","conv":"main","type":"$type","seq":$seq,"data":$data}"""

    private fun afterPage(vararg events: String) = frame(
        """{"v":1,"id":"p","ts":"2026-10-14T06:07:20.000Z","conv":"main","type":"history","data":{"conv":"main","mode":"after","hasMore":false,"events":[${events.joinToString(",")}]}}""",
    )

    @Test
    fun bug82ReconnectRaceShowsTheMissedQuestionAboveTheAnswerOnceAndInSeqOrder() {
        val model = activityModel()
        model.handleEnvelope(latestPage(storedEvent(10, "message.user", """{"text":"앞 질문"}"""), storedEvent(12, "message.final", """{"itemId":"m1","text":"앞 답"}""")))
        // Given: after a reconnect the answer streams and a stored live frame (seq 15) overtakes the history-after page.
        model.handleEnvelope(frame("""{"v":1,"id":"d","ts":"2026-10-14T06:07:11.000Z","conv":"main","type":"message.delta","data":{"itemId":"m2","delta":"답의 앞"}}"""))
        model.handleEnvelope(frame(storedEvent(15, "turn.started", "{}")))
        // When: the page with the missed question arrives, then the final, then the same page again.
        val missed = arrayOf(
            storedEvent(13, "message.user", """{"text":"질문"}"""),
            storedEvent(14, "message.precomment", """{"text":"안내"}"""),
            storedEvent(15, "turn.started", "{}"),
        )
        model.handleEnvelope(afterPage(*missed))
        assertEquals(listOf("u10", "m1", "u13", "p14", "m2"), model.ui.value.chat.items.map { it.key })
        val final = storedEvent(16, "message.final", """{"itemId":"m2","text":"답"}""")
        model.handleEnvelope(frame(final))
        model.handleEnvelope(afterPage(*missed, final))
        model.handleEnvelope(frame(missed[0]))
        // Then: one row per event, in gateway seq order, and the answer is final.
        val chat = model.ui.value.chat
        assertEquals(listOf("u10", "m1", "u13", "p14", "m2"), chat.items.map { it.key })
        assertEquals("답", (chat.items.last() as dev.zigmini.core.ChatItem.Bot).text)
        assertEquals(false, (chat.items.last() as dev.zigmini.core.ChatItem.Bot).streaming)
    }

    @Test
    fun improvement183StatsReachTheirAnswerOnceThroughLiveFramesReplayAndReconnect() {
        val model = activityModel()
        model.handleEnvelope(latestPage(storedEvent(10, "message.user", """{"text":"질문"}"""), storedEvent(12, "message.final", """{"itemId":"m1","text":"앞 답"}""")))
        // Given: the answer streams and its stored statistics overtake its final.
        model.handleEnvelope(frame("""{"v":1,"id":"d","ts":"2026-10-14T06:07:11.000Z","conv":"main","type":"message.delta","data":{"itemId":"m2","delta":"답의 앞"}}"""))
        val stats = storedEvent(14, "message.stats", """{"itemId":"m2","messageSeq":13,"turnId":"t2","stats":{"tokensPerSecond":30,"cacheHitPercent":50}}""")
        val final = storedEvent(13, "message.final", """{"itemId":"m2","text":"답"}""")
        model.handleEnvelope(frame(stats))
        model.handleEnvelope(frame(final))
        // When: the frames come again live, in a reconnect page, from another conversation and in a rebuilt history.
        model.handleEnvelope(frame(stats))
        model.handleEnvelope(afterPage(final, stats))
        model.handleEnvelope(frame(stats.replace("\"conv\":\"main\"", "\"conv\":\"other\"").replace("\"m2\"", "\"m1\"").replace(":13,", ":12,").replace("\"seq\":14", "\"seq\":15")))
        // Then: only the matching answer has the statistics and its text stays the model's text.
        val expected = dev.zigmini.core.TurnStats(30.0, null, 50.0)
        fun bots() = model.ui.value.chat.items.filterIsInstance<dev.zigmini.core.ChatItem.Bot>().map { Triple(it.key, it.text, it.stats) }
        assertEquals(listOf(Triple("m1", "앞 답", null), Triple("m2", "답", expected)), bots())
        assertEquals("답", model.ui.value.chat.lastAnswer)
        model.handleEnvelope(latestPage(storedEvent(10, "message.user", """{"text":"질문"}"""), storedEvent(12, "message.final", """{"itemId":"m1","text":"앞 답"}"""), final, stats))
        assertEquals(listOf(Triple("m1", "앞 답", null), Triple("m2", "답", expected)), bots())
    }

    @Test
    fun onlyLiveMainUserMessagesIncrementTheSignalNotHistoryOrOtherConversations() {
        val model = activityModel()
        val message = storedTurn(1, "message.user")
        model.handleEnvelope(latestPage(message))
        assertEquals(0L, model.ui.value.userMessageSignal)
        model.handleEnvelope(frame(message.replace("\"seq\":1", "\"seq\":2").replace("\"conv\":\"main\"", "\"conv\":\"other\"")))
        assertEquals(0L, model.ui.value.userMessageSignal)
        model.handleEnvelope(frame(message.replace("\"seq\":1", "\"seq\":3")))
        assertEquals(1L, model.ui.value.userMessageSignal)
        model.handleEnvelope(frame(message.replace("\"seq\":1", "\"seq\":3")))
        assertEquals("a duplicate socket event is not a new message", 1L, model.ui.value.userMessageSignal)
        model.handleEnvelope(latestPage(message, storedTurn(4, "message.user")))
        assertEquals(1L, model.ui.value.userMessageSignal)
        model.handleEnvelope(frame(message.replace("\"seq\":1", "\"seq\":5")))
        assertEquals(2L, model.ui.value.userMessageSignal)
        model.handleEnvelope(frame("""{"type":"state.snapshot","conv":"*","data":{"conversations":[]}}"""))
        assertEquals(2L, model.ui.value.userMessageSignal)
    }

    @Test
    fun malformedSnapshotDataDoesNotAllowAnUpdateToEstablishTheBaseline() {
        // Given: this connection has delivered only a malformed non-object snapshot.
        val model = activityModel()
        model.handleEnvelope(frame("""{"type":"state.snapshot","conv":"main","data":[]}"""))

        // When: an otherwise valid activity update arrives with a high revision.
        model.handleEnvelope(activityFrame("""{"main":false,"works":1,"state":"busy","rev":999}"""))

        // Then: no activity is accepted before the first valid snapshot.
        assertNull(model.ui.value.activity)
    }

    @Test
    fun validSnapshotEstablishesTheBaselineAfterMalformedSnapshotData() {
        // Given: malformed non-object snapshot data has arrived first.
        val model = activityModel()
        model.handleEnvelope(frame("""{"type":"state.snapshot","conv":"main","data":[]}"""))

        // When: the connection's first valid snapshot arrives.
        model.handleEnvelope(snapshotFrame("""{"main":false,"works":1,"state":"busy","rev":8}"""))

        // Then: that snapshot establishes its own revision baseline.
        assertEquals(ConversationActivity(false, 1, ActivityState.Busy, 8), model.ui.value.activity)
    }

    @Test
    fun validSnapshotEstablishesTheBaselineAfterAMalformedActivityEntry() {
        // Given: a snapshot object carries a malformed activity entry for this conversation.
        val model = activityModel()
        model.handleEnvelope(snapshotFrame("""{"main":"false","works":1,"state":"busy","rev":7}"""))

        // When: the connection's first valid activity snapshot arrives.
        model.handleEnvelope(snapshotFrame("""{"main":false,"works":1,"state":"busy","rev":8}"""))

        // Then: frozen A8 treats the malformed entry as rejected, not as a consumed handshake.
        assertEquals(ConversationActivity(false, 1, ActivityState.Busy, 8), model.ui.value.activity)
    }

    /**
     * The header's activity follows one socket connection at a time: its first snapshot is the baseline, later frames count
     * only for this conversation with a strictly newer revision, history never touches it, and every new connection starts
     * over because a restarted gateway may count revisions from 1 again. The trace goes to build/qa/reconnect.json.
     */
    @Test
    fun activityFollowsTheConnectionsSnapshotThenOnlyNewerRevisionsOfThisConversation() {
        val model = activityModel()
        val trace = mutableListOf<JsonObject>()
        fun step(name: String, input: String, act: () -> Unit): ConversationActivity? {
            act()
            val activity = model.ui.value.activity
            trace += buildJsonObject {
                put("step", name)
                put("input", input)
                put("activity", activity?.let { a -> buildJsonObject { put("main", a.main); put("works", a.works); put("state", a.state.name.lowercase()); put("rev", a.rev) } } ?: JsonNull)
                put("chatRunning", model.ui.value.chat.running)
                put("connection", model.ui.value.connection.name)
            }
            return activity
        }
        fun feed(name: String, e: Envelope) = step(name, "${e.type} ${e.conv} ${e.data}") { model.handleEnvelope(e) }
        fun socket(state: GatewaySocket.State) = step("socket-${state.name.lowercase()}", state.name) { model.onSocketState(state) }
        val busy7 = ConversationActivity(main = false, works = 1, state = ActivityState.Busy, rev = 7)
        val idle8 = ConversationActivity(main = false, works = 0, state = ActivityState.Idle, rev = 8)
        val busy1 = ConversationActivity(main = true, works = 0, state = ActivityState.Busy, rev = 1)

        // before the connection's snapshot there is no baseline, so an update is dropped
        assertNull(feed("update-before-snapshot", activityFrame("""{"main":false,"works":1,"state":"busy","rev":5}""")))
        assertEquals(busy7, feed("snapshot-rev7", snapshotFrame("""{"main":false,"works":1,"state":"busy","rev":7}""")))
        // the newest history page rebuilds the chat's own turns, never the activity
        assertEquals(busy7, feed("history-latest-finished-turn", latestPage(storedTurn(1, "turn.started"), storedTurn(2, "turn.completed"))))
        assertFalse(model.ui.value.chat.running)
        // stale, equal, foreign and malformed updates are dropped; a newer one is taken
        assertEquals(busy7, feed("rev6-stale", activityFrame("""{"main":false,"works":0,"state":"idle","rev":6}""")))
        assertEquals(busy7, feed("rev7-equal", activityFrame("""{"main":false,"works":0,"state":"idle","rev":7}""")))
        assertEquals(busy7, feed("rev8-other-conversation", activityFrame("""{"main":false,"works":0,"state":"idle","rev":8}""", conv = "c2")))
        assertEquals(busy7, feed("rev9-malformed", activityFrame("""{"main":false,"works":"0","state":"idle","rev":9}""")))
        assertEquals(idle8, feed("rev8-newer", activityFrame("""{"main":false,"works":0,"state":"idle","rev":8}""")))
        // a second snapshot on the same connection is not a new baseline
        assertEquals(idle8, feed("duplicate-snapshot-rev3", snapshotFrame("""{"main":true,"works":0,"state":"busy","rev":3}""")))
        // the connection drops: nothing until the next connection's snapshot, whose revision may start over
        assertNull(socket(GatewaySocket.State.CLOSED))
        assertNull(feed("rev100-before-new-snapshot", activityFrame("""{"main":true,"works":0,"state":"busy","rev":100}""")))
        socket(GatewaySocket.State.CONNECTING)
        assertNull(socket(GatewaySocket.State.OPEN))
        assertEquals(busy1, feed("new-process-snapshot-rev1", snapshotFrame("""{"main":true,"works":0,"state":"busy","rev":1}""")))
        assertEquals(busy1.copy(works = 1, rev = 2), feed("rev2-newer", activityFrame("""{"main":true,"works":1,"state":"busy","rev":2}""")))
        // a snapshot without an entry for this conversation (an older gateway) shows nothing and the chat still follows its turns;
        // the first valid update after that handshake is the baseline
        socket(GatewaySocket.State.CLOSED)
        socket(GatewaySocket.State.OPEN)
        assertNull(feed("snapshot-without-activity", snapshotFrame(null)))
        assertNull(feed("turn-started-without-activity", frame(storedTurn(3, "turn.started"))))
        assertTrue(model.ui.value.chat.running)
        assertEquals(busy1, feed("rev1-first-update-after-handshake", activityFrame("""{"main":true,"works":0,"state":"busy","rev":1}""")))
        File("build/qa").mkdirs()
        File("build/qa/reconnect.json").writeText(Json { prettyPrint = true }.encodeToString(JsonArray.serializer(), JsonArray(trace)))
    }

    private fun voiceUpdated(enabled: Boolean) = Envelope(
        type = "voice.updated",
        conv = "*",
        ts = "2026-10-13T00:00:00.000Z",
        data = buildJsonObject { put("enabled", enabled) },
    )

    private fun versionAvailable(latest: String) = Envelope(
        type = "version.available",
        conv = "*",
        ts = "2026-10-15T00:00:00.000Z",
        data = buildJsonObject { put("current", "0.7.0-beta.14"); put("latest", latest); put("updatable", true) },
    )

    private fun updateModel(updateStatus: suspend () -> kotlinx.serialization.json.JsonElement?) = AppModel(app, AppModelTestHooks(
        initialState = initialState(ChatState(omo = "ready"), InboxState()).copy(serverUrl = "http://127.0.0.1:9"),
        decisions = { _, _ -> DecisionsPage() },
        answerDecision = { _, _ -> error("answer is not used") },
        updateStatus = updateStatus,
    ))

    @Test
    fun aVersionAvailableFrameShowsTheNoticeAndTheCloseButtonHidesIt() {
        val model = updateModel { null }
        assertNull(model.ui.value.versionNotice)
        model.handleEnvelope(Envelope("version.available", "*", "2026-10-15T00:00:00.000Z", buildJsonObject { put("latest", "0.7.0-beta.15") }))
        assertNull("a frame without both versions is ignored", model.ui.value.versionNotice)
        model.handleEnvelope(versionAvailable("0.7.0-beta.15"))
        assertEquals(VersionNotice("0.7.0-beta.14", "0.7.0-beta.15", true), model.ui.value.versionNotice)
        model.dismissVersionNotice()
        assertNull(model.ui.value.versionNotice)
    }

    @Test
    fun anUpdateProgressFrameShowsTheUpdateLineAndTheResultEndsIt() {
        val model = updateModel { null }
        assertNull(model.ui.value.updateLine)
        model.handleEnvelope(Envelope("update.progress", "*", "2026-10-15T00:00:00.000Z", buildJsonObject { put("from", "0.7.0-beta.14"); put("to", "0.7.0-beta.15"); put("label", "새 버전을 설치하는 중") }))
        assertEquals("Updating (0.7.0-beta.14 → 0.7.0-beta.15): 새 버전을 설치하는 중", model.ui.value.updateLine)
        model.handleEnvelope(Envelope("update.result", "*", "2026-10-15T00:00:00.000Z", buildJsonObject { put("from", "0.7.0-beta.14"); put("to", "0.7.0-beta.15"); put("ok", true) }))
        assertNull(model.ui.value.updateLine)
    }

    @Test
    fun theConnectReadsTheUpdateStatusAndASlowerReadNeverOverwritesANewerFrame() {
        val reads = mutableListOf<CompletableDeferred<kotlinx.serialization.json.JsonElement?>>()
        val model = updateModel { CompletableDeferred<kotlinx.serialization.json.JsonElement?>().also { reads += it }.await() }
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        assertEquals("the connect reads the status", 1, reads.size)
        model.handleEnvelope(versionAvailable("0.7.0-beta.16"))
        reads[0].complete(buildJsonObject { put("current", "0.7.0-beta.14"); put("latest", "0.7.0-beta.15"); put("available", true); put("updatable", true) })
        drainMain()
        assertEquals("the newer frame wins", "0.7.0-beta.16", model.ui.value.versionNotice?.latest)

        model.onSocketState(GatewaySocket.State.CLOSED)
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        reads[1].complete(buildJsonObject { put("current", "0.7.0-beta.16"); put("latest", "0.7.0-beta.16"); put("available", false); put("updatable", true) })
        drainMain()
        assertNull("an up-to-date status clears the notice", model.ui.value.versionNotice)

        model.onSocketState(GatewaySocket.State.CLOSED)
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        reads[2].complete(buildJsonObject { put("current", "0.7.0-beta.16"); put("latest", "0.7.1"); put("available", true); put("updatable", false) })
        drainMain()
        assertEquals(VersionNotice("0.7.0-beta.16", "0.7.1", false), model.ui.value.versionNotice)

        model.onSocketState(GatewaySocket.State.CLOSED)
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        reads[3].complete(null)
        drainMain()
        assertEquals("an unanswered read keeps the notice", "0.7.1", model.ui.value.versionNotice?.latest)
    }

    private fun turnCompleted(seq: Long) = Envelope(
        type = "turn.completed",
        conv = "main",
        ts = "2026-10-13T00:00:01.000Z",
        data = buildJsonObject { put("status", "completed") },
        seq = seq,
    )

    /** Voice tests point the model at a closed local port, so the reconnect's side calls never reach a real gateway. */
    private fun voiceModel(
        state: UiState = initialState(ChatState(omo = "ready"), InboxState()),
        history: List<Envelope> = emptyList(),
        spoken: MutableList<String> = mutableListOf(),
        voiceSetting: suspend () -> Boolean? = { null },
        startRecorder: () -> Unit = {},
        stopRecorder: () -> ByteArray? = { null },
        voice: suspend (ByteArray) -> Unit = { error("voice is not used") },
    ) = AppModel(app, AppModelTestHooks(
        initialState = state.copy(serverUrl = "http://127.0.0.1:9"),
        initialHistory = history,
        decisions = { _, _ -> DecisionsPage() },
        answerDecision = { _, _ -> error("answer is not used") },
        speak = { spoken += it },
        voiceSetting = voiceSetting,
        startRecorder = startRecorder,
        stopRecorder = stopRecorder,
        voice = voice,
    ))

    @Test
    fun voiceOffSkipsReplySpeechAndKeepsTheUsersVoiceReplyChoice() {
        val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        prefs.edit().putBoolean("tts", true).commit()
        val answer = Envelope("message.final", "main", "2026-10-13T00:00:00.000Z", buildJsonObject { put("itemId", "a"); put("text", "답") }, seq = 1)
        val spoken = mutableListOf<String>()
        val model = voiceModel(
            initialState(ChatState(omo = "ready").withHistory(listOf(answer)), InboxState(), tts = true),
            history = listOf(answer),
            spoken = spoken,
        )
        model.handleEnvelope(voiceUpdated(false))
        model.handleEnvelope(turnCompleted(2))
        drainMain()
        assertTrue("voice off calls neither tts/summary nor tts", spoken.isEmpty())
        assertFalse(model.ui.value.voiceAvailable)
        assertTrue("the voice-reply choice stays on", model.ui.value.ttsEnabled)
        assertTrue("KEY_TTS stays on", prefs.getBoolean("tts", false))

        model.handleEnvelope(voiceUpdated(true))
        model.handleEnvelope(turnCompleted(3))
        drainMain()
        assertEquals("voice on restores speech", listOf("답"), spoken)
    }

    @Test
    fun voiceOffDiscardsARecordingAndBlocksPushToTalkUntilVoiceIsBack() {
        var starts = 0
        var stops = 0
        val sent = mutableListOf<ByteArray>()
        val model = voiceModel(
            startRecorder = { starts++ },
            stopRecorder = { stops++; byteArrayOf(1, 2) },
            voice = { sent += it },
        )
        model.startRecording()
        assertTrue(model.ui.value.recording)
        model.handleEnvelope(voiceUpdated(false))
        assertFalse("voice off ends the recording", model.ui.value.recording)
        assertEquals("the recorder was stopped", 1, stops)
        model.stopRecording()
        model.startRecording()
        drainMain()
        assertEquals("no new recording while voice is off", 1, starts)
        assertFalse(model.ui.value.recording)
        assertTrue("nothing went to /api/voice", sent.isEmpty())

        model.handleEnvelope(voiceUpdated(true))
        model.startRecording()
        model.stopRecording()
        drainMain()
        assertEquals(2, starts)
        assertEquals("voice on sends the recording", 1, sent.size)
    }

    @Test
    fun aSlowerVoiceSettingReadNeverOverwritesANewerVoiceUpdatedFrame() {
        val reads = mutableListOf<CompletableDeferred<Boolean?>>()
        val model = voiceModel(voiceSetting = { CompletableDeferred<Boolean?>().also { reads += it }.await() })
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        assertEquals("the connect reads the setting", 1, reads.size)
        model.handleEnvelope(voiceUpdated(false))
        reads[0].complete(true)
        drainMain()
        assertFalse("the newer frame wins over the slower read", model.ui.value.voiceAvailable)

        model.onSocketState(GatewaySocket.State.CLOSED)
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        reads[1].complete(true)
        drainMain()
        assertTrue("a read with no newer frame applies", model.ui.value.voiceAvailable)

        model.onSocketState(GatewaySocket.State.CLOSED)
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        reads[2].complete(false)
        drainMain()
        assertFalse("a read can turn voice off", model.ui.value.voiceAvailable)
    }

    @Test
    fun anUnknownOrFailedVoiceSettingReadKeepsTheLastAnswer() {
        for (last in listOf(true, false)) {
            val answers = ArrayDeque<() -> Boolean?>(listOf({ throw IOException("down") }, { null }))
            val model = voiceModel(
                state = initialState(ChatState(omo = "ready"), InboxState()).copy(voiceAvailable = last),
                voiceSetting = { answers.removeFirst()() },
            )
            model.onSocketState(GatewaySocket.State.OPEN)
            drainMain()
            assertEquals("a failed read", last, model.ui.value.voiceAvailable)
            model.handleEnvelope(Envelope("voice.updated", "*", "2026-10-13T00:00:00.000Z", buildJsonObject { put("enabled", (!last).toString()) }))
            assertEquals("a frame without a boolean is ignored", last, model.ui.value.voiceAvailable)
            model.handleEnvelope(voiceUpdated(!last))
            model.onSocketState(GatewaySocket.State.CLOSED)
            model.onSocketState(GatewaySocket.State.OPEN)
            drainMain()
            assertEquals("an older gateway's unknown answer keeps the frame's", !last, model.ui.value.voiceAvailable)
            assertTrue(answers.isEmpty())
        }
    }
}

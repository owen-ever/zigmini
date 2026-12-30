package dev.zigmini.app

import dev.zigmini.core.Envelope
import dev.zigmini.core.WorkChatPage
import dev.zigmini.core.WorkChatState
import dev.zigmini.core.WorkMessage
import dev.zigmini.core.WorkSendFailure
import dev.zigmini.core.WorkSendResult
import dev.zigmini.core.WorkStop
import dev.zigmini.core.WorkStopKind
import dev.zigmini.core.workChatCloseFrame
import dev.zigmini.core.workChatOpenFrame
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import java.io.IOException
import java.time.Instant
import java.util.UUID

/**
 * The conversation of a work over the work page (ui/WorkTalkPage.kt): what core [WorkChatState] knows of it, and whether the detail of
 * the same work covers it. On a wide screen the detail stands beside the conversation, and [detail] changes nothing there. [opening]
 * counts how often a conversation was opened: each one starts at its end, while a phone that folds keeps the place in the one it shows.
 */
data class WorkTalk(
    val chat: WorkChatState<Attachment> = WorkChatState(), val detail: Boolean = false, val readingPhotos: Boolean = false, val opening: Int = 0,
) {
    val workId: String? get() = chat.workId

    /** Closed. What was written to each work stays. */
    fun closed(): WorkTalk = WorkTalk(chat.closed(), opening = opening)

    fun opened(id: String): WorkTalk = copy(chat = chat.opened(id), detail = false, opening = if (id == workId) opening else opening + 1)
}

/** The requests of a conversation, on the gateway that is in use now. Each throws an [IOException] when it got no answer that counts. */
internal interface WorkTalkCalls {
    suspend fun older(workId: String, before: String): WorkChatPage
    suspend fun send(message: WorkMessage<Attachment>, images: List<String>): WorkSendResult
    suspend fun stop(workId: String, stop: WorkStop): Boolean
    suspend fun upload(photo: Attachment): String
}

/**
 * Keeps [UiState.talk] with the gateway. Any part of the model may open or close the conversation in the state; [tell] then tells the
 * gateway which work this connection shows. [held] takes the card of a text that the security check keeps, and [stopFailed] says that a
 * stop did not arrive.
 */
internal class WorkTalks(
    private val ui: MutableStateFlow<UiState>,
    private val scope: () -> CoroutineScope,
    private val calls: WorkTalkCalls,
    private val transmit: (String) -> Boolean,
    private val held: (JsonObject) -> Unit,
    private val stopFailed: () -> Unit,
) {
    /** The work that this connection was asked to show. */
    private var asked: String? = null

    /** The names of the photos that are on the gateway already, by their ids: a text that is sent again does not upload them twice. */
    private val uploaded = mutableMapOf<String, String>()

    fun open(id: String) {
        ui.update { it.copy(talk = it.talk.opened(id)) }
        tell()
    }

    fun close() {
        ui.update { it.copy(talk = it.talk.closed()) }
        tell()
    }

    fun tell() {
        val shown = ui.value.talk.workId
        if (shown == asked) return
        asked?.let { transmit(workChatCloseFrame(it)) }
        asked = shown
        shown?.let { transmit(workChatOpenFrame(it)) }
    }

    /** The connection is gone, and with it what it was asked to show. */
    fun lost() {
        asked = null
    }

    /** The first frame of a connection: the gateway does not know yet which work it shows. One that no longer [offers] conversations closes the open one. */
    fun connected(offers: Boolean) {
        asked = null
        ui.update { state ->
            val talk = state.talk
            val id = talk.workId
            state.copy(workTalks = offers, talk = if (!offers) talk.closed() else if (id == null) talk else talk.copy(chat = talk.chat.opened(id)))
        }
        tell()
    }

    fun receive(frame: Envelope) {
        change { it.accepted(frame) }
    }

    fun showDetail(shown: Boolean) = ui.update { it.copy(talk = it.talk.copy(detail = shown)) }

    fun write(text: String) {
        change { it.drafted(it.draft.copy(text = text)) }
    }

    fun addPhotos(photos: List<Attachment>) {
        change { it.drafted(it.draft.copy(photos = (it.draft.photos + photos).take(MAX_ATTACHMENTS))) }
    }

    fun removePhoto(id: String) {
        change { chat -> chat.drafted(chat.draft.copy(photos = chat.draft.photos.filterNot { it.id == id })) }
    }

    fun older() {
        if (!change { it.olderAsked() }) return
        val id = ui.value.talk.workId ?: return
        val before = ui.value.talk.chat.asked ?: return
        scope().launch {
            val page = try {
                calls.older(id, before)
            } catch (_: IOException) {
                null
            }
            change { it.olderAnswered(id, before, page) }
        }
    }

    /** Sends the draft; [reopen] gives an ended work more to do. False: there was nothing to send, and the draft stays. */
    fun send(reopen: Boolean): Boolean {
        val id = UUID.randomUUID().toString()
        if (!change { it.sent(id, Instant.now().toString(), reopen) }) return false
        post(id)
        return true
    }

    fun retry(id: String) {
        change { it.retried(id) }
        post(id)
    }

    fun discard(id: String) {
        change { it.discarded(id) }
    }

    private fun post(id: String) {
        val message = ui.value.talk.chat.messages.firstOrNull { it.id == id } ?: return
        scope().launch {
            val result = deliver(message)
            change { it.answered(id, result) }
            (result as? WorkSendResult.Failed)?.held?.let(held)
        }
    }

    private suspend fun deliver(message: WorkMessage<Attachment>): WorkSendResult {
        val images = try {
            message.photos.map { photo -> uploaded.getOrPut(photo.id) { calls.upload(photo) } }
        } catch (_: IOException) {
            return WorkSendResult.Failed(WorkSendFailure.Picture)
        }
        return try {
            calls.send(message, images)
        } catch (_: IOException) {
            WorkSendResult.Failed(WorkSendFailure.Network)
        }
    }

    fun stop(what: WorkStopKind) {
        val stop = WorkStop(UUID.randomUUID().toString(), what)
        val workId = ui.value.talk.workId ?: return
        if (!change { it.stopAsked(stop.id, what) }) return
        scope().launch {
            val taken = try {
                calls.stop(workId, stop)
            } catch (_: IOException) {
                stopFailed()
                false
            }
            change { it.stopAnswered(stop.id, taken) }
        }
    }

    /** Whether [step] changed anything. */
    private fun change(step: (WorkChatState<Attachment>) -> WorkChatState<Attachment>): Boolean {
        val before = ui.value.talk.chat
        ui.update { it.copy(talk = it.talk.copy(chat = step(it.talk.chat))) }
        return ui.value.talk.chat !== before
    }
}

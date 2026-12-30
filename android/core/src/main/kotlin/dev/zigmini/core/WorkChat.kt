package dev.zigmini.core

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.time.Instant

/*
 * A work's own conversation (gateway src/work-chat.ts and src/work-chat-api.ts): what the gateway sends of it, what the app asks of
 * it, and the state of the one conversation that is open. The rules of the state are the ones of the web page (web/workchat-state.js).
 * There is no socket, clock or id of its own in here: the caller passes in its ids and times, sends what the functions name, and
 * reports the answer of every request, a timeout included.
 */

/** Whether the gateway of this `state.snapshot` opens the conversations of its works. An older or a closed gateway says nothing of them. */
fun workChatOffered(snapshot: JsonElement): Boolean = (snapshot as? JsonObject)?.get("workChat") == JsonPrimitive(true)

/** Where a text of the user is on its way to the work. [Sending] is the app's own word until the gateway has the text. */
enum class WorkDelivery { Sending, Waiting, Sent, Refused, Unknown }

enum class WorkToolStatus { InProgress, Completed, Failed }

enum class WorkNoteKind { Stopped, Error, Compacted }

/** One row of the conversation. A row with an [id] that is already there takes the place of the old one. */
sealed interface WorkChatRow {
    val id: String
    val at: String

    /** [messageId]: the id under which an app or a page sent this text, so each knows its own again. */
    data class User(override val id: String, override val at: String, val text: String, val images: List<String>, val delivery: WorkDelivery, val messageId: String?) : WorkChatRow

    /** What main told the work. */
    data class Instruction(override val id: String, override val at: String, val text: String) : WorkChatRow

    /** [ends]: the work ended its turn with this answer. Without it the work said it on the way, or did not finish it. */
    data class Answer(override val id: String, override val at: String, val itemId: String, val text: String, val ends: Boolean) : WorkChatRow

    /** A step of the work. [lines]: how many lines came out, where [output] is only the start of them. */
    data class Tool(
        override val id: String, override val at: String, val name: String, val summary: String, val status: WorkToolStatus, val output: String?, val lines: Int?,
    ) : WorkChatRow

    data class Note(override val id: String, override val at: String, val kind: WorkNoteKind, val text: String?) : WorkChatRow
}

/** The answer that is being written, and when it began. */
data class WorkChatLive(val itemId: String, val text: String, val at: String)

/**
 * What the gateway says of the work itself. [answering]: a turn of the engine is open. [refusal]: why nothing can be written to it
 * (`folder_missing`), or null. [clearable]: its slot can be emptied.
 */
data class WorkChatWork(
    val id: String, val title: String, val state: WorkItemState, val stateNote: String?, val ended: Boolean, val answering: Boolean,
    val canWrite: Boolean, val refusal: String?, val clearable: Boolean, val updatedAt: String,
)

/** A page of rows, oldest first. [before] names the rows before the first one; null: there are none. */
data class WorkChatPage(val rows: List<WorkChatRow>, val before: String?)

private val DELIVERIES = mapOf("waiting" to WorkDelivery.Waiting, "sent" to WorkDelivery.Sent, "refused" to WorkDelivery.Refused, "unknown" to WorkDelivery.Unknown)
private val TOOL_STATES = mapOf("inProgress" to WorkToolStatus.InProgress, "completed" to WorkToolStatus.Completed, "failed" to WorkToolStatus.Failed)
private val NOTES = mapOf("stopped" to WorkNoteKind.Stopped, "error" to WorkNoteKind.Error, "compacted" to WorkNoteKind.Compacted)

private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

/** Protocol boundary: a row this app cannot read, and a kind of row it does not know, is left out. */
fun workChatRowOf(element: JsonElement?): WorkChatRow? {
    val row = element as? JsonObject ?: return null
    val id = row.text("id") ?: return null
    val at = row.text("at")?.takeIf { runCatching { Instant.parse(it) }.isSuccess } ?: return null
    return when (row.text("type")) {
        "user" -> WorkChatRow.User(
            id, at, row.text("text") ?: return null, (row["images"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.takeIf { name -> name.isString }?.content },
            DELIVERIES[row.text("delivery")] ?: WorkDelivery.Unknown, row.text("messageId"),
        )
        "instruction" -> WorkChatRow.Instruction(id, at, row.text("text") ?: return null)
        "answer" -> WorkChatRow.Answer(id, at, row.text("itemId") ?: id, row.text("text") ?: return null, row.bool("ends") == true)
        "tool" -> WorkChatRow.Tool(
            id, at, row.text("name") ?: return null, row.text("summary").orEmpty(), TOOL_STATES[row.text("status")] ?: return null,
            row.text("output")?.takeIf { it.isNotBlank() }, row.int("lines"),
        )
        "note" -> WorkChatRow.Note(id, at, NOTES[row.text("note")] ?: return null, row.text("text"))
        else -> null
    }
}

fun workChatWorkOf(element: JsonElement?): WorkChatWork? {
    val work = element as? JsonObject ?: return null
    return WorkChatWork(
        id = work.text("id") ?: return null, title = work.text("title") ?: return null, state = WORK_STATES[work.text("state")] ?: WorkItemState.Unknown,
        stateNote = work.text("stateNote")?.takeIf { it.isNotBlank() }, ended = work.bool("ended") == true, answering = work.bool("answering") == true,
        canWrite = work.bool("canWrite") == true, refusal = work.text("refusal"), clearable = work.bool("clearable") == true,
        updatedAt = work.text("updatedAt").orEmpty(),
    )
}

fun workChatPageOf(element: JsonElement?): WorkChatPage? {
    val page = element as? JsonObject ?: return null
    val rows = page["rows"] as? JsonArray ?: return null
    return WorkChatPage(rows.mapNotNull(::workChatRowOf), page.text("before"))
}

private fun workChatLiveOf(element: JsonElement?, at: String): WorkChatLive? {
    val live = element as? JsonObject ?: return null
    return WorkChatLive(live.text("itemId") ?: return null, live.text("text") ?: return null, at)
}

/** The frames that show a work on this socket and take it off again. They answer with `work.chat.page` and with nothing. */
fun workChatOpenFrame(workId: String): String = workChatFrame("work.chat.open", workId)

fun workChatCloseFrame(workId: String): String = workChatFrame("work.chat.close", workId)

private fun workChatFrame(type: String, workId: String): String = buildJsonObject {
    put("type", type)
    put("data", buildJsonObject { put("workId", workId) })
}.toString()

/** Why the gateway does not have a text. [Held]: the security check keeps it, and it goes out from its card. */
enum class WorkSendFailure { Network, Held, FolderMissing, Picture, Error }

enum class WorkStopKind(val wire: String) { Answer("answer"), Work("work") }

/** A text that is being written to a work, with its photos. */
data class WorkDraft<P>(val text: String = "", val photos: List<P> = emptyList()) {
    val empty: Boolean get() = text.isBlank() && photos.isEmpty()
}

/** A text on its way: the gateway has no row of it yet. A failed one stays until the user sends it again or takes it away. */
data class WorkMessage<P>(
    val id: String, val workId: String, val at: String, val text: String, val photos: List<P>, val reopen: Boolean,
    val delivery: WorkDelivery = WorkDelivery.Sending, val failure: WorkSendFailure? = null,
)

/** A stop that is on its way. One that was [taken] stays so until the work says that it is over. */
data class WorkStop(val id: String, val what: WorkStopKind, val taken: Boolean = false)

/**
 * The one conversation that is open, [workId], and what is kept of every work: its draft and its texts on their way. [P] is a photo of
 * the app. [work] is null until the first page is there. What is on screen stays while the connection is lost, until the new page.
 */
data class WorkChatState<P>(
    val workId: String? = null, val work: WorkChatWork? = null, val rows: List<WorkChatRow> = emptyList(), val live: WorkChatLive? = null,
    val before: String? = null,
    /** The cursor of the request for older rows that has no answer yet. */
    val asked: String? = null,
    val stopping: WorkStop? = null,
    val drafts: Map<String, WorkDraft<P>> = emptyMap(),
    val messages: List<WorkMessage<P>> = emptyList(),
    /** The rows that came since the open and before its page; null once the page is there. */
    private val early: List<WorkChatRow>? = null,
    /**
     * When each answer began that this app saw being written, by the gateway's clock. Its finished row has the time of its end; it keeps the
     * time it began with, so nothing over it changes when it is done, as in the main chat.
     */
    private val began: Map<String, String> = emptyMap(),
) {
    val draft: WorkDraft<P> get() = drafts[workId] ?: WorkDraft()

    /** The texts of the open work without a row of the gateway, under its rows. */
    val waiting: List<WorkMessage<P>> get() = messages.filter { it.workId == workId }

    /** The engine's turn stays open while its question waits for the user, and nothing is written then. */
    val answering: Boolean get() = work != null && work.answering && (work.state != WorkItemState.WaitingInput || live != null)
    val canWrite: Boolean get() = work?.canWrite == true
    val canStopAnswer: Boolean get() = answering && stopping == null

    /** It goes further than a stop of the answer, so it stays offered while that one is on its way. */
    val canStopWork: Boolean get() = work != null && !work.ended && stopping?.what != WorkStopKind.Work
    val canReopen: Boolean get() = work != null && work.ended && work.canWrite

    /** [id] is shown, now and again after every new connection; the frame that asks for it is [workChatOpenFrame]. */
    fun opened(id: String): WorkChatState<P> = (if (id == workId) this else closed().copy(workId = id)).copy(asked = null, early = emptyList())

    /** Nothing is shown. The drafts and the texts on their way stay what they are. */
    fun closed(): WorkChatState<P> = WorkChatState(drafts = drafts, messages = messages)

    /** Any frame of the socket; a frame that says nothing of the open work changes nothing. */
    fun accepted(frame: Envelope): WorkChatState<P> {
        if (workId == null || frame.conv != "work:$workId") return this
        return when (frame.type) {
            "work.chat.page" -> paged(frame.obj, frame.ts)
            "work.chat.row" -> workChatRowOf(frame.obj["row"])?.let { row -> with(row).copy(early = early?.plus(row)) } ?: this
            "work.chat.delta" -> {
                val itemId = frame.str("itemId") ?: return this
                val delta = frame.str("delta") ?: return this
                if (finished(itemId)) this else writing(WorkChatLive(itemId, if (live?.itemId == itemId) live.text + delta else delta, frame.ts))
            }
            "work.chat.work" -> workChatWorkOf(frame.obj["work"])?.let(::toldOf) ?: this
            else -> this
        }
    }

    private fun finished(itemId: String): Boolean = rows.any { it is WorkChatRow.Answer && it.itemId == itemId }

    private fun toldOf(next: WorkChatWork): WorkChatState<P> {
        val over = when (stopping?.what) {
            null -> false
            WorkStopKind.Answer -> !next.answering
            WorkStopKind.Work -> next.ended
        }
        return copy(work = next, stopping = if (over) null else stopping)
    }

    /** The gateway has these texts: its rows stand for them, whatever this app knew of their way. */
    private fun without(taken: List<WorkChatRow>): List<WorkMessage<P>> {
        val ids = taken.mapNotNullTo(HashSet()) { (it as? WorkChatRow.User)?.messageId }
        return if (ids.isEmpty()) messages else messages.filterNot { it.id in ids }
    }

    /** [next] is being written; its time is that of its first piece. */
    private fun writing(next: WorkChatLive): WorkChatState<P> {
        val at = began[next.itemId] ?: next.at
        return copy(live = next.copy(at = at), began = began + (next.itemId to at))
    }

    private fun timed(row: WorkChatRow): WorkChatRow = if (row is WorkChatRow.Answer) row.copy(at = began[row.itemId] ?: row.at) else row

    private fun with(row: WorkChatRow): WorkChatState<P> {
        val known = rows.indexOfFirst { it.id == row.id }
        val next = rows.toMutableList()
        if (known >= 0) {
            next[known] = timed(row)
        } else {
            // A new row nearly always goes to the end, so the search starts there. It goes by the row's own time: a text the user sent while
            // the answer was written stays above it.
            val at = Instant.parse(row.at)
            next.add(next.indexOfLast { Instant.parse(it.at) <= at } + 1, timed(row))
        }
        return copy(rows = next, live = live.takeUnless { row is WorkChatRow.Answer && row.itemId == it?.itemId }, messages = without(listOf(row)))
    }

    private fun paged(data: JsonObject, ts: String): WorkChatState<P> {
        val page = workChatPageOf(data) ?: return this
        val told = workChatWorkOf(data["work"]) ?: return this
        val answer = workChatLiveOf(data["live"], ts)
        val first = (if (answer == null) copy(live = null) else writing(answer)).copy(
            rows = page.rows.map(::timed), before = page.before, asked = null, messages = without(page.rows), early = null,
            // The page is the whole truth after a missed frame: a stop that was taken and changed nothing may be asked for again.
            stopping = stopping?.takeUnless { it.taken },
        )
        // Every change is also sent as a row, so a row that overtook the page is at least as new as the page's copy of it.
        val caught = early.orEmpty().fold(first) { state, row -> state.with(row) }
        return caught.copy(live = caught.live?.takeUnless { caught.finished(it.itemId) }).toldOf(told)
    }

    /** Asks for the rows before the first one; the same state where there are none or a request is on its way. */
    fun olderAsked(): WorkChatState<P> = if (before == null || asked != null) this else copy(asked = before)

    /** The answer to the request for the rows before [cursor] of work [id], null when it failed. One that a new page or another work overtook is dropped. */
    fun olderAnswered(id: String, cursor: String, page: WorkChatPage?): WorkChatState<P> {
        if (id != workId || cursor != asked) return this
        if (page == null) return copy(asked = null)
        val known = rows.mapTo(HashSet()) { it.id }
        return copy(rows = page.rows.filterNot { it.id in known } + rows, before = page.before, asked = null)
    }

    fun drafted(next: WorkDraft<P>): WorkChatState<P> = if (workId == null) this else copy(drafts = drafts + (workId to next))

    /** Turns the draft into a text on its way with [id]; the same state when it is empty or the work cannot be written to. */
    fun sent(id: String, at: String, reopen: Boolean): WorkChatState<P> {
        val open = work ?: return this
        if (!open.canWrite || draft.empty) return this
        return copy(messages = messages + WorkMessage(id, open.id, at, draft.text.trim(), draft.photos, reopen && open.ended), drafts = drafts - open.id)
    }

    /** What became of a posted text, whichever work is open now. A text whose row overtook the answer is gone already. */
    fun answered(id: String, result: WorkSendResult): WorkChatState<P> = changed(id) {
        when (result) {
            is WorkSendResult.Taken -> it.copy(delivery = result.delivery)
            is WorkSendResult.Failed -> it.copy(failure = result.failure)
        }
    }

    /** The user's own "send again" of a failed text: the same id, which the gateway stores only once. */
    fun retried(id: String): WorkChatState<P> = changed(id) { it.copy(failure = null) }

    fun discarded(id: String): WorkChatState<P> = copy(messages = messages.filterNot { it.id == id })

    private fun changed(id: String, change: (WorkMessage<P>) -> WorkMessage<P>): WorkChatState<P> = copy(messages = messages.map { if (it.id == id) change(it) else it })

    /** Asks for a stop with [id]; the same state where it is not offered, for example on a second press. */
    fun stopAsked(id: String, what: WorkStopKind): WorkChatState<P> {
        val offered = if (what == WorkStopKind.Answer) canStopAnswer else canStopWork
        return if (offered) copy(stopping = WorkStop(id, what)) else this
    }

    fun stopAnswered(id: String, taken: Boolean): WorkChatState<P> = when {
        stopping?.id != id -> this
        taken -> copy(stopping = stopping.copy(taken = true))
        else -> copy(stopping = null)
    }
}

sealed interface WorkSendResult {
    data class Taken(val delivery: WorkDelivery) : WorkSendResult

    /** [held]: the card of the security check that keeps the text, when the gateway sent it. */
    data class Failed(val failure: WorkSendFailure, val held: JsonObject? = null) : WorkSendResult
}

/** The gateway's answer to a posted text. */
fun workSendResultOf(status: Int, body: JsonElement?): WorkSendResult {
    val json = body as? JsonObject
    return when {
        status in 200..299 -> WorkSendResult.Taken(DELIVERIES[json?.text("delivery")] ?: WorkDelivery.Unknown)
        status == 422 -> WorkSendResult.Failed(WorkSendFailure.Held, json?.get("held") as? JsonObject)
        json?.text("error") == "folder_missing" -> WorkSendResult.Failed(WorkSendFailure.FolderMissing)
        else -> WorkSendResult.Failed(WorkSendFailure.Error)
    }
}

private val JSON_BODY = "application/json".toMediaType()

private fun GatewayApi.workChatRequest(workId: String, action: String?, before: String? = null): Request.Builder {
    val url = base.newBuilder().addPathSegments("api/works").addPathSegment(workId).addPathSegment("chat")
        .apply { action?.let(::addPathSegment); before?.let { addQueryParameter("before", it) } }.build()
    return Request.Builder().url(url).header("User-Agent", userAgent).apply { authHeaders().forEach { (name, value) -> header(name, value) } }
}

/** `GET /api/works/:id/chat?before=`: the rows before [before]. */
fun GatewayApi.workChatOlder(workId: String, before: String): WorkChatPage = http.newCall(workChatRequest(workId, null, before).get().build()).execute().use { res ->
    val json = runCatching { GatewayJson.parseToJsonElement(res.body?.string().orEmpty()) }.getOrNull()
    if (!res.isSuccessful) throw GatewayException(res.code, (json as? JsonObject)?.str("error") ?: "http_${res.code}")
    workChatPageOf(json) ?: throw GatewayException(res.code, "malformed_work_chat")
}

/** `POST /api/works/:id/chat/messages`: [images] are the names of the uploaded photos. A refusal is an answer; only a lost connection throws. */
fun <P> GatewayApi.sendWorkMessage(message: WorkMessage<P>, images: List<String>): WorkSendResult {
    val body = buildJsonObject {
        put("id", message.id)
        put("text", message.text)
        if (images.isNotEmpty()) put("images", buildJsonArray { images.forEach { add(JsonPrimitive(it)) } })
        if (message.reopen) put("reopen", true)
    }
    return http.newCall(workChatRequest(message.workId, "messages").post(body.toString().toRequestBody(JSON_BODY)).build()).execute().use { res ->
        workSendResultOf(res.code, runCatching { GatewayJson.parseToJsonElement(res.body?.string().orEmpty()) }.getOrNull())
    }
}

/** `POST /api/works/:id/chat/stop`: whether the gateway took the stop. 409 says that nothing was left to stop, which the next frame of the work shows. */
fun GatewayApi.stopWorkChat(workId: String, stop: WorkStop): Boolean {
    val body = buildJsonObject { put("id", stop.id); put("what", stop.what.wire) }
    return http.newCall(workChatRequest(workId, "stop").post(body.toString().toRequestBody(JSON_BODY)).build()).execute().use { res ->
        if (!res.isSuccessful && res.code != 409) throw GatewayException(res.code, "http_${res.code}")
        res.isSuccessful
    }
}

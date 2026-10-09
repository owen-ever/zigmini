package dev.zigmini.core

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull

const val MAX_REFERENCES = 4

/** The server's stored message snapshot; the client sends only [seq]. */
data class MessageReference(val seq: Long, val role: String, val text: String, val images: List<String> = emptyList()) {
    val preview: String get() = listOfNotNull(
        text.takeIf { it.isNotBlank() },
        images.takeIf { it.isNotEmpty() }?.let { "[이미지 ${it.size}장]" },
    ).joinToString(" ")
}

fun ChatItem.reference(): MessageReference? = when (this) {
    is ChatItem.User -> sourceSeq?.takeIf { text.isNotBlank() || images.isNotEmpty() }?.let { MessageReference(it, "user", text, images) }
    is ChatItem.Bot -> sourceSeq?.takeIf { !streaming && text.isNotBlank() }?.let { MessageReference(it, "assistant", text) }
    else -> null
}

private fun JsonObject.referenceSnapshots(): List<MessageReference> =
    (this["references"] as? JsonArray)?.mapNotNull { element ->
        val o = element as? JsonObject ?: return@mapNotNull null
        val seq = (o["seq"] as? JsonPrimitive)?.longOrNull ?: return@mapNotNull null
        val role = o.str("role")?.takeIf { it == "user" || it == "assistant" } ?: return@mapNotNull null
        MessageReference(seq, role, o.str("text").orEmpty(),
            (o["images"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty())
    }.orEmpty()

sealed interface ChatItem {
    val key: String

    /** [images] are uploaded file names, served at `<server>/api/media/<name>`. */
    data class User(override val key: String, val ts: String, val text: String, val voice: Boolean, val images: List<String> = emptyList(), val sourceSeq: Long? = null, val references: List<MessageReference> = emptyList()) : ChatItem
    /** [precomment] marks main's one-line notice before longer work; it is shown lighter and is never the answer. */
    data class Bot(override val key: String, val ts: String, val text: String, val streaming: Boolean, val sourceSeq: Long? = null, val precomment: Boolean = false) : ChatItem
    data class System(override val key: String, val text: String, val error: Boolean) : ChatItem
    data class Action(override val key: String, val ts: String, val request: ActionRequest, val resolved: String?) : ChatItem
}

/** What the chat screen shows for one conversation, rebuilt from `history` and updated by live frames. */
data class ChatState(
    val conv: String = MAIN_CONV,
    val items: List<ChatItem> = emptyList(),
    val running: Boolean = false,
    val omo: String = "disconnected",
    val lastAnswer: String? = null,
    private val seq: Int = 0,
) {
    val pendingActions: List<ChatItem.Action> get() = items.filterIsInstance<ChatItem.Action>().filter { it.resolved == null }

    fun withHistory(events: List<Envelope>): ChatState {
        var s = ChatState(conv = conv, omo = omo)
        for (e in events) s = s.apply(e, fromHistory = true)
        return s.copy(items = s.items.map { if (it is ChatItem.Bot && it.streaming) it.copy(streaming = false) else it })
    }

    /** Rebuilds from [events] (an older page plus everything loaded so far), keeping an answer that is still streaming. */
    fun rebuiltFrom(events: List<Envelope>): ChatState {
        val fresh = withHistory(events)
        val keys = fresh.items.mapTo(HashSet()) { it.key }
        val streaming = items.filter { it is ChatItem.Bot && it.streaming && it.key !in keys }
        return fresh.copy(items = fresh.items + streaming, running = running, lastAnswer = lastAnswer ?: fresh.lastAnswer)
    }

    fun apply(e: Envelope, fromHistory: Boolean = false): ChatState {
        val key = { prefix: String -> e.seq?.let { "$prefix$it" } ?: nextKey(prefix) }
        if (e.type == "omo.status") return copy(omo = e.str("status") ?: omo)
        if (e.type == "state.snapshot") return copy(omo = e.str("omo") ?: omo)
        if (e.conv != conv) return this
        val d = e.obj
        return when (e.type) {
            "message.user" -> {
                val images = (d["images"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull?.takeIf(String::isNotBlank) }.orEmpty()
                add(ChatItem.User(key("u"), e.ts, d.str("text").orEmpty(), d.str("trust") == "owner-voice", images, e.seq, d.referenceSnapshots()))
            }
            "message.delta" -> {
                val id = d.str("itemId") ?: return this
                val delta = d.str("delta").orEmpty()
                val existing = items.indexOfFirst { it is ChatItem.Bot && it.key == id }
                if (existing < 0) add(ChatItem.Bot(id, e.ts, delta, streaming = true))
                else replace(existing) { (it as ChatItem.Bot).copy(text = it.text + delta) }
            }
            "message.final" -> {
                val id = d.str("itemId") ?: key("b")
                val text = d.str("text").orEmpty()
                val existing = items.indexOfFirst { it is ChatItem.Bot && it.key == id }
                val next = if (existing < 0) add(ChatItem.Bot(id, e.ts, text, streaming = false, sourceSeq = e.seq))
                else replace(existing) { (it as ChatItem.Bot).copy(text = text, streaming = false, sourceSeq = e.seq) }
                next.copy(lastAnswer = text)
            }
            "message.precomment" -> add(ChatItem.Bot(key("p"), e.ts, d.str("text").orEmpty(), streaming = false, precomment = true))
            "action.request" -> {
                val request = runCatching { GatewayJson.decodeFromJsonElement(ActionRequest.serializer(), d) }.getOrNull() ?: return this
                if (items.any { it is ChatItem.Action && it.key == request.actionId }) this
                else add(ChatItem.Action(request.actionId, e.ts, request, resolved = null))
            }
            "action.resolved" -> {
                val id = d.str("actionId") ?: return this
                val index = items.indexOfFirst { it is ChatItem.Action && it.key == id }
                if (index < 0) this else replace(index) { (it as ChatItem.Action).copy(resolved = resolvedLabel(d)) }
            }
            "turn.started" -> copy(running = true)
            "turn.completed" -> copy(running = false, items = items.map { if (it is ChatItem.Bot && it.streaming) it.copy(streaming = false) else it })
            "notice" -> add(ChatItem.System(key("n"), "알림: ${d.str("message").orEmpty()}", error = d.str("level") == "error"))
            "error" -> add(ChatItem.System(key("x"), "오류: ${d.str("message").orEmpty()}", error = true))
            else -> this
        }
    }

    private fun nextKey(prefix: String) = "$prefix-l$seq"

    private fun add(item: ChatItem) = copy(items = items + item, seq = seq + 1)

    private fun replace(index: Int, f: (ChatItem) -> ChatItem) = copy(items = items.toMutableList().also { it[index] = f(it[index]) })
}

private val OPTION_LABELS = mapOf("Allow once" to "승인", "Allow always" to "항상 승인", "Deny" to "거절", "Deny with feedback" to "이유와 함께 거절")

fun optionLabel(option: String): String = OPTION_LABELS[option] ?: option

/** Same wording as the web card footer (web/app.js markResolved). */
fun resolvedLabel(resolution: JsonObject): String {
    val a = resolution.obj("answer")
    val by = resolution.str("by")
    val label = when (a.str("kind")) {
        "value" -> "선택: ${optionLabel(a.str("value").orEmpty())}"
        "confirm" -> if (a.bool("confirmed") == true) "예" else "아니오"
        "question" -> if (by == "user") {
            val parts = a.obj("answers").values.mapNotNull { v ->
                val o = v as? JsonObject ?: return@mapNotNull null
                val selected = (o["selected"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty()
                (selected + listOfNotNull(o.str("text")?.takeIf { it.isNotBlank() })).joinToString(", ").takeIf { it.isNotEmpty() }
            } + listOfNotNull(a.str("comment")?.takeIf { it.isNotBlank() })
            "답변: ${parts.joinToString(" / ").ifEmpty { "(없음)" }}"
        } else "취소됨"
        else -> "취소됨"
    }
    val suffix = when (by) {
        "timeout" -> " (기한 만료)"
        "cancelled" -> " (자동 취소)"
        else -> ""
    }
    val reason = a.str("reason")?.takeIf { it.isNotBlank() }?.let { " · $it" }.orEmpty()
    return label + suffix + reason
}

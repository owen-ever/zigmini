package dev.zigmini.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull
import dev.zigmini.core.strings.ChatStrings

const val MAX_REFERENCES = 4

/** The server's stored message snapshot; the client sends only [seq]. */
@Serializable
data class MessageReference(val seq: Long, val role: String, val text: String, val images: List<String> = emptyList(), val documents: List<MessageDocument> = emptyList()) {
    val preview: String get() = preview(UiLanguage.EN)

    fun preview(lang: UiLanguage): String = listOfNotNull(
        text.takeIf { it.isNotBlank() },
        images.takeIf { it.isNotEmpty() }?.let {
            if (it.size == 1) I18n.t(ChatStrings, "chat.image.one", lang)
            else I18n.t(ChatStrings, "chat.image.many", lang, "count" to it.size.toString())
        },
        documents.takeIf { it.isNotEmpty() }?.joinToString { it.name },
    ).joinToString(" ")
}

fun ChatItem.reference(): MessageReference? = when (this) {
    is ChatItem.User -> sourceSeq?.takeIf { text.isNotBlank() || images.isNotEmpty() || documents.isNotEmpty() }?.let { MessageReference(it, "user", text, images, documents) }
    is ChatItem.Bot -> sourceSeq?.takeIf { !streaming && !precomment && text.isNotBlank() }?.let { MessageReference(it, "assistant", text) }
    else -> null
}

/**
 * Bug 91: a confirmation-inbox command to main (ZGW_DECISION_COMMAND: recheck, answer, cancel) is stored as a user
 * message that carries `decision_operation`. It is internal and never shown as the user's chat message.
 */
val Envelope.isDecisionCommand: Boolean get() = type == "message.user" && obj.containsKey("decision_operation")

private fun JsonObject.referenceSnapshots(): List<MessageReference> =
    (this["references"] as? JsonArray)?.mapNotNull { element ->
        val o = element as? JsonObject ?: return@mapNotNull null
        val seq = (o["seq"] as? JsonPrimitive)?.longOrNull ?: return@mapNotNull null
        val role = o.str("role")?.takeIf { it == "user" || it == "assistant" } ?: return@mapNotNull null
        MessageReference(seq, role, o.str("text").orEmpty(),
            (o["images"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty(), messageDocuments(o))
    }.orEmpty()

sealed interface ChatItem {
    val key: String

    /**
     * [images] are uploaded file names, served at `<server>/api/media/<name>`. [mode] is the send mode stored with the
     * message (`mode`, [sendModeOf], improvement 696); a plain send has none, and neither has a skill command the user typed.
     */
    data class User(override val key: String, val ts: String, val text: String, val voice: Boolean, val images: List<String> = emptyList(), val sourceSeq: Long? = null, val references: List<MessageReference> = emptyList(), val documents: List<MessageDocument> = emptyList(), val mode: SendMode? = null) : ChatItem
    /**
     * [precomment] marks main's one-line notice before longer work; it is shown lighter and is never the answer. [stats] are
     * the completed answer's statistics (improvement 183), shown apart from [text] and never part of it.
     */
    data class Bot(override val key: String, val ts: String, val text: String, val streaming: Boolean, val sourceSeq: Long? = null, val precomment: Boolean = false, val stats: TurnStats? = null) : ChatItem
    data class System(override val key: String, val text: String, val error: Boolean, val ts: String? = null) : ChatItem
    data class Action(override val key: String, val ts: String, val request: ActionRequest, val resolved: String?) : ChatItem
    /** Improvement 165: a message held by the security check; [values] come from the gateway only, never from the engine. */
    data class Held(override val key: String, val source: String, val values: List<HeldValue>, val resolved: String?) : ChatItem
}

data class HeldValue(val label: String, val value: String, val line: Int, val column: Int)

/** Same wording as the web card (web/app.js markHeld). */
fun heldOutcomeLabel(outcome: String?, lang: UiLanguage = UiLanguage.EN): String = I18n.t(
    ChatStrings,
    when (outcome) {
        "sent" -> "chat.held.sent"
        "lost" -> "chat.held.lost"
        else -> "chat.held.dropped"
    },
    lang,
)

private val SKILL_MISSING_SDK = Regex("skill_missing_sdk:(.+)")

/**
 * F4-B3: what a notice row says. An agent warning whose code the app explains (`skill_missing_sdk:<name>`, the web's
 * agents.warning.skillMissingSdk) is said in plain words; any other notice keeps its own message.
 */
fun noticeText(d: JsonObject, lang: UiLanguage = UiLanguage.EN): String {
    val sdk = d.str("code")?.takeIf { d.str("kind") == "agent-warning" }?.let { SKILL_MISSING_SDK.matchEntire(it) }
    val message = sdk?.let { I18n.t(ChatStrings, "chat.agentWarning.skillMissingSdk", lang, "name" to it.groupValues[1]) } ?: d.str("message").orEmpty()
    return I18n.t(ChatStrings, "chat.notice", lang, "message" to message)
}

/**
 * Bug 82: where a row of place [order] goes in [orders] (each row's place, in list order; null is a streaming answer without
 * a seq yet, which stays at the tail). Rows stay sorted, so the scan starts at the tail and a tie goes after the earlier row.
 */
fun chatOrderIndex(orders: List<Long?>, order: Long): Int {
    var i = orders.size
    while (i > 0) {
        val placed = orders[i - 1]
        if (placed != null && placed <= order) return i
        i--
    }
    return 0
}

/**
 * What the chat screen shows for one conversation, rebuilt from `history` and updated by live frames. Rows follow the
 * gateway's seq order (bug 82): a stored event's row sits at its seq, a seq-less row after the newest seq applied so far,
 * and a streaming answer stays last until its `message.final` gives it a seq. A seq applied once is never applied again.
 */
data class ChatState(
    val conv: String = MAIN_CONV,
    val items: List<ChatItem> = emptyList(),
    val running: Boolean = false,
    val omo: String = "disconnected",
    val lastAnswer: String? = null,
    private val seq: Int = 0,
    private val orders: Map<String, Long> = emptyMap(),
    private val applied: Set<Long> = emptySet(),
    private val lastSeq: Long = 0,
    private val lastAnswerSeq: Long = 0,
    /** `message.stats` that came before their answer's `message.final`, by item id. */
    private val pendingStats: Map<String, MessageStats> = emptyMap(),
    /** The UI language of the labels the reducer writes into rows (held outcomes, resolved answers, notices). */
    val lang: UiLanguage = UiLanguage.EN,
) {
    val pendingActions: List<ChatItem.Action> get() = items.filterIsInstance<ChatItem.Action>().filter { it.resolved == null }

    fun withHistory(events: List<Envelope>): ChatState {
        var s = ChatState(conv = conv, omo = omo, lang = lang)
        for (e in events) s = s.apply(e, fromHistory = true)
        return s.copy(items = s.items.map { if (it is ChatItem.Bot && it.streaming) it.copy(streaming = false) else it })
    }

    /**
     * Rebuilds from [events] (an older page plus everything loaded so far), keeping an answer that is still streaming. An answer that was
     * seen being written keeps the time it began with; its stored event has the time of its end.
     */
    fun rebuiltFrom(events: List<Envelope>): ChatState {
        val began = items.filterIsInstance<ChatItem.Bot>().associate { it.key to it.ts }
        val stored = withHistory(events)
        val fresh = stored.copy(items = stored.items.map { if (it is ChatItem.Bot) it.copy(ts = began[it.key] ?: it.ts) else it })
        val keys = fresh.items.mapTo(HashSet()) { it.key }
        val streaming = items.filter { it is ChatItem.Bot && it.streaming && it.key !in keys }
        return fresh.copy(
            items = fresh.items + streaming, running = running,
            lastAnswer = lastAnswer ?: fresh.lastAnswer, lastAnswerSeq = if (lastAnswer != null) lastAnswerSeq else fresh.lastAnswerSeq,
        )
    }

    /**
     * Bug 880: [live] is all the gateway has sent of the answer that is being written, so it takes the place of the pieces this screen
     * has and never follows them. [before] is the chat as it was before the page: a row seen there keeps the time it began with.
     */
    fun writing(live: LiveAnswer?, before: ChatState): ChatState {
        if (live == null) return this
        val seen = before.items.firstOrNull { it.key == live.itemId } as? ChatItem.Bot
        val row = ChatItem.Bot(live.itemId, seen?.ts ?: live.at, live.text, streaming = true)
        return copy(items = items.filterNot { it.key == live.itemId } + row)
    }

    fun apply(e: Envelope, fromHistory: Boolean = false): ChatState {
        if (e.type == "omo.status") return copy(omo = e.str("status") ?: omo)
        if (e.type == "state.snapshot") return copy(omo = e.str("omo") ?: omo)
        if (e.conv != conv) return this
        val stored = e.seq ?: return applyFrame(e)
        if (stored in applied) return this
        val next = applyFrame(e)
        return next.copy(applied = next.applied + stored, lastSeq = maxOf(next.lastSeq, stored))
    }

    private fun applyFrame(e: Envelope): ChatState {
        val key = { prefix: String -> e.seq?.let { "$prefix$it" } ?: nextKey(prefix) }
        val d = e.obj
        return when (e.type) {
            "message.user" -> {
                if (e.isDecisionCommand) return this
                val images = (d["images"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull?.takeIf(String::isNotBlank) }.orEmpty()
                val documents = messageDocuments(d)
                val text = if (d["attachmentFallback"] == JsonPrimitive(true) && documents.isNotEmpty()) "" else d.str("text").orEmpty()
                add(ChatItem.User(key("u"), e.ts, text, d.str("trust") == "owner-voice", images, e.seq, d.referenceSnapshots(), documents, sendModeOf(d.str("mode"))), e.seq)
            }
            "message.delta" -> {
                val id = d.str("itemId") ?: return this
                val delta = d.str("delta").orEmpty()
                // Keys are unique; the streaming answer is last, so the search from the end stops at once (bug 119).
                val existing = items.indexOfLast { it is ChatItem.Bot && it.key == id }
                if (existing < 0) copy(items = items + ChatItem.Bot(id, e.ts, delta, streaming = true), seq = seq + 1)
                else replace(existing) { (it as ChatItem.Bot).copy(text = it.text + delta) }
            }
            "message.final" -> {
                val id = d.str("itemId") ?: key("b")
                val text = d.str("text").orEmpty()
                val stats = statsForFinal(pendingStats[id], e.seq)
                val base = if (stats == null) this else copy(pendingStats = pendingStats - id)
                val existing = base.items.indexOfFirst { it is ChatItem.Bot && it.key == id }
                val next = if (existing < 0) base.add(ChatItem.Bot(id, e.ts, text, streaming = false, sourceSeq = e.seq, stats = stats), e.seq)
                else {
                    // The streaming row leaves the tail for its seq place, above anything stored after it.
                    val row = (base.items[existing] as ChatItem.Bot).copy(text = text, streaming = false, sourceSeq = e.seq, stats = stats)
                    base.copy(items = base.items.filterIndexed { i, _ -> i != existing }, orders = base.orders - id).add(row, e.seq)
                }
                // A missed older final that arrives late (bug 82) is shown but does not replace the newest answer.
                val finalSeq = e.seq
                if (finalSeq == null || finalSeq >= lastAnswerSeq) next.copy(lastAnswer = text, lastAnswerSeq = finalSeq ?: lastAnswerSeq) else next
            }
            // Improvement 183: only the matching completed answer takes the statistics; early ones wait for its final.
            "message.stats" -> {
                val stats = e.messageStats() ?: return this
                val index = statsTargetIndex(items, stats)
                if (index >= 0) replace(index) { (it as ChatItem.Bot).copy(stats = stats.stats) }
                else copy(pendingStats = pendingStats + (stats.itemId to stats))
            }
            "message.precomment" -> add(ChatItem.Bot(key("p"), e.ts, d.str("text").orEmpty(), streaming = false, sourceSeq = e.seq, precomment = true), e.seq)
            "action.request" -> {
                val request = runCatching { GatewayJson.decodeFromJsonElement(ActionRequest.serializer(), d) }.getOrNull() ?: return this
                if (items.any { it is ChatItem.Action && it.key == request.actionId }) this
                else add(ChatItem.Action(request.actionId, e.ts, request, resolved = null), e.seq)
            }
            "action.resolved" -> {
                val id = d.str("actionId") ?: return this
                val index = items.indexOfFirst { it is ChatItem.Action && it.key == id }
                if (index < 0) this else replace(index) { (it as ChatItem.Action).copy(resolved = resolvedLabel(d, lang)) }
            }
            "security-check.held" -> {
                val id = d.str("id") ?: return this
                if (items.any { it is ChatItem.Held && it.key == id }) return this
                val values = (d["occurrences"] as? JsonArray).orEmpty().mapNotNull { v ->
                    val o = v as? JsonObject ?: return@mapNotNull null
                    HeldValue(o.str("label").orEmpty(), o.str("value").orEmpty(), o.int("line") ?: 0, o.int("column") ?: 0)
                }
                add(ChatItem.Held(id, d.str("source") ?: "message", values, resolved = null), e.seq)
            }
            "security-check.resolved" -> markHeld(d.str("id") ?: return this, d.str("outcome"))
            "turn.started" -> copy(running = true)
            // An answer that never got its message.final stops floating last and keeps this place.
            "turn.completed" -> copy(
                running = false,
                items = items.map { if (it is ChatItem.Bot && it.streaming) it.copy(streaming = false) else it },
                orders = orders + items.filter { it.key !in orders }.associate { it.key to (e.seq ?: lastSeq) },
            )
            "notice" -> add(ChatItem.System(key("n"), noticeText(d, lang), error = d.str("level") == "error", ts = e.ts), e.seq)
            "error" -> add(ChatItem.System(key("x"), I18n.t(ChatStrings, "chat.error", lang, "message" to d.str("message").orEmpty()), error = true, ts = e.ts), e.seq)
            else -> this
        }
    }

    fun markHeld(id: String, outcome: String?): ChatState {
        val index = items.indexOfFirst { it is ChatItem.Held && it.key == id }
        return if (index < 0) this else replace(index) { (it as ChatItem.Held).copy(resolved = heldOutcomeLabel(outcome, lang)) }
    }

    private fun nextKey(prefix: String) = "$prefix-l$seq"

    /** Inserts [item] at [order] (a stored event's seq), or after the newest applied seq when the event has none. */
    private fun add(item: ChatItem, order: Long?): ChatState {
        val place = order ?: lastSeq
        // Only a streaming answer floats at the tail; a row without a place otherwise counts as the oldest.
        val index = chatOrderIndex(items.map { orders[it.key] ?: if (it is ChatItem.Bot && it.streaming) null else Long.MIN_VALUE }, place)
        return copy(items = items.toMutableList().also { it.add(index, item) }, orders = orders + (item.key to place), seq = seq + 1)
    }

    private fun replace(index: Int, f: (ChatItem) -> ChatItem) = copy(items = items.toMutableList().also { it[index] = f(it[index]) })
}

fun optionLabel(option: String, lang: UiLanguage = UiLanguage.EN): String =
    "chat.option.$option".let { key -> if (key in ChatStrings) I18n.t(ChatStrings, key, lang) else option }

/** Same wording as the web card footer (web/app.js markResolved). */
fun resolvedLabel(resolution: JsonObject, lang: UiLanguage = UiLanguage.EN): String {
    val a = resolution.obj("answer")
    val by = resolution.str("by")
    val label = when (a.str("kind")) {
        "value" -> I18n.t(ChatStrings, "chat.resolved.value", lang, "value" to optionLabel(a.str("value").orEmpty(), lang))
        "confirm" -> I18n.t(ChatStrings, if (a.bool("confirmed") == true) "chat.resolved.yes" else "chat.resolved.no", lang)
        "question" -> if (by == "user") {
            val parts = a.obj("answers").values.mapNotNull { v ->
                val o = v as? JsonObject ?: return@mapNotNull null
                val selected = (o["selected"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty()
                (selected + listOfNotNull(o.str("text")?.takeIf { it.isNotBlank() })).joinToString(", ").takeIf { it.isNotEmpty() }
            } + listOfNotNull(a.str("comment")?.takeIf { it.isNotBlank() })
            I18n.t(ChatStrings, "chat.resolved.answer", lang, "answer" to parts.joinToString(" / ").ifEmpty { I18n.t(ChatStrings, "chat.resolved.none", lang) })
        } else I18n.t(ChatStrings, "chat.resolved.cancelled", lang)
        else -> I18n.t(ChatStrings, "chat.resolved.cancelled", lang)
    }
    val suffix = when (by) {
        "timeout" -> I18n.t(ChatStrings, "chat.resolved.timeout", lang)
        "cancelled" -> I18n.t(ChatStrings, "chat.resolved.autoCancelled", lang)
        else -> ""
    }
    val reason = a.str("reason")?.takeIf { it.isNotBlank() }?.let { " · $it" }.orEmpty()
    return label + suffix + reason
}

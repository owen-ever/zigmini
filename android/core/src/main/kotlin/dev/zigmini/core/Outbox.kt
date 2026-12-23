package dev.zigmini.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.Transient
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Where a sent text stands: on its way, refused by the gateway, or lost from sight with a gateway that sends no receipts. */
enum class OutboxState { Sending, Failed, Unknown }

/**
 * A text that left the composer and is not confirmed yet. [id] is its `submissionId`, made once and kept on every resend:
 * the gateway stores one message per id, so only a resend with the same id is safe. [sentOn] is the connection
 * ([Outbox.connection]) it last went out on, null while it never did; it belongs to the running app and is not saved. A
 * saved copy without a [state] is a text on its way.
 */
@Serializable
data class OutboxEntry(
    val id: String,
    val conv: String,
    val text: String,
    val images: List<String>,
    val references: List<MessageReference>,
    val mode: SendMode?,
    val createdAt: Long,
    val state: OutboxState = OutboxState.Sending,
    @Transient val sentOn: Long? = null,
)

/**
 * The texts one gateway has not confirmed yet (bug 717), in the order they go out. WebSocket.send only says that the phone
 * took the text, so a text stays here until the gateway's `input.receipt` or its stored `message.user` names its id.
 *
 * [waiting]: no `state.snapshot` of the current connection yet (or no connection), so nothing goes out and a new text
 * waits behind the older ones. [receipts]: that snapshot answered `textReceipts`. With neither, a text is sent as before
 * bug 717 and never enters the outbox.
 */
data class Outbox(
    val entries: List<OutboxEntry> = emptyList(),
    val connection: Long = 0,
    val waiting: Boolean = false,
    val receipts: Boolean = false,
)

/** Whether a new text enters the outbox instead of going out unconfirmed. */
fun Outbox.queues(): Boolean = waiting || receipts

/** A new connection opened; what it can do is known at its snapshot. */
fun Outbox.opened(): Outbox = copy(connection = connection + 1, waiting = true, receipts = false)

/** The connection is gone or being made. */
fun Outbox.offline(): Outbox = copy(waiting = true, receipts = false)

/** The oldest entry that has not gone out on this connection; null when nothing may be sent now. */
fun Outbox.nextToSend(): OutboxEntry? =
    entries.firstOrNull { !waiting && it.state == OutboxState.Sending && it.sentOn != connection }

/** [entry] as the current connection takes it: a gateway without receipts gets the frame it always got. */
fun Outbox.frameOf(entry: OutboxEntry): String = ClientMessages.text(
    entry.conv, entry.text, entry.images, entry.references.map { it.seq }, attachments = emptyList(),
    submissionId = if (receipts) entry.id else null, mode = entry.mode,
)

private fun Outbox.holding(entries: List<OutboxEntry>): Outbox = Outbox(entries, connection, waiting, receipts)

/** Entry [id] went out. Without receipts nothing will ever confirm it, so it leaves as every text did before bug 717. */
fun Outbox.sent(id: String): Outbox =
    if (receipts) holding(entries.map { if (it.id == id) it.copy(sentOn = connection) else it }) else removed(id)

fun Outbox.removed(id: String): Outbox = holding(entries.filter { it.id != id })

/** The user sends a failed entry again: the same id, behind everything already waiting. */
fun Outbox.retried(id: String): Outbox {
    val entry = entries.firstOrNull { it.id == id && it.state != OutboxState.Sending } ?: return this
    return holding(entries.filter { it.id != id } + entry.copy(state = OutboxState.Sending, sentOn = null))
}

/**
 * The outbox after a live frame. The snapshot says whether this connection confirms texts; when it does not, an entry an
 * earlier connection took can be neither resent (it might be stored twice) nor confirmed. A receipt and the stored message
 * both mean "accepted", whatever the receipt's state is; an error with the id means "not stored". Any other frame, and an
 * id of another client, returns this same outbox.
 */
fun Outbox.after(e: Envelope): Outbox {
    if (e.type == "state.snapshot") {
        val confirms = textReceiptsSupported(e.data)
        return copy(waiting = false, receipts = confirms, entries = if (confirms) entries else entries.map {
            if (it.state == OutboxState.Sending && it.sentOn != null && it.sentOn != connection) it.copy(state = OutboxState.Unknown) else it
        })
    }
    if (e.type != "input.receipt" && e.type != "message.user" && e.type != "error") return this
    val id = e.str("submissionId") ?: return this
    entries.firstOrNull { it.id == id } ?: return this
    if (e.type != "error") return removed(id)
    return holding(entries.map { if (it.id == id) it.copy(state = OutboxState.Failed) else it })
}

/** The entries as the phone saves them, so closing the app loses none; null when there is nothing to keep. */
fun Outbox.encoded(): String? =
    if (entries.isEmpty()) null else GatewayJson.encodeToString(ListSerializer(OutboxEntry.serializer()), entries)

/**
 * The outbox an app start finds in [saved]. Nobody knows whether its texts arrived, so each counts as sent on an earlier
 * connection (0; a real one starts at 1) and waits for the first snapshot. A failed text stays failed: the user may have
 * given it up, so it never goes out by itself. What cannot be read is left out, one text at a time.
 */
fun restoredOutbox(saved: String?): Outbox {
    val list = runCatching { GatewayJson.parseToJsonElement(saved.orEmpty()) }.getOrNull() as? JsonArray
    val entries = list.orEmpty().mapNotNull {
        runCatching { GatewayJson.decodeFromJsonElement(OutboxEntry.serializer(), it) }.getOrNull()?.copy(sentOn = 0)
    }
    return Outbox(entries, connection = 0, waiting = entries.isNotEmpty(), receipts = false)
}

/**
 * The gateway's answer to the `textReceipts: 1` this app declares in `hello`, read from a `state.snapshot`: it confirms a
 * text and stores one message per `submissionId`. An older gateway would store a resent text twice. Only the number 1 is
 * the answer, as for [sendModesSupported].
 */
fun textReceiptsSupported(data: JsonElement?): Boolean {
    val capabilities = (data as? JsonObject)?.get("capabilities") as? JsonObject ?: return false
    val version = capabilities["textReceipts"] as? JsonPrimitive ?: return false
    return !version.isString && version.toString() == "1"
}

package dev.zigmini.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull
import java.util.UUID

/** Protocol support is not folder access, device approval, preparation, or a model-read claim. */
fun hostDocumentsSupported(data: JsonElement?, notifyOnly: Boolean = false): Boolean {
    if (notifyOnly) return false
    val capabilities = (data as? JsonObject)?.get("capabilities") as? JsonObject ?: return false
    val version = capabilities["hostFileAttachments"] as? JsonPrimitive ?: return false
    return !version.isString && version.toString() == "1"
}

@Serializable
data class HostEntry(
    val entryToken: String, val kind: String, val name: String, val relativeDisplay: String,
    val selectable: Boolean, val size: Long? = null, val modifiedAt: String? = null, val reason: String? = null,
)

@Serializable
data class HostPicker(val pickerId: String, val rootEntries: List<HostEntry>, val currentDirectoryToken: String, val revision: Long)

@Serializable
data class HostListing(val entries: List<HostEntry>, val parentToken: String? = null, val nextCursor: String? = null)

@Serializable
data class HostSelection(val attachmentId: String, val state: String, val revision: Long)

@Serializable
data class DocumentPreparation(val revision: Long, val state: String)

@Serializable
data class HostDocument(
    val id: String, val name: String, val format: String, val bytes: Long,
    val sha256: String?, val state: String, val revision: Long,
    val preparation: DocumentPreparation, val readMode: String?, val error: String? = null,
) {
    val ready: Boolean get() = id.matches(DOCUMENT_UUID) && name.isNotBlank() && format in setOf("html", "md", "txt", "pdf") &&
        bytes in 1..10485760 && revision > 0 && state == "ready" && preparation.state == "ready" &&
        preparation.revision > 0 && sha256?.matches(Regex("[0-9a-f]{64}")) == true &&
        readMode in setOf("text", "native-document", "pages", "ocr")
}

/** Unknown message keys are ignored; malformed chips never authorize hiding stored owner text. */
@Serializable
data class MessageDocument(
    val id: String, val grantId: String, val name: String, val format: String, val bytes: Long,
    val sha256: String, val readMode: String, val pageCount: Int? = null,
)

fun messageDocuments(data: JsonObject): List<MessageDocument> =
    (data["attachments"] as? JsonArray).orEmpty().mapNotNull {
        runCatching { GatewayJson.decodeFromJsonElement(MessageDocument.serializer(), it) }.getOrNull()?.takeIf { d ->
            d.id.matches(DOCUMENT_UUID) && d.grantId.matches(DOCUMENT_UUID) && d.name.isNotBlank() &&
                d.format in setOf("html", "md", "txt", "pdf") && d.bytes in 1..10485760 &&
                d.sha256.matches(Regex("[0-9a-f]{64}")) && d.readMode in setOf("text", "native-document", "pages", "ocr") &&
                (d.pageCount == null || d.pageCount in 1..300)
        }
    }

private val DOCUMENT_UUID = Regex("[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")

data class HostQuery(val start: Int, val end: Int, val query: String)

/** An @ span at the caret, outside quotes/escapes/emails. Composition is supplied by the actual text field. */
fun hostQuery(text: String, caret: Int, composing: Boolean = false): HostQuery? {
    if (composing || caret !in 0..text.length) return null
    var quote: Char? = null
    var escaped = false
    var start = -1
    for (i in 0 until caret) {
        val c = text[i]
        if (escaped) { escaped = false; start = -1; continue }
        if (c == '\\') { escaped = true; start = -1; continue }
        if (quote != null) { if (quote == c) quote = null; continue }
        if (c == '"' || c == '\'') { quote = c; start = -1; continue }
        if (c.isWhitespace()) { start = -1; continue }
        if (c == '@') {
            start = if (i == 0 || text[i - 1].isWhitespace()) i else -1
        }
    }
    if (quote != null || start < 0) return null
    val query = text.substring(start + 1, caret)
    return HostQuery(start, caret, query).takeIf { query.codePointCount(0, query.length) <= 200 }
}

fun removeHostQuery(text: String, query: HostQuery): String = text.removeRange(query.start, query.end)

/** Same server/draft scope and strictly newer revision are required before any event can alter a chip. */
fun hostUpdateMatches(conv: String, draft: String, id: String, revision: Long, event: Envelope): Boolean =
    event.type == "attachment.updated" && event.conv == conv && event.str("draftId") == draft &&
        event.str("attachmentId") == id &&
        (((event.obj["revision"] as? JsonPrimitive)?.takeUnless { it.isString }?.longOrNull) ?: 0) > revision

data class HostOperation(val entryToken: String, val operationId: String = UUID.randomUUID().toString(), val attachmentId: String? = null, val pickerId: String = "")
data class HostPreparationOperation(val id: String, val revision: Long, val encoding: String, val operationId: String = UUID.randomUUID().toString())
data class HostDiscardOperation(val id: String, val revision: Long)
data class HostSubmission(val id: String, val frame: String)

/** One conversation's immutable draft identity. HTTP UI replies also carry [request] to isolate queries/cancel. */
data class HostDraft(
    val conv: String,
    val draftId: String = UUID.randomUUID().toString(),
    val open: Boolean = false,
    val picker: HostPicker? = null,
    val directory: String? = null,
    val listing: HostListing = HostListing(emptyList()),
    val query: String = "",
    val showHidden: Boolean = false,
    val request: Long = 0,
    val busy: Boolean = false,
    val error: String? = null,
    val operations: List<HostOperation> = emptyList(),
    val preparationOperation: HostPreparationOperation? = null,
    val discardOperation: HostDiscardOperation? = null,
    val documents: List<HostDocument> = emptyList(),
    val submission: HostSubmission? = null,
) {
    val canSend: Boolean get() = !busy && error == null && preparationOperation == null && discardOperation == null &&
        documents.size in 1..4 && documents.map { it.id }.distinct().size == documents.size && documents.all { it.ready } &&
        operations.all { it.attachmentId != null }

    fun apply(event: Envelope): HostDraft = copy(documents = documents.map { d ->
        if (d.state in setOf("discarded", "revoked", "bound") || !hostUpdateMatches(conv, draftId, d.id, d.revision, event)) d else {
            val p = event.obj["preparation"] as? JsonObject
            val next = d.copy(
                revision = event.obj.long("revision") ?: d.revision,
                state = event.str("state") ?: d.state,
                preparation = p?.let { runCatching { GatewayJson.decodeFromJsonElement(DocumentPreparation.serializer(), it) }.getOrNull() } ?: d.preparation,
                readMode = event.str("readMode"),
                error = event.str("error"),
            )
            // Events do not carry the original digest. Fetch status before admitting a previously unsealed record.
            if (next.preparation.revision < d.preparation.revision) d else next
        }
    })

    fun withStatus(next: HostDocument): HostDraft = copy(documents = documents.map { previous ->
        if (previous.id != next.id || next.revision < previous.revision) previous
        else if (previous.sha256 != null && (previous.sha256 != next.sha256 ||
                    previous.name != next.name || previous.bytes != next.bytes || previous.format != next.format)) previous
        else next
    })
}

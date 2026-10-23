package dev.zigmini.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

@Serializable
data class SecurityOccurrence(
    val kind: String = "", val label: String = "", val value: String = "",
    val canonicalValue: String = "", val text: Int = 0, val line: Int = 0, val column: Int = 0,
)

@Serializable
data class SecurityHold(
    val id: String, val revision: Int = 1, val conv: String = MAIN_CONV, val source: String = "message",
    val createdAt: String = "", val originalDecisionId: String? = null, val status: String = "pending",
    val remembered: Boolean? = false, val allowlistRevision: Int = 0, val errorCode: String? = null,
    val occurrences: List<SecurityOccurrence> = emptyList(),
    val localProcessing: Boolean = false, val localUnconfirmed: Boolean = false,
) {
    val displayStatus: String get() = when {
        localUnconfirmed -> "unconfirmed"
        localProcessing -> "processing"
        else -> status
    }
    val canChoose: Boolean get() = securityCanChoose(status, localProcessing, localUnconfirmed)
    val canRemember: Boolean get() = securityCanonicalComplete(occurrences.map { it.canonicalValue })
    val terminal: Boolean get() = status in setOf("sent", "cancelled", "failed", "unconfirmed")
}

/** Pure rules used by both surfaces and the bytecode mutation guards. */
fun securityCanChoose(status: String, processing: Boolean, unconfirmed: Boolean): Boolean =
    status == "pending" && !processing && !unconfirmed

fun securityCanApprove(online: Boolean, supported: Boolean, complete: Boolean, selectable: Boolean): Boolean =
    online && supported && complete && selectable

fun securityAcceptRevision(incoming: Int, current: Int): Boolean = incoming >= current

fun securityResponseCurrent(start: Long, current: Long, server: String, activeServer: String): Boolean =
    start == current && server == activeServer

/** Legacy callers omit remember. The new disclosed action passes true explicitly. */
fun securityIntent(send: Boolean, remember: Boolean? = null): JsonObject = buildJsonObject {
    put("send", send)
    if (send && remember != null) put("remember", remember)
}

fun securityBadge(status: String): Boolean = status == "pending" || status == "failed" || status == "unconfirmed"

fun securityCanonicalComplete(values: List<String>): Boolean = values.isNotEmpty() && values.all { it.isNotEmpty() }

fun securityCanHide(terminal: Boolean, processing: Boolean): Boolean = terminal && !processing

fun securityHoldOf(value: JsonObject): SecurityHold? =
    runCatching { GatewayJson.decodeFromJsonElement(SecurityHold.serializer(), value) }.getOrNull()
        ?.takeIf { it.id.isNotEmpty() && it.revision > 0 }

@Serializable
data class SecurityHoldsPage(val held: List<SecurityHold> = emptyList())

data class SecurityHoldRequest(val send: Boolean, val remember: Boolean?, val expectedRevision: Int, val submissionId: String)

data class SecurityHoldResult(val status: Int, val held: SecurityHold?)

fun securityHoldResult(status: Int, body: JsonObject): SecurityHoldResult {
    val candidate = body["held"] as? JsonObject ?: body
    val phase = candidate.str("status")
    if (phase !in setOf("pending", "processing", "sent", "cancelled", "failed", "unconfirmed") ||
        !candidate.containsKey("revision") || candidate.bool("remembered") == null) return SecurityHoldResult(status, null)
    return SecurityHoldResult(status, securityHoldOf(candidate))
}

/** Gateway-scoped, memory-only state. No drafts or raw bodies enter the generic inbox. */
data class SecurityHolds(
    val items: Map<String, SecurityHold> = emptyMap(), val hidden: Set<String> = emptySet(),
    val rememberSupported: Boolean = false, val loading: Boolean = false, val error: String? = null,
) {
    val sorted: List<SecurityHold> get() = items.values.filter { it.id !in hidden }
        .sortedWith(compareByDescending<SecurityHold> { it.createdAt }.thenByDescending { it.id })
    val badge: Int get() = sorted.count { securityBadge(it.displayStatus) }

    fun apply(incoming: SecurityHold, reconcile: Boolean = false): SecurityHolds {
        val old = items[incoming.id]
        if (old != null && !securityAcceptRevision(incoming.revision, old.revision)) return this
        val same = old?.revision == incoming.revision
        val detail = if (incoming.terminal) emptyList() else incoming.occurrences.ifEmpty { old?.occurrences.orEmpty() }
        val merged = incoming.copy(
            occurrences = detail,
            localProcessing = same && !reconcile && old?.localProcessing == true,
            localUnconfirmed = same && !reconcile && old?.localUnconfirmed == true,
        )
        return copy(items = items + (incoming.id to merged))
    }

    fun begin(id: String, send: Boolean, online: Boolean): SecurityHolds? {
        val hold = items[id] ?: return null
        if (!online || !hold.canChoose || (send && !securityCanApprove(online, rememberSupported, hold.canRemember, hold.canChoose))) return null
        return copy(items = items + (id to hold.copy(localProcessing = true)))
    }

    fun unknown(id: String): SecurityHolds {
        val hold = items[id] ?: return this
        if (hold.terminal) return this
        return copy(items = items + (id to hold.copy(localProcessing = false, localUnconfirmed = true, remembered = null)))
    }

    fun settle(id: String, result: SecurityHoldResult?): SecurityHolds =
        if (result?.held?.id == id) {
            val next = apply(result.held, reconcile = true)
            if (result.status >= 500) next.unknown(id) else next
        } else unknown(id)

    fun withPage(page: SecurityHoldsPage, baseline: Map<String, Int> = items.mapValues { it.value.revision }): SecurityHolds {
        var next = this
        val records = page.held
        for (hold in records) {
            val current = next.items[hold.id]
            // A snapshot requested before the click cannot release its synchronous HTTP slot.
            val active = current?.localProcessing == true && current.revision == hold.revision && hold.status == "pending"
            next = next.apply(hold, reconcile = !active)
        }
        for ((id, revision) in baseline) {
            if (items[id]?.revision == revision && records.none { it.id == id }) next = next.unknown(id)
        }
        return next.copy(loading = false, error = null)
    }

    fun disconnected(): SecurityHolds {
        var next = copy(loading = false)
        for (hold in items.values) if (hold.localProcessing || hold.status == "processing") next = next.unknown(hold.id)
        return next
    }

    fun hide(id: String): SecurityHolds =
        if (items[id]?.let { securityCanHide(it.terminal, it.localProcessing) } == true) copy(hidden = hidden + id) else this

    fun syncChat(chat: ChatState): ChatState {
        val visible = sorted.filter { it.conv == chat.conv || it.source == "answer" }
        val ids = visible.mapTo(mutableSetOf()) { it.id }
        val cards = visible.associate { hold ->
            hold.id to ChatItem.Held(hold.id, hold.source, hold.occurrences.map {
                HeldValue(it.label, it.canonicalValue.ifEmpty { it.value }, it.line, it.column)
            }, if (hold.displayStatus == "pending") null else hold.displayStatus)
        }
        val existing = chat.items.filterNot { it is ChatItem.Held && it.key in hidden }.map { item ->
            if (item is ChatItem.Held && item.key in ids) cards.getValue(item.key) else item
        }
        val keys = existing.mapTo(mutableSetOf()) { it.key }
        return chat.copy(items = existing + visible.filter { it.id !in keys }.map { cards.getValue(it.id) })
    }
}

@Serializable
data class SecurityApprovedBy(val client: String, val deviceId: String? = null)

@Serializable
data class SecurityAllowedValue(
    val id: String, val value: String, val kind: String, val label: String, val approvedAt: String,
    val approvedBy: SecurityApprovedBy, val heldId: String,
)

@Serializable
data class SecurityAllowedPage(val revision: Int, val values: List<SecurityAllowedValue>)

data class SecurityAllowedValues(
    val open: Boolean = false, val loading: Boolean = false, val busy: Boolean = false,
    val error: String? = null, val revision: Int = 0, val values: List<SecurityAllowedValue> = emptyList(),
) {
    fun apply(page: SecurityAllowedPage): SecurityAllowedValues =
        if (page.revision < revision) copy(loading = false) else copy(
            loading = false, error = null, revision = page.revision, values = page.values,
        )
}

package dev.zigmini.core

import dev.zigmini.core.strings.GatewayFailureStrings
import dev.zigmini.core.strings.ScreensStrings
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put

/** Inbox page size (`GET /api/decisions?limit=50`). */
const val INBOX_PAGE = 50

private val UNRESOLVED = setOf("pending", "submitted", "needs_review")
private val FINISHED_WORK = setOf("completed", "failed", "cancelled")

/** The migration card of an existing agent (plan C9): every scope it had before access cards, one choice each. */
const val TOOL_MIGRATION_PURPOSE = "agent_tool_migration"

/** Decision purposes that take only the structured tool grant answer (gateway agent/tool-permissions.ts TOOL_PURPOSES). */
val TOOL_PURPOSES = setOf("agent_tool_grant", "agent_tool_action", TOOL_MIGRATION_PURPOSE)
private val PROPOSAL_DIGEST = Regex("^[0-9a-f]{64}$")

/** The tools of the gateway catalog an owner can grant (gateway src/agent/tool-catalog.ts AGENT_TOOLS); each has a display name in ScreensStrings. */
val AGENT_TOOL_NAMES = listOf("zgw_aside", "web_search", "webfetch", "read", "write", "edit", "zgw_agent_history_search")

/** The server's tool access proposal a tool purpose decision carries in its payload. The app shows it and never edits it. */
data class ToolGrantProposal(
    val purpose: String,
    val agentId: String,
    val tool: String,
    val operation: String,
    val scope: JsonElement,
    val proposalDigest: String,
    val originKind: String,
    val originAgentId: String?,
    /** The proposal's full tool identity (gateway ToolKey); the card's grant has exactly this key. */
    val toolKey: ToolKeyInfo = ToolKeyInfo(originalName = tool),
    /** An edit card's grant (payload `edit.grantId`, gateway tool-permissions.ts editGrant); null for a new request. */
    val editGrantId: String? = null,
)

/** One tool a migration item covers (gateway definition.ts LegacyScopeGrant); [tool] is the tool key's original name. */
data class ToolMigrationGrant(val tool: String, val operations: List<String>, val resources: List<String>)

/** One existing scope the owner allows or refuses on its own (gateway LegacyScopeItem); [source] says where it came from. */
data class ToolMigrationItem(val id: String, val source: String, val grants: List<ToolMigrationGrant>)

/** The server's migration proposal (purpose agent_tool_migration). The app shows it and never edits it. */
data class ToolMigrationProposal(val agentId: String, val items: List<ToolMigrationItem>, val proposalDigest: String)

/** The work a decision belongs to (gateway src/protocol.ts `DecisionInfo.work`). */
@Serializable
data class DecisionWork(val id: String, val title: String = "", val status: String = "unknown", val statusReason: String? = null) {
    /** completed, failed or cancelled work takes no more answers. */
    val finished: Boolean get() = status in FINISHED_WORK
}

/** Server-wide counts of unresolved decisions (`DecisionCountersInfo`), not just the loaded page. */
@Serializable
data class DecisionCounters(val pending: Int = 0, val submitted: Int = 0, val needsReview: Int = 0, val unresolved: Int = 0, val required: Int = 0) {
    /** The header badge: what still needs the user. 전달 중 (submitted) waits on the gateway, not on them. */
    val badge: Int get() = pending + needsReview
}

/** A durable user decision as `GET /api/decisions` and `decision.updated` carry it (gateway `DecisionInfo`). */
@Serializable
data class DecisionInfo(
    val id: String,
    val revision: Int,
    val ownerConv: String = MAIN_CONV,
    val scope: String = "",
    val workId: String? = null,
    val sourceRequestId: String = "",
    val legacyActionId: String? = null,
    val method: String = "unknown",
    val permission: Boolean = false,
    val required: Boolean = true,
    /** The original card: `{title, detail, options, questions}`. */
    val payload: JsonElement = JsonNull,
    /** live | expired | closed | unknown: the engine's wait, not the decision's lifetime. */
    val bindingState: String = "unknown",
    val deadlineAt: Long? = null,
    /** pending | submitted | delivered | needs_review | closed. */
    val status: String = "pending",
    val submissionId: String? = null,
    val submissionMode: String? = null,
    val answer: JsonElement = JsonNull,
    val answerRoute: String? = null,
    val supersededBy: String? = null,
    val reason: String? = null,
    val createdAt: String = "",
    val updatedAt: String = "",
    val work: DecisionWork? = null,
    /** What the gateway takes now: answer | resume | request_permission | recheck. */
    val allowedActions: List<String> = emptyList(),
    val security: SecurityHold? = null,
) {
    val securityCheck: Boolean get() = (payload as? JsonObject)?.str("kind") == "security-check"

    /** Bug 597: the gateway's own card about a work its watcher judged broken (gateway src/work-broken-card.ts). */
    val workBroken: Boolean get() = (payload as? JsonObject)?.str("kind") == "work_broken"

    /** agent_tool_grant and the other tool purposes; null for every other decision. */
    val toolPurpose: String? get() = (payload as? JsonObject)?.str("purpose")?.takeIf { it in TOOL_PURPOSES }
    /** pending, submitted and needs_review are listed; delivered and closed remain only in the conversation history. */
    val unresolved: Boolean get() = status in UNRESOLVED

    /** The chat card this decision was shown as (the `action.request` actionId). */
    val originalActionId: String get() = legacyActionId ?: "$scope::$sourceRequestId"

    /** May be deleted from the inbox: listed and not an answer in transit (gateway `Store.dismissDecision`). */
    val canDismiss: Boolean get() = !securityCheck && unresolved && status != "submitted"

    /**
     * Deleting cancels the question to its asker, which still waits: nothing was answered and its work, if any, runs.
     * Otherwise (already answered, or its work has ended) deleting only takes it off the inbox.
     */
    val dismissCancels: Boolean get() = submissionId == null && (workId == null || work?.finished == false)
}

/** One keyset page of `GET /api/decisions`. */
@Serializable
data class DecisionsPage(val decisions: List<DecisionInfo> = emptyList(), val counters: DecisionCounters = DecisionCounters(), val nextCursor: String? = null)

/** `decision.updated` data. */
@Serializable
data class DecisionUpdate(val decision: DecisionInfo, val counters: DecisionCounters? = null)

private fun decisionOf(o: JsonObject): DecisionInfo? = runCatching { GatewayJson.decodeFromJsonElement(DecisionInfo.serializer(), o) }.getOrNull()

/** The update a `decision.updated` envelope carries; null for any other frame or malformed data. */
fun Envelope.decisionUpdate(): DecisionUpdate? =
    if (type != "decision.updated") null else runCatching { GatewayJson.decodeFromJsonElement(DecisionUpdate.serializer(), data) }.getOrNull()

/** The latest decision a socket `error` for a card answer carries (`{message, actionId, decision}`), if any. */
fun Envelope.errorDecision(): DecisionInfo? = (obj["decision"] as? JsonObject)?.let(::decisionOf)

/** The decision as its chat card's request, so the inbox shows and answers it with the same controls. */
fun DecisionInfo.asActionRequest(): ActionRequest {
    val p = payload as? JsonObject ?: JsonObject(emptyMap())
    val questions = (p["questions"] as? JsonArray)
        ?.let { runCatching { GatewayJson.decodeFromJsonElement(ListSerializer(Question.serializer()), it) }.getOrNull() }
    return ActionRequest(
        actionId = originalActionId,
        decisionId = id,
        conv = ownerConv,
        method = method,
        permission = permission,
        title = p.str("title").orEmpty(),
        detail = p.str("detail").orEmpty(),
        options = (p["options"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty(),
        questions = questions.orEmpty(),
        deadlineAt = deadlineAt,
    )
}

/** The dictionary keys of a tool card's copy (ScreensStrings). */
data class ToolCardCopy(val title: String, val duration: String, val note: String, val restriction: String)

/**
 * C8: an agent_tool_action card confirms exactly one action once (the gateway issues a one-shot ticket), so it never says
 * "until revoked"; a grant card lasts until the owner revokes it. Same wording as the web card (web/i18n/decisions.js).
 */
fun ToolGrantProposal.cardCopy(): ToolCardCopy = if (purpose == "agent_tool_action") {
    ToolCardCopy("screens.tool.actionTitle", "screens.tool.actionDuration", "screens.tool.actionNote", "screens.tool.actionRestriction")
} else {
    ToolCardCopy("screens.tool.title", "screens.tool.untilRevoked", "screens.tool.notAgain", "screens.tool.notOther")
}

/** The proposal of a grant or action decision; null for a migration card, any other decision, or a payload shape this app does not know. */
fun DecisionInfo.toolGrantProposal(): ToolGrantProposal? {
    val purpose = toolPurpose ?: return null
    if (purpose == TOOL_MIGRATION_PURPOSE) return null
    val p = payload as? JsonObject ?: return null
    val digest = p.str("proposalDigest") ?: return null
    if (!PROPOSAL_DIGEST.matches(digest)) return null
    val agentId = p.str("agentId") ?: return null
    if (agentId.isBlank()) return null
    val key = p["toolKey"] as? JsonObject ?: return null
    val tool = key.str("originalName") ?: return null
    if (tool.isBlank()) return null
    val operation = p.str("operation") ?: return null
    if (operation.isBlank()) return null
    val toolKey = ToolKeyInfo(key.str("sourceKind") ?: "", key.str("ownerId") ?: "", tool, key.str("registrationDigest") ?: "")
    val editGrantId = (p["edit"] as? JsonObject)?.str("grantId")?.ifBlank { null }
    return ToolGrantProposal(
        purpose, agentId, tool, operation, p["scope"] ?: JsonNull, digest, p.str("originKind") ?: "direct", p.str("originAgentId"), toolKey, editGrantId,
    )
}

private fun JsonObject.strings(key: String): List<String> = (this[key] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty()

/**
 * The proposal of an agent_tool_migration decision: `{agentId, items: [{id, source, grants: [{toolKey, operations, resources}]}],
 * proposalDigest}`. Null for every other decision and for a payload this app cannot read (no items, an item without an id
 * or a grant without a tool name, two items with one id): such a card is reviewed on the web.
 */
fun DecisionInfo.toolMigrationProposal(): ToolMigrationProposal? {
    if (toolPurpose != TOOL_MIGRATION_PURPOSE) return null
    val p = payload as? JsonObject ?: return null
    val digest = p.str("proposalDigest") ?: return null
    if (!PROPOSAL_DIGEST.matches(digest)) return null
    val agentId = p.str("agentId") ?: return null
    if (agentId.isBlank()) return null
    // mapTo, not map: map's collectionSizeOrDefault(10) constant is never read for a JsonArray and would only feed equivalent mutants
    val items = (p["items"] as? JsonArray ?: return null).mapTo(ArrayList<ToolMigrationItem>()) { entry ->
        val item = entry as? JsonObject ?: return null
        val id = item.str("id") ?: return null
        if (id.isBlank()) return null
        val grants = (item["grants"] as? JsonArray ?: return null).mapTo(ArrayList<ToolMigrationGrant>()) { g ->
            val grant = g as? JsonObject ?: return null
            val tool = (grant["toolKey"] as? JsonObject)?.str("originalName") ?: return null
            if (tool.isBlank()) return null
            ToolMigrationGrant(tool, grant.strings("operations"), grant.strings("resources"))
        }
        ToolMigrationItem(id, item.str("source") ?: "implicit", grants)
    }
    if (items.isEmpty() || items.distinctBy { it.id }.size != items.size) return null
    return ToolMigrationProposal(agentId, items, digest)
}

/**
 * The tool purpose rule of [InboxState.requestFor]: a tool decision takes only a live structured answer for the proposal
 * on screen now (an older proposal's answer is never sent): a grant or action card its toolGrant, a migration card one
 * toolMigration choice for exactly its items. An ordinary decision never takes either.
 */
fun toolAnswerAllowed(decision: DecisionInfo, mode: String, body: DecisionResponse?): Boolean {
    if (decision.toolPurpose == null) return body !is DecisionResponse.ToolGrant && body !is DecisionResponse.ToolMigration
    if (mode != "answer" || decision.view().kind != DecisionKind.Live) return false
    val migration = decision.toolMigrationProposal()
    if (migration != null) {
        return body is DecisionResponse.ToolMigration && body.proposalDigest == migration.proposalDigest &&
            body.items.keys == migration.items.mapTo(mutableSetOf()) { it.id }
    }
    // A live tool card without a migration proposal has a grant proposal (view() makes any other tool card Terminal).
    val proposal = decision.toolGrantProposal()
    return body is DecisionResponse.ToolGrant && proposal != null && body.proposalDigest == proposal.proposalDigest
}

private fun dictionaryText(key: String, lang: UiLanguage): String? = if (key in ScreensStrings) I18n.t(ScreensStrings, key, lang) else null

/** The readable name of a tool (design display names, `screens.tool.name.<tool>`); a tool the dictionary does not know shows its identifier. */
fun toolDisplayName(tool: String, lang: UiLanguage): String = dictionaryText("screens.tool.name.$tool", lang) ?: tool

/** The readable label of a migration item (`screens.tool.migration.<id>`); an id this app does not know shows as it is. */
fun migrationItemLabel(id: String, lang: UiLanguage): String = dictionaryText("screens.tool.migration.$id", lang) ?: id

/** Where a migration item came from: built in, defaults.md or agent.md; another source shows as it is. */
fun migrationSourceLabel(source: String, lang: UiLanguage): String = dictionaryText("screens.tool.migration.source.$source", lang) ?: source

/**
 * Why a closed card ended, in the user's words (`screens.reason.<code>`, e.g. tool_grant_allowed). A code this app has no words for
 * reads as "The request ended", as the web's decision.closed does; the code itself never reaches the screen.
 */
fun closedReasonText(reason: String?, lang: UiLanguage): String =
    reason?.let { dictionaryText("screens.reason.$it", lang) } ?: I18n.t(ScreensStrings, "screens.card.ended", lang)

/** The gateway refusal codes of the tool access routes and their `screens.tool.error.<key>` words: web/decisions.js TOOL_ERROR_KEYS. */
private val TOOL_ERROR_KEYS = mapOf(
    "tool_grant_response_required" to "response", "tool_grant_principal_required" to "principal", "proposal_digest_mismatch" to "digest",
    "agent_access_blocked" to "blocked", "grant_conflict" to "grant", "grant_not_found" to "gone", "policy_conflict" to "policy",
    "cursor_stale" to "policy", "cursor_invalid" to "policy", "forbidden" to "forbidden", "forbidden_origin" to "forbidden",
    "forbidden_host" to "forbidden", "custom_header_required" to "forbidden", "operation_conflict" to "operation",
    "tool_request_invalid" to "invalid", "lifecycle_epoch_mismatch" to "epoch", "authority_epoch_mismatch" to "epoch",
    "tool_request_conflict" to "duplicate", "decision_not_found" to "missing", "not_found" to "missing",
)

/**
 * A refusal on a tool card or its access sheet in the user's words, as the web's toolErrorText: the code itself never reaches the
 * screen. [status] null means no reply came at all. This device's own credential refusal (device_not_approved) reads as the
 * unreachable screen's gateway.failure.Rejected; an unknown code reads as forbidden on 403 and as the generic words otherwise.
 */
fun toolErrorText(status: Int?, error: String?, lang: UiLanguage): String = when {
    status == null -> I18n.t(ScreensStrings, "screens.tool.error.network", lang)
    error == "device_not_approved" -> I18n.t(GatewayFailureStrings, "gateway.failure.Rejected", lang)
    else -> I18n.t(ScreensStrings, "screens.tool.error." + (error?.let { TOOL_ERROR_KEYS[it] } ?: if (status == 403) "forbidden" else "generic"), lang)
}

private val PATH_RESOURCE = Regex("path:(.*)")
private val KIND_PREFIXED = Regex("[^:]*:(.*)")
private val KNOWLEDGE_FOLDER = Regex("(?:.*?/)?knowledge/*")
private val KNOWLEDGE_PATH = Regex("(?:.*?/)?(knowledge(?:/+[^/]+)+)/*")
private val LAST_NAME = Regex(".*?([^/]+)/*")

/**
 * A grant resource as a card shows it. A `path:` resource shows from its first `knowledge` folder on (the folder itself as
 * `knowledge/`), so the absolute home path never shows; a path without that folder shows only its last name. Any other
 * resource (`provider:engine/web_search`) shows without its kind prefix.
 */
fun resourceText(resource: String): String {
    val path = PATH_RESOURCE.matchEntire(resource)?.groupValues?.get(1)
        ?: return KIND_PREFIXED.matchEntire(resource)?.groupValues?.get(1) ?: resource
    if (KNOWLEDGE_FOLDER.matches(path)) return "knowledge/"
    KNOWLEDGE_PATH.matchEntire(path)?.let { return it.groupValues[1] }
    return LAST_NAME.matchEntire(path)?.groupValues?.get(1) ?: "-"
}

/** What a migration item shows under its label: the tools and targets it covers, each once, by display text. */
data class ToolMigrationLines(val tools: String, val resources: String)

fun ToolMigrationItem.displayLines(lang: UiLanguage): ToolMigrationLines = ToolMigrationLines(
    tools = grants.map { toolDisplayName(it.tool, lang) }.distinct().joinToString(", "),
    resources = grants.flatMap { it.resources }.map(::resourceText).distinct().joinToString(", "),
)

/** One chat message a decision is about, quoted read-only in the inbox (gateway `payload.sourceReferences`). */
data class ContextMessage(val seq: Long, val fromUser: Boolean, val text: String)

/** The quoted chat context; an entry without a positive seq, a known role or text is skipped. Older payloads give none. */
fun DecisionInfo.sourceContext(): List<ContextMessage> {
    val refs = (payload as? JsonObject)?.get("sourceReferences") as? JsonArray ?: return emptyList()
    return refs.mapNotNull { ref ->
        val o = ref as? JsonObject ?: return@mapNotNull null
        val seq = (o["seq"] as? JsonPrimitive)?.contentOrNull?.toLongOrNull() ?: return@mapNotNull null
        val role = o.str("role")
        val text = o.str("text") ?: return@mapNotNull null
        if (seq <= 0 || (role != "user" && role != "assistant")) null else ContextMessage(seq, role == "user", text)
    }
}

/** What the inbox offers for a decision now. */
enum class DecisionKind { Live, Resume, Permission, Recheck, Submitted, Terminal }

/** [mode] is the primary request; [recheck] adds 현재 상황 확인 beside it. */
data class DecisionView(val kind: DecisionKind, val mode: String?, val recheck: Boolean) {
    /** live and resume take an answer; the other kinds send a control request or nothing. */
    val form: Boolean get() = kind == DecisionKind.Live || kind == DecisionKind.Resume
}

/**
 * From the gateway's allowedActions: a live request is answered, an expired ordinary question is answered and continued,
 * an expired permission may only ask for a fresh approval (an old approval is never offered again), a stale or unknown one
 * asks the current owner to recheck, and finished work shows only the original and its history.
 */
fun DecisionInfo.view(): DecisionView {
    if (securityCheck) return DecisionView(DecisionKind.Terminal, null, false)
    if (toolPurpose != null) {
        val kind = when {
            toolGrantProposal() == null && toolMigrationProposal() == null -> DecisionKind.Terminal
            status == "submitted" -> DecisionKind.Submitted
            "answer" in allowedActions -> DecisionKind.Live
            else -> DecisionKind.Terminal
        }
        return DecisionView(kind, if (kind == DecisionKind.Live) "answer" else null, false)
    }
    val kind = when {
        status == "submitted" -> DecisionKind.Submitted
        "answer" in allowedActions && (!permission || bindingState == "live") -> DecisionKind.Live
        "resume" in allowedActions && !permission -> DecisionKind.Resume
        "request_permission" in allowedActions && permission -> DecisionKind.Permission
        "recheck" in allowedActions -> DecisionKind.Recheck
        else -> DecisionKind.Terminal
    }
    val mode = when (kind) {
        DecisionKind.Live -> "answer"
        DecisionKind.Resume -> "resume"
        DecisionKind.Permission -> "request_permission"
        DecisionKind.Recheck -> "recheck"
        DecisionKind.Submitted, DecisionKind.Terminal -> null
    }
    return DecisionView(kind, mode, recheck = mode != null && kind != DecisionKind.Recheck && "recheck" in allowedActions)
}

/** An answer body (gateway `DecisionResponse`, plus the live-only deferral older cards send). */
sealed interface DecisionResponse {
    data class Value(val value: String) : DecisionResponse
    data class Confirmed(val confirmed: Boolean) : DecisionResponse
    data class Answers(val answers: Map<String, QuestionAnswer>, val comment: String? = null) : DecisionResponse

    /** `{cancelled: true}`: the live request was put off without an answer; the decision stays open. */
    data object Deferred : DecisionResponse

    /** `{toolGrant: {choice, proposalDigest}}`: the only answer a grant or action decision takes (gateway C3). */
    data class ToolGrant(val allow: Boolean, val proposalDigest: String) : DecisionResponse

    /** `{toolMigration: {proposalDigest, items: {<id>: "allow"|"deny"}}}`: a migration card's answer, one choice per item (gateway C9). */
    data class ToolMigration(val proposalDigest: String, val items: Map<String, Boolean>) : DecisionResponse
}

/** The durable answer represented by a chat-card submission. */
fun ActionAnswer.toDecisionResponse(): DecisionResponse = when (this) {
    is ActionAnswer.Value -> DecisionResponse.Value(value)
    is ActionAnswer.Confirm -> DecisionResponse.Confirmed(confirmed)
    is ActionAnswer.Cancel -> DecisionResponse.Deferred
    is ActionAnswer.Questions -> DecisionResponse.Answers(answers, comment.takeIf { it.isNotBlank() })
}

fun DecisionResponse.toJson(): JsonObject = when (this) {
    is DecisionResponse.Value -> buildJsonObject { put("value", value) }
    is DecisionResponse.Confirmed -> buildJsonObject { put("confirmed", confirmed) }
    is DecisionResponse.Answers -> buildJsonObject {
        put("answers", buildJsonObject {
            for ((id, a) in answers) {
                put(id, buildJsonObject {
                    put("selected", buildJsonArray { a.selected.forEach { add(JsonPrimitive(it)) } })
                    a.text?.let { put("text", it) }
                })
            }
        })
        comment?.let { put("comment", it) }
    }
    DecisionResponse.Deferred -> buildJsonObject { put("cancelled", true) }
    is DecisionResponse.ToolGrant -> buildJsonObject {
        put("toolGrant", buildJsonObject {
            put("choice", if (allow) "allow" else "deny")
            put("proposalDigest", proposalDigest)
        })
    }
    is DecisionResponse.ToolMigration -> buildJsonObject {
        put("toolMigration", buildJsonObject {
            put("proposalDigest", proposalDigest)
            put("items", buildJsonObject { for ((id, allow) in items) put(id, if (allow) "allow" else "deny") })
        })
    }
}

/** Reads an answer the gateway recorded (`DecisionInfo.answer`) back; null when there is none. */
fun responseOf(answer: JsonElement): DecisionResponse? {
    val o = answer as? JsonObject ?: return null
    return when {
        o.bool("cancelled") == true -> DecisionResponse.Deferred
        o["toolGrant"] is JsonObject -> o.obj("toolGrant").let { g ->
            val digest = g.str("proposalDigest")
            when (g.str("choice")) {
                "allow" -> digest?.let { DecisionResponse.ToolGrant(true, it) }
                "deny" -> digest?.let { DecisionResponse.ToolGrant(false, it) }
                else -> null
            }
        }
        o["toolMigration"] is JsonObject -> o.obj("toolMigration").let { m ->
            val digest = m.str("proposalDigest") ?: return null
            val choices = (m["items"] as? JsonObject ?: return null).mapValues { (_, v) ->
                when ((v as? JsonPrimitive)?.contentOrNull) {
                    "allow" -> true
                    "deny" -> false
                    else -> return null
                }
            }
            DecisionResponse.ToolMigration(digest, choices)
        }
        o["value"] is JsonPrimitive -> o.str("value")?.let { DecisionResponse.Value(it) }
        o["confirmed"] is JsonPrimitive -> o.bool("confirmed")?.let { DecisionResponse.Confirmed(it) }
        o["answers"] is JsonObject -> DecisionResponse.Answers(
            o.obj("answers").mapValues { (_, v) ->
                val a = v as? JsonObject ?: JsonObject(emptyMap())
                QuestionAnswer((a["selected"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty(), a.str("text"))
            },
            o.str("comment"),
        )
        else -> null
    }
}

/**
 * Whether the gateway takes [response] for this card (mirrors gateway store.ts completeDecisionAnswer), so the inbox
 * never sends an answer that can only be rejected: every required question needs a choice or text.
 */
fun ActionRequest.accepts(response: DecisionResponse): Boolean = when (response) {
    is DecisionResponse.Value -> when (method) {
        "select" -> response.value in options
        "input", "editor" -> true
        else -> false
    }
    is DecisionResponse.Confirmed -> method == "confirm"
    is DecisionResponse.Answers -> method == "question" && questions.isNotEmpty() &&
        response.answers.keys.all { id -> questions.any { it.id == id } } &&
        questions.all { q ->
            val a = response.answers[q.id]
            when {
                a == null -> !q.required
                a.selected.toSet().size != a.selected.size -> false
                !q.multiSelect && a.selected.size > 1 -> false
                a.selected.any { label -> q.options.none { it.label == label } } -> false
                else -> !q.required || a.selected.isNotEmpty() || !a.text.isNullOrBlank()
            }
        }
    DecisionResponse.Deferred -> false
    is DecisionResponse.ToolGrant, is DecisionResponse.ToolMigration -> false
}

/** `POST /api/decisions/:id/answer` body: the revision the user saw, an idempotency id and the mode. */
data class DecisionAnswerRequest(val expectedRevision: Int, val submissionId: String, val mode: String, val response: DecisionResponse? = null) {
    fun toJson(): String = buildJsonObject {
        put("expectedRevision", expectedRevision)
        put("submissionId", submissionId)
        put("mode", mode)
        response?.let { put("response", it.toJson()) }
    }.toString()
}

/** How the gateway took an answer. A transport failure is not a result: then nobody knows whether it was applied. */
sealed interface DecisionAnswerResult {
    /** 422: the original question and response draft stay open; only this transmission is held. */
    data class Blocked(val held: SecurityHold) : DecisionAnswerResult
    /** Accepted, or an identical retry of an accepted submission: the latest decision. */
    data class Accepted(val decision: DecisionInfo) : DecisionAnswerResult

    /** 409: answered elsewhere first, changed, or a stale revision; [latest] is the current decision. */
    data class Conflict(val error: String?, val latest: DecisionInfo?) : DecisionAnswerResult

    /** 400: the body does not fit this decision's method or mode. */
    data class Rejected(val error: String?, val latest: DecisionInfo?) : DecisionAnswerResult

    /** 404: the gateway no longer knows the decision. */
    data class Gone(val error: String?) : DecisionAnswerResult

    /** Anything else (503 decision_unavailable, 401, ...): the same request may be sent again. */
    data class Unavailable(val status: Int, val error: String?) : DecisionAnswerResult
}

fun interpretAnswer(status: Int, body: JsonObject): DecisionAnswerResult {
    val error = body.str("error")
    val latest = (body["decision"] as? JsonObject)?.let(::decisionOf)
    return when (status) {
        in 200..299 -> decisionOf(body)?.let { DecisionAnswerResult.Accepted(it) } ?: DecisionAnswerResult.Unavailable(status, error ?: "invalid_body")
        409 -> DecisionAnswerResult.Conflict(error, latest)
        400 -> DecisionAnswerResult.Rejected(error, latest)
        404 -> DecisionAnswerResult.Gone(error)
        422 -> (body["held"] as? JsonObject)?.let(::securityHoldOf)?.let { DecisionAnswerResult.Blocked(it) }
            ?: DecisionAnswerResult.Unavailable(status, error)
        else -> DecisionAnswerResult.Unavailable(status, error)
    }
}

enum class SubmitVia { Socket, Http }

/** The request last built for a decision; an identical retry reuses its submission id. */
data class DecisionDraft(val revision: Int, val mode: String, val response: DecisionResponse?, val submissionId: String)

/** Why the last answer for a decision did not settle; shown on its inbox item. */
sealed interface DecisionFailure {
    /** No reply from the gateway: whether it took the answer is unknown. */
    data object NoReply : DecisionFailure
    data class Unavailable(val status: Int, val error: String?) : DecisionFailure
    data class Rejected(val error: String?) : DecisionFailure
}

/** What a chat card may do: answer a live request itself, wait on its submission, or point to the inbox. */
sealed interface CardGate {
    data object Open : CardGate
    data object Busy : CardGate
    data class Elsewhere(val kind: DecisionKind) : CardGate
}

/**
 * The inbox: every unresolved decision the gateway reported, independent of the loaded chat page.
 * Pure state; the view model feeds it pages, `decision.updated` events and answer results.
 */
data class InboxState(
    val items: Map<String, DecisionInfo> = emptyMap(),
    /** Canonical copies needed by mounted cards, submissions and conflicts, independent of unresolved page membership. */
    val details: Map<String, DecisionInfo> = emptyMap(),
    /** Highest revision seen per decision, resolved ones included, so late copies never bring an item back. */
    val revisions: Map<String, Int> = emptyMap(),
    val counters: DecisionCounters? = null,
    val nextCursor: String? = null,
    val loaded: Boolean = false,
    /** One submission slot per decision: its id, or `action:<actionId>` for a chat card whose decision is not loaded. */
    val inflight: Map<String, SubmitVia> = emptyMap(),
    /** Rendered action id -> submission slot, retained even when a page reset unloads the decision item. */
    val inflightActions: Map<String, String> = emptyMap(),
    val drafts: Map<String, DecisionDraft> = emptyMap(),
    /** Drafts that lost a 409, kept for reference only until the user reconfirms against the latest decision. */
    val references: Map<String, DecisionDraft> = emptyMap(),
    val failures: Map<String, DecisionFailure> = emptyMap(),
    /** Decision revision whose contents the still-rendered chat card actually shows. */
    val displayedRevisions: Map<String, Int> = emptyMap(),
    /** Mounted action -> canonical identity, retained even if a later replacement reuses its alias. */
    val boundDecisionIds: Map<String, String> = emptyMap(),
    /** Decisions an event changed since a snapshot was requested; null while none is on its way. */
    val touched: Set<String>? = null,
    /** Explicit or uniquely bound decision IDs of cards in the currently loaded chat pages. */
    val mountedDecisionIds: Set<String> = emptySet(),
    /** Detail GET state exposed to the shared card body; one request per ID and connection generation. */
    val loadingDetails: Set<String> = emptySet(),
    val detailFailures: Set<String> = emptySet(),
) {
    val badge: Int get() = counters?.badge ?: 0

    /** Server order: (createdAt, id) descending, the keyset the cursor pages on. */
    val sorted: List<DecisionInfo>
        get() = items.values.sortedWith(compareByDescending<DecisionInfo> { it.createdAt }.thenByDescending { it.id })

    /** Places current data, restoring a pruned body at its retained revision but never replacing an equal body. */
    fun applyDecision(decision: DecisionInfo): InboxState {
        val seen = revisions[decision.id] ?: 0
        if (decision.revision < seen || (decision.revision == seen && decision(decision.id) != null)) return this
        return place(decision, updateMembership = true).copy(touched = touched?.plus(decision.id))
    }

    /** A detail/answer response updates canonical data without adding an unpaged decision to unresolved membership. */
    fun applyDetail(decision: DecisionInfo): InboxState {
        val seen = revisions[decision.id] ?: 0
        val next = if (decision.revision > seen || (decision.revision == seen && decision(decision.id) == null)) {
            place(decision, updateMembership = false)
        } else {
            this
        }
        return next.copy(
            loadingDetails = next.loadingDetails - decision.id,
            detailFailures = next.detailFailures - decision.id,
        )
    }

    /**
     * A `decision.updated` event: also the receipt of a socket answer. Same-revision events still carry authoritative
     * counters after an HTTP response installed the decision first; strictly older decisions and their counters are ignored.
     */
    fun applyUpdate(update: DecisionUpdate): InboxState {
        val seen = revisions[update.decision.id] ?: 0
        if (update.decision.revision < seen) return this
        val next = applyDecision(update.decision)
        val touchedNext = next.copy(touched = next.touched?.plus(update.decision.id))
        return touchedNext.endSocketSubmit(update.decision).copy(counters = update.counters ?: touchedNext.counters)
    }

    /** A first page was asked for; events from now on may be newer than it. */
    fun snapshotRequested(): InboxState = copy(touched = emptySet())

    /**
     * A page from the gateway. [reset] (the first page after (re)connect or open) replaces the list; otherwise it appends.
     * A decision seen at a newer revision keeps the newer copy, and one an event changed after the request stays even if
     * the snapshot misses it; the page's counters are then older than ours and are not taken.
     */
    fun withPage(page: DecisionsPage, reset: Boolean): InboxState {
        var next = if (reset) copy(items = emptyMap()) else this
        var stale = false
        for (d in page.decisions) {
            val seen = revisions[d.id] ?: 0
            if (d.revision < seen) {
                stale = true
                details[d.id]?.takeIf { it.unresolved }?.let { local ->
                    next = next.copy(items = next.items + (d.id to local))
                }
            } else if (d.revision == seen) {
                val canonical = decision(d.id) ?: d
                next = next.place(canonical, updateMembership = true)
            } else {
                next = next.place(d, updateMembership = true)
            }
        }
        if (reset) {
            for (id in touched.orEmpty()) {
                if (page.decisions.none { it.id == id }) {
                    stale = true
                    items[id]?.let { local -> next = next.copy(items = next.items + (id to local)) }
                }
            }
            val ids = next.retainedDetailIds()
            next = next.copy(
                details = next.details.filterKeys { it in ids },
                drafts = next.drafts.filterKeys { it in ids },
                references = next.references.filterKeys { it in ids },
                failures = next.failures.filterKeys { it in ids },
                detailFailures = next.detailFailures.filter { it in ids }.toSet(),
                touched = null,
            )
        }
        return next.copy(counters = if (stale && counters != null) counters else page.counters, nextCursor = page.nextCursor, loaded = true)
    }

    private fun place(d: DecisionInfo, updateMembership: Boolean): InboxState {
        val seen = revisions + (d.id to d.revision)
        val canonical = details + (d.id to d)
        if (!d.unresolved) {
            return copy(
                items = items - d.id,
                details = canonical,
                revisions = seen,
                drafts = drafts - d.id,
                references = references - d.id,
                failures = failures - d.id,
            )
        }
        val nextItems = when {
            updateMembership -> items + (d.id to d)
            d.id in items -> items + (d.id to d)
            else -> items
        }
        return copy(items = nextItems, details = canonical, revisions = seen)
    }

    /** Explicit ID is authoritative; only an id-less legacy card may use its exact current alias. */
    fun decisionForCard(card: ActionRequest): DecisionInfo? =
        if (card.decisionId != null) decision(card.decisionId) else decisionForAction(card.actionId)

    fun decision(id: String): DecisionInfo? = details[id] ?: items[id]

    fun decisionForAction(actionId: String): DecisionInfo? {
        val bound = boundDecisionIds[actionId]
        return if (bound != null) decision(bound) else matchingDecisions(actionId).singleOrNull()
    }

    private fun matchingDecisions(actionId: String): List<DecisionInfo> =
        (items + details).values.filter { it.legacyActionId == actionId || "${it.scope}::${it.sourceRequestId}" == actionId }

    /**
     * Binds each rendered chat card to the decision contents it matches. A later decision revision never rewrites this
     * binding: the old card must point to the inbox instead of submitting its old controls with a new revision.
     */
    fun bindDisplayedCards(cards: List<ActionRequest>): InboxState {
        val actionIds = cards.mapTo(mutableSetOf()) { it.actionId }
        val mounted = cards.mapNotNullTo(mutableSetOf()) { it.decisionId }
        var bindings = displayedRevisions.filterKeys { it in actionIds }
        var identities = boundDecisionIds.filterKeys { it in actionIds }
        for (card in cards) {
            val explicit = card.decisionId
            if (explicit != null && identities[card.actionId] != explicit) {
                identities = identities + (card.actionId to explicit)
                bindings = bindings - card.actionId
            }
            identities[card.actionId]?.let { mounted.add(it) }
            val decision = decisionForCard(card) ?: continue
            identities = identities + (card.actionId to decision.id)
            mounted.add(decision.id)
            if (card.actionId !in bindings && (explicit != null || card.sameContents(decision.asActionRequest()))) {
                bindings = bindings + (card.actionId to decision.revision)
            }
        }
        val bound = copy(displayedRevisions = bindings, boundDecisionIds = identities, mountedDecisionIds = mounted)
        val retained = bound.retainedDetailIds()
        return bound.copy(
            details = bound.details.filterKeys { it in retained },
            detailFailures = bound.detailFailures.filter { it in retained }.toSet(),
        )
    }

    /** [refresh]: load the current copy even though one is cached (see [staleMountedDetails]). */
    fun startDetail(id: String, refresh: Boolean = false): InboxState? {
        if ((!refresh && decision(id) != null) || id in loadingDetails || id in detailFailures) return null
        return copy(loadingDetails = loadingDetails + id)
    }

    /**
     * Mounted decisions whose cached copy is still unresolved although the first page just loaded does not list them: they
     * may have changed while no event could arrive (answered on another device during a disconnect, or expired), so their
     * cards need the current copy.
     */
    fun staleMountedDetails(): List<String> =
        mountedDecisionIds.filter { id -> id !in items && decision(id)?.unresolved == true }

    fun failDetail(id: String): InboxState =
        copy(loadingDetails = loadingDetails - id, detailFailures = detailFailures + id)

    fun retryDetail(id: String): InboxState = copy(detailFailures = detailFailures - id)

    /** A replaced connection may issue fresh detail requests; callbacks from the old generation are ignored by AppModel. */
    fun dropDetailRequests(): InboxState = copy(loadingDetails = emptySet(), detailFailures = emptySet())

    fun isSubmitting(decision: DecisionInfo): Boolean =
        decision.id in inflight ||
            "action:${decision.originalActionId}" in inflight ||
            decision.originalActionId in inflightActions

    /** Takes the decision's one submission slot (the card's, when its decision is not loaded); null while one is in flight. */
    fun begin(decision: DecisionInfo?, actionId: String, via: SubmitVia): InboxState? {
        if (actionId in inflightActions || "action:$actionId" in inflight || (decision != null && isSubmitting(decision))) return null
        val key = decision?.id ?: "action:$actionId"
        return copy(
            inflight = inflight + (key to via),
            inflightActions = inflightActions + (actionId to key),
            failures = if (decision == null) failures else failures - decision.id,
        )
    }

    /** After a reconnect a socket answer's outcome shows in the fresh snapshot; HTTP answers settle on their own. */
    fun dropSocketSubmissions(): InboxState {
        val kept = inflight.filterValues { it != SubmitVia.Socket }
        return copy(inflight = kept, inflightActions = inflightActions.filterValues { it in kept })
    }

    /** A newer decision is the receipt of a socket answer for it. */
    fun endSocketSubmit(decision: DecisionInfo): InboxState =
        clearSlots(
            setOfNotNull(decision.id, "action:${decision.originalActionId}", inflightActions[decision.originalActionId]),
            SubmitVia.Socket,
        )

    /** A socket error or resolution for card [actionId] frees its slot; [latest], when the gateway sent it, replaces ours. */
    fun releaseAction(actionId: String, latest: DecisionInfo?): InboxState {
        val keys = setOfNotNull("action:$actionId", decisionForAction(actionId)?.id, inflightActions[actionId])
        val freed = clearSlots(keys, SubmitVia.Socket)
        return if (latest == null) freed else freed.applyDecision(latest)
    }

    /** A socket 409 follows the same lost-draft/reference contract as an HTTP 409. */
    fun conflictAction(actionId: String, latest: DecisionInfo?): InboxState {
        val decisionId = decisionForAction(actionId)?.id
            ?: latest?.takeIf { it.originalActionId == actionId }?.id
            ?: return releaseAction(actionId, latest)
        val freed = clearSlots(setOfNotNull(decisionId, "action:$actionId", inflightActions[actionId]), SubmitVia.Socket)
        return freed.conflict(decisionId, latest)
    }

    /** The chat card answers only a live request nobody is submitting; everything else is handled in the inbox. */
    fun cardGate(actionId: String): CardGate {
        if (actionId in inflightActions || "action:$actionId" in inflight) return CardGate.Busy
        val decision = decisionForAction(actionId) ?: return if (actionId in boundDecisionIds || matchingDecisions(actionId).isNotEmpty()) {
            CardGate.Busy
        } else CardGate.Open
        if (isSubmitting(decision)) return CardGate.Busy
        val kind = decision.view().kind
        if (decision.toolPurpose != null) return CardGate.Elsewhere(kind)
        val displayed = displayedRevisions[actionId]
        return if (kind == DecisionKind.Live && decision.id !in references && displayed == decision.revision) {
            CardGate.Open
        } else {
            CardGate.Elsewhere(kind)
        }
    }

    fun cardGate(card: ActionRequest): CardGate {
        val id = card.decisionId ?: return cardGate(card.actionId)
        if (id in loadingDetails || id in detailFailures) return CardGate.Busy
        val current = decision(id) ?: return CardGate.Busy
        if (isSubmitting(current)) return CardGate.Busy
        val kind = current.view().kind
        if (current.toolPurpose != null) return CardGate.Elsewhere(kind)
        return if (kind == DecisionKind.Live && id !in references) CardGate.Open else CardGate.Elsewhere(kind)
    }

    /** An uncertain request is replayed intact or blocked until explicit latest-state review. */
    fun uncertainRequest(id: String): DecisionDraft? =
        drafts[id]?.takeIf { failures[id] is DecisionFailure.NoReply || failures[id] is DecisionFailure.Unavailable }

    /** Null means no slot or send is allowed; callers must never replace a blocked request. */
    fun requestFor(decision: DecisionInfo, mode: String, response: DecisionResponse?, newId: () -> String): DecisionAnswerRequest? {
        if (isSubmitting(decision) || decision.id in references || !decision.unresolved || decision.status == "submitted") return null
        val body = if (mode == "request_permission" || mode == "recheck") null else response
        if (!toolAnswerAllowed(decision, mode, body)) return null
        val uncertain = uncertainRequest(decision.id)
        if (uncertain != null) {
            val sameIntent = uncertain.mode == mode ||
                (uncertain.mode in setOf("answer", "resume") && mode in setOf("answer", "resume"))
            return if (sameIntent && uncertain.response == body) {
                DecisionAnswerRequest(uncertain.revision, uncertain.submissionId, uncertain.mode, uncertain.response)
            } else null
        }
        val view = decision.view()
        if (mode != view.mode && !(mode == "recheck" && view.recheck)) return null
        if (decision.toolPurpose == null && mode in setOf("answer", "resume") && (body == null || !decision.asActionRequest().accepts(body))) return null
        val previous = drafts[decision.id]
        if (previous != null && previous.revision == decision.revision && previous.mode == mode && previous.response == body) {
            return DecisionAnswerRequest(previous.revision, previous.submissionId, previous.mode, previous.response)
        }
        return DecisionAnswerRequest(decision.revision, newId(), mode, body)
    }

    fun remember(decisionId: String, request: DecisionAnswerRequest): InboxState =
        copy(drafts = drafts + (decisionId to DecisionDraft(request.expectedRevision, request.mode, request.response, request.submissionId)))

    /** Settles an HTTP answer: frees the slot and applies the gateway's reply; null is no reply (outcome unknown). */
    fun settle(decisionId: String, result: DecisionAnswerResult?): InboxState {
        val freed = clearSlots(setOf(decisionId))
        return when (result) {
            is DecisionAnswerResult.Blocked -> freed
            is DecisionAnswerResult.Accepted -> freed.copy(failures = freed.failures - decisionId).applyDetail(result.decision)
            is DecisionAnswerResult.Conflict -> freed.conflict(decisionId, result.latest)
            is DecisionAnswerResult.Rejected -> {
                val latest = if (result.latest == null) freed else freed.applyDetail(result.latest)
                latest.copy(drafts = latest.drafts - decisionId).fail(decisionId, DecisionFailure.Rejected(result.error))
            }
            is DecisionAnswerResult.Gone -> freed.forget(decisionId)
            is DecisionAnswerResult.Unavailable -> freed.fail(decisionId, DecisionFailure.Unavailable(result.status, result.error))
            null -> freed.fail(decisionId, DecisionFailure.NoReply)
        }
    }

    /** A lost submission: its draft becomes a read-only reference and the latest decision must be answered afresh. */
    fun conflict(decisionId: String, latest: DecisionInfo?): InboxState {
        val draft = drafts[decisionId]
        val next = copy(drafts = drafts - decisionId).let { if (latest == null) it else it.applyDetail(latest) }
        return if (draft != null && next.decision(decisionId)?.unresolved == true) {
            next.copy(references = next.references + (decisionId to draft))
        } else {
            next
        }
    }

    /** Review retires uncertainty without sending it; a new response must use current authority. */
    fun confirmLatest(decisionId: String): InboxState {
        val current = decision(decisionId) ?: return this
        if (isSubmitting(current)) return this
        return copy(
            references = references - decisionId,
            drafts = drafts - decisionId,
            failures = failures - decisionId,
            displayedRevisions = displayedRevisions.mapValues { (actionId, revision) ->
                if (decisionForAction(actionId)?.id == decisionId) current.revision else revision
            },
        )
    }

    fun forget(decisionId: String): InboxState =
        copy(
            items = items - decisionId,
            details = details - decisionId,
            drafts = drafts - decisionId,
            references = references - decisionId,
            failures = failures - decisionId,
            loadingDetails = loadingDetails - decisionId,
            detailFailures = detailFailures - decisionId,
        )

    private fun fail(decisionId: String, failure: DecisionFailure): InboxState =
        if (decision(decisionId) != null) copy(failures = failures + (decisionId to failure)) else this

    private fun retainedDetailIds(): Set<String> =
        items.keys + mountedDecisionIds + activeDraftIds() + references.keys + loadingDetails +
            inflight.keys.filterNotTo(mutableSetOf()) { it.startsWith("action:") }

    private fun activeDraftIds(): Set<String> = drafts.keys.filterTo(mutableSetOf()) { id ->
        id in inflight || failures[id] is DecisionFailure.NoReply || failures[id] is DecisionFailure.Unavailable
    }

    private fun clearSlots(keys: Set<String>, via: SubmitVia? = null): InboxState {
        val kept = inflight.filterNot { (key, value) -> key in keys && (via == null || value == via) }
        val removed = inflight.keys - kept.keys
        return copy(inflight = kept, inflightActions = inflightActions.filterValues { it !in removed })
    }
}

private fun ActionRequest.sameContents(other: ActionRequest): Boolean =
    method == other.method &&
        permission == other.permission &&
        title == other.title &&
        detail == other.detail &&
        options == other.options &&
        questions == other.questions

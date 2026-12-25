package dev.zigmini.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

const val DEVICE_COOKIE = "zgw_device"
const val MAIN_CONV = "main"

/** `X-Zigmini-Features` value (gateway protocol.ts AGENT_TOOL_FEATURE): this app knows tool purpose decisions. Not a credential. */
const val AGENT_TOOL_FEATURE = "agent-tool-permissions-v1"

/** Permission identity of a tool (gateway ToolKey); the exposed name is not part of it. */
@Serializable
data class ToolKeyInfo(val sourceKind: String = "", val ownerId: String = "", val originalName: String = "", val registrationDigest: String = "")

/** One persistent grant (gateway AgentToolGrantRow). */
@Serializable
data class AgentToolGrant(
    val id: String,
    val agentId: String = "",
    val incarnation: Int = 0,
    val authorityEpoch: Int = 0,
    val toolKey: ToolKeyInfo = ToolKeyInfo(),
    val operations: List<String> = emptyList(),
    val scope: JsonElement = JsonNull,
    val originDecisionId: String = "",
    /** active | revoked | suspended. */
    val state: String = "active",
    val revision: Int = 0,
)

/** The agent's access state (gateway AgentAccessView). */
@Serializable
data class AgentAccessInfo(
    val agentId: String = "",
    val lifecycleEpoch: Int = 0,
    val accessState: String = "open",
    val authorityEpoch: Int = 0,
    val policyRevision: Int = 0,
)

/** `GET /api/agents/:id/tool-permissions`: one page of grants that are not revoked (50 per page, cursor bound to agent and policy revision). */
@Serializable
data class AgentToolPermissions(val items: List<AgentToolGrant> = emptyList(), val policy: AgentAccessInfo? = null, val nextCursor: String? = null)

/** Where a tool card's grant stands, read from the whole grant list of one policy revision. */
sealed interface ToolGrantLookup {
    data class Found(val grant: AgentToolGrant, val policyRevision: Int) : ToolGrantLookup
    /** Every page up to the end of the list was read: the card has no active grant. */
    data class NoGrant(val policyRevision: Int) : ToolGrantLookup
}

/** Fresh reads after a `cursor_stale` reply before the lookup fails with it. */
const val TOOL_GRANT_STALE_RETRIES = 3

/**
 * The grant of a tool card, following the list from its first page with only the cursor each page returns. The card's own
 * grant (an edit card's grant id, else the grant its decision created) wins wherever it is; failing that, after the last
 * page, the first active grant the gateway would have reused for this proposal: same agent, ToolKey and scope, of the
 * list's lifecycle incarnation and authority epoch (gateway tool-permissions.ts answer; a restored agent's older grants are
 * still listed). A grant of another agent, registration, scope, incarnation or authority epoch is never the card's grant. Pages of another policy revision are never mixed:
 * the whole read starts again from the first page. Any failure throws; only a complete read concludes [ToolGrantLookup.NoGrant].
 */
fun findToolGrant(decisionId: String, proposal: ToolGrantProposal, load: (cursor: String?) -> AgentToolPermissions): ToolGrantLookup {
    var stale = 0
    while (true) {
        try {
            return readToolGrant(decisionId, proposal, load)
        } catch (e: GatewayException) {
            if (e.error != "cursor_stale" || stale++ >= TOOL_GRANT_STALE_RETRIES) throw e
        }
    }
}

private fun readToolGrant(decisionId: String, proposal: ToolGrantProposal, load: (cursor: String?) -> AgentToolPermissions): ToolGrantLookup {
    var cursor: String? = null
    var revision: Int? = null
    var reused: AgentToolGrant? = null
    val followed = HashSet<String>()
    do {
        val page = load(cursor)
        val pageRevision = page.policy?.policyRevision ?: 0
        if (revision != null && revision != pageRevision) throw GatewayException(409, "cursor_stale")
        revision = pageRevision
        val mine = page.items.filter { it.agentId == proposal.agentId }
        mine.firstOrNull { if (proposal.editGrantId != null) it.id == proposal.editGrantId else it.originDecisionId == decisionId }?.let { own ->
            return if (own.state == "active") ToolGrantLookup.Found(own, pageRevision) else ToolGrantLookup.NoGrant(pageRevision)
        }
        val policy = page.policy
        if (reused == null && proposal.editGrantId == null && proposal.purpose == "agent_tool_grant" && policy != null) {
            reused = mine.firstOrNull {
                it.state == "active" && it.toolKey == proposal.toolKey && it.scope == proposal.scope &&
                    it.incarnation == policy.lifecycleEpoch && it.authorityEpoch == policy.authorityEpoch
            }
        }
        cursor = page.nextCursor
        if (cursor != null && !followed.add(cursor)) throw GatewayException(200, "cursor_repeated")
    } while (cursor != null)
    return reused?.let { ToolGrantLookup.Found(it, revision!!) } ?: ToolGrantLookup.NoGrant(revision!!)
}

/** How the gateway took a grant revoke. A transport failure throws instead: then nobody knows whether it was applied. */
sealed interface ToolGrantRevokeResult {
    /** [running]: operations that had started and are being stopped. */
    data class Revoked(val grant: AgentToolGrant, val running: List<String>) : ToolGrantRevokeResult
    /** 409: the grant changed since it was shown (an older revision), or it was already revoked. */
    data class Conflict(val error: String?) : ToolGrantRevokeResult
    data class Gone(val error: String?) : ToolGrantRevokeResult
    data class Refused(val status: Int, val error: String?) : ToolGrantRevokeResult
}

fun toolGrantRevokeOf(status: Int, body: JsonObject): ToolGrantRevokeResult {
    val error = body.str("error")
    return when (status) {
        in 200..299 -> (body["grant"] as? JsonObject)
            ?.let { runCatching { GatewayJson.decodeFromJsonElement(AgentToolGrant.serializer(), it) }.getOrNull() }
            ?.let { grant ->
                val running = (body["running"] as? kotlinx.serialization.json.JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty()
                ToolGrantRevokeResult.Revoked(grant, running)
            } ?: ToolGrantRevokeResult.Refused(status, error ?: "invalid_body")
        409 -> ToolGrantRevokeResult.Conflict(error)
        404, 410 -> ToolGrantRevokeResult.Gone(error)
        else -> ToolGrantRevokeResult.Refused(status, error)
    }
}

val GatewayJson = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    coerceInputValues = true
}

/** One server frame: `{v, id, ts, conv, type, data}` (gateway src/protocol.ts). */
data class Envelope(val type: String, val conv: String, val ts: String, val data: JsonElement, val seq: Long? = null) {
    val obj: JsonObject get() = data as? JsonObject ?: JsonObject(emptyMap())

    fun str(key: String): String? = obj.str(key)
}

fun parseEnvelope(text: String): Envelope? =
    runCatching { GatewayJson.parseToJsonElement(text).jsonObject }.getOrNull()?.let(::envelopeOf)

fun envelopeOf(root: JsonObject): Envelope? {
    val type = root.str("type") ?: return null
    return Envelope(type, root.str("conv") ?: "*", root.str("ts") ?: "", root["data"] ?: JsonNull, root.long("seq"))
}

/** The stored frames inside a `history` reply (`data.events`). */
fun Envelope.historyEvents(): List<Envelope> =
    (obj["events"] as? kotlinx.serialization.json.JsonArray)?.mapNotNull { (it as? JsonObject)?.let(::envelopeOf) }.orEmpty()

/** A `history` reply: the newest page, an older page (`before`) or the events missed since a reconnect (`after`). */
data class HistoryPage(val conv: String, val mode: String, val events: List<Envelope>, val hasMore: Boolean?, val reset: Boolean)

fun Envelope.historyPage(): HistoryPage =
    HistoryPage(str("conv") ?: conv, str("mode") ?: "latest", historyEvents(), obj.bool("hasMore"), obj.bool("reset") ?: false)

/** A schedule reminder the gateway pushes to paired app devices; it re-sends unacknowledged ones on every `hello`. */
data class Reminder(
    val id: String,
    val title: String,
    /** ISO-8601 with offset (`2026-09-28T15:00:00.000+09:00`) or a plain date (`2026-09-28`) for all-day events. */
    val start: String,
    val end: String?,
    val allDay: Boolean,
    val minutesBefore: Int,
    val note: String,
)

/** The reminder carried by a `reminder` envelope, or null when this is not one or its data is malformed. */
fun Envelope.reminder(): Reminder? {
    if (type != "reminder") return null
    val o = data as? JsonObject ?: return null
    val id = o.str("id")?.takeIf { it.isNotBlank() } ?: return null
    val title = o.str("title") ?: return null
    val start = o.str("start")?.takeIf { it.isNotBlank() } ?: return null
    return Reminder(
        id = id,
        title = title,
        start = start,
        end = o.str("end")?.takeIf { it.isNotBlank() },
        allDay = o.bool("allDay") ?: false,
        minutesBefore = o.int("minutesBefore") ?: 0,
        note = o.str("note").orEmpty(),
    )
}

/** What the gateway's activity projection says a conversation is doing (gateway src/protocol.ts ConversationActivity.state). */
enum class ActivityState { Busy, Idle, Unknown }

/**
 * The gateway's current display activity for one conversation: [main] its own running turn, [works] its running delegated
 * workers, [rev] the gateway process's increasing revision of this projection. A `state.snapshot` carries every
 * conversation's entry under `data.activity`; a later `activity.updated` frame carries one conversation's new entry.
 */
data class ConversationActivity(val main: Boolean, val works: Int, val state: ActivityState, val rev: Long)

/** A structurally valid `state.snapshot`; [activity] is null when this conversation has no activity entry. */
data class ActivitySnapshot(val activity: ConversationActivity?)

private val ACTIVITY_STATES = mapOf("busy" to ActivityState.Busy, "idle" to ActivityState.Idle, "unknown" to ActivityState.Unknown)

/** [element] read as an activity, or null when a field is missing or of the wrong shape; keys this app does not know are ignored. */
fun conversationActivityOf(element: JsonElement?): ConversationActivity? {
    val o = element as? JsonObject ?: return null
    val main = o.literal("main")?.booleanOrNull ?: return null
    val works = o.literal("works")?.intOrNull?.takeIf { it >= 0 } ?: return null
    val state = o.str("state")?.let { ACTIVITY_STATES[it] } ?: return null
    val rev = o.literal("rev")?.longOrNull?.takeIf { it >= 0 } ?: return null
    return ConversationActivity(main, works, state, rev)
}

/** The JSON boolean or number under [key]; a quoted string is not one. */
private fun JsonObject.literal(key: String): JsonPrimitive? = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }

/**
 * A `state.snapshot` parsed at the activity boundary. An older gateway without `activity`, or a snapshot without [conv],
 * is valid with a null entry; malformed snapshot data, activity maps and present entries are rejected.
 */
fun Envelope.snapshotActivity(conv: String): ActivitySnapshot? {
    if (type != "state.snapshot") return null
    val snapshot = data as? JsonObject ?: return null
    val activityElement = snapshot["activity"] ?: return ActivitySnapshot(null)
    val activities = activityElement as? JsonObject ?: return null
    val entry = activities[conv] ?: return ActivitySnapshot(null)
    return ActivitySnapshot(conversationActivityOf(entry) ?: return null)
}

/** The activity an `activity.updated` frame carries, or null when this is not one or its data is malformed. */
fun Envelope.activityUpdate(): ConversationActivity? = if (type == "activity.updated") conversationActivityOf(data) else null

/** The published report message a report-only `turn.completed` names (`report_event_seq`); null for ordinary turns. */
fun Envelope.reportEventSeq(): Long? = if (type == "turn.completed") obj.long("report_event_seq") else null

/**
 * What a finished turn reads aloud: a report-only turn its published message ([textAt] looks it up by seq),
 * an ordinary user turn the last answer as before.
 */
fun speechTextForTurn(turn: Envelope, lastAnswer: String?, textAt: (Long) -> String?): String? {
    val reportSeq = turn.reportEventSeq()
    return if (reportSeq == null) lastAnswer else textAt(reportSeq)
}

internal fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.contentOrNull

internal fun JsonObject.int(key: String): Int? = (this[key] as? JsonPrimitive)?.intOrNull

internal fun JsonObject.long(key: String): Long? = (this[key] as? JsonPrimitive)?.longOrNull

internal fun JsonObject.bool(key: String): Boolean? = (this[key] as? JsonPrimitive)?.booleanOrNull

internal fun JsonObject.obj(key: String): JsonObject = this[key] as? JsonObject ?: JsonObject(emptyMap())

/** `GET /api/device/status` and `POST /api/device/request` bodies. */
data class PairingStatus(
    val state: String,
    val code: String? = null,
    val name: String? = null,
    val msLeft: Long? = null,
    val attemptsLeft: Int? = null,
    val locked: Boolean = false,
    val error: String? = null,
) {
    companion object {
        fun from(o: JsonObject) = PairingStatus(
            state = o.str("state") ?: "none",
            code = o.str("code"),
            name = o.str("name"),
            msLeft = o.long("msLeft"),
            attemptsLeft = o.int("attemptsLeft"),
            locked = o.bool("locked") ?: false,
            error = o.str("error"),
        )
    }
}

/**
 * `GET /api/device/status` answer. Only a 2xx JSON object with a string `state` is the gateway's answer; an HTTP error
 * (for example a proxy's HTML 502), a body that is not a JSON object, or a missing `state` throws [GatewayException], so a
 * caller never mistakes it for `state: "none"` and never drops the device credential on it.
 */
fun pairingStatusOf(httpStatus: Int, body: String): PairingStatus {
    val json = runCatching { GatewayJson.parseToJsonElement(body) }.getOrNull() as? JsonObject
    if (httpStatus !in 200..299) throw GatewayException(httpStatus, json?.str("error") ?: "http_$httpStatus")
    val state = json?.get("state") as? JsonPrimitive
    if (state == null || !state.isString) throw GatewayException(httpStatus, "malformed_pairing_status")
    return PairingStatus.from(json)
}

/**
 * `GET /api/settings/voice`: the gateway's voice setting from a 2xx `{"enabled":boolean}`. Any other answer (an older
 * gateway's 404, an error, a malformed body) is null: the setting is unknown and the app keeps voice on.
 */
fun voiceEnabledOf(httpStatus: Int, body: String): Boolean? {
    if (httpStatus !in 200..299) return null
    val json = runCatching { GatewayJson.parseToJsonElement(body) }.getOrNull() as? JsonObject ?: return null
    val enabled = json["enabled"] as? JsonPrimitive ?: return null
    return if (enabled.isString) null else enabled.booleanOrNull
}

/** A pairing request's answer plus the `zgw_device` cookie value (`<id>.<secret>`) it set, if any. */
data class PairingResult(val status: PairingStatus, val credential: String?, val httpStatus: Int)

private val DEVICE_COOKIE_VALUE = Regex("^$DEVICE_COOKIE=([0-9a-f]{16}\\.[0-9a-f]{64})(;|$)")

fun parseDeviceCookie(setCookie: String): String? = DEVICE_COOKIE_VALUE.find(setCookie.trim())?.groupValues?.get(1)

fun deviceIdOf(credential: String): String = credential.substringBefore('.')

/** The gateway keeps at most this many photos on the memo (`PUT /api/memo` refuses more). */
const val MEMO_MAX_IMAGES = 2

/** `GET/PUT /api/memo` and the `memo.updated` event. [images] are upload names served at `/api/media/<name>`. */
@Serializable
data class Memo(
    val text: String = "",
    val width: Int? = null,
    val height: Int? = null,
    val images: List<String> = emptyList(),
    val updatedAt: String? = null,
    val clientId: String? = null,
)

/** One entry of `GET /api/commands`: an omo slash command (`extension`, `prompt`) or a skill (`skill`, named `skill:<name>`). */
@Serializable
data class SlashCommand(val name: String, val description: String = "", val source: String = "")

private val SLASH_QUERY = Regex("^/(\\S*)$")
private val SOURCE_ORDER = listOf("skill", "extension", "prompt")

/** The text after a lone leading slash (`/fr` -> `fr`, `/` -> ``); null once the draft has whitespace or no leading slash. */
fun slashQuery(text: String): String? = SLASH_QUERY.matchEntire(text)?.groupValues?.get(1)

/**
 * The menu for [query], ranked like the web (web/slash.js): name prefix matches first (a skill also matches without
 * `skill:`), then name substrings, then description matches; ties go skill, extension, prompt, then by name.
 */
fun filterCommands(list: List<SlashCommand>, query: String): List<SlashCommand> {
    val q = query.lowercase()
    fun rank(c: SlashCommand): Int? {
        val name = c.name.lowercase()
        val bare = name.removePrefix("skill:")
        return when {
            q.isEmpty() || name.startsWith(q) || bare.startsWith(q) -> 0
            q in name -> 1
            q in c.description.lowercase() -> 2
            else -> null
        }
    }
    fun sourceRank(c: SlashCommand) = SOURCE_ORDER.indexOf(c.source).let { if (it < 0) SOURCE_ORDER.size else it }
    return list.mapNotNull { c -> rank(c)?.let { c to it } }
        .sortedWith(compareBy({ it.second }, { sourceRank(it.first) }, { it.first.name }))
        .map { it.first }
}

/** What picking [command] puts in the draft: the command with a trailing space, ready for its arguments; never sent by itself. */
fun commandInsertText(command: SlashCommand): String = "/${command.name} "

/** One model omo can run, as `GET /api/model` lists it. */
@Serializable
data class ModelChoice(val provider: String, val id: String, val name: String)

/** `GET/PUT /api/model` and the `model.changed` event: the model omo is on and the ones it offers. */
@Serializable
data class ModelInfo(
    val current: ModelChoice? = null,
    val thinkingLevel: String? = null,
    val options: List<ModelChoice> = emptyList(),
    /** A chosen model held until the next message compacts the context for it; null when nothing waits. */
    val pending: ModelChoice? = null,
)

@Serializable
data class QuestionOption(val label: String, val description: String? = null)

@Serializable
data class Question(
    val id: String,
    val header: String? = null,
    val question: String = "",
    val options: List<QuestionOption> = emptyList(),
    val multiSelect: Boolean = false,
    /** Only an explicit `false` makes a question optional (gateway store.ts completeDecisionAnswer). */
    val required: Boolean = true,
)

/** `action.request` data: a permission/select/confirm/input dialog or an ask_user_question card (`method: "question"`). */
@Serializable
data class ActionRequest(
    val actionId: String,
    /** Durable decision identity when the gateway could bind this card; null only for a truly legacy card. */
    val decisionId: String? = null,
    val conv: String = MAIN_CONV,
    val method: String,
    val permission: Boolean = false,
    val title: String = "",
    val detail: String = "",
    val options: List<String> = emptyList(),
    val questions: List<Question> = emptyList(),
    val createdAt: Long = 0,
    /** Null when the request has no engine wait (a report-born replacement question). */
    val deadlineAt: Long? = null,
)

data class QuestionAnswer(val selected: List<String>, val text: String? = null)

sealed interface ActionAnswer {
    val actionId: String

    data class Value(override val actionId: String, val value: String) : ActionAnswer
    data class Confirm(override val actionId: String, val confirmed: Boolean) : ActionAnswer
    data class Cancel(override val actionId: String) : ActionAnswer
    data class Questions(override val actionId: String, val answers: Map<String, QuestionAnswer>, val comment: String) : ActionAnswer
}

/** Client frames the gateway accepts (gateway src/protocol.ts ClientMessage). */
object ClientMessages {
    const val CLIENT = "android"

    /**
     * A chat socket declares what it understands: host documents, `sendModes` (improvement 696) because it sends
     * `input.text` with a `mode` ([sendModesSupported]), and `textReceipts` (bug 717) because it waits for the receipt of a
     * text ([textReceiptsSupported]). A notify-only socket declares nothing.
     */
    fun hello(version: String, notifyOnly: Boolean = false): String = frame("hello") {
        put("data", buildJsonObject {
            put("client", CLIENT); put("version", version)
            if (!notifyOnly) put("capabilities", buildJsonObject { put("hostFileAttachments", 1); put("sendModes", 1); put("textReceipts", 1) })
        })
    }

    fun historyGet(conv: String, before: Long? = null, after: Long? = null, limit: Int? = null): String = frame("history.get") {
        put("conv", conv)
        before?.let { put("before", it) }
        after?.let { put("after", it) }
        limit?.let { put("limit", it) }
    }

    /**
     * [images] are names returned by `POST /api/upload`; the key is left out when there are none. [mode] (improvement 696)
     * goes beside the unchanged [text]; a plain send has no such key. [submissionId] is required with [attachments]; a text
     * carries it only for a gateway that answers with a receipt ([Outbox.frameOf]).
     */
    fun text(conv: String, text: String, images: List<String> = emptyList(), references: List<Long> = emptyList(),
             attachments: List<String> = emptyList(), submissionId: String? = null, mode: SendMode? = null): String = frame("input.text") {
        require(attachments.isEmpty() || (!submissionId.isNullOrBlank() && attachments.size <= 4 && attachments.distinct().size == attachments.size))
        put("conv", conv)
        put("data", buildJsonObject {
            put("text", text)
            if (images.isNotEmpty()) put("images", buildJsonArray { images.forEach { add(JsonPrimitive(it)) } })
            if (references.isNotEmpty()) put("references", buildJsonArray { references.forEach { add(JsonPrimitive(it)) } })
            if (attachments.isNotEmpty()) put("attachments", buildJsonArray { attachments.forEach { add(JsonPrimitive(it)) } })
            submissionId?.let { put("submissionId", it) }
            mode?.let { put("mode", it.code) }
        })
    }

    fun reminderAck(id: String): String = frame("reminder.ack") {
        put("data", buildJsonObject { put("id", id) })
    }

    fun interrupt(conv: String): String = frame("input.interrupt") {
        put("conv", conv)
        put("data", JsonObject(emptyMap()))
    }

    /**
     * Asks what holds a plain new session now and what a forced one would move and stop; the gateway answers this socket
     * with `conversation.force.preview`.
     */
    fun forcePreview(conv: String): String = frame("conversation.force.preview") {
        put("conv", conv)
    }

    /** Starts a new engine session for [conv]; a change the gateway holds comes back as an `error` frame (`turn_running` or `rotation_held`). */
    fun rotate(conv: String): String = frame("conversation.rotate") {
        put("conv", conv)
    }

    /** Schedules the forced new session; a refusal comes back as an `error` frame (`force_agent_unsupported` for an agent conversation). */
    fun forceRotate(conv: String): String = frame("conversation.rotate") {
        put("conv", conv)
        put("force", true)
    }

    /**
     * A chat-card answer. When the card's decision is known, [expectedRevision] and [submissionId] let the gateway apply it
     * only against the revision the user saw; without them it checks the live request itself (older clients).
     */
    fun action(conv: String, answer: ActionAnswer, expectedRevision: Int? = null, submissionId: String? = null): String = frame("input.action") {
        put("conv", conv)
        put("data", buildJsonObject {
            put("actionId", answer.actionId)
            expectedRevision?.let { put("expectedRevision", it) }
            submissionId?.let { put("submissionId", it) }
            when (answer) {
                is ActionAnswer.Value -> put("value", answer.value)
                is ActionAnswer.Confirm -> put("confirmed", answer.confirmed)
                is ActionAnswer.Cancel -> put("cancel", true)
                is ActionAnswer.Questions -> {
                    put("answers", buildJsonObject {
                        for ((id, a) in answer.answers) {
                            put(id, buildJsonObject {
                                put("selected", buildJsonArray { a.selected.forEach { add(JsonPrimitive(it)) } })
                                if (!a.text.isNullOrBlank()) put("text", a.text)
                            })
                        }
                    })
                    put("comment", answer.comment)
                }
            }
        })
    }

    private fun frame(type: String, body: kotlinx.serialization.json.JsonObjectBuilder.() -> Unit): String =
        buildJsonObject {
            put("type", type)
            body()
        }.toString()
}

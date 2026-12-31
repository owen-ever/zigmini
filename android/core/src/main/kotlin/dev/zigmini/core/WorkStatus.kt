package dev.zigmini.core

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.booleanOrNull
import dev.zigmini.core.strings.WorkStatusStrings
import java.time.Instant
import java.time.format.DateTimeParseException

/** One row of the gateway's work status (gateway src/work-status.ts WorkStatusItem): a conversation's main session or a delegated work. */
enum class WorkItemKind { Session, Work }

enum class WorkItemState { Running, WaitingInput, Broken, Waiting, Unresponsive, Unknown, Idle, Completed, Failed, Cancelled }

data class WorkStatusItem(
    val kind: WorkItemKind,
    /** Conversation id for a session, work id for a work. */
    val id: String,
    val conv: String,
    val title: String,
    val state: WorkItemState,
    val updatedAt: String,
    val reported: Long = 0,
    val waitingFor: String? = null,
    val note: String? = null,
    /** The model applied when the work started. */
    val model: WorkModel? = null,
    val currentModel: WorkModel? = null,
    val childModels: List<ChildWorkModel> = emptyList(),
    val heavy: HeavyWorkStatus? = null,
    /** Bug 765: true only on an unresponsive work of which nothing runs any more; it stopped before it finished. */
    val stopped: Boolean = false,
)

data class HeavyWorkStatus(val holding: List<HeavyUse>, val waiting: List<HeavyUse>)

/** Improvement 514: what an expected time rests on, the median of past runs or the number of changed files. */
sealed interface HeavyBasis {
    data class Runs(val runs: Int) : HeavyBasis
    data class Files(val files: Int) : HeavyBasis
}

/** Improvement 514: [Unknown] is the gateway's explicit null; an absent field (older gateway) is no estimate at all. */
sealed interface HeavyEstimate {
    data object Unknown : HeavyEstimate
    data class At(val at: String, val basis: HeavyBasis?) : HeavyEstimate
}

/**
 * Improvement 514: how many heavy slots exist now, how many hold a command, and why the total is what it is. Improvement 993:
 * [ceiling] is the most this computer allows and [lacks] what it has too little of for one more; an older gateway sends neither.
 */
data class HeavyCapacity(val total: Int, val used: Int, val reason: String, val ceiling: Int? = null, val lacks: String? = null)

/**
 * One heavy command. Improvement 514 adds [expectedEnd] and [inputChangedAt] for a holder and [position],
 * [expectedStart] and [prioritized] for a waiter; an older gateway leaves them at their defaults.
 */
data class HeavyUse(
    val kind: String,
    val command: String?,
    val startedAt: String?,
    val slots: List<String> = emptyList(),
    val expectedEnd: HeavyEstimate? = null,
    val inputChangedAt: String? = null,
    val position: Int? = null,
    val expectedStart: HeavyEstimate? = null,
    val prioritized: Boolean = false,
)

private fun JsonElement?.isoTime(): String? = nonBlankString()?.takeIf { runCatching { Instant.parse(it) }.isSuccess }

private fun JsonElement?.intAtLeast(min: Int): Int? =
    (this as? JsonPrimitive)?.takeUnless { it.isString }?.intOrNull?.takeIf { it >= min }

private fun heavyBasisOf(element: JsonElement?): HeavyBasis? {
    val basis = element as? JsonObject ?: return null
    basis["runs"].intAtLeast(1)?.let { return HeavyBasis.Runs(it) }
    return basis["files"].intAtLeast(0)?.let { HeavyBasis.Files(it) }
}

/** A null time is [HeavyEstimate.Unknown]; an absent or unreadable one is no estimate, as from an older gateway. */
private fun JsonObject.estimate(key: String): HeavyEstimate? = when (val value = this[key]) {
    JsonNull -> HeavyEstimate.Unknown
    else -> value.isoTime()?.let { HeavyEstimate.At(it, heavyBasisOf(this["basis"])) }
}

private fun heavyUsesOf(element: JsonElement?, holding: Boolean): List<HeavyUse> =
    (element as? JsonArray).orEmpty().mapNotNull {
        val row = it as? JsonObject ?: return@mapNotNull null
        val kind = row["kind"].nonBlankString() ?: return@mapNotNull null
        val use = HeavyUse(kind, row["command"].nonBlankString(), row["startedAt"].isoTime())
        if (holding) {
            use.copy(
                slots = (row["slots"] as? JsonArray).orEmpty().mapNotNull { slot -> slot.nonBlankString() },
                expectedEnd = row.estimate("expectedEndAt"),
                inputChangedAt = row["inputChangedAt"].isoTime(),
            )
        } else {
            use.copy(
                position = row["position"].intAtLeast(1),
                expectedStart = row.estimate("expectedStartAt"),
                prioritized = (row["prioritized"] as? JsonPrimitive)?.takeUnless { p -> p.isString }?.booleanOrNull == true,
            )
        }
    }

private fun heavyWorkStatusOf(element: JsonElement?): HeavyWorkStatus? {
    val row = element as? JsonObject ?: return null
    val holding = heavyUsesOf(row["holding"], holding = true)
    val waiting = heavyUsesOf(row["waiting"], holding = false)
    return HeavyWorkStatus(holding, waiting).takeUnless { holding.isEmpty() && waiting.isEmpty() }
}

private fun heavyCapacityOf(element: JsonElement?): HeavyCapacity? {
    val capacity = element as? JsonObject ?: return null
    val total = capacity["total"].intAtLeast(0) ?: return null
    val used = capacity["used"].intAtLeast(0) ?: return null
    val reason = (capacity["reason"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null
    return HeavyCapacity(total, used, reason, capacity["ceiling"].intAtLeast(0), capacity["lacks"].nonBlankString())
}

/** Improvement 349: the model the engine actually applied, not the requested model. */
data class WorkModel(val provider: String, val id: String, val thinkingLevel: String?, val at: String)

data class ChildWorkModel(val provider: String, val id: String, val count: Int)

private fun JsonObject.modelString(key: String): String? =
    this[key].nonBlankString()

private fun JsonElement?.nonBlankString(): String? =
    (this as? JsonPrimitive)?.takeIf { it.isString && it.content.isNotBlank() }?.content

private fun workModelOf(element: JsonElement?): WorkModel? {
    val model = element as? JsonObject ?: return null
    val provider = model.modelString("provider") ?: return null
    val id = model.modelString("id") ?: return null
    val thinkingLevel = when (val level = model["thinkingLevel"]) {
        JsonNull -> null
        else -> level.nonBlankString() ?: return null
    }
    val at = model.modelString("at") ?: return null
    try {
        Instant.parse(at)
    } catch (_: DateTimeParseException) {
        return null
    }
    return WorkModel(provider, id, thinkingLevel, at)
}

private fun childModelsOf(element: JsonElement?): List<ChildWorkModel> =
    (element as? JsonArray).orEmpty().mapNotNull {
        val row = it as? JsonObject ?: return@mapNotNull null
        val provider = row.modelString("provider") ?: return@mapNotNull null
        val id = row.modelString("id") ?: return@mapNotNull null
        val count = (row["count"] as? JsonPrimitive)?.takeUnless { it.isString }?.content
            ?.toIntOrNull()?.takeIf { it >= 1 } ?: return@mapNotNull null
        ChildWorkModel(provider, id, count)
    }

/** The gateway's ordered list (running first) at revision [rev]; only a larger rev from the same connection replaces it. */
const val WORK_SLOTS = 6

data class WorkStatus(
    val rev: Long,
    val items: List<WorkStatusItem>,
    val slots: List<WorkStatusItem?> = List(WORK_SLOTS) { items.filter { it.kind == WorkItemKind.Work }.getOrNull(it) },
    val queued: Int = 0,
    /** Improvement 514: present only while the gateway's heavy-slot switch is on. */
    val heavyCapacity: HeavyCapacity? = null,
)

private val SESSION_STATES = mapOf("running" to WorkItemState.Running, "idle" to WorkItemState.Idle, "unknown" to WorkItemState.Unknown)
internal val WORK_STATES = mapOf(
    "running" to WorkItemState.Running, "waiting_input" to WorkItemState.WaitingInput, "waiting" to WorkItemState.Waiting,
    "unknown" to WorkItemState.Unknown, "completed" to WorkItemState.Completed, "failed" to WorkItemState.Failed,
    "cancelled" to WorkItemState.Cancelled,
    "unresponsive" to WorkItemState.Unresponsive, "broken" to WorkItemState.Broken,
)

/**
 * What a waiting work can wait for (gateway `waitingFor`): its sub-works, its next instruction (bug 767: it finished the last
 * one and is still open), or another work that took over the rest (bug 931). Any other value, as a newer gateway may send, is
 * dropped, so that work shows as a plain wait.
 */
private val WAITING_FOR = setOf("children", "instruction", "work")

private fun workStatusItemOf(element: JsonElement): WorkStatusItem? {
    val o = element as? JsonObject ?: return null
    val (kind, states) = when (o.str("kind")) {
        "session" -> WorkItemKind.Session to SESSION_STATES
        "work" -> WorkItemKind.Work to WORK_STATES
        else -> return null
    }
    val state = o.str("state")?.let { states[it] } ?: return null
    val strings = listOf("id", "conv", "title", "updatedAt").map { key -> (o[key] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return null }
    val reported = if (kind == WorkItemKind.Work) {
        (o["reported"] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull?.takeIf { it >= 0 } ?: 0
    } else 0
    val waitingFor = if (kind == WorkItemKind.Work && state == WorkItemState.Waiting) {
        (o["waitingFor"] as? JsonPrimitive)?.takeIf { it.isString && it.content in WAITING_FOR }?.content
    } else null
    val stopped = kind == WorkItemKind.Work && state == WorkItemState.Unresponsive &&
        (o["stopped"] as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull == true
    val note = if (kind == WorkItemKind.Work) {
        (o["note"] as? JsonPrimitive)?.takeIf { it.isString }?.content
    } else null
    val model = if (kind == WorkItemKind.Work) workModelOf(o["model"]) else null
    val currentModel = if (kind == WorkItemKind.Work) {
        workModelOf(o["currentModel"])?.takeUnless { it.copy(at = model?.at ?: it.at) == model }
    } else null
    val childModels = if (kind == WorkItemKind.Work) childModelsOf(o["childModels"]) else emptyList()
    return WorkStatusItem(kind, strings[0], strings[1], strings[2], state, strings[3], reported, waitingFor, note, model, currentModel, childModels, heavyWorkStatusOf(o["heavy"]), stopped)
}

/** Protocol boundary: a malformed list is rejected, a malformed entry is dropped, unknown keys are ignored. */
fun workStatusOf(element: JsonElement?): WorkStatus? {
    val o = element as? JsonObject ?: return null
    val rev = (o["rev"] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull?.takeIf { it >= 0 } ?: return null
    val items = o["items"] as? JsonArray ?: return null
    val parsed = items.mapNotNull(::workStatusItemOf)
    val source = if ("slots" !in o) {
        parsed.filter { it.kind == WorkItemKind.Work }
    } else {
        (o["slots"] as? JsonArray).orEmpty().map { entry ->
            workStatusItemOf(entry)?.takeIf { it.kind == WorkItemKind.Work }
        }
    }
    val slots = List(WORK_SLOTS) { source.getOrNull(it) }
    val queued = (o["queued"] as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull?.takeIf { it >= 0 } ?: 0
    return WorkStatus(rev, parsed, slots, queued, heavyCapacityOf(o["heavyCapacity"]))
}

/** The list a `state.snapshot` carries under `workStatus`; null for other frames and for an older gateway without one. */
fun Envelope.snapshotWorkStatus(): WorkStatus? = if (type == "state.snapshot") workStatusOf(obj["workStatus"]) else null

/** The list a `work.status` frame carries, or null when this is not one or its data is malformed. */
fun Envelope.workStatusUpdate(): WorkStatus? = if (type == "work.status") workStatusOf(data) else null

/** "just now", "N min ago", "N h ago", "N d ago" (or the Korean forms) from [iso] to [nowMs]; empty for an unreadable time. */
fun relativeTime(iso: String, nowMs: Long, lang: UiLanguage = UiLanguage.EN): String {
    val at = runCatching { Instant.parse(iso).toEpochMilli() }.getOrNull() ?: return ""
    val seconds = maxOf(0L, (nowMs - at) / 1000)
    return when {
        seconds < 60 -> I18n.t(WorkStatusStrings, "ago.now", lang)
        seconds < 3600 -> I18n.t(WorkStatusStrings, "ago.minutes", lang, "count" to (seconds / 60).toString())
        seconds < 86_400 -> I18n.t(WorkStatusStrings, "ago.hours", lang, "count" to (seconds / 3600).toString())
        else -> I18n.t(WorkStatusStrings, "ago.days", lang, "count" to (seconds / 86_400).toString())
    }
}

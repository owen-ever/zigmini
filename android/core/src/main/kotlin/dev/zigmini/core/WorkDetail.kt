package dev.zigmini.core

import dev.zigmini.core.strings.WorkDetailStrings
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import java.time.ZoneId

// The detail of one work and the rules of the work page around the drawing, the ones of the web page (web/workpage.js). The
// rule functions below the parser are written without inline helpers on purpose: WorkDetailMutationTest mutates their bytecode.

/** One report of a work. [kind] is the gateway's word (progress, waiting, question, completed, failed, cancelled, observation). */
data class WorkReport(val at: String, val kind: String?, val summary: String)

/**
 * What the board ([WorkStatusItem]) does not carry of one work (`GET /api/works/<id>`, gateway src/work-detail.ts): when it
 * started, when it was last active, the whole reason of its state and its newest reports, newest first.
 */
data class WorkDetail(val createdAt: String, val lastActivityAt: String?, val reason: String?, val activity: List<WorkReport>)

private const val HOUR_MS = 3_600_000L

private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
private fun JsonObject.time(key: String): String? = text(key)?.takeIf { runCatching { Instant.parse(it) }.isSuccess }

private fun workReportOf(element: JsonElement): WorkReport? {
    val json = element as? JsonObject ?: return null
    return WorkReport(json.time("at") ?: return null, json.text("kind"), json.text("summary") ?: return null)
}

/** Protocol boundary: a malformed answer is null; a malformed report is left out. */
fun workDetailOf(body: JsonElement?): WorkDetail? {
    val json = body as? JsonObject ?: return null
    val createdAt = json.time("createdAt") ?: return null
    val reports = (json["activity"] as? JsonArray).orEmpty().mapNotNull(::workReportOf).sortedByDescending { Instant.parse(it.at) }
    return WorkDetail(createdAt, json.time("lastActivityAt"), json.text("reason")?.trim()?.takeIf { it.isNotEmpty() }, reports)
}

/**
 * Whether a detail could not be read because the gateway is older than `GET /api/works/<id>`: it answers 404 without the
 * error of a work that is gone. The page of such a gateway shows what the board knows, and nothing is asked again.
 */
fun workDetailMissing(cause: Throwable): Boolean {
    if (cause !is GatewayException) return false
    return cause.error == "http_404"
}

/**
 * What a detail was read for. It is read again when the mark of the work on screen is another one than that of the last read:
 * another work, or the same one that moved on. The old detail stays meanwhile only for the same [id], and an answer counts only
 * while its mark is still the last one asked for.
 */
data class WorkMark(val id: String, val state: WorkItemState, val updatedAt: String, val reported: Long)

fun workMarkOf(work: WorkStatusItem): WorkMark = WorkMark(work.id, work.state, work.updatedAt, work.reported)

/** How a state is told where a colour tells it too; it is always also written in words. */
enum class WorkTone { Danger, Warn, Ok, Plain }

private val STATE_TONES = mapOf(
    WorkItemState.Failed to WorkTone.Danger, WorkItemState.Broken to WorkTone.Danger, WorkItemState.Unresponsive to WorkTone.Warn,
    WorkItemState.WaitingInput to WorkTone.Warn, WorkItemState.Running to WorkTone.Ok,
)

/** An observation is the watcher saying that something is wrong. */
private val REPORT_TONES = mapOf(
    "failed" to WorkTone.Danger, "observation" to WorkTone.Warn, "question" to WorkTone.Warn, "waiting" to WorkTone.Warn, "completed" to WorkTone.Ok,
)

/** The tone of a work's state: of its tag, and of its reason. */
fun workToneOf(state: WorkItemState): WorkTone = STATE_TONES[state] ?: WorkTone.Plain

/** The tone of a report's dot by its kind; a kind this app does not know has the plain one. */
fun workReportToneOf(kind: String?): WorkTone {
    if (kind == null) return WorkTone.Plain
    return REPORT_TONES[kind] ?: WorkTone.Plain
}

/** The states that are a problem, in the order of their counts in the head of the work page. */
val WORK_TROUBLE: List<WorkItemState> = listOf(WorkItemState.Failed, WorkItemState.Broken, WorkItemState.Unresponsive)

/** How many works of the board are in each state that is a problem; a state without a work is left out. */
fun workTroubleCounts(slots: List<WorkStatusItem?>): List<Pair<WorkItemState, Int>> {
    val counts = mutableListOf<Pair<WorkItemState, Int>>()
    for (state in WORK_TROUBLE) {
        var count = 0
        for (work in slots) if (work != null && work.state == state) count++
        if (count > 0) counts.add(state to count)
    }
    return counts
}

/** The other works of the board with a problem, in the order of the board. */
fun otherProblems(slots: List<WorkStatusItem?>, shownId: String): List<WorkStatusItem> {
    val others = mutableListOf<WorkStatusItem>()
    for (work in slots) if (work != null && work.id != shownId && work.state in WORK_TROUBLE) others.add(work)
    return others
}

/**
 * The id of the work a question is about, or null. The gateway's own card about a broken work is main's question and not the
 * work's, so its [DecisionInfo.workId] is null and its payload names the work (gateway src/work-broken-card.ts).
 */
fun askedWork(decision: DecisionInfo): String? {
    val named = decision.workId
    if (named != null) return named
    if (!decision.workBroken) return null
    return (decision.payload as? JsonObject)?.text("workId")
}

/** The first of [decisions] that asks about work [workId], or null: while the inbox holds one, the detail of that work leads to it. */
fun workQuestion(decisions: Collection<DecisionInfo>, workId: String): DecisionInfo? {
    for (decision in decisions) if (askedWork(decision) == workId) return decision
    return null
}

/** When a work started: "Today 14:05", "Yesterday 14:05", and an earlier day by its date. */
fun workStartedText(iso: String, nowMs: Long, lang: UiLanguage = UiLanguage.EN, zone: ZoneId = ZoneId.systemDefault()): String =
    when (daysAgo(iso, nowMs, zone)) {
        0L -> I18n.t(WorkDetailStrings, "workpage.today", lang, "time" to clockTime(iso, zone))
        1L -> I18n.t(WorkDetailStrings, "workpage.yesterday", lang, "time" to clockTime(iso, zone))
        else -> stampOf(iso, nowMs, lang, zone)
    }

/** The time of a report or of the last activity: under an hour "12 min ago" as the cards say it, then as [stampOf]. */
fun workActivityTime(iso: String, nowMs: Long, lang: UiLanguage = UiLanguage.EN, zone: ZoneId = ZoneId.systemDefault()): String =
    if (nowMs - Instant.parse(iso).toEpochMilli() < HOUR_MS) relativeTime(iso, nowMs, lang) else stampOf(iso, nowMs, lang, zone)

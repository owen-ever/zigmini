package dev.zigmini.core

import dev.zigmini.core.strings.ForceSessionStrings
import dev.zigmini.core.strings.ScreensStrings
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/*
 * New session (plan force-rotate-6f7ef2d9, command 2): one entry starts a new engine session. An agent conversation
 * confirms and sends the plain `conversation.rotate`. For the main conversation the gateway first answers
 * `conversation.force.preview` ([ForcePreview]): what holds a plain change now (`blockers`) and what a forced one would
 * move and stop. Without blockers the same plain confirm follows. With them the dialog says why the change is held, and
 * its confirm sends the forced rotate, which the gateway schedules even while the conversation works. The gateway
 * broadcasts the live `session.force` status ([SessionForce]) once a forced change is scheduled. Both frames are read
 * tolerantly: a missing or malformed field is its empty default, so a gateway of another version never breaks the dialog.
 */

/** Only the main conversation has the forced change; an agent conversation is refused with `force_agent_unsupported`. */
fun canForceSession(conv: String): Boolean = conv == MAIN_CONV

/** A background item of the preview; [label] names it when the gateway knows one. */
data class ForcePreviewItem(val id: String = "", val label: String? = null, val startedAt: String? = null)

data class ForcePreviewTool(val id: String = "", val name: String = "", val args: String = "")

data class ForcePreviewGoal(val objective: String = "", val status: String = "")

data class ForcePreviewTodo(val phase: String = "", val content: String = "", val status: String = "")

/** A forced change that is already scheduled: both times are ISO instants as the gateway sent them. */
data class ForceScheduled(val requestedAt: String = "", val waitUntil: String? = null)

/** What the handoff note carries to the new session. */
data class ForceCarry(
    val works: Int = 0,
    val decisions: Int = 0,
    val goal: ForcePreviewGoal? = null,
    val todos: List<ForcePreviewTodo> = emptyList(),
    val children: List<ForcePreviewItem> = emptyList(),
)

/** What stops when the old session closes. */
data class ForceCut(
    val cells: List<ForcePreviewItem> = emptyList(),
    val terminals: List<ForcePreviewItem> = emptyList(),
    val monitors: List<ForcePreviewItem> = emptyList(),
    val tools: List<ForcePreviewTool> = emptyList(),
    val inProcess: List<ForcePreviewItem> = emptyList(),
    val other: List<ForcePreviewItem> = emptyList(),
)

/** `conversation.force.preview` data (gateway ForcePreview). [reason] says why the change is not [available]. */
data class ForcePreview(
    val available: Boolean = false,
    val reason: String? = null,
    val scheduled: ForceScheduled? = null,
    val turnRunning: Boolean = false,
    val dialogs: Int = 0,
    val questions: Int = 0,
    /** How long the gateway waits for background items before it closes the old session. */
    val waitMs: Long = 0,
    val carry: ForceCarry = ForceCarry(),
    val cut: ForceCut = ForceCut(),
    /** The parts of the state the gateway could not read. */
    val unknown: List<String> = emptyList(),
    /** The kinds of work that hold a plain new session now, as the gateway named them; empty lets the plain change through. */
    val blockers: List<String> = emptyList(),
)

private val NO_PREVIEW = ForcePreview()

/** The JSON string under [key]; a number or a boolean there is malformed. */
private fun JsonObject.stringAt(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

/** The JSON boolean under [key]; a quoted one is malformed. */
private fun JsonObject.flagAt(key: String): Boolean = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull ?: false

/** The JSON count under [key]; a quoted, negative or fractional number is malformed. */
private fun JsonObject.countAt(key: String): Int = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull?.coerceAtLeast(0) ?: 0

private fun JsonObject.millisAt(key: String): Long = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull?.coerceAtLeast(0) ?: 0

private fun JsonObject.objectsAt(key: String): List<JsonObject> = (this[key] as? JsonArray)?.filterIsInstance<JsonObject>().orEmpty()

private fun JsonObject.stringsAt(key: String): List<String> =
    (this[key] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.takeIf { value -> value.isString }?.content }.orEmpty()

private fun JsonObject.itemsAt(key: String): List<ForcePreviewItem> =
    objectsAt(key).map { ForcePreviewItem(it.stringAt("id").orEmpty(), it.stringAt("label"), it.stringAt("startedAt")) }

/** [data] of a `conversation.force.preview` frame; anything that is not an object is the empty preview (not available). */
fun forcePreviewOf(data: JsonElement?): ForcePreview {
    val o = data as? JsonObject ?: return NO_PREVIEW
    val carry = o.obj("carry")
    val cut = o.obj("cut")
    return ForcePreview(
        available = o.flagAt("available"),
        reason = o.stringAt("reason")?.ifBlank { null },
        scheduled = (o["scheduled"] as? JsonObject)?.let { ForceScheduled(it.stringAt("requestedAt").orEmpty(), it.stringAt("waitUntil")) },
        turnRunning = o.flagAt("turnRunning"),
        dialogs = o.countAt("dialogs"),
        questions = o.countAt("questions"),
        waitMs = o.millisAt("waitMs"),
        carry = ForceCarry(
            works = carry.countAt("works"),
            decisions = carry.countAt("decisions"),
            goal = (carry["goal"] as? JsonObject)?.let { ForcePreviewGoal(it.stringAt("objective").orEmpty(), it.stringAt("status").orEmpty()) },
            todos = carry.objectsAt("todos").map {
                ForcePreviewTodo(it.stringAt("phase").orEmpty(), it.stringAt("content").orEmpty(), it.stringAt("status").orEmpty())
            },
            children = carry.itemsAt("children"),
        ),
        cut = ForceCut(
            cells = cut.itemsAt("cells"),
            terminals = cut.itemsAt("terminals"),
            monitors = cut.itemsAt("monitors"),
            tools = cut.objectsAt("tools").map { ForcePreviewTool(it.stringAt("id").orEmpty(), it.stringAt("name").orEmpty(), it.stringAt("args").orEmpty()) },
            inProcess = cut.itemsAt("inProcess"),
            other = cut.itemsAt("other"),
        ),
        unknown = o.stringsAt("unknown"),
        blockers = o.stringsAt("blockers"),
    )
}

/** What the New session dialog offers for a conversation and the gateway's answer about it. */
enum class NewSessionStep { Loading, Unavailable, Plain, Held }

/**
 * An agent conversation reads no preview: its new session is always the plain one. The main conversation waits for the
 * gateway's preview, which refuses the change, lets the plain one through (no blockers) or names what holds it.
 */
fun newSessionStep(conv: String, preview: ForcePreview?): NewSessionStep {
    if (!canForceSession(conv)) return NewSessionStep.Plain
    if (preview == null) return NewSessionStep.Loading
    if (!preview.available) return NewSessionStep.Unavailable
    return if (preview.blockers.isEmpty()) NewSessionStep.Plain else NewSessionStep.Held
}

/** The frame the dialog's confirm button sends: the plain rotate, the forced one for a held change, or null when the step has no confirm. */
fun newSessionFrame(conv: String, preview: ForcePreview?): String? {
    val step = newSessionStep(conv, preview)
    if (step == NewSessionStep.Plain) return ClientMessages.rotate(conv)
    if (step == NewSessionStep.Held) return ClientMessages.forceRotate(conv)
    return null
}

/**
 * True for the `error` code of a plain `conversation.rotate` of the main conversation that the gateway held: a running
 * turn (`turn_running`) or an engine-side check (`rotation_held`). The app then asks the preview again and shows why.
 */
fun isRotationHeld(conv: String, code: String?): Boolean = canForceSession(conv) && (code == "turn_running" || code == "rotation_held")

enum class ForceState(val wire: String) { Scheduled("scheduled"), Waiting("waiting"), Done("done"), Failed("failed") }

/** `session.force` data: live only, never stored. [waiting] names the background items the gateway still waits for. */
data class SessionForce(
    val state: ForceState,
    val requestedAt: String = "",
    val waitUntil: String? = null,
    val waiting: List<String> = emptyList(),
    val message: String? = null,
)

/** [data] of a `session.force` frame, or null when it names no state this app knows. */
fun sessionForceOf(data: JsonElement?): SessionForce? {
    val o = data as? JsonObject ?: return null
    val wire = o.stringAt("state")
    val state = ForceState.entries.firstOrNull { it.wire == wire } ?: return null
    return SessionForce(state, o.stringAt("requestedAt").orEmpty(), o.stringAt("waitUntil"), o.stringsAt("waiting"), o.stringAt("message"))
}

private val FORCE_CLOCK: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

/** [iso] as the wall clock time in [zone], or null when it is not an ISO instant. */
private fun clockOf(iso: String?, zone: ZoneId): String? =
    iso?.let { runCatching { FORCE_CLOCK.withZone(zone).format(Instant.parse(it)) }.getOrNull() }

private fun say(key: String, lang: UiLanguage, vararg params: Pair<String, String>): String = I18n.t(ForceSessionStrings, key, lang, *params)

/** The entry's label, which also titles the plain confirm and names its button. */
fun newSessionLabel(lang: UiLanguage = UiLanguage.EN): String = say("force.title", lang)

/**
 * The status line of a scheduled forced change, or null when none runs (no status, done or failed). A waiting state
 * without a time the app can read says only that the change is scheduled.
 */
fun sessionForceLine(status: SessionForce?, lang: UiLanguage = UiLanguage.EN, zone: ZoneId = ZoneId.systemDefault()): String? {
    val state = status?.state
    if (state == ForceState.Waiting) clockOf(status.waitUntil, zone)?.let { return say("force.status.waiting", lang, "time" to it) }
    return if (state == ForceState.Scheduled || state == ForceState.Waiting) say("force.status.scheduled", lang) else null
}

/** One line of the dialog; a [heading] names the section of the lines after it. */
data class ForceDialogLine(val text: String, val heading: Boolean = false)

/**
 * The New session dialog. [confirm] is the label of the button that sends the change; null offers only [cancel].
 * [danger] marks the confirm of a held change, which forces it.
 */
data class ForceDialog(val title: String, val lines: List<ForceDialogLine>, val confirm: String?, val cancel: String, val danger: Boolean = false)

/** A count line names at most this many of its items. */
private const val FORCE_NAMES = 3
private const val MINUTE_MS = 60_000L

private fun line(text: String) = ForceDialogLine(text, false)

private fun heading(key: String, lang: UiLanguage) = ForceDialogLine(say(key, lang), true)

private fun commaList(items: List<String>): String = items.joinToString(", ")

/** [text] with up to [FORCE_NAMES] of [names] after ": " and "…" when there are more; blank names are left out. */
private fun withNames(text: String, names: List<String>): String {
    val shown = names.filter { it.isNotBlank() }
    if (shown.isEmpty()) return text
    return text + ": " + commaList(shown.take(FORCE_NAMES)) + if (shown.size > FORCE_NAMES) "…" else ""
}

private fun namesOf(items: List<ForcePreviewItem>): List<String> = items.map { it.label?.ifBlank { null } ?: it.id }

/** A count line with its item names; a zero count has no line. */
private fun countLine(key: String, lang: UiLanguage, count: Int, names: List<String>): ForceDialogLine? =
    if (count > 0) line(withNames(say(key, lang, "count" to count.toString()), names)) else null

/** The wait cap in minutes: whole minutes as they are, anything else with one decimal. */
private fun minutesOf(waitMs: Long): String {
    val tenths = Math.round(waitMs / (MINUTE_MS / 10.0))
    return if (tenths % 10 == 0L) (tenths / 10).toString() else "${tenths / 10}.${tenths % 10}"
}

/** The line of a preview that is not available: a reason this app does not know is shown as the gateway named it. */
private fun reasonLine(reason: String?, lang: UiLanguage): ForceDialogLine? = reason?.let {
    val key = "force.reason.$it"
    line(if (key in ForceSessionStrings) say(key, lang) else it)
}

/** The kinds that can hold a plain new session, in the dialog's order: the gateway's contract, the same list as the web page's. */
private val HELD_KINDS = listOf("main_turn", "dialog", "question", "goal", "todo", "children", "eval_cells", "terminals", "tool_calls", "in_process_children", "other")

/**
 * Why the plain change is held: each kind once and in the contract's order, whatever order the gateway sent. A kind this
 * app does not know counts as other background work.
 */
private fun blockerLines(blockers: List<String>, lang: UiLanguage): List<ForceDialogLine> = buildList {
    val held = HashSet<String>()
    for (kind in blockers) held.add(if (kind in HELD_KINDS) kind else "other")
    add(heading("force.held.why", lang))
    for (kind in HELD_KINDS) if (kind in held) add(line(say("force.held.why.$kind", lang)))
}

private fun whenLines(preview: ForcePreview, lang: UiLanguage, zone: ZoneId): List<ForceDialogLine> = buildList {
    val scheduled = preview.scheduled
    val holds = preview.dialogs + preview.questions
    add(heading("force.when", lang))
    if (scheduled != null) add(line(say("force.when.scheduled", lang, "time" to (clockOf(scheduled.requestedAt, zone) ?: scheduled.requestedAt))))
    if (preview.turnRunning) add(line(say("force.when.turn", lang)))
    if (holds > 0) add(line(say("force.when.holds", lang, "count" to holds.toString())))
    if (scheduled == null && !preview.turnRunning && holds <= 0) add(line(say("force.when.now", lang)))
}

private fun carryLines(carry: ForceCarry, lang: UiLanguage): List<ForceDialogLine> = buildList {
    add(heading("force.carry", lang))
    add(line(say("force.carry.recent", lang)))
    countLine("force.carry.works", lang, carry.works, emptyList())?.let(::add)
    countLine("force.carry.decisions", lang, carry.decisions, emptyList())?.let(::add)
    carry.goal?.let { add(line(say("force.carry.goal", lang, "objective" to it.objective))) }
    countLine("force.carry.todos", lang, carry.todos.size, emptyList())?.let(::add)
    countLine("force.carry.children", lang, carry.children.size, namesOf(carry.children))?.let(::add)
}

private fun cutLines(preview: ForcePreview, lang: UiLanguage): List<ForceDialogLine> = buildList {
    val cut = preview.cut
    // The gateway waits for these to end before it closes the old session; monitors stop without a wait.
    val waited = cut.cells.size + cut.terminals.size + cut.tools.size + cut.inProcess.size + cut.other.size
    add(heading("force.cut", lang))
    countLine("force.cut.cells", lang, cut.cells.size, namesOf(cut.cells))?.let(::add)
    countLine("force.cut.terminals", lang, cut.terminals.size, namesOf(cut.terminals))?.let(::add)
    countLine("force.cut.monitors", lang, cut.monitors.size, namesOf(cut.monitors))?.let(::add)
    countLine("force.cut.tools", lang, cut.tools.size, cut.tools.map { it.name })?.let(::add)
    countLine("force.cut.inProcess", lang, cut.inProcess.size, namesOf(cut.inProcess))?.let(::add)
    countLine("force.cut.other", lang, cut.other.size, namesOf(cut.other))?.let(::add)
    if (waited == 0 && cut.monitors.isEmpty()) add(line(say("force.cut.nothing", lang)))
    if (waited > 0) add(line(say("force.cut.wait", lang, "minutes" to minutesOf(preview.waitMs))))
    if (preview.unknown.isNotEmpty()) add(line(say("force.unknown", lang, "items" to commaList(preview.unknown))))
}

/**
 * The New session dialog of [conv], by its [newSessionStep]. The plain confirm asks once and its button is named like
 * the entry. For the main conversation [preview] is null while the gateway has not answered yet (only a waiting line and
 * Cancel); a preview that is not available shows only its reason and Cancel; one with blockers says why the plain change
 * is held and what the forced change moves and stops, and its confirm forces the change. Times are shown in [zone].
 */
fun newSessionDialog(conv: String, preview: ForcePreview?, lang: UiLanguage = UiLanguage.EN, zone: ZoneId = ZoneId.systemDefault()): ForceDialog {
    val title = say("force.title", lang)
    val cancel = I18n.t(ScreensStrings, "screens.cancel", lang)
    val step = newSessionStep(conv, preview)
    if (step == NewSessionStep.Plain) return ForceDialog(title, listOf(line(say("force.plain.ask", lang)), line(say("force.plain.note", lang))), title, cancel, false)
    if (preview == null) return ForceDialog(title, listOf(line(I18n.t(ScreensStrings, "screens.loadingList", lang))), null, cancel, false)
    if (step == NewSessionStep.Unavailable) return ForceDialog(title, listOfNotNull(reasonLine(preview.reason, lang)), null, cancel, false)
    val lines = listOf(line(say("force.held.intro", lang))) + blockerLines(preview.blockers, lang) + whenLines(preview, lang, zone) +
        carryLines(preview.carry, lang) + cutLines(preview, lang)
    return ForceDialog(say("force.held.title", lang), lines, say("force.held.confirm", lang), cancel, true)
}

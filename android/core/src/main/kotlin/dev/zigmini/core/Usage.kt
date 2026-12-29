package dev.zigmini.core

import dev.zigmini.core.strings.UsageStrings
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.longOrNull
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale

// The AI subscription usage (`GET /api/usage`, gateway src/usage-api.ts). The rules are the ones of the web page's panel
// (web/usage.js), so the phone and the web page show the same rows, values and words for the same answer.

/** The providers in the order of their rows. [title] is the provider's own name, which no language changes. */
enum class UsageProvider(val wire: String, val title: String) { Claude("claude", "Claude"), ChatGpt("chatgpt", "ChatGPT") }

/** [Stale]: the provider refused the last read, so the windows are the ones read at [UsageAccount.readAt]. */
enum class UsageState(val wire: String) { Ok("ok"), Stale("stale"), Failed("failed"), SignIn("sign_in"), NotShared("not_shared") }

/** One limit of an account. [model] is null for a limit of no single model, [seconds] is how long the window is. */
data class UsageWindow(val label: String, val model: String?, val seconds: Long?, val usedPercent: Int, val resetsAt: String?)

data class UsageAccount(
    val provider: UsageProvider,
    /** The account's place among the accounts of its provider, from 1. */
    val number: Int,
    val name: String,
    val pinned: Boolean,
    val state: UsageState,
    val windows: List<UsageWindow>,
    val readAt: String?,
)

data class Usage(val accounts: List<UsageAccount>, val readAt: String?)

private const val WEEK_SECONDS = 604_800L
private const val DAY_SECONDS = 86_400L
private const val MINUTE_MS = 60_000L

private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
private fun JsonObject.literal(key: String): JsonPrimitive? = (this[key] as? JsonPrimitive)?.takeIf { !it.isString }
private fun JsonObject.time(key: String): String? = text(key)?.takeIf { runCatching { Instant.parse(it) }.isSuccess }

private fun msOf(iso: String): Long = Instant.parse(iso).toEpochMilli()

private fun usageWindowOf(element: JsonElement): UsageWindow? {
    val json = element as? JsonObject ?: return null
    val label = json.text("label") ?: return null
    val used = json.literal("usedPercent")?.doubleOrNull?.takeIf { it.isFinite() } ?: return null
    val model = json.text("model")?.takeIf { it.isNotEmpty() }
    val seconds = json.literal("seconds")?.longOrNull?.takeIf { it > 0 }
    return UsageWindow(label, model, seconds, Math.round(used).coerceIn(0L, 100L).toInt(), json.time("resetsAt"))
}

private fun usageAccountOf(element: JsonElement): UsageAccount? {
    val json = element as? JsonObject ?: return null
    val provider = json.text("provider").let { wire -> UsageProvider.entries.firstOrNull { it.wire == wire } } ?: return null
    val number = json.literal("number")?.intOrNull?.takeIf { it >= 1 } ?: return null
    val name = json.text("name") ?: return null
    val state = json.text("state").let { wire -> UsageState.entries.firstOrNull { it.wire == wire } } ?: return null
    val windows = (json["windows"] as? JsonArray).orEmpty().mapNotNull(::usageWindowOf)
    return UsageAccount(provider, number, name, json.literal("pinned")?.booleanOrNull == true, state, windows, json.time("readAt"))
}

/** Protocol boundary: a malformed answer is null; a malformed account or window, or one of a state this app does not know, is left out. */
fun usageOf(body: JsonElement?): Usage? {
    val json = body as? JsonObject ?: return null
    val accounts = json["accounts"] as? JsonArray ?: return null
    return Usage(accounts.mapNotNull(::usageAccountOf), json.time("readAt"))
}

/** Why a read gave no new values. The last good ones stay on screen through both: [Held] without a word, [Failed] with a notice and Retry. */
enum class UsageFailure { Held, Failed }

/** Refusals that pass by themselves: the gateway holds requests during an update (503) and while a session changes (409). */
private val TEMPORARY = mapOf(503 to "maintenance_held", 409 to "session_rotating")

fun usageFailureOf(cause: Throwable): UsageFailure =
    if (cause is GatewayException && TEMPORARY[cause.status] == cause.error) UsageFailure.Held else UsageFailure.Failed

/** The gateway keeps what it read for ten minutes, so asking more often gives nothing new. */
const val USAGE_EVERY_MS = 600_000L

/**
 * Whether the usage is asked for at [nowMs]: it was never asked ([askedAtMs] is null), or the last time is ten minutes ago.
 * Like [usageSideOf] and [usageNoticeOf] it is written without inline helpers on purpose: UsageMutationTest mutates its bytecode.
 */
fun usageDue(askedAtMs: Long?, nowMs: Long): Boolean {
    if (askedAtMs == null) return true
    return nowMs - askedAtMs >= USAGE_EVERY_MS
}

/** The words the panel has above its values. [Kept]: the last read failed, and the values of an earlier one stay on screen. */
enum class UsageNotice { Reading, Failed, Held, Kept, Empty }

/**
 * What the panel says above its values, or null when the values say it all. Without values it says that they are read, or why
 * there are none; a panel that was never asked says nothing. With values it says that they are old, or that no account is
 * signed in. A refusal that passes by itself needs no word while the last values stand.
 */
fun usageNoticeOf(usage: Usage?, loading: Boolean, failure: UsageFailure?): UsageNotice? {
    if (usage == null) {
        if (loading) return UsageNotice.Reading
        if (failure == UsageFailure.Failed) return UsageNotice.Failed
        if (failure == UsageFailure.Held) return UsageNotice.Held
        return null
    }
    if (failure == UsageFailure.Failed) return UsageNotice.Kept
    if (failure == null && usage.accounts.isEmpty()) return UsageNotice.Empty
    return null
}

/** An account's place in a row; [window] is null where the account has no such limit. */
data class UsageCell(val account: UsageAccount, val window: UsageWindow?)

/** One row: the weekly limit of [provider], or with a [model] that model's week, with a cell for each account of the provider. */
data class UsageLimit(val provider: UsageProvider, val model: String?, val cells: List<UsageCell>) {
    /** In a model's row an account without that limit keeps its place empty: the weekly row already says why. */
    fun isEmpty(cell: UsageCell): Boolean = model != null && cell.window == null

    /** How many accounts the row's head counts. */
    val accounts: Int get() = cells.count { !isEmpty(it) }
}

/** An account's week of [model], or with null the week that belongs to no single model. */
private fun weekOf(account: UsageAccount, model: String?): UsageWindow? =
    account.windows.firstOrNull { it.model == model && it.seconds == WEEK_SECONDS }

/**
 * The rows in their order: for each provider its weekly limit, then the week of each model as the accounts name them. A
 * model's row needs one account that has it; the weekly row stays without one, and says there why an account shows no value.
 */
fun usageLimits(usage: Usage): List<UsageLimit> = UsageProvider.entries.flatMap { provider ->
    val accounts = usageAccounts(usage, provider)
    if (accounts.isEmpty()) return@flatMap emptyList<UsageLimit>()
    fun row(model: String?) = UsageLimit(provider, model, accounts.map { UsageCell(it, weekOf(it, model)) })
    val models = accounts.flatMap { it.windows }.mapNotNull { it.model }.distinct()
    listOf(row(null)) + models.map { row(it) }.filter { limit -> limit.cells.any { it.window != null } }
}

/** The accounts of [provider] with all their windows, for the detail view. */
fun usageAccounts(usage: Usage, provider: UsageProvider): List<UsageAccount> = usage.accounts.filter { it.provider == provider }

/** Why an account shows no value for a limit; [None]: it answered without that limit. [note] is the key of its sentence. */
enum class UsageGap(val note: String) {
    Failed("usage.note.failed"), SignIn("usage.note.sign_in"), NotShared("usage.note.not_shared"), None("usage.note.none")
}

/** The gap of [account] at [window], or null when it has a value to show. The detail view asks with the account's first window. */
fun usageGapOf(account: UsageAccount, window: UsageWindow?): UsageGap? = when (account.state) {
    UsageState.Failed -> UsageGap.Failed
    UsageState.SignIn -> UsageGap.SignIn
    UsageState.NotShared -> UsageGap.NotShared
    UsageState.Ok, UsageState.Stale -> if (window == null) UsageGap.None else null
}

/** Whether the values say what is used or what is left; [wire] is how the choice is remembered. */
enum class UsageSide(val wire: String) { Used("used"), Left("left") }

/** The remembered choice. No word, and a word this app does not know, is what is left, as on the web page. */
fun usageSideOf(stored: String?): UsageSide {
    if (stored == UsageSide.Used.wire) return UsageSide.Used
    return UsageSide.Left
}

/** How long it is until [window] resets, below 0 when that time has passed; null when the window does not say when. */
fun usageUntilReset(window: UsageWindow, nowMs: Long): Long? = window.resetsAt?.let { msOf(it) - nowMs }

/** How much of its window has passed at [nowMs], from 0 to 1; null when the window does not say when it ends or how long it is. */
fun usageElapsed(window: UsageWindow, nowMs: Long): Double? {
    val left = usageUntilReset(window, nowMs) ?: return null
    val seconds = window.seconds ?: return null
    return (1 - left / (seconds * 1000.0)).coerceIn(0.0, 1.0)
}

/** What a bar shows: its [percent], and in percent where an even use of the window would stand now ([pace], null when unknown). */
data class UsageBar(val percent: Int, val pace: Double?)

fun usageBarOf(window: UsageWindow, side: UsageSide, nowMs: Long): UsageBar {
    val used = side == UsageSide.Used
    val pace = usageElapsed(window, nowMs)?.let { passed -> Math.round((if (used) passed else 1 - passed) * 1000) / 10.0 }
    return UsageBar(if (used) window.usedPercent else 100 - window.usedPercent, pace)
}

/** [letter] is the short form, the same in every language; [one] and [many] are the keys of the words. */
enum class UsageTimeUnit(val letter: String, val one: String, val many: String) {
    Day("d", "usage.time.day", "usage.time.days"),
    Hour("h", "usage.time.hour", "usage.time.hours"),
    Minute("m", "usage.time.minute", "usage.time.minutes"),
}

/** [ms] in its two largest units; a time that has passed is 0 minutes. */
fun usageTimeParts(ms: Long): List<Pair<Long, UsageTimeUnit>> {
    val minutes = maxOf(0L, ms / MINUTE_MS)
    val hours = minutes / 60
    return when {
        hours >= 24 -> listOf(hours / 24 to UsageTimeUnit.Day, hours % 24 to UsageTimeUnit.Hour)
        hours >= 1 -> listOf(hours to UsageTimeUnit.Hour, minutes % 60 to UsageTimeUnit.Minute)
        else -> listOf(minutes to UsageTimeUnit.Minute)
    }
}

/** "4d 19h", "3h 12m". */
fun usageTimeText(ms: Long): String = usageTimeParts(ms).joinToString(" ") { (count, unit) -> "$count${unit.letter}" }

/** The same time in words, for TalkBack and where there is room: "4 days 19 hours", "4일 19시간". */
fun usageTimeSaid(ms: Long, lang: UiLanguage = UiLanguage.EN): String = usageTimeParts(ms).joinToString(" ") { (count, unit) ->
    I18n.t(UsageStrings, if (count == 1L) unit.one else unit.many, lang, "count" to count.toString())
}

private val STAMP_CLOCK: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")
private val STAMP_DATE = mapOf(
    UiLanguage.EN to DateTimeFormatter.ofPattern("MMM d, HH:mm", Locale.US),
    UiLanguage.KO to DateTimeFormatter.ofPattern("M월 d일 HH:mm", Locale.KOREAN),
)

internal fun clockTime(iso: String, zone: ZoneId): String = STAMP_CLOCK.format(Instant.parse(iso).atZone(zone))

/** How many days before the day of [nowMs] the day of [iso] is in [zone]: 0 today, 1 yesterday. */
internal fun daysAgo(iso: String, nowMs: Long, zone: ZoneId): Long {
    fun day(at: Instant): LocalDate = at.atZone(zone).toLocalDate()
    return ChronoUnit.DAYS.between(day(Instant.parse(iso)), day(Instant.ofEpochMilli(nowMs)))
}

/** When something was read or will reset: the clock time on the day of [nowMs], the date with it on any other day (web/insight.js stamp). */
fun stampOf(iso: String, nowMs: Long, lang: UiLanguage = UiLanguage.EN, zone: ZoneId = ZoneId.systemDefault()): String =
    if (daysAgo(iso, nowMs, zone) == 0L) clockTime(iso, zone) else STAMP_DATE.getValue(lang).format(Instant.parse(iso).atZone(zone))

private fun capital(word: String): String = word.replaceFirstChar { it.uppercaseChar() }

/** The name of a row: "Claude · Weekly", "Claude · Fable". */
fun usageLimitName(limit: UsageLimit, lang: UiLanguage = UiLanguage.EN): String =
    if (limit.model == null) I18n.t(UsageStrings, "usage.weekly", lang, "provider" to limit.provider.title)
    else I18n.t(UsageStrings, "usage.model", lang, "provider" to limit.provider.title, "model" to capital(limit.model))

/** The name of a window in the detail view: by its model or its length; one that tells neither keeps the gateway's label. */
fun usageWindowName(window: UsageWindow, lang: UiLanguage = UiLanguage.EN): String {
    fun rounded(seconds: Long, unit: Double) = Math.round(seconds / unit).toString()
    return when {
        window.model != null -> I18n.t(UsageStrings, "usage.window.model", lang, "model" to capital(window.model))
        window.seconds == null -> window.label
        window.seconds == WEEK_SECONDS -> I18n.t(UsageStrings, "usage.window.weekly", lang)
        window.seconds >= DAY_SECONDS -> I18n.t(UsageStrings, "usage.window.days", lang, "count" to rounded(window.seconds, 86_400.0))
        else -> I18n.t(UsageStrings, "usage.window.hours", lang, "count" to rounded(window.seconds, 3_600.0))
    }
}

/** "42% left", "58% used". */
fun usageValueText(percent: Int, side: UsageSide, lang: UiLanguage = UiLanguage.EN): String =
    I18n.t(UsageStrings, "usage.value.${side.wire}", lang, "percent" to percent.toString())

/** The one sentence TalkBack reads for a cell instead of its picture. A place that [UsageLimit.isEmpty] tells is empty is not read at all. */
fun usageCellSaid(cell: UsageCell, side: UsageSide, nowMs: Long, lang: UiLanguage = UiLanguage.EN, zone: ZoneId = ZoneId.systemDefault()): String {
    val (account, window) = cell
    val name = I18n.t(UsageStrings, "usage.account", lang, "number" to account.number.toString())
    val gap = usageGapOf(account, window)
    if (window == null || gap != null) return "$name: ${I18n.t(UsageStrings, (gap ?: UsageGap.None).note, lang)}"
    return listOfNotNull(
        name,
        usageValueText(usageBarOf(window, side, nowMs).percent, side, lang),
        usageUntilReset(window, nowMs)?.let { I18n.t(UsageStrings, "usage.resets", lang, "time" to usageTimeSaid(it, lang)) },
        account.readAt?.takeIf { account.state == UsageState.Stale }?.let { I18n.t(UsageStrings, "usage.asOf", lang, "time" to stampOf(it, nowMs, lang, zone)) },
    ).joinToString(", ")
}

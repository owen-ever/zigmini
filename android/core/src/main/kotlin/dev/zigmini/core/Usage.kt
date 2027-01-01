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
    /** The account's place among the accounts of its provider, from 1, as in the settings. The gateway gives it, and the accounts come in that order. */
    val number: Int,
    val name: String,
    val pinned: Boolean,
    val state: UsageState,
    val windows: List<UsageWindow>,
    val readAt: String?,
    /** When a session last used the account; null when it never did, and from a gateway that does not say it. */
    val lastUsedAt: String? = null,
    /** [UsageState.NotShared] only: a new sign-in to this account brings its limits. False from a gateway that does not say it. */
    val signInAgain: Boolean = false,
)

data class Usage(val accounts: List<UsageAccount>, val readAt: String?)

private const val SESSION_SECONDS = 18_000L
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
    val signInAgain = json.literal("signInAgain")?.booleanOrNull == true
    return UsageAccount(provider, number, name, json.literal("pinned")?.booleanOrNull == true, state, windows, json.time("readAt"), json.time("lastUsedAt"), signInAgain)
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

/** The gateway keeps what it read for ten minutes, or until a limit in it resets ([usageRenewalOf]), so asking more often gives nothing new. */
const val USAGE_EVERY_MS = 600_000L

/** A reset brings one more read, but none sooner than this after the last one. The gateway keeps to the same, whatever times a provider names (src/usage.ts). */
private const val USAGE_RESET_GAP_MS = 60_000L

/** The clocks of the phone, the gateway and the provider differ a little, so the phone asks this long after the reset. */
private const val USAGE_RESET_WAIT_MS = 5_000L

/**
 * When [usage] is to be read once more before its ten minutes are over, because a limit in it has reset (bug 1065; web/usage.js has the same rule). Only a
 * reset after the gateway's look counts: a value that came after its reset is what the provider says now, so reading again would only repeat it.
 */
fun usageRenewalOf(usage: Usage?): Long? {
    if (usage == null) return null
    val readAt = msOf(usage.readAt ?: return null)
    var first: Long? = null
    for (account in usage.accounts) for (window in account.windows) {
        val reset = msOf(window.resetsAt ?: continue)
        if (reset <= readAt) continue
        val renewal = Math.max(reset, readAt + USAGE_RESET_GAP_MS) + USAGE_RESET_WAIT_MS
        first = if (first == null) renewal else Math.min(first, renewal)
    }
    return first
}

/**
 * Whether the usage is asked for at [nowMs]: it was never asked ([askedAtMs] is null), the last time is ten minutes ago, or [renewalMs] has come since the
 * last time. So each reset asks once, also when the answer is still the old one.
 * Like [usageSideOf] and [usageNoticeOf] it is written without inline helpers on purpose: UsageMutationTest mutates its bytecode.
 */
fun usageDue(askedAtMs: Long?, nowMs: Long, renewalMs: Long?): Boolean {
    if (askedAtMs == null) return true
    if (nowMs - askedAtMs >= USAGE_EVERY_MS) return true
    if (renewalMs == null) return false
    return askedAtMs < renewalMs && nowMs >= renewalMs
}

/** When a screen that shows [usage] since [nowMs] has to look at it again: at the next reset, which ends an old value, or for the read after one. */
fun usageNextLook(usage: Usage?, nowMs: Long): Long? {
    if (usage == null) return null
    var next = usageRenewalOf(usage)
    if (next != null && next <= nowMs) next = null
    for (account in usage.accounts) for (window in account.windows) {
        val reset = msOf(window.resetsAt ?: continue)
        if (reset <= nowMs) continue
        next = if (next == null) reset else Math.min(next, reset)
    }
    return next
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

/** One row: the weekly limit of [provider], its five-hour limit ([session]), or with a [model] that model's week, with a cell for each account of the provider. */
data class UsageLimit(val provider: UsageProvider, val model: String?, val session: Boolean, val cells: List<UsageCell>) {
    /** The weekly row is the one that stays without a value, and says there why an account shows none. */
    val weekly: Boolean get() = model == null && !session

    /** In every other row an account without that limit keeps its place empty: the weekly row already says why. */
    fun isEmpty(cell: UsageCell): Boolean = !weekly && cell.window == null

    /** How many accounts the row's head counts. */
    val accounts: Int get() = cells.count { !isEmpty(it) }
}

/** An account's limit of [seconds] for [model], or with null the one that belongs to no single model. */
private fun limitOf(account: UsageAccount, model: String?, seconds: Long): UsageWindow? =
    account.windows.firstOrNull { it.model == model && it.seconds == seconds }

/**
 * The rows in their order: for each provider its five-hour limit, which an account reaches first, its weekly limit, then the
 * week of each model as the accounts name them. A row other than the weekly one needs one account that has the limit: one that
 * nobody has, as with verified Claude Ultra accounts, takes no room (improvement 1060).
 */
fun usageLimits(usage: Usage): List<UsageLimit> = UsageProvider.entries.flatMap { provider ->
    val accounts = usageAccounts(usage, provider)
    if (accounts.isEmpty()) return@flatMap emptyList<UsageLimit>()
    fun row(model: String?, session: Boolean) =
        UsageLimit(provider, model, session, accounts.map { UsageCell(it, limitOf(it, model, if (session) SESSION_SECONDS else WEEK_SECONDS)) })
    val models = accounts.flatMap { it.windows }.mapNotNull { it.model }.distinct()
    val rows = listOf(row(null, true), row(null, false)) + models.map { row(it, false) }
    rows.filter { limit -> limit.weekly || limit.cells.any { it.window != null } }
}

/** The accounts of [provider] with all their windows, for the detail view. */
fun usageAccounts(usage: Usage, provider: UsageProvider): List<UsageAccount> = usage.accounts.filter { it.provider == provider }

/** Whose weekly limit the number of the folded side column is: the pinned account's, the one's used last, or the average of them all. */
enum class UsageBasis(val wire: String) { Pinned("pinned"), Recent("recent"), Average("average") }

/** The number of the folded side column. [number] is the account of [provider] it belongs to, null for an average; [accounts] is how many of them have a week. */
data class UsageSummary(val percent: Int, val basis: UsageBasis, val provider: UsageProvider, val number: Int?, val accounts: Int)

/** Whose accounts a model draws on, by the engine's name of the model's provider; null for a provider without a usage. */
fun usageProviderOf(modelProvider: String?): UsageProvider? {
    if (modelProvider == "anthropic-subscription") return UsageProvider.Claude
    if (modelProvider == "chatgpt-subscription") return UsageProvider.ChatGpt
    return null
}

/** Whether [account] stands for the number before [best]: the first pinned one, and without one the account used last (of two used at the same time the first). */
private fun drawsBefore(account: UsageAccount, best: UsageAccount?): Boolean {
    if (best != null && best.pinned) return false
    if (account.pinned) return true
    val at = account.lastUsedAt ?: return false
    val bestAt = best?.lastUsedAt ?: return true
    return msOf(at) > msOf(bestAt)
}

/**
 * The number of the folded side column (web/usage.js usageSummary): the weekly limit of no single model that the default
 * agent's model draws on. Of the accounts of [provider] that have one it is the week of the account [drawsBefore] picks, and
 * the average of them all when none is pinned or was ever used. Null without a provider, an answer or such a week.
 */
fun usageSummaryOf(usage: Usage?, provider: UsageProvider?, side: UsageSide): UsageSummary? {
    if (usage == null) return null
    if (provider == null) return null
    var accounts = 0
    var sum = 0
    var used = 0
    var one: UsageAccount? = null
    for (account in usage.accounts) {
        if (account.provider != provider) continue
        val week = limitOf(account, null, WEEK_SECONDS) ?: continue
        accounts++
        sum += week.usedPercent
        if (drawsBefore(account, one)) {
            one = account
            used = week.usedPercent
        }
    }
    if (accounts == 0) return null
    val basis = if (one == null) UsageBasis.Average else if (one.pinned) UsageBasis.Pinned else UsageBasis.Recent
    if (one == null) used = Math.round(sum.toDouble() / accounts).toInt()
    return UsageSummary(if (side == UsageSide.Used) used else 100 - used, basis, provider, one?.number, accounts)
}

/** An account that has used all of its five-hour limit, and when that resets; null when the provider does not say it. */
data class UsageReached(val provider: UsageProvider, val number: Int, val resetsAt: String?)

/**
 * The accounts at their five-hour limit at [nowMs], of every provider and in the order of the answer (web/usage.js usageReached): the folded side column
 * marks its number while there is one (improvement 1062). An account without values to show does not count, nor does a limit whose reset has passed.
 */
fun usageReachedOf(usage: Usage?, nowMs: Long): List<UsageReached> {
    val reached = ArrayList<UsageReached>()
    if (usage == null) return reached
    for (account in usage.accounts) {
        val session = limitOf(account, null, SESSION_SECONDS) ?: continue
        if (usageGapOf(account, session) != null) continue
        if (session.usedPercent < 100) continue
        if (usageHasReset(session, nowMs)) continue
        reached.add(UsageReached(account.provider, account.number, session.resetsAt))
    }
    return reached
}

/** Why an account shows no value for a limit; [None]: it answered without that limit. [note] is the key of its sentence. */
enum class UsageGap(val note: String) {
    Failed("usage.note.failed"), SignIn("usage.note.sign_in"), NotShared("usage.note.not_shared"), NotSharedAgain("usage.note.not_shared.again"),
    None("usage.note.none")
}

/** The gap of [account] at [window], or null when it has a value to show. The detail view asks with the account's first window. */
fun usageGapOf(account: UsageAccount, window: UsageWindow?): UsageGap? = when (account.state) {
    UsageState.Failed -> UsageGap.Failed
    UsageState.SignIn -> UsageGap.SignIn
    UsageState.NotShared -> if (account.signInAgain) UsageGap.NotSharedAgain else UsageGap.NotShared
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

/** Whether [window] has reset by [nowMs], so that its value is the one of before. A new value is on its way ([usageRenewalOf]). */
fun usageHasReset(window: UsageWindow, nowMs: Long): Boolean {
    val left = usageUntilReset(window, nowMs) ?: return false
    return left <= 0
}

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

/** The whole percent that the words of a mark say: the place [pace] where it stands. What is suggested as used and as left add up to 100. */
fun usageSuggested(pace: Double, side: UsageSide): Int {
    if (side == UsageSide.Used) return Math.round(pace).toInt()
    return 100 - Math.round(100 - pace).toInt()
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

/** The name of a row: "Claude · 5-hour", "Claude · Weekly", "Claude · Fable". */
fun usageLimitName(limit: UsageLimit, lang: UiLanguage = UiLanguage.EN): String =
    if (limit.model == null) I18n.t(UsageStrings, if (limit.session) "usage.session" else "usage.weekly", lang, "provider" to limit.provider.title)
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

/** The two lines about the mark at [pace]: the use it suggests in percent, and what that means. */
fun usagePaceText(pace: Double, side: UsageSide, lang: UiLanguage = UiLanguage.EN): String =
    I18n.t(UsageStrings, "usage.pace.${side.wire}", lang, "percent" to usageSuggested(pace, side).toString())

/** What TalkBack reads for the number of the folded side column: the value, and whose weekly limit it is. */
fun usageSummarySaid(summary: UsageSummary?, side: UsageSide, lang: UiLanguage = UiLanguage.EN): String {
    if (summary == null) return I18n.t(UsageStrings, "strip.usage.none", lang)
    val basis = if (summary.basis == UsageBasis.Average && summary.accounts == 1) "single" else summary.basis.wire
    return I18n.t(
        UsageStrings, "strip.usage.$basis", lang, "value" to usageValueText(summary.percent, side, lang), "provider" to summary.provider.title,
        "number" to summary.number?.toString().orEmpty(), "count" to summary.accounts.toString(),
    )
}

/**
 * What TalkBack reads for the mark of the folded side column, after [usageSummarySaid]: who is at the five-hour limit, and the clock time of the reset, which
 * stays right while nothing is drawn again. Every argument is given: a default one would be a constant that UsageMutationTest changes and nobody sees.
 */
fun usageReachedSaid(reached: List<UsageReached>, nowMs: Long, lang: UiLanguage, zone: ZoneId): String {
    val said = StringBuilder()
    for (one in reached) {
        if (said.length > 0) said.append(' ')
        val provider = "provider" to one.provider.title
        val number = "number" to one.number.toString()
        if (one.resetsAt == null) said.append(I18n.t(UsageStrings, "strip.usage.reached.open", lang, provider, number))
        else said.append(I18n.t(UsageStrings, "strip.usage.reached", lang, provider, number, "time" to stampOf(one.resetsAt, nowMs, lang, zone)))
    }
    return said.toString()
}

/** The one sentence TalkBack reads for a cell instead of its picture. A place that [UsageLimit.isEmpty] tells is empty is not read at all. */
fun usageCellSaid(cell: UsageCell, side: UsageSide, nowMs: Long, lang: UiLanguage = UiLanguage.EN, zone: ZoneId = ZoneId.systemDefault()): String {
    val (account, window) = cell
    val name = I18n.t(UsageStrings, "usage.account", lang, "number" to account.number.toString())
    val gap = usageGapOf(account, window)
    if (window == null || gap != null) return "$name: ${I18n.t(UsageStrings, (gap ?: UsageGap.None).note, lang)}"
    if (usageHasReset(window, nowMs)) return "$name: ${I18n.t(UsageStrings, "usage.note.reset", lang)}"
    return listOfNotNull(
        name,
        usageValueText(usageBarOf(window, side, nowMs).percent, side, lang),
        usageUntilReset(window, nowMs)?.let { I18n.t(UsageStrings, "usage.resets", lang, "time" to usageTimeSaid(it, lang)) },
        account.readAt?.takeIf { account.state == UsageState.Stale }?.let { I18n.t(UsageStrings, "usage.asOf", lang, "time" to stampOf(it, nowMs, lang, zone)) },
    ).joinToString(", ")
}

package dev.zigmini.app

import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.Usage
import dev.zigmini.core.UsageAccount
import dev.zigmini.core.UsageBar
import dev.zigmini.core.UsageBasis
import dev.zigmini.core.UsageFailure
import dev.zigmini.core.UsageGap
import dev.zigmini.core.UsageLimit
import dev.zigmini.core.UsageNotice
import dev.zigmini.core.UsageProvider
import dev.zigmini.core.UsageReached
import dev.zigmini.core.UsageSide
import dev.zigmini.core.UsageState
import dev.zigmini.core.UsageSummary
import dev.zigmini.core.UsageWindow
import dev.zigmini.core.usageBarOf
import dev.zigmini.core.usageDue
import dev.zigmini.core.usageElapsed
import dev.zigmini.core.usageFailureOf
import dev.zigmini.core.usageGapOf
import dev.zigmini.core.usageHasReset
import dev.zigmini.core.usageLimits
import dev.zigmini.core.usageNextLook
import dev.zigmini.core.usageNoticeOf
import dev.zigmini.core.usageOf
import dev.zigmini.core.usageProviderOf
import dev.zigmini.core.usageReachedOf
import dev.zigmini.core.usageReachedSaid
import dev.zigmini.core.usageRenewalOf
import dev.zigmini.core.usageSideOf
import dev.zigmini.core.usageSuggested
import dev.zigmini.core.usageSummaryOf
import dev.zigmini.core.usageTimeText
import java.io.IOException
import java.lang.reflect.InvocationTargetException
import java.time.Instant
import java.time.ZoneId
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.objectweb.asm.ClassReader
import org.objectweb.asm.Opcodes
import org.objectweb.asm.tree.AbstractInsnNode
import org.objectweb.asm.tree.ClassNode
import org.objectweb.asm.tree.IincInsnNode
import org.objectweb.asm.tree.JumpInsnNode
import org.objectweb.asm.tree.MethodInsnNode
import org.objectweb.asm.tree.TypeInsnNode
import org.objectweb.asm.tree.VarInsnNode

/** The usage rules of `dev.zigmini.core.UsageKt`: the shipped functions or one code mutant of them. The numbers are those of the web page's guards (test/unit/usage-web.guards.ts). */
internal class UsageRules(
    val parse: (JsonElement?) -> Usage?,
    val limits: (Usage) -> List<UsageLimit>,
    val gap: (UsageAccount, UsageWindow?) -> UsageGap?,
    val elapsed: (UsageWindow, Long) -> Double?,
    val bar: (UsageWindow, UsageSide, Long) -> UsageBar,
    val time: (Long) -> String,
    val failure: (Throwable) -> UsageFailure,
    val due: (Long?, Long, Long?) -> Boolean,
    val side: (String?) -> UsageSide,
    val notice: (Usage?, Boolean, UsageFailure?) -> UsageNotice?,
    val provider: (String?) -> UsageProvider?,
    val summary: (Usage?, UsageProvider?, UsageSide) -> UsageSummary?,
    val suggested: (Double, UsageSide) -> Int,
    val reached: (Usage?, Long) -> List<UsageReached>,
    val reachedSaid: (List<UsageReached>, Long, UiLanguage, ZoneId) -> String,
    val hasReset: (UsageWindow, Long) -> Boolean,
    val renewal: (Usage?) -> Long?,
    val nextLook: (Usage?, Long) -> Long?,
)

internal val shippedUsage = UsageRules(
    ::usageOf, ::usageLimits, ::usageGapOf, ::usageElapsed, ::usageBarOf, ::usageTimeText, ::usageFailureOf, ::usageDue, ::usageSideOf, ::usageNoticeOf,
    ::usageProviderOf, ::usageSummaryOf, ::usageSuggested, ::usageReachedOf, ::usageReachedSaid, ::usageHasReset, ::usageRenewalOf, ::usageNextLook,
)

private val USAGE_NOW: Long = Instant.parse("2026-12-29T03:00:00Z").toEpochMilli()
private const val USAGE_WEEK = 604_800L
private const val USAGE_SESSION = 18_000L

/** A time [hours] from [USAGE_NOW], as the gateway sends it. */
private fun usageAt(hours: Double): String = Instant.ofEpochMilli(USAGE_NOW + Math.round(hours * 3_600_000)).toString()

private val USAGE_READ = usageAt(-0.05)

private fun usageWin(label: String, used: Int, hoursLeft: Double?, model: String? = null, seconds: Long? = USAGE_WEEK) =
    UsageWindow(label, model, seconds, used, hoursLeft?.let(::usageAt))

private fun usageAccount(provider: UsageProvider, number: Int, windows: List<UsageWindow>, state: UsageState = UsageState.Ok) =
    UsageAccount(provider, number, if (number == 1) "default" else "login-$number", false, state, windows, USAGE_READ)

private fun usage(vararg accounts: UsageAccount) = Usage(accounts.toList(), USAGE_READ)
private fun parsed(rules: UsageRules, text: String) = rules.parse(GatewayJson.parseToJsonElement(text))

/** Mutation guard 1: a malformed answer is none, and a malformed account or window is left out. */
internal fun guardUsageParse(rules: UsageRules) {
    assertNull(rules.parse(null))
    for (bad in listOf("null", "\"x\"", "5", "[]", "{}", """{"accounts":"x"}""", """{"accounts":null}""")) assertNull(parsed(rules, bad))
    assertEquals(Usage(emptyList(), null), parsed(rules, """{"accounts":[],"readAt":5}"""))

    fun account(provider: String = "\"claude\"", number: String = "2", name: String = "\"login-2\"", state: String = "\"ok\"") =
        """{"provider":$provider,"number":$number,"name":$name,"pinned":"yes","state":$state,"windows":"x","readAt":"nope","later":{}}"""
    val broken = listOf("null", "\"x\"", "5", account(provider = "\"other\""), account(provider = "5"), account(number = "0"), account(number = "1.5"),
        account(number = "\"1\""), account(name = "5"), account(state = "\"resting\""), account(state = "null"))
    val kept = UsageAccount(UsageProvider.Claude, 2, "login-2", false, UsageState.Ok, emptyList(), null)
    assertEquals(Usage(listOf(kept), USAGE_READ), parsed(rules, """{"accounts":[${broken.joinToString(",")},${account()}],"readAt":"$USAGE_READ","later":1}"""))
    assertEquals(1, parsed(rules, """{"accounts":[${account(number = "1")}]}""")?.accounts?.single()?.number)
    assertEquals(
        listOf(UsageState.Ok, UsageState.Stale, UsageState.Failed, UsageState.SignIn, UsageState.NotShared),
        parsed(rules, """{"accounts":[${listOf("ok", "stale", "failed", "sign_in", "not_shared").joinToString(",") { account(state = "\"$it\"") }}]}""")?.accounts?.map { it.state },
    )
    val again = listOf("true", "false", "5").map { account(state = "\"not_shared\"").dropLast(1) + ",\"signInAgain\":$it}" }
    assertEquals(listOf(true, false, false), parsed(rules, """{"accounts":[${again.joinToString(",")}]}""")?.accounts?.map { it.signInAgain })

    val end = usageAt(42.0)
    fun window(label: String = "\"7d\"", used: String = "58", model: String = "null", seconds: String = "604800", resetsAt: String = "\"$end\"") =
        """{"label":$label,"model":$model,"seconds":$seconds,"usedPercent":$used,"resetsAt":$resetsAt}"""
    val windows = listOf(
        "null", "\"x\"", window(label = "5"), window(used = "\"58\""), window(used = "1e999"), window(used = "null"),
        window(used = "1.7976931348623157e308"), window(used = "150"), window(used = "-3"), window(used = "0"), window(used = "41.6"),
        window(model = "\"\""), window(model = "5"), window(model = "\"fable\""), window(seconds = "0"), window(seconds = "-5"), window(seconds = "\"600\""), window(seconds = "1"),
        window(resetsAt = "\"soon\""), window(resetsAt = "5"),
    )
    val whole = UsageWindow("7d", null, USAGE_WEEK, 58, end)
    val read = parsed(rules, """{"accounts":[{"provider":"chatgpt","number":1,"name":"default","pinned":true,"state":"ok","readAt":"$USAGE_READ","windows":[${windows.joinToString(",")}]}]}""")?.accounts?.single()
    assertEquals(UsageProvider.ChatGpt, read?.provider)
    assertEquals(true, read?.pinned)
    assertEquals(USAGE_READ, read?.readAt)
    assertEquals(
        listOf(
            whole.copy(usedPercent = 100), whole.copy(usedPercent = 100), whole.copy(usedPercent = 0), whole.copy(usedPercent = 0), whole.copy(usedPercent = 42),
            whole, whole, whole.copy(model = "fable"), whole.copy(seconds = null), whole.copy(seconds = null), whole.copy(seconds = null), whole.copy(seconds = 1),
            whole.copy(resetsAt = null), whole.copy(resetsAt = null),
        ),
        read?.windows,
    )
}

/** Mutation guard 2: the rows come in their order, each with a place for every account of its provider. */
internal fun guardUsageLimits(rules: UsageRules) {
    fun shape(usage: Usage) = rules.limits(usage).map { row -> Triple(row.provider, if (row.session) "5h" else row.model, row.cells.map { it.account.number to it.window?.label }) }
    val opus = usageWin("7d opus", 5, 84.0, "opus")
    val fable = usageWin("7d fable", 6, 84.0, "fable")
    val session = usageWin("5h", 3, 2.0, seconds = USAGE_SESSION)
    val mixed = usage(
        usageAccount(UsageProvider.ChatGpt, 1, listOf(usageWin("7d", 1, 84.0))), usageAccount(UsageProvider.Claude, 1, listOf(opus, usageWin("7d", 2, 84.0), fable)),
        usageAccount(UsageProvider.Claude, 2, listOf(fable, session)), usageAccount(UsageProvider.Claude, 3, emptyList(), state = UsageState.Failed),
    )
    assertEquals(
        listOf(
            Triple(UsageProvider.Claude, "5h", listOf(1 to null, 2 to "5h", 3 to null)),
            Triple(UsageProvider.Claude, null, listOf(1 to "7d", 2 to null, 3 to null)),
            Triple(UsageProvider.Claude, "opus", listOf(1 to "7d opus", 2 to null, 3 to null)),
            Triple(UsageProvider.Claude, "fable", listOf(1 to "7d fable", 2 to "7d fable", 3 to null)),
            Triple(UsageProvider.ChatGpt, null, listOf(1 to "7d")),
        ),
        shape(mixed),
    )
    // The weekly row counts every account; every other row leaves the places of the accounts without that limit empty.
    assertEquals(listOf(1, 3, 1, 2, 1), rules.limits(mixed).map { it.accounts })
    // A limit is known by its length: a session is not the weekly limit, a limit of another length is neither, and a model's limit that is no week has no row.
    val noWeek = usage(usageAccount(UsageProvider.Claude, 1, listOf(session, usageWin("month fable", 4, 84.0, "fable", null))))
    assertEquals(listOf(Triple(UsageProvider.Claude, "5h", listOf(1 to "5h")), Triple(UsageProvider.Claude, null, listOf(1 to null))), shape(noWeek))
    val neither = usage(usageAccount(UsageProvider.Claude, 1, listOf(usageWin("3h", 3, 2.0, seconds = 10_800), usageWin("5h fable", 4, 2.0, "fable", USAGE_SESSION))))
    assertEquals(listOf(Triple(UsageProvider.Claude, null, listOf(1 to null))), shape(neither))
    // A five-hour limit that nobody has, or that could not be read, has no row.
    val without = usage(usageAccount(UsageProvider.Claude, 1, listOf(usageWin("7d", 2, 84.0))), usageAccount(UsageProvider.ChatGpt, 1, emptyList(), state = UsageState.SignIn))
    assertEquals(listOf(Triple(UsageProvider.Claude, null, listOf(1 to "7d")), Triple(UsageProvider.ChatGpt, null, listOf(1 to null))), shape(without))
    assertEquals(emptyList<Any>(), shape(usage()))
}

/** Mutation guard 3: an account shows no value when it was not read, and when it answered without the limit. */
internal fun guardUsageGap(rules: UsageRules) {
    val window = usageWin("7d", 1, 84.0)
    fun gaps(state: UsageState) = usageAccount(UsageProvider.Claude, 1, emptyList(), state = state).let { rules.gap(it, window) to rules.gap(it, null) }
    assertEquals(null to UsageGap.None, gaps(UsageState.Ok))
    assertEquals(null to UsageGap.None, gaps(UsageState.Stale))
    assertEquals(UsageGap.Failed to UsageGap.Failed, gaps(UsageState.Failed))
    assertEquals(UsageGap.SignIn to UsageGap.SignIn, gaps(UsageState.SignIn))
    assertEquals(UsageGap.NotShared to UsageGap.NotShared, gaps(UsageState.NotShared))
    val again = usageAccount(UsageProvider.ChatGpt, 1, emptyList(), state = UsageState.NotShared).copy(signInAgain = true)
    assertEquals(UsageGap.NotSharedAgain to UsageGap.NotSharedAgain, rules.gap(again, window) to rules.gap(again, null))
}

/** Mutation guard 4: how much of a window has passed runs from 0 to 1 and is unknown without its end or its length; the even pace stands on the side that shows. */
internal fun guardUsageBar(rules: UsageRules) {
    for ((left, passed) in listOf(84.0 to 0.5, 42.0 to 0.75, 168.0 to 0.0, 336.0 to 0.0, 0.0 to 1.0, -84.0 to 1.0)) {
        assertEquals(passed, rules.elapsed(usageWin("7d", 0, left), USAGE_NOW))
    }
    assertNull(rules.elapsed(usageWin("7d", 0, null), USAGE_NOW))
    assertNull(rules.elapsed(usageWin("7d", 0, 84.0, seconds = null), USAGE_NOW))

    val window = usageWin("7d", 58, 42.0)
    assertEquals(UsageBar(42, 25.0), rules.bar(window, UsageSide.Left, USAGE_NOW))
    assertEquals(UsageBar(58, 75.0), rules.bar(window, UsageSide.Used, USAGE_NOW))
    assertEquals(UsageBar(90, 68.5), rules.bar(usageWin("7d", 10, 115.0), UsageSide.Left, USAGE_NOW))
    assertEquals(UsageBar(100, null), rules.bar(usageWin("7d", 0, null), UsageSide.Left, USAGE_NOW))
    assertEquals(UsageBar(100, null), rules.bar(usageWin("7d", 100, 10.0, seconds = null), UsageSide.Used, USAGE_NOW))
}

/** Mutation guard 5: the time to a reset is its two largest units. */
internal fun guardUsageTime(rules: UsageRules) {
    val forms = listOf(
        115 * 60.0 to "4d 19h", 48 * 60.0 to "2d 0h", 24 * 60.0 to "1d 0h", 24 * 60.0 - 1 to "23h 59m", 192.0 to "3h 12m", 60.0 to "1h 0m",
        59.99 to "59m", 12.0 to "12m", 0.0 to "0m", -300.0 to "0m",
    )
    for ((minutes, form) in forms) assertEquals(form, rules.time((minutes * 60_000).toLong()))
}

/** Mutation guard 6: only the gateway's own two refusals pass by themselves; any other pair of status and error is a failure. */
internal fun guardUsageFailure(rules: UsageRules) {
    assertEquals(UsageFailure.Held, rules.failure(GatewayException(503, "maintenance_held")))
    assertEquals(UsageFailure.Held, rules.failure(GatewayException(409, "session_rotating")))
    val failures = listOf(
        GatewayException(503, "usage_unavailable"), GatewayException(503, "auth_unreadable"), GatewayException(503, "http_503"), GatewayException(503, "session_rotating"),
        GatewayException(409, "maintenance_held"), GatewayException(500, "boom"), IOException("down"),
    )
    for (cause in failures) assertEquals(UsageFailure.Failed, rules.failure(cause))
}

/** Mutation guard 7: the usage is asked for when it never was, and again ten minutes after the last time, never before. */
internal fun guardUsageDue(rules: UsageRules) {
    assertTrue(rules.due(null, 0L, null))
    assertTrue(rules.due(null, USAGE_NOW, null))
    for ((later, due) in listOf(0L to false, 1L to false, 599_999L to false, 600_000L to true, 600_001L to true, 3_600_000L to true)) {
        assertEquals("$later ms after the last time", due, rules.due(USAGE_NOW, USAGE_NOW + later, null))
    }
    assertFalse("a clock that went back", rules.due(USAGE_NOW, USAGE_NOW - 5, null))
}

/** Mutation guard 14: a reset asks once more, when its time has come and the last time was before it, and the ten minutes go on counting. */
internal fun guardUsageDueAfterReset(rules: UsageRules) {
    for ((renewal, later, due) in listOf(
        Triple(60_000L, 59_999L, false), Triple(60_000L, 60_000L, true), Triple(60_000L, 60_001L, true), Triple(1L, 1L, true),
        Triple(0L, 60_000L, false), Triple(-1L, 60_000L, false), Triple(-1L, 600_000L, true), Triple(700_000L, 600_000L, true),
    )) assertEquals("$later ms after the last time, the reset at $renewal", due, rules.due(USAGE_NOW, USAGE_NOW + later, USAGE_NOW + renewal))
    assertTrue("never asked", rules.due(null, USAGE_NOW, USAGE_NOW + 5))
}

/** A limit that resets [ms] after the gateway's look at [USAGE_READ], which is three minutes before [USAGE_NOW]. */
private fun usageResets(ms: Long?, model: String? = null, seconds: Long = USAGE_SESSION) =
    UsageWindow("limit", model, seconds, 100, ms?.let { Instant.parse(USAGE_READ).plusMillis(it).toString() })

private fun usageLooked(vararg windows: UsageWindow) = usage(usageAccount(UsageProvider.Claude, 1, windows.toList()))

/** Mutation guard 15: a limit has reset from the very moment of its reset on; one that names no reset never has. */
internal fun guardUsageHasReset(rules: UsageRules) {
    val read = USAGE_NOW - 180_000
    for ((now, reset) in listOf(999L to false, 1_000L to true, 1_001L to true)) assertEquals("$now", reset, rules.hasReset(usageResets(1_000), read + now))
    assertFalse(rules.hasReset(usageResets(null), USAGE_NOW))
}

/**
 * Mutation guard 16: the values are worth one more read five seconds after the first reset since the gateway's look, but not within a minute of that look.
 * A reset that the look came after does not count, whatever its value says: that is what keeps a provider with an old value from being asked again and again.
 */
internal fun guardUsageRenewal(rules: UsageRules) {
    val read = USAGE_NOW - 180_000
    assertNull("nothing was read", rules.renewal(null))
    assertNull("no account", rules.renewal(usage()))
    assertNull("it is not known when it was read", rules.renewal(Usage(usageLooked(usageResets(120_000)).accounts, null)))
    for (ms in listOf(null, -5_000L, -1L, 0L)) assertNull("a reset $ms ms after the look", rules.renewal(usageLooked(usageResets(ms))))
    for ((reset, renewal) in listOf(1L to 65_000L, 30_000L to 65_000L, 60_000L to 65_000L, 60_001L to 65_001L, 120_000L to 125_000L)) {
        assertEquals("a reset $reset ms after the look", read + renewal, rules.renewal(usageLooked(usageResets(reset))))
    }
    val week = usageResets(300_000, seconds = USAGE_WEEK)
    val model = usageResets(200_000, "fable", USAGE_WEEK)
    assertEquals("every limit counts, and of several the first", read + 205_000, rules.renewal(usageLooked(usageResets(-1), week, model, usageResets(400_000))))
    val two = usage(usageAccount(UsageProvider.Claude, 1, listOf(week)), usageAccount(UsageProvider.ChatGpt, 1, listOf(model)))
    assertEquals("of every account", read + 205_000, rules.renewal(two))
}

/** Mutation guard 17: a screen looks again at the next reset and for the read after it, and never for a moment that has passed, or it would look without an end. */
internal fun guardUsageNextLook(rules: UsageRules) {
    val read = USAGE_NOW - 180_000
    fun next(now: Long, vararg windows: UsageWindow) = rules.nextLook(usageLooked(*windows), read + now)?.minus(read)
    assertNull(rules.nextLook(null, USAGE_NOW))
    assertNull(next(0, usageResets(null)))
    for ((now, look) in listOf(0L to 120_000L, 119_999L to 120_000L, 120_000L to 125_000L, 124_999L to 125_000L, 125_000L to null, 125_001L to null)) {
        assertEquals("$now ms after the look", look, next(now, usageResets(120_000)))
    }
    assertEquals("another limit is next", 300_000L, next(125_000, usageResets(120_000), usageResets(300_000), usageResets(400_000)))
    assertEquals("in whatever order they stand", 300_000L, next(125_000, usageResets(400_000), usageResets(300_000), usageResets(120_000)))
    assertEquals("another limit resets before the read for the first", 122_000L, next(120_000, usageResets(120_000), usageResets(122_000)))
}

/** Mutation guard 8: the remembered side is what is used only for its own word; no word and any other word is what is left. */
internal fun guardUsageSide(rules: UsageRules) {
    assertEquals(UsageSide.Used, rules.side("used"))
    for (stored in listOf("left", null, "", "Used", "other")) assertEquals("$stored", UsageSide.Left, rules.side(stored))
}

/** Mutation guard 9: the panel says that it reads, why it has no values, that its values are old or that no account is signed in; else the values say it all. */
internal fun guardUsageNotice(rules: UsageRules) {
    val none = usage()
    val some = usage(usageAccount(UsageProvider.Claude, 1, listOf(usageWin("7d", 1, 84.0))))
    assertNull("a panel that was never asked", rules.notice(null, false, null))
    assertEquals(UsageNotice.Reading, rules.notice(null, true, null))
    assertEquals("a retry that runs", UsageNotice.Reading, rules.notice(null, true, UsageFailure.Failed))
    assertEquals(UsageNotice.Failed, rules.notice(null, false, UsageFailure.Failed))
    assertEquals(UsageNotice.Held, rules.notice(null, false, UsageFailure.Held))
    for (loading in listOf(false, true)) {
        assertNull("the values say it all", rules.notice(some, loading, null))
        assertEquals(UsageNotice.Kept, rules.notice(some, loading, UsageFailure.Failed))
        assertNull("a refusal that passes by itself needs no word over the last values", rules.notice(some, loading, UsageFailure.Held))
        assertEquals(UsageNotice.Empty, rules.notice(none, loading, null))
        assertEquals(UsageNotice.Kept, rules.notice(none, loading, UsageFailure.Failed))
        assertNull(rules.notice(none, loading, UsageFailure.Held))
    }
}

/**
 * Mutation guard 10: the number of the folded side column is the week of no single model of the model's provider: of its first
 * pinned account, else of the account used last, else the average. The numbers are those of the web page's rule.
 */
internal fun guardUsageSummary(rules: UsageRules) {
    val claude = UsageProvider.Claude
    val chatGpt = UsageProvider.ChatGpt
    assertEquals(claude, rules.provider("anthropic-subscription"))
    assertEquals(chatGpt, rules.provider("chatgpt-subscription"))
    for (other in listOf(null, "", "xai", "openai-codex")) assertNull("no usage behind $other", rules.provider(other))

    /** An account with a session, a model's week and, with [used], a week of no single model; [last] is how many hours ago it was used. */
    fun account(number: Int, used: Int?, pinned: Boolean = false, last: Double? = null, provider: UsageProvider = claude): UsageAccount {
        val other = listOf(usageWin("5h", 90, 1.0, seconds = USAGE_SESSION), usageWin("7d fable", 80, 40.0, "fable"))
        return usageAccount(provider, number, if (used == null) other else other + usageWin("7d", used, 40.0)).copy(pinned = pinned, lastUsedAt = last?.let { usageAt(-it) })
    }
    fun of(vararg accounts: UsageAccount, provider: UsageProvider? = claude, side: UsageSide = UsageSide.Used) = rules.summary(usage(*accounts), provider, side)
    fun number(percent: Int, basis: UsageBasis, number: Int?, accounts: Int, provider: UsageProvider = claude) = UsageSummary(percent, basis, provider, number, accounts)

    assertNull("nothing was read", rules.summary(null, claude, UsageSide.Used))
    assertNull("a model without a usage", of(account(1, 10), provider = null))
    assertNull("no account", of())
    assertNull("no account of the model's provider", of(account(1, 10, provider = chatGpt)))
    assertNull("no week of no single model", of(account(1, null, pinned = true, last = 1.0)))

    assertEquals("the pinned account, not the one used last", number(30, UsageBasis.Pinned, 2, 3), of(account(1, 10, last = 1.0), account(2, 30, pinned = true, last = 9.0), account(3, 50, last = 0.5)))
    assertEquals("the pinned account that comes first", number(30, UsageBasis.Pinned, 1, 2), of(account(1, 30, pinned = true), account(2, 50, last = 0.5)))
    assertEquals("the first of two pinned ones", number(10, UsageBasis.Pinned, 1, 2), of(account(1, 10, pinned = true, last = 9.0), account(2, 30, pinned = true, last = 1.0)))
    assertEquals("a pinned account without a week does not count", number(20, UsageBasis.Recent, 2, 1), of(account(1, null, pinned = true), account(2, 20, last = 5.0)))

    assertEquals("the account used last", number(20, UsageBasis.Recent, 2, 3), of(account(1, 10, last = 3.0), account(2, 20, last = 1.0), account(3, 40, last = 2.0)))
    assertEquals("the first of two used at the same time", number(10, UsageBasis.Recent, 1, 2), of(account(1, 10, last = 1.0), account(2, 20, last = 1.0)))
    assertEquals("a used one after one that never was", number(20, UsageBasis.Recent, 2, 2), of(account(1, 10), account(2, 20, last = 9.0)))
    assertEquals("a used one before one that never was", number(10, UsageBasis.Recent, 1, 2), of(account(1, 10, last = 9.0), account(2, 20)))

    assertEquals("the average, rounded", number(16, UsageBasis.Average, null, 2), of(account(1, 10), account(2, 21)))
    assertEquals("the average of one", number(33, UsageBasis.Average, null, 1), of(account(1, 33)))

    assertEquals("what is left", number(70, UsageBasis.Pinned, 1, 1), of(account(1, 30, pinned = true), side = UsageSide.Left))
    assertEquals("the accounts of the model's provider alone", number(70, UsageBasis.Pinned, 1, 1, chatGpt), of(account(1, 10, pinned = true), account(1, 70, pinned = true, provider = chatGpt), provider = chatGpt))
}

/** Mutation guard 11: the suggested use is the place of the mark in whole percent, and what is suggested as used and as left add up to 100. */
internal fun guardUsageSuggested(rules: UsageRules) {
    val said = listOf(62.0 to 62, 75.0 to 75, 31.4 to 31, 31.5 to 32, 0.0 to 0, 100.0 to 100, 0.4 to 0, 99.6 to 100)
    for ((used, percent) in said) {
        assertEquals("used $used", percent, rules.suggested(used, UsageSide.Used))
        assertEquals("left of $used", 100 - percent, rules.suggested(Math.round((100 - used) * 10) / 10.0, UsageSide.Left))
    }
}

/**
 * Mutation guard 12: an account of any provider is at its 5-hour limit while its session of no single model is used up, its values are shown and the reset
 * is still to come.
 */
internal fun guardUsageReached(rules: UsageRules) {
    val claude = UsageProvider.Claude
    val chatGpt = UsageProvider.ChatGpt
    fun session(used: Int, hoursLeft: Double? = 2.0, model: String? = null, seconds: Long = USAGE_SESSION) = usageWin("5h", used, hoursLeft, model, seconds)
    fun of(vararg windows: UsageWindow, state: UsageState = UsageState.Ok, now: Long = USAGE_NOW) = rules.reached(usage(usageAccount(claude, 1, windows.toList(), state)), now)
    val one = listOf(UsageReached(claude, 1, usageAt(2.0)))

    assertEquals("nothing was read", emptyList<UsageReached>(), rules.reached(null, USAGE_NOW))
    assertEquals("no account", emptyList<UsageReached>(), rules.reached(usage(), USAGE_NOW))
    assertEquals(one, of(session(100)))
    assertEquals("a little is left", emptyList<UsageReached>(), of(session(99)))
    assertEquals("the week is another limit", emptyList<UsageReached>(), of(session(100, seconds = USAGE_WEEK)))
    assertEquals("a limit of one model", emptyList<UsageReached>(), of(session(100, model = "fable")))
    assertEquals("behind a limit of one model", one, of(session(3, model = "fable"), session(100)))

    assertEquals("old values are shown, so they count", one, of(session(100), state = UsageState.Stale))
    for (state in listOf(UsageState.Failed, UsageState.SignIn, UsageState.NotShared)) assertEquals("$state", emptyList<UsageReached>(), of(session(100), state = state))

    val reset = USAGE_NOW + 7_200_000
    assertEquals("a moment before the reset", one, of(session(100), now = reset - 1))
    for (late in listOf(0L, 1L)) assertEquals("$late ms after the reset", emptyList<UsageReached>(), of(session(100), now = reset + late))
    assertEquals("no reset is known", listOf(UsageReached(claude, 1, null)), of(session(100, null)))

    val several = usage(
        usageAccount(claude, 1, listOf(usageWin("7d", 100, 40.0))), usageAccount(claude, 2, listOf(session(100), usageWin("7d", 9, 40.0))),
        usageAccount(claude, 3, listOf(session(100, -1.0))), usageAccount(chatGpt, 1, listOf(session(100, 1.0))),
    )
    assertEquals("of every provider, in the order of the answer", listOf(UsageReached(claude, 2, usageAt(2.0)), UsageReached(chatGpt, 1, usageAt(1.0))), rules.reached(several, USAGE_NOW))
}

/** Mutation guard 13: the words about the accounts at their 5-hour limit, a sentence pair for each. They are the web page's (web/i18n/insight.js). */
internal fun guardUsageReachedSaid(rules: UsageRules) {
    val two = listOf(UsageReached(UsageProvider.ChatGpt, 1, usageAt(2.5)), UsageReached(UsageProvider.Claude, 3, null))
    fun said(reached: List<UsageReached>, lang: UiLanguage) = rules.reachedSaid(reached, USAGE_NOW, lang, ZoneId.of("UTC"))
    assertEquals("", said(emptyList(), UiLanguage.EN))
    assertEquals(
        "ChatGPT account 1 has used all of its 5-hour limit. It resets at 05:30. Claude account 3 has used all of its 5-hour limit.", said(two, UiLanguage.EN),
    )
    assertEquals("ChatGPT 1번 계정이 5시간 제한을 다 썼습니다. 05:30에 초기화됩니다. Claude 3번 계정이 5시간 제한을 다 썼습니다.", said(two, UiLanguage.KO))
    // A reset after midnight has its date.
    val tomorrow = listOf(UsageReached(UsageProvider.Claude, 2, usageAt(22.0)))
    assertEquals("Claude account 2 has used all of its 5-hour limit. It resets at Dec 30, 01:00.", said(tomorrow, UiLanguage.EN))
    assertEquals("Claude 2번 계정이 5시간 제한을 다 썼습니다. 12월 30일 01:00에 초기화됩니다.", said(tomorrow, UiLanguage.KO))
}

internal fun usageGuards(rules: UsageRules) {
    guardUsageParse(rules)
    guardUsageLimits(rules)
    guardUsageGap(rules)
    guardUsageBar(rules)
    guardUsageTime(rules)
    guardUsageFailure(rules)
    guardUsageDue(rules)
    guardUsageSide(rules)
    guardUsageNotice(rules)
    guardUsageSummary(rules)
    guardUsageSuggested(rules)
    guardUsageReached(rules)
    guardUsageReachedSaid(rules)
    guardUsageDueAfterReset(rules)
    guardUsageHasReset(rules)
    guardUsageRenewal(rules)
    guardUsageNextLook(rules)
}

private const val USAGE_TARGET = "dev.zigmini.core.UsageKt"

/** The rules and the readers under them. The functions that only put words together are tested in core (UsageApiTest), but for the words of the strip's mark. */
private val USAGE_TARGETS = setOf(
    "text", "literal", "time", "usageWindowOf", "usageAccountOf", "usageOf", "usageFailureOf", "limitOf", "usageLimits", "usageAccounts", "usageGapOf",
    "usageUntilReset", "usageElapsed", "usageBarOf", "usageTimeParts", "usageTimeText", "usageDue", "usageSideOf", "usageNoticeOf",
    "usageProviderOf", "usageSummaryOf", "drawsBefore", "usageSuggested", "usageReachedOf", "usageReachedSaid", "usageHasReset", "usageRenewalOf", "usageNextLook",
)

private fun isUsageTarget(name: String) = name.substringBefore('$') in USAGE_TARGETS

/**
 * Constants and one check of compiled Kotlin that no input can observe. They are found in the bytecode by who reads them, never
 * by their number, so a recompile that moves them needs no new entry and a constant with another reader stays a candidate.
 */
internal fun unseenByAnyInput(target: String, methods: (String) -> Boolean): Map<Regex, String> {
    val bytes = CodeMutator::class.java.classLoader!!.getResourceAsStream(target.replace('.', '/') + ".class")!!.readBytes()
    val node = ClassNode().also { ClassReader(bytes).accept(it, 0) }
    val found = mutableMapOf<Regex, String>()

    /** The first instruction that runs after [insn] and does something. */
    fun readerOf(insn: AbstractInsnNode): AbstractInsnNode? {
        var at: AbstractInsnNode? = insn.next
        while (at != null && (at.opcode <= Opcodes.NOP || at.opcode == Opcodes.GOTO)) at = if (at is JumpInsnNode) at.label else at.next
        return at
    }
    for (method in node.methods.filter { methods(it.name) }) {
        /** Where the value of [insn] is read: at once, or after a stay in a variable that is read only there. */
        fun testOf(insn: AbstractInsnNode): AbstractInsnNode? {
            val store = readerOf(insn) as? VarInsnNode ?: return readerOf(insn)
            if (store.opcode != Opcodes.ISTORE) return store
            val uses = method.instructions.toArray().filter { (it is VarInsnNode && it.`var` == store.`var` && it !== store) || (it is IincInsnNode && it.`var` == store.`var`) }
            return uses.singleOrNull()?.takeIf { it.opcode == Opcodes.ILOAD }?.let(::readerOf) ?: store
        }
        val real = method.instructions.toArray().filter { it.opcode > Opcodes.NOP }
        fun exclude(insn: AbstractInsnNode, name: String, operator: String, reason: String) {
            val n = real.takeWhile { it !== insn }.count { it.opcode == insn.opcode }
            found[Regex(Regex.escape("${method.name}@$name#$n:") + operator)] = reason
        }
        for ((i, insn) in real.withIndex()) {
            val reader = readerOf(insn)
            if (insn.opcode == Opcodes.ICONST_1) {
                if (testOf(insn)?.opcode.let { it == Opcodes.IFEQ || it == Opcodes.IFNE }) exclude(insn, "ICONST_1", "1to2", "a true that is only tested against zero")
                if (reader is MethodInsnNode && reader.owner == "java/lang/Boolean" && reader.name == "valueOf") {
                    exclude(insn, "ICONST_1", "1to2", "Boolean.valueOf only tests its argument against zero")
                }
            }
            if (insn.opcode == Opcodes.BIPUSH && reader is MethodInsnNode && reader.name == "collectionSizeOrDefault") {
                exclude(insn, "BIPUSH", ".*", "the capacity of a new list, and only when the source is no Collection")
            }
            if (insn is TypeInsnNode && insn.opcode == Opcodes.INSTANCEOF && insn.desc == "java/util/Collection" && real.getOrNull(i + 1)?.opcode == Opcodes.IFEQ) {
                val empty = (i + 2..i + 5).firstOrNull { k -> (real.getOrNull(k) as? MethodInsnNode)?.let { it.owner == "java/util/Collection" && it.name == "isEmpty" } == true } ?: continue
                exclude(real[i + 1], "IFEQ", "negate", "any() skips its loop for an empty collection, and the loop gives the same answer for one")
                val answer = real.getOrNull(empty + 2)
                if (answer?.opcode == Opcodes.ICONST_0) exclude(answer, "ICONST_0", "0to.*", "any() of an empty row: a provider without accounts has no row at all")
            }
        }
    }
    return found
}

internal object UsageMutator : CodeMutator(
    USAGE_TARGET, ::isUsageTarget,
    nullReturns(USAGE_TARGET, ::isUsageTarget) + joinToStringLimits(USAGE_TARGET, ::isUsageTarget) + unseenByAnyInput(USAGE_TARGET, ::isUsageTarget) +
        (Regex("usageSummaryOf@ICONST_0#2:.*") to "the first value of `used`: without an account that counts there is no summary, and with one either that account's week or the average sets it"),
) {
    /** [bytes] as `UsageKt` in its own loader, called through reflection. */
    @Suppress("UNCHECKED_CAST")
    fun rulesOf(bytes: ByteArray): UsageRules {
        val methods = load(bytes).declaredMethods.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? =
            try { methods.getValue(name).invoke(null, *args) } catch (e: InvocationTargetException) { throw e.targetException }
        return UsageRules(
            { call("usageOf", it) as Usage? },
            { call("usageLimits", it) as List<UsageLimit> },
            { account, window -> call("usageGapOf", account, window) as UsageGap? },
            { window, now -> call("usageElapsed", window, now) as Double? },
            { window, side, now -> call("usageBarOf", window, side, now) as UsageBar },
            { call("usageTimeText", it) as String },
            { call("usageFailureOf", it) as UsageFailure },
            { asked, now, renewal -> call("usageDue", asked, now, renewal) as Boolean },
            { call("usageSideOf", it) as UsageSide },
            { usage, loading, failure -> call("usageNoticeOf", usage, loading, failure) as UsageNotice? },
            { call("usageProviderOf", it) as UsageProvider? },
            { usage, provider, side -> call("usageSummaryOf", usage, provider, side) as UsageSummary? },
            { pace, side -> call("usageSuggested", pace, side) as Int },
            { usage, now -> call("usageReachedOf", usage, now) as List<UsageReached> },
            { reached, now, lang, zone -> call("usageReachedSaid", reached, now, lang, zone) as String },
            { window, now -> call("usageHasReset", window, now) as Boolean },
            { call("usageRenewalOf", it) as Long? },
            { usage, now -> call("usageNextLook", usage, now) as Long? },
        )
    }
}

class UsageGuardTest {
    @Test fun aMalformedAnswerIsNoneAndAMalformedPartIsLeftOut() = guardUsageParse(shippedUsage)

    @Test fun theRowsComeInOrderWithAPlaceForEveryAccount() = guardUsageLimits(shippedUsage)

    @Test fun anAccountWithoutAValueTellsWhy() = guardUsageGap(shippedUsage)

    @Test fun aBarShowsItsSideAndWhereAnEvenUseWouldStand() = guardUsageBar(shippedUsage)

    @Test fun theTimeToAResetIsItsTwoLargestUnits() = guardUsageTime(shippedUsage)

    @Test fun onlyTheGatewaysOwnTwoRefusalsPassByThemselves() = guardUsageFailure(shippedUsage)

    @Test fun theUsageIsAskedForAtMostEveryTenMinutes() = guardUsageDue(shippedUsage)

    @Test fun theRememberedSideIsWhatIsLeftUnlessItSaysUsed() = guardUsageSide(shippedUsage)

    @Test fun thePanelSaysWhyItHasNoValuesOrThatTheyAreOld() = guardUsageNotice(shippedUsage)

    @Test fun theNumberOfTheFoldedColumnIsTheWeekTheDefaultAgentsModelDrawsOn() = guardUsageSummary(shippedUsage)

    @Test fun theSuggestedUseIsWhereTheMarkStandsInWholePercent() = guardUsageSuggested(shippedUsage)

    @Test fun anAccountIsAtItsFiveHourLimitUntilTheReset() = guardUsageReached(shippedUsage)

    @Test fun theMarkOfTheFoldedColumnNamesTheAccountsAndTheirResets() = guardUsageReachedSaid(shippedUsage)

    @Test fun aResetAsksOnceMoreBeforeTheTenMinutesAreOver() = guardUsageDueAfterReset(shippedUsage)

    @Test fun aLimitHasResetFromTheMomentOfItsReset() = guardUsageHasReset(shippedUsage)

    @Test fun theValuesAreReadOnceMoreAfterTheFirstResetSinceTheLook() = guardUsageRenewal(shippedUsage)

    @Test fun aScreenLooksAgainAtTheNextResetAndNeverForAPastOne() = guardUsageNextLook(shippedUsage)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = usageGuards(UsageMutator.rulesOf(UsageMutator.original))
}

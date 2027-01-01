package dev.zigmini.core

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import java.time.Instant
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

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

class UsageApiTest {
    private val seen = mutableListOf<Request>()
    private val utc = ZoneId.of("UTC")

    private fun api(code: Int, body: String): GatewayApi {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            seen += chain.request()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("x")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build()
        return GatewayApi("http://gateway.test", { "id.secret" }, "zigmini-android/test", http)
    }

    @Test fun theUsageIsReadWithTheCredentialAndOnlyWithAGet() {
        val body = """{"accounts":[
            {"provider":"claude","number":1,"name":"default","pinned":true,"state":"stale","windows":[
                {"label":"5h","model":null,"seconds":18000,"usedPercent":20,"resetsAt":"2026-12-29T05:00:00.000Z"},
                {"label":"7d fable","model":"fable","seconds":604800,"usedPercent":72,"resetsAt":null}],
                "readAt":"2026-12-29T02:57:00.000Z","lastUsedAt":"2026-12-29T02:00:00.000Z"},
            {"provider":"chatgpt","number":1,"name":"login-2","pinned":false,"state":"sign_in","windows":[],"readAt":null,"lastUsedAt":null}
            ],"readAt":"2026-12-29T02:58:00.000Z"}"""
        val expected = Usage(
            listOf(
                UsageAccount(
                    UsageProvider.Claude, 1, "default", true, UsageState.Stale,
                    listOf(UsageWindow("5h", null, 18_000, 20, "2026-12-29T05:00:00.000Z"), UsageWindow("7d fable", "fable", 604_800, 72, null)),
                    "2026-12-29T02:57:00.000Z", "2026-12-29T02:00:00.000Z",
                ),
                UsageAccount(UsageProvider.ChatGpt, 1, "login-2", false, UsageState.SignIn, emptyList(), null),
            ),
            "2026-12-29T02:58:00.000Z",
        )
        assertEquals(expected, api(200, body).usage())
        assertEquals("http://gateway.test/api/usage", seen.single().url.toString())
        assertEquals("GET", seen.single().method)
        assertEquals("Bearer id.secret", seen.single().header("Authorization"))
    }

    @Test fun anOlderGatewayIsNullAndARefusalOrAMalformedAnswerThrows() {
        assertNull(api(404, "not found").usage())
        for (error in listOf("usage_unavailable", "auth_unreadable", "maintenance_held")) {
            val refusal = assertFailsWith<GatewayException> { api(503, """{"error":"$error"}""").usage() }
            assertEquals(503 to error, refusal.status to refusal.error)
        }
        assertEquals("http_503", assertFailsWith<GatewayException> { api(503, "busy").usage() }.error)
        for (body in listOf("", "[]", """{"accounts":"x"}""")) assertEquals("malformed_usage", assertFailsWith<GatewayException> { api(200, body).usage() }.error)
    }

    @Test fun theDetailViewHasEveryAccountOfOneProviderWithAllItsWindows() {
        val first = usageAccount(UsageProvider.Claude, 1, listOf(usageWin("5h", 20, 2.0, seconds = USAGE_SESSION), usageWin("7d", 58, 42.0)))
        val second = usageAccount(UsageProvider.Claude, 2, emptyList(), state = UsageState.Failed)
        val other = usageAccount(UsageProvider.ChatGpt, 1, listOf(usageWin("7d", 1, 84.0)))
        val usage = Usage(listOf(first, second, other), USAGE_READ)
        assertEquals(listOf(first, second), usageAccounts(usage, UsageProvider.Claude))
        assertEquals(listOf(other), usageAccounts(usage, UsageProvider.ChatGpt))
    }

    @Test fun theTimeIsSaidInTheWordsOfTheLanguage() {
        fun minutes(count: Long) = count * 60_000
        assertEquals("4 days 19 hours", usageTimeSaid(minutes(115 * 60)))
        assertEquals("4일 19시간", usageTimeSaid(minutes(115 * 60), UiLanguage.KO))
        assertEquals("1 day 0 hours", usageTimeSaid(minutes(24 * 60)))
        assertEquals("1 hour 1 minute", usageTimeSaid(minutes(61)))
        assertEquals("3시간 12분", usageTimeSaid(minutes(192), UiLanguage.KO))
    }

    @Test fun aStampIsTheClockTimeTodayAndHasTheDateOnAnotherDay() {
        assertEquals("02:57", stampOf(USAGE_READ, USAGE_NOW, zone = utc))
        assertEquals("Dec 28, 21:00", stampOf(usageAt(-6.0), USAGE_NOW, zone = utc))
        assertEquals("12월 28일 21:00", stampOf(usageAt(-6.0), USAGE_NOW, UiLanguage.KO, utc))
        assertEquals("06:00", stampOf(usageAt(-6.0), USAGE_NOW, UiLanguage.KO, ZoneId.of("Asia/Seoul")))
        assertEquals("Dec 30, 21:00", stampOf(usageAt(42.0), USAGE_NOW, zone = utc))
    }

    @Test fun rowsAndWindowsAreNamedByTheirModelOrLength() {
        assertEquals("Claude · Weekly", usageLimitName(UsageLimit(UsageProvider.Claude, null, false, emptyList())))
        assertEquals("ChatGPT · 주간", usageLimitName(UsageLimit(UsageProvider.ChatGpt, null, false, emptyList()), UiLanguage.KO))
        assertEquals("Claude · 5-hour", usageLimitName(UsageLimit(UsageProvider.Claude, null, true, emptyList())))
        assertEquals("ChatGPT · 5시간", usageLimitName(UsageLimit(UsageProvider.ChatGpt, null, true, emptyList()), UiLanguage.KO))
        assertEquals("Claude · Fable", usageLimitName(UsageLimit(UsageProvider.Claude, "fable", false, emptyList())))
        fun name(seconds: Long?, model: String? = null, lang: UiLanguage = UiLanguage.EN) = usageWindowName(usageWin("credits", 1, null, model, seconds), lang)
        assertEquals("Fable · Weekly", name(USAGE_WEEK, "fable"))
        assertEquals("Weekly", name(USAGE_WEEK))
        assertEquals("credits", name(null))
        assertEquals("2-day", name(172_800))
        assertEquals("1일", name(86_400, lang = UiLanguage.KO))
        assertEquals("24-hour", name(86_399))
        assertEquals("5시간", name(USAGE_SESSION, lang = UiLanguage.KO))
    }

    /** The words are those of the tip on the web page (web/i18n/insight.js). */
    @Test fun theMarkOfABarSaysTheSuggestedUseOfItsSide() {
        assertEquals("Suggested usage 62%\nYou'd have used this by now at an even pace to the reset.", usagePaceText(62.0, UsageSide.Used))
        assertEquals("Suggested left 38%\nYou'd have this left now at an even pace to the reset.", usagePaceText(38.0, UsageSide.Left))
        assertEquals("추천 사용량 62%\n초기화까지 고르게 쓸 때, 지금까지의 양입니다.", usagePaceText(62.0, UsageSide.Used, UiLanguage.KO))
        assertEquals("추천 남은 양 38%\n초기화까지 고르게 쓸 때, 지금 남아 있을 양입니다.", usagePaceText(38.0, UsageSide.Left, UiLanguage.KO))
    }

    @Test fun talkBackHearsOneSentenceForACell() {
        val window = usageWin("7d", 58, 42.0)
        fun said(account: UsageAccount, window: UsageWindow?, side: UsageSide = UsageSide.Left, lang: UiLanguage = UiLanguage.EN) =
            usageCellSaid(UsageCell(account, window), side, USAGE_NOW, lang, utc)
        val account = usageAccount(UsageProvider.Claude, 1, listOf(window))
        assertEquals("Account 1, 42% left, resets in 1 day 18 hours", said(account, window))
        assertEquals("1번 계정, 58% 사용, 1일 18시간 뒤 초기화", said(account, window, UsageSide.Used, UiLanguage.KO))
        assertEquals("Account 1, 42% left", said(account, usageWin("7d", 58, null)))
        assertEquals("Account 1, 42% left, as of 02:12", said(account.copy(state = UsageState.Stale, readAt = usageAt(-0.8)), usageWin("7d", 58, null)))
        assertEquals("Account 1: No limit was reported for this account.", said(account, null))
        assertEquals("1번 계정: 사용량을 읽으려면 이 계정에 다시 로그인해 주세요.", said(account.copy(state = UsageState.SignIn), null, lang = UiLanguage.KO))
    }
}

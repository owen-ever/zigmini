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

class WorkDetailApiTest {
    private val seen = mutableListOf<Request>()
    private val utc = ZoneId.of("UTC")
    private val now = Instant.parse("2026-12-29T12:00:00Z").toEpochMilli()

    private fun api(code: Int, body: String): GatewayApi {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            seen += chain.request()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("x")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build()
        return GatewayApi("http://gateway.test", { "id.secret" }, "zigmini-android/test", http)
    }

    @Test fun theDetailOfOneWorkIsReadWithTheCredentialAndOnlyWithAGet() {
        val body = """{"id":"work-1","createdAt":"2026-12-29T08:00:00.000Z","lastActivityAt":"2026-12-29T09:30:00.000Z","reason":"The tests are running",
            "activity":[{"at":"2026-12-29T09:00:00.000Z","kind":"progress","summary":"Unit tests pass"}]}"""
        assertEquals(
            WorkDetail("2026-12-29T08:00:00.000Z", "2026-12-29T09:30:00.000Z", "The tests are running", listOf(WorkReport("2026-12-29T09:00:00.000Z", "progress", "Unit tests pass"))),
            api(200, body).workDetail("work-1"),
        )
        assertEquals("http://gateway.test/api/works/work-1", seen.single().url.toString())
        assertEquals("GET", seen.single().method)
        assertEquals("Bearer id.secret", seen.single().header("Authorization"))
        api(200, body).workDetail("a/b")
        assertEquals("http://gateway.test/api/works/a%2Fb", seen.last().url.toString())
    }

    @Test fun aWorkThatIsGoneAnOlderGatewayAndAMalformedAnswerThrow() {
        assertEquals("work_not_found", assertFailsWith<GatewayException> { api(404, """{"error":"work_not_found"}""").workDetail("a") }.error)
        assertEquals("http_404", assertFailsWith<GatewayException> { api(404, "not found").workDetail("a") }.error)
        for (body in listOf("", "[]", """{"id":"a"}""")) {
            assertEquals("malformed_work_detail", assertFailsWith<GatewayException> { api(200, body).workDetail("a") }.error)
        }
    }

    @Test fun theStartIsTodayYesterdayOrADate() {
        assertEquals("Today 01:00", workStartedText("2026-12-29T01:00:00Z", now, zone = utc))
        assertEquals("어제 23:00", workStartedText("2026-12-28T23:00:00Z", now, UiLanguage.KO, utc))
        assertEquals("Dec 27, 23:00", workStartedText("2026-12-27T23:00:00Z", now, zone = utc))
    }

    @Test fun underAnHourATimeIsSaidAsTheCardsSayItAndThenAsAClockTime() {
        assertEquals("59 min ago", workActivityTime("2026-12-29T11:01:00Z", now, zone = utc))
        assertEquals("11:00", workActivityTime("2026-12-29T11:00:00Z", now, zone = utc))
        assertEquals("12월 28일 11:00", workActivityTime("2026-12-28T11:00:00Z", now, UiLanguage.KO, utc))
    }
}

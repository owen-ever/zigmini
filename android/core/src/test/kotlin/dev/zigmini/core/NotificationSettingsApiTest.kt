package dev.zigmini.core

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class NotificationSettingsApiTest {
    private val seen = mutableListOf<Request>()
    private fun api(code: Int, body: String): GatewayApi {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            seen += chain.request()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("fixture")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build()
        return GatewayApi("https://gateway.example", { "fixture-credential" }, "zigmini-android/test", http)
    }

    @Test fun getReadsTheGatewayModeWithApprovedAppAuthentication() {
        assertEquals(NotificationMode.INBOX_ONLY, api(200, """{"mode":"inbox-only"}""").notificationSettings())
        assertEquals("GET", seen.single().method)
        assertEquals("/api/settings/notifications", seen.single().url.encodedPath)
        assertEquals("Bearer fixture-credential", seen.single().header("Authorization"))
    }

    @Test fun putWritesExactlyTheSharedWireModeAndParsesTheConfirmation() {
        assertEquals(NotificationMode.ALL_REPLIES, api(200, """{"mode":"all-replies"}""").saveNotificationSettings(NotificationMode.ALL_REPLIES))
        val req = seen.single()
        assertEquals("PUT", req.method)
        assertEquals("/api/settings/notifications", req.url.encodedPath)
        assertEquals("Bearer fixture-credential", req.header("Authorization"))
        assertEquals("""{"mode":"all-replies"}""", Buffer().also { req.body!!.writeTo(it) }.readUtf8())
    }

    @Test fun unsupportedForbiddenAndMalformedResponsesNeverBecomeDefaults() {
        for (code in listOf(404, 403, 500)) {
            assertEquals(code, assertFailsWith<GatewayException> { api(code, """{"error":"unavailable"}""").notificationSettings() }.status)
            assertEquals(code, assertFailsWith<GatewayException> { api(code, """{"error":"unavailable"}""").saveNotificationSettings(NotificationMode.INBOX_ONLY) }.status)
        }
        for (body in listOf("[]", "{}", """{"mode":"unknown"}""", """{"mode":true}""", """{"mode":"all-replies","extra":1}""")) {
            assertEquals("malformed_notification_settings", assertFailsWith<GatewayException> { api(200, body).notificationSettings() }.error)
            assertEquals("malformed_notification_settings", assertFailsWith<GatewayException> { api(200, body).saveNotificationSettings(NotificationMode.INBOX_ONLY) }.error)
        }
    }
}

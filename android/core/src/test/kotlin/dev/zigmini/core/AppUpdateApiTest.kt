package dev.zigmini.core

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

class AppUpdateApiTest {
    private val sha = "0123456789abcdef".repeat(4)
    private val seen = mutableListOf<Request>()

    private fun api(code: Int, body: String, base: String = "http://gateway.test", pin: String? = null): GatewayApi {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            seen += chain.request()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("x")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build()
        return GatewayApi(base, { "id.secret" }, "zigmini-android/test", http, pin = pin)
    }

    @Test fun theServedVersionIsReadWithTheCredential() {
        val served = api(200, """{"available":true,"versionCode":7,"versionName":"0.7.0-beta.15","sha256":"$sha","size":16}""").appVersion()
        assertEquals(ServedApp(7, "0.7.0-beta.15", sha), served)
        assertEquals("http://gateway.test/api/app/version", seen.single().url.toString())
        assertEquals("Bearer id.secret", seen.single().header("Authorization"))
        assertEquals("GET", seen.single().method)
    }

    @Test fun noServedAppAnOlderGatewayAndAnErrorAreTold() {
        assertNull(api(200, """{"available":false,"reason":"missing"}""").appVersion())
        assertNull(api(404, "not found").appVersion())
        assertEquals("boom", assertFailsWith<GatewayException> { api(500, """{"error":"boom"}""").appVersion() }.error)
        assertEquals("malformed_app_version", assertFailsWith<GatewayException> { api(200, "[]").appVersion() }.error)
    }

    @Test fun aPinnedGatewaySendsTheBrowserToTheReleaseOnGitHub() {
        val release = "https://github.com/owner/repo/releases/download/v3.3.0-beta/zigmini.apk"
        val path = "/app/zigmini.apk?t=Zig1Zig1Zig1Zig1Zig1"
        fun link(body: String) = api(200, body, "https://192.168.0.7:8702", "A".repeat(43)).appDownloadLink()
        assertEquals(release, link("""{"path":"$path","url":"$release"}"""))
        for (body in listOf("""{"path":"$path"}""", """{"path":"$path","url":"https://example.com/zigmini.apk"}""")) {
            assertEquals("malformed_download_link", assertFailsWith<GatewayException> { link(body) }.error)
        }
    }

    @Test fun theDownloadLinkIsJoinedToTheAddressTheAppAlreadyUses() {
        val path = "/app/zigmini.apk?t=Zig1Zig1Zig1Zig1Zig1"
        assertEquals("https://home.example/zig/app/zigmini.apk?t=Zig1Zig1Zig1Zig1Zig1",
            api(200, """{"path":"$path","url":null}""", "https://home.example/zig/").appDownloadLink())
        assertEquals("POST", seen.last().method)
        assertEquals("https://home.example/zig/api/app/download-link", seen.last().url.toString())
        assertEquals("http://gateway.test$path", api(200, """{"path":"$path"}""").appDownloadLink())
        assertEquals("apk_unavailable", assertFailsWith<GatewayException> { api(404, """{"error":"apk_unavailable"}""").appDownloadLink() }.error)
        assertEquals("malformed_download_link", assertFailsWith<GatewayException> { api(200, """{"path":"//evil.example/x"}""").appDownloadLink() }.error)
    }
}

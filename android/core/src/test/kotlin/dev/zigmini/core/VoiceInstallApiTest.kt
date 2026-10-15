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

class VoiceInstallApiTest {
    private val seen = mutableListOf<Request>()

    private fun api(code: Int, body: String): GatewayApi {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            seen += chain.request()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("x")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build()
        return GatewayApi("http://gateway.test", { "id.secret" }, "zigmini-android/test", http)
    }

    @Test fun theStatusIsReadWithTheCredentialAndOnlyWithAGet() {
        val body = """{"installable":true,"installed":false,"estimateBytes":8589934592,"progress":{"state":"running","step":"deps","index":3,"total":5,"message":"Python 의존성 설치"}}"""
        assertEquals(
            VoiceInstallStatus(true, false, 8_589_934_592, VoiceInstallProgress("running", 3, 5, "Python 의존성 설치", null)),
            api(200, body).voiceInstall(),
        )
        assertEquals("http://gateway.test/api/settings/voice/install", seen.single().url.toString())
        assertEquals("GET", seen.single().method)
        assertEquals("Bearer id.secret", seen.single().header("Authorization"))
    }

    @Test fun anOlderGatewayIsNullAndAnErrorOrAMalformedAnswerThrows() {
        assertNull(api(404, "not found").voiceInstall())
        assertEquals(VoiceInstallStatus(false, false, 0, null), api(200, """{"installable":false}""").voiceInstall())
        assertEquals("app_only", assertFailsWith<GatewayException> { api(403, """{"error":"app_only"}""").voiceInstall() }.error)
        assertEquals("malformed_voice_install", assertFailsWith<GatewayException> { api(200, "[]").voiceInstall() }.error)
        assertEquals("malformed_voice_install", assertFailsWith<GatewayException> { api(200, """{"installable":"yes"}""").voiceInstall() }.error)
    }
}

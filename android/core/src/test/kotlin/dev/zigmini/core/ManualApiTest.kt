package dev.zigmini.core

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import kotlin.test.Test
import kotlin.test.assertEquals

class ManualApiTest {
    private val seen = mutableListOf<Request>()

    private fun api(code: Int, body: String, type: String = "text/markdown; charset=utf-8"): GatewayApi {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            seen += chain.request()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("x")
                .body(body.toResponseBody(type.toMediaType())).build()
        }.build()
        return GatewayApi("http://gateway.test", { "id.secret" }, "zigmini-android/test", http)
    }

    @Test fun theManualIsReadInTheAskedLanguageWithTheCredential() {
        assertEquals(ManualResult.Loaded("# 설명서\n본문"), api(200, "[English](manual.md) | 한국어\n\n# 설명서\n본문").manual(ManualLang.Ko))
        assertEquals("http://gateway.test/api/manual?lang=ko", seen.single().url.toString())
        assertEquals("Bearer id.secret", seen.single().header("Authorization"))
        assertEquals("GET", seen.single().method)
        api(200, "# Manual").manual(ManualLang.En)
        assertEquals("http://gateway.test/api/manual?lang=en", seen.last().url.toString())
    }

    @Test fun anOlderGatewayAndAMissingFileAreMissingAndOtherErrorsFail() {
        assertEquals(ManualResult.Missing, api(404, "not found", "text/plain").manual(ManualLang.Ko))
        assertEquals(ManualResult.Missing, api(404, """{"error":"manual_missing"}""", "application/json").manual(ManualLang.Ko))
        assertEquals(ManualResult.Failed("Could not load the manual (HTTP 401)"), api(401, """{"error":"unauthorized"}""", "application/json").manual(ManualLang.Ko))
    }
}

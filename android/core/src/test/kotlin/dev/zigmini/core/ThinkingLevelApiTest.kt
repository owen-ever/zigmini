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

class ThinkingLevelApiTest {
    private val seen = mutableListOf<Request>()

    private fun api(code: Int, body: String): GatewayApi {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            seen += chain.request()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("x")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build()
        return GatewayApi("http://gateway.test", { "id.secret" }, "zigmini-android/test", http)
    }

    @Test fun aLevelIsSentInTheEnginesWordAndTheAnswerIsTheWholeState() {
        val fake = ModelChoice("fake", "fake-1", "Example")
        val info = api(200, """{"current":{"provider":"fake","id":"fake-1","name":"Example"},"thinkingLevel":"high","thinkingLevels":["low","medium","high"],"options":[{"provider":"fake","id":"fake-1","name":"Example"}],"pending":null}""")
            .setThinkingLevel("high")
        assertEquals(ModelInfo(current = fake, thinkingLevel = "high", thinkingLevels = listOf("low", "medium", "high"), options = listOf(fake)), info)
        val request = seen.single()
        assertEquals("PUT http://gateway.test/api/model/thinking", "${request.method} ${request.url}")
        assertEquals("""{"level":"high"}""", Buffer().also { request.body!!.writeTo(it) }.readUtf8())
        assertEquals("Bearer id.secret", request.header("Authorization"))
    }

    @Test fun anOlderGatewayOffersNoLevels() {
        val info = api(200, """{"current":null,"thinkingLevel":"high","options":[],"pending":null}""").models()
        assertEquals("high", info.thinkingLevel)
        assertEquals(emptyList(), info.thinkingLevels)
    }

    @Test fun aRefusedLevelThrowsItsReason() {
        val refused = assertFailsWith<GatewayException> { api(400, """{"error":"unknown_thinking_level"}""").setThinkingLevel("max") }
        assertEquals(400 to "unknown_thinking_level", refused.status to refused.error)
        val changing = assertFailsWith<GatewayException> { api(409, """{"error":"session_rotating"}""").setThinkingLevel("low") }
        assertEquals(409 to "session_rotating", changing.status to changing.error)
    }
}

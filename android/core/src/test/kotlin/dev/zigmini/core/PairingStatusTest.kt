package dev.zigmini.core

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import java.io.IOException
import java.net.ServerSocket
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

/** Bug 51: `GatewayApi.status()` over HTTP. Only a 2xx JSON answer with a `state` is a pairing answer. */
class PairingStatusTest {
    private fun api(code: Int, body: String, type: String = "application/json"): GatewayApi {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("x")
                .body(body.toResponseBody(type.toMediaType())).build()
        }.build()
        return GatewayApi("http://gateway.test", { "id.secret" }, "test", http)
    }

    @Test fun proxyHtml502Throws() {
        val e = assertFailsWith<GatewayException> { api(502, "<html>Bad gateway</html>", "text/html").status() }
        assertEquals(502, e.status)
    }

    @Test fun json502ErrorThrowsWithTheGatewayError() {
        val e = assertFailsWith<GatewayException> { api(502, """{"error":"bad_gateway"}""").status() }
        assertEquals("bad_gateway", e.error)
    }

    @Test fun nonJson200Throws() {
        assertFailsWith<GatewayException> { api(200, "<html>captive portal</html>", "text/html").status() }
    }

    @Test fun json200WithoutStateThrows() {
        assertFailsWith<GatewayException> { api(200, "{}").status() }
    }

    @Test fun networkErrorThrows() {
        val port = ServerSocket(0).use { it.localPort }
        assertFailsWith<IOException> { GatewayApi("http://127.0.0.1:$port", { null }, "test").status() }
    }

    @Test fun validNoneIsTheGatewaysAnswer() {
        assertEquals("none", api(200, """{"state":"none","attemptsLeft":3,"locked":false}""").status().state)
    }

    @Test fun validApprovedIsTheGatewaysAnswer() {
        assertEquals("approved", api(200, """{"state":"approved"}""").status().state)
    }
}

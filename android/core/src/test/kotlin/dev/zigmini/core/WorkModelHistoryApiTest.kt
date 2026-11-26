package dev.zigmini.core

import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class WorkModelHistoryApiTest {
    private val requests = mutableListOf<Request>()

    private fun api(code: Int, body: String): GatewayApi {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            requests += chain.request()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code)
                .message("test").body(body.toResponseBody()).build()
        }.build()
        return GatewayApi("http://example.com", { "fixture-credential" }, "zigmini-android/test", http)
    }

    @Test
    fun historyIsAuthenticatedAndPreservesWireOrderWhileDroppingMalformedRows() {
        val id = "work +#&"
        val at = "2026-10-01T00:00:00Z"
        val reasons = listOf("\"start\"", "\"fallback\"", "\"fallback_revert\"", "\"changed\"", "\"future\"", "null")
        val rows = reasons.mapIndexed { i, reason ->
            """{"provider":"test-provider","id":"test-$i","thinkingLevel":null,"reason":$reason,"at":"$at"}"""
        }
        val models = api(200, """{"id":"$id","models":[${rows.take(2).joinToString(",")},false,{"id":7},${rows.drop(2).joinToString(",")}]}""")
            .workModelHistory(id)
        assertEquals(
            listOf(WorkModelReason.Start, WorkModelReason.Fallback, WorkModelReason.FallbackRevert, WorkModelReason.Changed, null, null)
                .mapIndexed { i, reason -> WorkModelEntry(WorkModel("test-provider", "test-$i", null, at), reason) },
            models,
        )
        val request = requests.single()
        assertEquals("GET", request.method)
        assertEquals("Bearer fixture-credential", request.header("Authorization"))
        assertEquals("/api/work-status/models", request.url.encodedPath)
        assertEquals(setOf("id"), request.url.queryParameterNames)
        assertEquals(id, request.url.queryParameter("id"))
    }

    @Test
    fun aWorkWithoutHistoryReturnsAnEmptyList() {
        assertEquals(emptyList(), api(200, """{"id":"w","models":[]}""").workModelHistory("w"))
    }

    @Test
    fun badRequestsAndMissingWorksRetainTheirGatewayErrors() {
        for ((status, error, id) in listOf(Triple(400, "id_required", ""), Triple(404, "work_not_found", "missing"))) {
            val failure = assertFailsWith<GatewayException> { api(status, """{"error":"$error"}""").workModelHistory(id) }
            assertEquals(status to error, failure.status to failure.error)
        }
    }

    @Test
    fun aHistoryForTheWrongWorkIsNotAnEmptyHistory() {
        val failure = assertFailsWith<GatewayException> {
            api(200, """{"id":"other","models":[]}""").workModelHistory("w")
        }
        assertEquals("malformed_work_model_history", failure.error)
    }
}

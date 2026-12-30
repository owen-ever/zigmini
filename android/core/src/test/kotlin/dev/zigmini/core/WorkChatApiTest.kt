package dev.zigmini.core

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class WorkChatApiTest {
    private val seen = mutableListOf<Request>()

    private fun api(code: Int, body: String, lost: Boolean = false): GatewayApi {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            seen += chain.request()
            if (lost) throw IOException("lost")
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("x")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build()
        return GatewayApi("http://gateway.test", { "id.secret" }, "zigmini-android/test", http)
    }

    private fun sentBody() = Buffer().also { seen.last().body!!.writeTo(it) }.readUtf8()

    private fun message(reopen: Boolean = false) = WorkMessage<String>("m1", "a/b", "2026-01-01T00:00:00Z", "go on", emptyList(), reopen)

    @Test fun olderRowsAreReadBeforeACursorWithTheCredential() {
        val body = """{"rows":[{"id":"r","at":"2026-01-01T00:00:00.000Z","type":"instruction","text":"do"}],"before":"c1"}"""
        assertEquals(
            WorkChatPage(listOf(WorkChatRow.Instruction("r", "2026-01-01T00:00:00.000Z", "do")), "c1"),
            api(200, body).workChatOlder("a/b", "c=&2"),
        )
        val request = seen.single()
        assertEquals("GET", request.method)
        assertEquals("/api/works/a%2Fb/chat", request.url.encodedPath)
        assertEquals("c=&2", request.url.queryParameter("before"))
        assertEquals("Bearer id.secret", request.header("Authorization"))
        assertEquals("zigmini-android/test", request.header("User-Agent"))
        assertNull(api(200, """{"rows":[],"before":null}""").workChatOlder("a", "c").before)
    }

    @Test fun olderRowsThatAreRefusedOrMalformedThrow() {
        val refusal = assertFailsWith<GatewayException> { api(404, """{"error":"work_not_found"}""").workChatOlder("a", "c") }
        assertEquals(404 to "work_not_found", refusal.status to refusal.error)
        assertEquals("http_503", assertFailsWith<GatewayException> { api(503, "busy").workChatOlder("a", "c") }.error)
        for (body in listOf("", "[]", """{"rows":1}""")) assertEquals("malformed_work_chat", assertFailsWith<GatewayException> { api(200, body).workChatOlder("a", "c") }.error)
    }

    @Test fun aTextIsPostedWithImagesAndReopenOnlyWhenThereAreSome() {
        assertEquals(WorkSendResult.Taken(WorkDelivery.Waiting), api(200, """{"commandSeq":3,"delivery":"waiting"}""").sendWorkMessage(message(), emptyList()))
        val request = seen.single()
        assertEquals("POST", request.method)
        assertEquals("http://gateway.test/api/works/a%2Fb/chat/messages", request.url.toString())
        assertEquals("Bearer id.secret", request.header("Authorization"))
        assertEquals("""{"id":"m1","text":"go on"}""", sentBody())
        api(200, "{}").sendWorkMessage(message(reopen = true), listOf("a.png", "b.png"))
        assertEquals("""{"id":"m1","text":"go on","images":["a.png","b.png"],"reopen":true}""", sentBody())
    }

    @Test fun aRefusalOfATextIsAnAnswerAndALostConnectionThrows() {
        assertEquals(WorkSendResult.Failed(WorkSendFailure.FolderMissing), api(409, """{"error":"folder_missing"}""").sendWorkMessage(message(), emptyList()))
        assertEquals(WorkSendResult.Failed(WorkSendFailure.Error), api(502, "bad gateway").sendWorkMessage(message(), emptyList()))
        val held = api(422, """{"error":"held","held":{"id":"h"}}""").sendWorkMessage(message(), emptyList()) as WorkSendResult.Failed
        assertEquals(WorkSendFailure.Held to "h", held.failure to held.held?.str("id"))
        assertFailsWith<IOException> { api(200, "{}", lost = true).sendWorkMessage(message(), emptyList()) }
    }

    @Test fun aStopIsPostedAndOnlyA409SaysThatNothingWasLeftToStop() {
        assertTrue(api(200, """{"stopped":true}""").stopWorkChat("a", WorkStop("s1", WorkStopKind.Answer)))
        val request = seen.single()
        assertEquals("POST", request.method)
        assertEquals("http://gateway.test/api/works/a/chat/stop", request.url.toString())
        assertEquals("Bearer id.secret", request.header("Authorization"))
        assertEquals("""{"id":"s1","what":"answer"}""", sentBody())
        assertFalse(api(409, """{"error":"not_running"}""").stopWorkChat("a", WorkStop("s2", WorkStopKind.Work)))
        assertEquals("""{"id":"s2","what":"work"}""", sentBody())
        for (code in listOf(401, 404, 503)) assertEquals("http_$code", assertFailsWith<GatewayException> { api(code, "{}").stopWorkChat("a", WorkStop("s", WorkStopKind.Work)) }.error)
    }
}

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

class BookmarkApiTest {
    private val seen = mutableListOf<Request>()

    private fun api(code: Int, body: String): GatewayApi {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            seen += chain.request()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("x")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build()
        return GatewayApi("http://gateway.test", { "id.secret" }, "zigmini-android/test", http)
    }

    @Test fun theBookmarkIsSetWithItsSeqAndRemovedWithNull() {
        api(200, """{"seq":42}""").saveBookmark(42)
        api(200, """{"seq":null}""").saveBookmark(null)
        assertEquals(List(2) { "PUT http://gateway.test/api/bookmark" }, seen.map { "${it.method} ${it.url}" })
        assertEquals(listOf("""{"seq":42}""", """{"seq":null}"""), seen.map { r -> Buffer().also { r.body!!.writeTo(it) }.readUtf8() })
        assertEquals("Bearer id.secret", seen.first().header("Authorization"))
    }

    @Test fun aRefusalThrowsItsReason() {
        assertEquals("unknown_message", assertFailsWith<GatewayException> { api(404, """{"error":"unknown_message"}""").saveBookmark(1) }.error)
        assertEquals("invalid_bookmark", assertFailsWith<GatewayException> { api(400, """{"error":"invalid_bookmark"}""").saveBookmark(-1) }.error)
    }
}

package dev.zigmini.core

import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class ChatImagesTest {
    private class Seen(val method: String, val path: String, val cookie: String?, val agent: String?, val contentType: String?, val body: String)

    private val seen = mutableListOf<Seen>()
    private var reply: Pair<Int, String> = 200 to """{"name":"up-20260928T101500-1a2b3c4d.jpg"}"""
    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { ex ->
            val body = ex.requestBody.readBytes().toString(Charsets.ISO_8859_1)
            synchronized(seen) {
                seen += Seen(ex.requestMethod, ex.requestURI.path, ex.requestHeaders.getFirst("Cookie"), ex.requestHeaders.getFirst("User-Agent"), ex.requestHeaders.getFirst("Content-Type"), body)
            }
            val (code, json) = reply
            val bytes = json.toByteArray()
            ex.responseHeaders.add("Content-Type", "application/json")
            ex.sendResponseHeaders(code, bytes.size.toLong())
            ex.responseBody.use { it.write(bytes) }
        }
        start()
    }
    private val api = GatewayApi("http://127.0.0.1:${server.address.port}/", { "dev.secret" }, "zigmini-android/test")

    @AfterTest
    fun stop() = server.stop(0)

    @Test
    fun userMessagesCarryTheirUploadedImages() {
        val s = ChatState().withHistory(
            listOf(
                parseEnvelope("""{"seq":1,"type":"message.user","conv":"main","ts":"","data":{"text":"이거 봐","images":["up-1.jpg","up-2.png"]}}""")!!,
                parseEnvelope("""{"seq":2,"type":"message.user","conv":"main","ts":"","data":{"text":"","images":["up-3.jpg"]}}""")!!,
                parseEnvelope("""{"seq":3,"type":"message.user","conv":"main","ts":"","data":{"text":"글만"}}""")!!,
            ),
        )
        val users = s.items.filterIsInstance<ChatItem.User>()
        assertEquals(listOf(listOf("up-1.jpg", "up-2.png"), listOf("up-3.jpg"), emptyList()), users.map { it.images })
        assertEquals(listOf("이거 봐", "", "글만"), users.map { it.text })
    }

    @Test
    fun textFramesAddImagesOnlyWhenThereAreSome() {
        assertEquals(
            """{"type":"input.text","conv":"main","data":{"text":"이거 봐","images":["up-1.jpg","up-2.jpg"]}}""",
            ClientMessages.text(MAIN_CONV, "이거 봐", listOf("up-1.jpg", "up-2.jpg")),
        )
        assertEquals("""{"type":"input.text","conv":"main","data":{"text":"","images":["a.jpg"]}}""", ClientMessages.text(MAIN_CONV, "", listOf("a.jpg")))
        assertEquals("""{"type":"input.text","conv":"main","data":{"text":"안녕"}}""", ClientMessages.text(MAIN_CONV, "안녕"))
    }

    @Test
    fun uploadImagePostsOneMultipartFieldWithTheDeviceCredential() {
        val name = api.uploadImage(byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 1, 2, 3), "image/jpeg", "photo-1.jpg")
        assertEquals("up-20260928T101500-1a2b3c4d.jpg", name)
        val req = seen.single()
        assertEquals("POST", req.method)
        assertEquals("/api/upload", req.path)
        assertEquals("zgw_device=dev.secret", req.cookie)
        assertEquals("zigmini-android/test", req.agent)
        assertTrue(req.contentType.orEmpty().startsWith("multipart/form-data; boundary="), req.contentType)
        assertTrue(req.body.contains("""Content-Disposition: form-data; name="image"; filename="photo-1.jpg""""), req.body)
        assertTrue(req.body.contains("Content-Type: image/jpeg"), req.body)
        assertTrue(req.body.contains("\u00FF\u00D8\u0001\u0002\u0003"), "raw bytes are sent unchanged")
    }

    @Test
    fun uploadImageErrorsBecomeGatewayExceptions() {
        reply = 413 to """{"error":"too_large"}"""
        val e = assertFailsWith<GatewayException> { api.uploadImage(ByteArray(3), "image/jpeg", "big.jpg") }
        assertEquals(413, e.status)
        assertEquals("too_large", e.error)
        reply = 400 to """{"error":"unsupported_type"}"""
        assertEquals("unsupported_type", assertFailsWith<GatewayException> { api.uploadImage(ByteArray(3), "image/bmp", "x.bmp") }.error)
    }
}

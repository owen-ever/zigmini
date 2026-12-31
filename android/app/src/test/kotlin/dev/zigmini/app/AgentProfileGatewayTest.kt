package dev.zigmini.app

import android.app.Application
import android.graphics.Bitmap
import android.os.Looper
import dev.zigmini.core.GatewaySocket
import kotlinx.coroutines.Dispatchers
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.URLEncoder
import java.nio.file.Files
import java.util.concurrent.ConcurrentLinkedQueue

/**
 * Plan Todo 19 (improvement 87) across two gateways through the real [AppModel] and [GatewayStore]: each gateway's profile
 * and icon are read with that gateway's credential, cached under that gateway's id and version, and never shown for the other.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AgentProfileGatewayTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()

    private class Seen(val path: String, val query: String?, val auth: String?)

    private class FakeGateway(val host: String, val id: String, val credential: String, val token: String, val agentName: String, val icon: String, color: Int) {
        val seen = ConcurrentLinkedQueue<Seen>()
        val url = "http://$host:8701"
        val png: ByteArray = ByteArrayOutputStream().also {
            Bitmap.createBitmap(8, 8, Bitmap.Config.ARGB_8888).apply { eraseColor(color) }.compress(Bitmap.CompressFormat.PNG, 100, it)
        }.toByteArray()

        fun answer(request: Request): Response {
            val auth = request.header("Authorization")
            val path = request.url.encodedPath
            seen += Seen(path, request.url.query, auth)
            val authorized = auth == "Bearer $credential"
            if (path == "/api/profile/icon" && authorized && request.url.queryParameter("v") == icon) {
                return respond(request, 200, png.toResponseBody("image/png".toMediaType()))
            }
            val (code, json) = when {
                path == "/api/enroll/exchange" -> 200 to """{"deviceId":"d","credential":"$credential","gatewayId":"$id"}"""
                path == "/ws" -> 500 to ""
                !authorized -> 401 to """{"error":"device_not_approved"}"""
                path == "/api/gateway" -> 200 to """{"gatewayId":"$id","agentName":"$agentName"}"""
                path == "/api/device/status" -> 200 to """{"state":"approved"}"""
                path == "/api/profile" -> 200 to """{"nickname":"재노스","agentName":"$agentName","agentIcon":"$icon"}"""
                path == "/api/profile/icon" -> 404 to """{"error":"no_custom_icon"}"""
                else -> 200 to "{}"
            }
            return respond(request, code, json.toResponseBody("application/json".toMediaType()))
        }

        private fun respond(request: Request, code: Int, body: okhttp3.ResponseBody) =
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("fake").body(body).build()

        fun iconCalls() = seen.filter { it.path == "/api/profile/icon" }
    }

    private val a = FakeGateway("zig.tail1234.ts.net", "a".repeat(32), "a1.secretA", "A".repeat(43), "바리", "va1", 0xFFAA2222.toInt())
    private val b = FakeGateway("mac.tail1234.ts.net", "b".repeat(32), "b1.secretB", "B".repeat(43), "도리", "vb1", 0xFF2222AA.toInt())
    private val http = OkHttpClient.Builder()
        .addInterceptor { chain ->
            val request = chain.request()
            when (request.url.host) {
                a.host -> a.answer(request)
                b.host -> b.answer(request)
                else -> error("no request may leave for ${request.url.host}")
            }
        }
        .build()
    private val store = GatewayStore(app, testKey)

    private fun drainMain() = shadowOf(Looper.getMainLooper()).idle()

    private fun payload(gateway: FakeGateway) =
        "zigmini://enroll?v=1&u=${URLEncoder.encode(gateway.url, Charsets.UTF_8)}&t=${gateway.token}&g=${gateway.id}&n=QR-${gateway.host}"

    private fun connected(model: AppModel) {
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
    }

    @Test
    fun eachGatewaysProfileAndIconStayWithThatGateway() {
        val model = AppModel(app, null, store, http, Dispatchers.Unconfined)
        model.enrollScanned(payload(a))
        drainMain()
        connected(model)
        assertEquals("바리", model.ui.value.agentName)
        assertNotNull(model.ui.value.agentAvatar)
        assertArrayEquals(a.png, store.icons.read(a.id, "va1"))
        assertEquals("the list shows the profile's name and icon version", "바리" to "va1", store.list().activeEntry!!.let { it.name to it.icon })

        model.enrollScanned(payload(b))
        drainMain()
        assertNull("a switch starts without the other gateway's profile", model.ui.value.agentName)
        assertNull(model.ui.value.agentAvatar)
        connected(model)
        assertEquals("도리", model.ui.value.agentName)
        assertArrayEquals(b.png, store.icons.read(b.id, "vb1"))
        assertNull("no icon of B is kept under A", store.icons.read(a.id, "vb1"))
        assertNull("no icon of A is kept under B", store.icons.read(b.id, "va1"))

        model.selectGateway(a.id)
        drainMain()
        connected(model)
        assertEquals("바리", model.ui.value.agentName)
        assertNotNull(model.ui.value.agentAvatar)
        assertEquals("A's icon comes from the cache the second time", 1, a.iconCalls().size)
        assertEquals(setOf(a.id, b.id), model.ui.value.gatewayAvatars.keys)

        for (call in a.iconCalls() + b.iconCalls()) println("QA   icon ${call.query} authorization=${call.auth?.removePrefix("Bearer ")?.let { "Bearer ${it.take(4)}…(${it.length})" }}")
        assertEquals(listOf("Bearer a1.secretA"), a.iconCalls().map { it.auth })
        assertEquals(listOf("Bearer b1.secretB"), b.iconCalls().map { it.auth })
        assertTrue("every profile read carried its own gateway's credential",
            a.seen.filter { it.path.startsWith("/api/profile") }.all { it.auth == "Bearer a1.secretA" } &&
                b.seen.filter { it.path.startsWith("/api/profile") }.all { it.auth == "Bearer b1.secretB" })

        model.removeGateway(b.id)
        drainMain()
        assertNull("a removed gateway's icons are dropped", store.icons.read(b.id, "vb1"))
        model.removeGateway(a.id)
        drainMain()
    }

    @Test
    fun theCacheKeepsOneVersionPerGatewayAndRefusesUnsafeNames() {
        val dir = Files.createTempDirectory("profile-icons").toFile()
        try {
            val cache = ProfileIconCache(dir)
            cache.write(a.id, "v1", byteArrayOf(1))
            cache.write(b.id, "v1", byteArrayOf(2))
            assertArrayEquals(byteArrayOf(1), cache.read(a.id, "v1"))
            assertArrayEquals(byteArrayOf(2), cache.read(b.id, "v1"))
            cache.write(a.id, "v2", byteArrayOf(3))
            assertNull("a new version drops the old one", cache.read(a.id, "v1"))
            assertArrayEquals(byteArrayOf(3), cache.read(a.id, "v2"))
            assertArrayEquals("the other gateway is untouched", byteArrayOf(2), cache.read(b.id, "v1"))
            cache.write("../x", "v1", byteArrayOf(4))
            cache.write(a.id, "../v", byteArrayOf(5))
            assertEquals("nothing is written outside the gateways' folders", setOf(a.id, b.id), dir.listFiles()!!.map(File::getName).toSet())
            assertNull(cache.read("../x", "v1"))
            cache.forget(a.id)
            assertNull(cache.read(a.id, "v2"))
            assertArrayEquals(byteArrayOf(2), cache.read(b.id, "v1"))
            cache.forget("..")
            assertTrue("forgetting an unsafe id deletes nothing", dir.isDirectory)
        } finally {
            dir.deleteRecursively()
        }
    }
}

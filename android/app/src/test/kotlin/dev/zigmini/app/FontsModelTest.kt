package dev.zigmini.app

import android.app.Application
import android.os.Looper
import androidx.lifecycle.ViewModelStore
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.Dispatchers
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.After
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
import org.robolectric.annotation.GraphicsMode

/** Work 2818469f: the gateway's font pick through the real [AppModel], [GatewayStore] and HTTP calls against fake gateways. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35])
class FontsModelTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val models = ViewModelStore()
    private val one = "1".repeat(32)
    private val two = "2".repeat(32)

    /** [status] and [body] answer the state; [during] runs while the phone waits for that answer, [duringFile] while it waits for a file. */
    private inner class FakeGateway(val host: String, val id: String) {
        var status = 200
        var body = state(null, one, two)
        var during: () -> Unit = {}
        var duringFile: () -> Unit = {}
        var saved: (String) -> Pair<Int, String> = { 200 to it }
        val files = mutableMapOf(one to wideFont, two to wideFont)
        val seen = mutableListOf<Request>()
        val puts = mutableListOf<String>()

        fun downloads() = seen.filter { it.url.encodedPath.startsWith("/api/settings/fonts/") }.map { it.url.pathSegments.last() }
        fun reads() = seen.count { it.url.encodedPath == "/api/settings/fonts" && it.method == "GET" }

        fun answer(request: Request): Pair<Int, ByteArray> {
            seen += request
            val path = request.url.encodedPath
            return when {
                path == "/ws" -> 500 to ByteArray(0)
                path == "/api/device/status" -> 200 to """{"state":"pending"}""".toByteArray()
                path.startsWith("/api/settings/fonts/") -> {
                    duringFile()
                    files[request.url.pathSegments.last()]?.let { 200 to it } ?: (404 to """{"error":"font_not_found"}""".toByteArray())
                }
                path == "/api/settings/fonts" && request.method == "PUT" -> {
                    val sent = Buffer().also { request.body!!.writeTo(it) }.readUtf8()
                    puts += sent
                    val (code, answer) = saved(state(Regex("[12]{32}").find(sent)?.value, one, two))
                    during()
                    code to answer.toByteArray()
                }
                path == "/api/settings/fonts" -> (status to body.toByteArray()).also { during() }
                else -> 200 to "{}".toByteArray()
            }
        }
    }

    private val a = FakeGateway("a.example.com", "a".repeat(32))
    private val b = FakeGateway("b.example.com", "b".repeat(32))
    private val http = OkHttpClient.Builder().addInterceptor { chain ->
        val request = chain.request()
        val (code, bytes) = listOf(a, b).single { it.host == request.url.host }.answer(request)
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("fake").body(bytes.toResponseBody("application/json".toMediaType())).build()
    }.build()
    private val store = GatewayStore(app, testKey).also { store ->
        val entries = listOf(a, b).mapIndexed { i, gateway -> GatewayEntry(gateway.id, "https://${gateway.host}", i + 1L) }
        store.save(GatewayList(entries, a.id))
        for (gateway in listOf(a, b)) store.secrets(gateway.id).save("${gateway.host}.secret")
    }

    private fun state(selected: String?, vararg ids: String, maxBytes: Long = 20_971_520): String {
        val fonts = ids.joinToString(",") { """{"id":"$it","name":"Font ${it.first()}","format":"ttf","size":652,"weights":null}""" }
        return """{"selected":${selected?.let { "\"$it\"" }},"fonts":[$fonts],"limits":{"maxBytes":$maxBytes,"maxFonts":10}}"""
    }

    private fun drain() = shadowOf(Looper.getMainLooper()).idle()
    private var started = 0
    private fun start(): AppModel = AppModel(app, null, store, http, Dispatchers.Unconfined).also { models.put("model${started++}", it) }
    private fun AppModel.connect() { onSocketState(GatewaySocket.State.CLOSED); onSocketState(GatewaySocket.State.OPEN); drain() }
    private fun AppModel.event(data: String) { handleEnvelope(parseEnvelope("""{"type":"fonts.updated","conv":"*","data":$data}""")!!); drain() }
    private val AppModel.shown: String? get() = ui.value.font?.id

    @After fun close() { models.clear(); http.dispatcher.executorService.shutdownNow(); http.connectionPool.evictAll() }

    @Test fun thePickIsLoadedOnConnectAndTheNextStartShowsItWithoutTheNetwork() {
        a.body = state(one, one, two)
        val model = start()
        assertNull("nothing is known before the first connection", model.ui.value.fonts)
        model.connect()
        assertEquals(one, model.shown)
        assertEquals(listOf(one), a.downloads())
        assertEquals("Bearer a.example.com.secret", a.seen.last { it.url.pathSegments.last() == one }.header("Authorization"))

        a.seen.clear()
        val next = start()
        assertEquals("the first frame has the font", one, next.shown)
        next.connect()
        assertEquals(one, next.shown)
        assertEquals("the file is on the phone already", emptyList<String>(), a.downloads())
    }

    @Test fun anEventIsFollowedAndASlowAnswerDoesNotOverwriteIt() {
        val model = start()
        a.during = { a.during = {}; model.handleEnvelope(parseEnvelope("""{"type":"fonts.updated","conv":"*","data":${state(two, one, two)}}""")!!) }
        model.connect()
        assertEquals("the older answer picked nothing", two, model.shown)
        model.event(state(one, one, two))
        assertEquals(one, model.shown)
        model.event("""{"selected":"$two"}""")
        assertEquals("a malformed event changes nothing", one, model.shown)
        model.event(state(null, one, two))
        assertNull(model.shown)
    }

    @Test fun aPickIsSavedAndTheDefaultCanBePickedAgain() {
        val model = start().apply { connect() }
        model.useFont(one); drain()
        assertEquals(one, model.shown)
        model.useFont(one); drain()
        model.useFont(null); drain()
        assertNull(model.shown)
        assertEquals("the pick in use is not saved again", listOf("""{"selected":"$one"}""", """{"selected":null}"""), a.puts)
    }

    @Test fun anEventDuringASaveAsksTheGatewayForTheCurrentPick() {
        val model = start().apply { connect() }
        val reads = a.reads()
        a.during = { a.during = {}; a.body = state(two, one, two); model.handleEnvelope(parseEnvelope("""{"type":"fonts.updated","conv":"*","data":${a.body}}""")!!) }
        model.useFont(one); drain()
        assertEquals(two, model.shown)
        assertEquals(reads + 1, a.reads())
    }

    @Test fun aRefusedPickKeepsTheFontAndSaysWhy() {
        val model = start().apply { connect() }
        a.saved = { 404 to """{"error":"font_not_found"}""" }
        model.useFont(one); drain()
        assertNull(model.shown)
        assertEquals("This font is no longer on the gateway.", model.ui.value.notice)
    }

    @Test fun onlyTheListedFilesStayOnThePhone() {
        a.body = state(one, one, two)
        val model = start().apply { connect() }
        model.sampleFont(two); drain()
        assertNotNull(store.fonts.file(a.id, one))
        assertNotNull(store.fonts.file(a.id, two))
        model.event(state(two, two))
        assertNull(store.fonts.file(a.id, one))
        assertNotNull(store.fonts.file(a.id, two))
        model.event(state(null))
        assertNull("the sample of a deleted font closes", model.ui.value.fontSample)
        assertNull(store.fonts.file(a.id, two))
    }

    @Test fun anOlderGatewayHidesTheSettingButAFailingOneKeepsTheFont() {
        a.body = state(one, one)
        val model = start().apply { connect() }
        a.status = 500
        model.connect()
        assertEquals(one, model.shown)
        a.status = 404
        model.connect()
        assertNull(model.ui.value.fonts)
        assertNull(model.shown)
        assertNull("the next start shows the default too", start().shown)
    }

    @Test fun eachGatewayHasItsOwnFontAndItsOwnFiles() {
        a.body = state(one, one)
        b.body = state(two, two)
        val model = start().apply { connect() }
        model.selectGateway(b.id); drain()
        assertNull("no font of the other gateway", model.shown)
        model.connect()
        assertEquals(two, model.shown)
        assertNull(store.fonts.file(b.id, one))
        model.selectGateway(a.id)
        assertEquals("a switch back needs no network", one, model.shown)
        drain()
        model.removeGateway(b.id); drain()
        assertNull("a removed gateway's fonts are deleted", store.fonts.file(b.id, two))
    }

    @Test fun aFontThatArrivesAfterASwitchIsNotShownOnTheOtherGateway() {
        a.body = state(one, one)
        val model = start()
        a.duringFile = { model.selectGateway(b.id) }
        model.connect()
        assertEquals(listOf(one), a.downloads())
        assertEquals(b.id, model.ui.value.activeGateway)
        assertNull(model.shown)
        assertNull("the late file is not kept for the other gateway", store.fonts.file(b.id, one))
    }

    @Test fun aFontAndroidCannotOpenLeavesTheDefault() {
        a.files[one] = "not a font".toByteArray()
        a.body = state(one, one, two)
        val model = start().apply { connect() }
        assertEquals(one, model.ui.value.fonts?.selected)
        assertNull(model.shown)
        assertNull(start().shown)
        model.event(state(two, one, two))
        assertEquals("the next pick still works", two, model.shown)
    }

    @Test fun aSampleLoadsWithoutBeingPickedAndCanBeTriedAgain() {
        a.files.remove(one)
        val model = start().apply { connect(); openMore(MorePage.Language) }
        model.sampleFont(one); drain()
        assertTrue(model.ui.value.fontSample!!.failed)
        a.files[one] = wideFont
        model.sampleFont(one); drain()
        assertNotNull(model.ui.value.fontSample!!.family)
        assertNull("a sample is not a pick", model.shown)
        assertEquals(emptyList<String>(), a.puts)
        model.openMore(null)
        assertNull("leaving the language screen ends the sample", model.ui.value.fontSample)
    }

    @Test fun aFileOverTheLimitIsNotKept() {
        a.body = state(one, one, maxBytes = wideFont.size - 1L)
        val model = start().apply { connect() }
        assertNull(model.shown)
        assertNull(store.fonts.file(a.id, one))
    }
}

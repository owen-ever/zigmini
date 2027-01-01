package dev.zigmini.app

import android.app.Application
import android.os.Looper
import androidx.lifecycle.ViewModelStore
import androidx.test.core.app.ApplicationProvider
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Bug 1074: each gateway's last voice answer is what the next start and the next switch begin with. The voice controls follow [UiState.voiceAvailable]. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class VoiceStartTest {
    /** [during] runs once, while the phone waits for the next voice answer. */
    private class FakeGateway(val host: String, val id: String, var voice: String) {
        var status = 200
        var asked = 0
        var during: () -> Unit = {}

        fun voiceAnswer(): Pair<Int, String> {
            asked++
            val answer = status to voice
            val run = during
            during = {}
            run()
            return answer
        }
    }

    private val app: Application = ApplicationProvider.getApplicationContext()
    private val models = ViewModelStore()
    private val scope = CoroutineScope(Dispatchers.Unconfined)
    private val a = FakeGateway("a.example.com", "a".repeat(32), ON)
    private val b = FakeGateway("b.example.com", "b".repeat(32), WINDOWS_OFF)
    private val http = OkHttpClient.Builder().addInterceptor { chain ->
        val request = chain.request()
        val gateway = if (request.url.host == b.host) b else a
        val (code, body) = when (request.url.encodedPath) {
            "/ws" -> 500 to ""
            // No start opens a socket of its own: connect() alone decides when the gateway is asked.
            "/api/device/status" -> 200 to """{"state":"pending"}"""
            "/api/enroll/exchange" -> 200 to """{"deviceId":"d","credential":"new.secret","gatewayId":"${gateway.id}"}"""
            "/api/settings/voice" -> gateway.voiceAnswer()
            else -> 200 to "{}"
        }
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("fake")
            .body(body.toResponseBody("application/json".toMediaType())).build()
    }.build()
    private val store = GatewayStore(app, testKey).also {
        it.save(GatewayList(listOf(GatewayEntry(a.id, "https://${a.host}", 1), GatewayEntry(b.id, "https://${b.host}", 2)), a.id))
        it.secrets(a.id).save("a.secret")
        it.secrets(b.id).save("b.secret")
    }

    private fun drain() = shadowOf(Looper.getMainLooper()).idle()
    private fun start(name: String) = AppModel(app, null, store, http, Dispatchers.Unconfined).also { models.put(name, it) }
    private fun AppModel.connect() { onSocketState(GatewaySocket.State.CLOSED); onSocketState(GatewaySocket.State.OPEN); drain() }
    private fun AppModel.updated(enabled: Boolean) { receive(parseEnvelope("""{"type":"voice.updated","conv":"*","data":{"enabled":$enabled}}""")!!); drain() }
    private val AppModel.shown get() = ui.value.voiceAvailable

    /** Every value the model shows from now on, the one of now included. */
    private fun AppModel.record() = mutableListOf<Boolean>().also { seen -> scope.launch { ui.collect { seen += it.voiceAvailable } } }

    @After fun close() { scope.cancel(); models.clear(); http.dispatcher.executorService.shutdownNow(); http.connectionPool.evictAll() }

    @Test
    fun offAnsweredOnceHidesVoiceFromTheFirstMomentOfTheNextStart() {
        a.voice = OFF
        val first = start("first")
        assertTrue("nothing is known yet", first.shown)
        first.connect()
        assertFalse(first.shown)
        val asked = a.asked
        val seen = start("second").record()
        drain()
        assertEquals("without a connection", listOf(false), seen.distinct())
        assertEquals("no answer came", asked, a.asked)
    }

    @Test
    fun onAnsweredShowsVoiceAtEveryMomentOfTheNextStart() {
        start("first").connect()
        val second = start("second")
        val seen = second.record()
        drain()
        second.connect()
        assertEquals("both starts asked", 2, a.asked)
        assertEquals(listOf(true), seen.distinct())
    }

    @Test
    fun eachSwitchShowsTheValueOfTheChosenGatewayAndALateAnswerOfTheOtherChangesNothing() {
        val model = start("switched").apply { connect() }
        model.selectGateway(b.id)
        assertTrue("b never answered", model.shown)
        model.connect()
        assertFalse(model.shown)
        for ((gateway, other, on) in listOf(Triple(a, b, true), Triple(b, a, false))) {
            val asked = a.asked + b.asked
            model.selectGateway(gateway.id)
            assertEquals("${gateway.host} at once", on, model.shown)
            drain()
            assertEquals("${gateway.host} without a connection", on, model.shown)
            assertEquals("no answer came", asked, a.asked + b.asked)

            gateway.during = { model.selectGateway(other.id) }
            model.connect()
            assertEquals("${gateway.host} was asked", asked + 1, a.asked + b.asked)
            assertEquals(other.id, model.ui.value.activeGateway)
            assertEquals("the late answer of ${gateway.host}", !on, model.shown)
            assertEquals("the next start of ${other.host}", !on, start("after ${gateway.host}").shown)
        }
    }

    @Test
    fun aFrameIsKeptForTheNextStartAndAFailedReadKeepsTheLastAnswer() {
        start("first").connect()
        a.status = 500
        for (on in listOf(false, true)) {
            start("frame $on").apply { connect() }.updated(on)
            val next = start("next $on")
            assertEquals("the next start", on, next.shown)
            val asked = a.asked
            next.connect()
            assertEquals("the read was made", asked + 1, a.asked)
            assertEquals("a failed read", on, next.shown)
            assertEquals("the start after it", on, start("after $on").shown)
        }
    }

    @Test
    fun aGatewayRemovedAndEnrolledAgainBeginsAsUnknown() {
        a.voice = OFF
        start("first").connect()
        val model = start("second")
        assertFalse(model.shown)
        model.removeGateway(a.id)
        drain()
        val asked = a.asked
        model.addGateway("https://${a.host}", "T".repeat(43))
        drain()
        assertEquals("new.secret", store.secrets(a.id).load())
        assertEquals(a.id, model.ui.value.activeGateway)
        assertTrue(model.shown)
        assertEquals("no answer came", asked, a.asked)
    }

    private companion object {
        const val ON = """{"enabled":true}"""
        const val OFF = """{"enabled":false}"""
        const val WINDOWS_OFF = """{"enabled":false,"unsupported":{"en":"x","ko":"x"}}"""
    }
}

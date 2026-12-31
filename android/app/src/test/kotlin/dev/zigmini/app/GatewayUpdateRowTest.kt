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
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.Duration

private const val RESTART = "게이트웨이와 브리지를 다시 시작하는 중"
private const val ROLLED_BACK = "업데이트하지 못해 3.3.2-beta으로 되돌렸습니다."

/** Bug 961: the row about a gateway's update through the real [AppModel], [GatewayStore] and HTTP calls against fake gateways. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class GatewayUpdateRowTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val models = ViewModelStore()

    /** [state] answers `GET /api/update/state` (null: the read is lost), [refusal] a `POST /api/update`; [during] runs while the phone waits for the state. */
    private inner class FakeGateway(val host: String, val id: String) {
        var state: String? = "null"
        var refusal = """{"ok":false,"code":"consent_on_mac","message":"m"}"""
        var during: () -> Unit = {}
        var reads = 0

        fun answer(request: Request): Pair<Int, String> = when (request.url.encodedPath) {
            "/ws" -> 500 to ""
            "/api/device/status" -> 200 to """{"state":"pending"}"""
            "/api/update/status" -> 200 to """{"current":"3.3.2-beta","latest":"4.0.0-beta","available":true,"updatable":true}"""
            "/api/update" -> 409 to refusal
            "/api/update/state" -> {
                reads++
                val body = state
                during()
                if (body == null) 503 to "" else 200 to body
            }
            else -> 200 to "{}"
        }
    }

    private val a = FakeGateway("a.example.com", "a".repeat(32))
    private val b = FakeGateway("b.example.com", "b".repeat(32))
    private val http = OkHttpClient.Builder().addInterceptor { chain ->
        val request = chain.request()
        val (code, body) = listOf(a, b).single { it.host == request.url.host }.answer(request)
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("fake").body(body.toResponseBody("application/json".toMediaType())).build()
    }.build()
    private val store = GatewayStore(app, testKey).also { store ->
        store.save(GatewayList(listOf(a, b).mapIndexed { i, gateway -> GatewayEntry(gateway.id, "https://${gateway.host}", i + 1L) }, a.id))
        for (gateway in listOf(a, b)) store.secrets(gateway.id).save("${gateway.host}.secret")
    }

    private fun running(label: String = RESTART, at: java.time.Instant = java.time.Instant.now()) =
        """{"id":"u1","from":"3.3.2-beta","to":"4.0.0-beta","phase":"restart","at":"$at","label":"$label","result":null}"""
    private fun ended(ok: Boolean, id: String = "u1") =
        """{"id":"$id","from":"3.3.2-beta","to":"4.0.0-beta","phase":"done","at":"2026-12-30T22:15:22.793Z","label":"끝남","result":""" +
            """{"ok":$ok,"from":"3.3.2-beta","to":"4.0.0-beta","rolledBack":${!ok},"message":"$ROLLED_BACK","logPath":"/l"}}"""

    private fun drain() = shadowOf(Looper.getMainLooper()).idle()
    private var started = 0
    private fun start(): AppModel = AppModel(app, null, store, http, Dispatchers.Unconfined).also { models.put("model${started++}", it) }
    private fun AppModel.lose() { onSocketState(GatewaySocket.State.CLOSED); drain() }
    private fun AppModel.connect() { lose(); onSocketState(GatewaySocket.State.OPEN); drain() }
    private fun AppModel.event(type: String, data: String) { handleEnvelope(parseEnvelope("""{"type":"$type","conv":"*","data":$data}""")!!); drain() }
    private fun AppModel.progress() = event("update.progress", """{"id":"u1","from":"3.3.2-beta","to":"4.0.0-beta","phase":"restart","label":"$RESTART"}""")
    private fun AppModel.result(ok: Boolean, id: String = "u1") =
        event("update.result", """{"id":"$id","ok":$ok,"from":"3.3.2-beta","to":"4.0.0-beta","rolledBack":${!ok},"message":"$ROLLED_BACK"}""")
    private val AppModel.row: Pair<String?, Boolean> get() = ui.value.updateLine to ui.value.updateEnded
    private val none = null to false

    @After fun close() { models.clear(); http.dispatcher.executorService.shutdownNow(); http.connectionPool.evictAll() }

    @Test fun aConnectionShowsAnUpdateThatRunsInOneLanguageAndTheNextOneTakesItsRowAway() {
        val model = start()
        model.event("ui-language.updated", """{"language":"ko"}""")
        a.state = running()
        model.connect()
        assertEquals("업데이트 중 (3.3.2-beta → 4.0.0-beta): $RESTART" to false, model.row)
        model.lose()
        assertEquals("the row stays while the update has cut the connection", "업데이트 중 (3.3.2-beta → 4.0.0-beta): $RESTART" to false, model.row)
        a.state = ended(true)
        model.connect()
        assertEquals(none, model.row)
    }

    @Test fun theResultOfTheConnectionTakesTheRowAwayAndAFailedOneSaysWhy() {
        val model = start().apply { connect() }
        model.progress()
        model.result(ok = true)
        assertEquals(none, model.row)
        model.progress()
        model.result(ok = false)
        assertEquals(ROLLED_BACK to true, model.row)
        model.progress()
        assertFalse("the next update has no close button", model.ui.value.updateEnded)
    }

    @Test fun aFailureWhileTheAppWasOffIsToldUntilItIsClosedAndNeverAgain() {
        a.state = ended(false)
        start().run {
            connect()
            assertEquals(ROLLED_BACK to true, row)
            connect()
            assertEquals("it outlives a connection", ROLLED_BACK to true, row)
            closeUpdateLine()
            assertEquals(none, row)
            connect()
            assertEquals(none, row)
        }
        val next = start().apply { connect() }
        assertEquals("a new start of the app knows it too", none, next.row)
        next.result(ok = false)
        assertEquals("a gateway that starts tells a young result again", none, next.row)
        a.state = ended(false, id = "u2")
        next.connect()
        assertEquals("another update that failed is news", ROLLED_BACK to true, next.row)
    }

    @Test fun aStateThatWasReadBeforeAFrameDoesNotStandOverIt() {
        val model = start()
        a.state = running()
        a.during = { a.during = {}; model.handleEnvelope(parseEnvelope("""{"type":"update.result","conv":"*","data":{"id":"u1","ok":true,"from":"3.3.2-beta","to":"4.0.0-beta"}}""")!!) }
        model.connect()
        assertEquals(1, a.reads)
        assertEquals(none, model.row)
    }

    @Test fun aLostReadIsAskedAgainOnlyWhileAnUpdateShows() {
        val model = start()
        a.state = null
        model.connect()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(10))
        assertEquals("nothing to settle", 1, a.reads)
        model.progress()
        model.connect()
        assertEquals(2, a.reads)
        assertTrue(model.row.first != null)
        a.state = ended(true)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(2))
        assertEquals(3, a.reads)
        assertEquals(none, model.row)
        a.state = null
        model.progress()
        model.connect()
        model.lose()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(10))
        assertEquals("a lost connection ends the asking; the next one reads anew", 4, a.reads)
    }

    @Test fun aRefusalStaysUntilItIsClosedButTheOneOfAnotherUpdateGoesWithThatUpdate() {
        val model = start().apply { connect() }
        a.state = ended(true, id = "u0")
        model.updateGateway(); drain()
        val refusal = model.row
        assertTrue("$refusal", refusal.first.orEmpty().startsWith("Agree to the new notice") && refusal.second)
        model.connect()
        assertEquals(refusal, model.row)
        model.closeUpdateLine()
        assertEquals(none, model.row)
        a.refusal = """{"ok":false,"code":"in_progress","message":"under way"}"""
        model.updateGateway(); drain()
        assertEquals("under way" to true, model.row)
        model.connect()
        assertEquals(none, model.row)
    }

    @Test fun aNewLanguageReadsTheWordsOfTheUpdateAgain() {
        val model = start()
        a.state = running(label = "Restarting the gateway and bridge")
        model.connect()
        assertEquals("Updating (3.3.2-beta → 4.0.0-beta): Restarting the gateway and bridge", model.row.first)
        a.state = running()
        model.event("ui-language.updated", """{"language":"ko"}""")
        assertEquals("업데이트 중 (3.3.2-beta → 4.0.0-beta): $RESTART", model.row.first)
    }

    @Test fun aSwitchLeavesTheRowWithItsGatewayAndAnOldStateIsNoRunningUpdate() {
        val model = start().apply { connect(); progress() }
        model.selectGateway(b.id)
        assertEquals(b.id, model.ui.value.activeGateway)
        assertEquals("before the other gateway says anything", none, model.row)
        model.progress()
        b.state = running(at = java.time.Instant.now().minusSeconds(20 * 60))
        model.connect()
        assertEquals("an older gateway keeps the last step of a helper that is gone", none, model.row)
    }
}

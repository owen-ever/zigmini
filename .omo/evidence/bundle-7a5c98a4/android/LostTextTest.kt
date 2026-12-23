package dev.zigmini.app

import android.app.Application
import android.os.Looper
import androidx.lifecycle.ViewModelStore
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.Dispatchers
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * Bug 717 in the app, before and after the fix. Evidence only: before-after.sh copies it into each tree. It names nothing the fix added,
 * so the same file compiles in both. The gateway here gets the text only while the link is up, as `sendFrame` returning true says only
 * that the phone took it.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class LostTextTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val models = ViewModelStore()
    private val entry = GatewayEntry("a".repeat(32), "https://a.example", 1)
    private val store = GatewayStore(app, testKey).also { it.save(GatewayList(listOf(entry), entry.gatewayId)) }
    private val http = OkHttpClient.Builder().addInterceptor { chain ->
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
            .code(if (chain.request().url.encodedPath == "/ws") 500 else 200).message("fixture").body("{}".toResponseBody()).build()
    }.build()
    private var linkIsUp = true
    private val taken = mutableListOf<String>()
    private val arrived = mutableListOf<String>()
    private var model = start()

    private fun start() = AppModel(app, AppModelTestHooks(
        initialState = UiState(serverUrl = entry.baseUrl, activeGateway = entry.gatewayId, gateways = listOf(entry), screen = Screen.Chat),
        decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null },
        sendFrame = { frame ->
            val text = parseEnvelope(frame)!!.str("text").orEmpty()
            taken += text
            if (linkIsUp) arrived += text
            true
        },
    ), store, http, Dispatchers.Unconfined).also { models.put("model", it) }

    @After fun close() {
        models.clear()
        http.dispatcher.executorService.shutdownNow()
        http.connectionPool.evictAll()
    }

    private fun connect() {
        model.onSocketState(GatewaySocket.State.CONNECTING)
        model.onSocketState(GatewaySocket.State.OPEN)
        shadowOf(Looper.getMainLooper()).idle()
        model.receive(parseEnvelope("""{"type":"state.snapshot","conv":"*","data":{"omo":"ready","capabilities":{"textReceipts":1}}}""")!!)
    }

    /** The link is already broken, but the phone does not know it yet. */
    private fun sendIntoABrokenLink() {
        connect()
        linkIsUp = false
        assertTrue(model.sendText("fix it"))
        assertEquals("the phone took the text", listOf("fix it"), taken)
        assertEquals("and it never arrived", emptyList<String>(), arrived)
        linkIsUp = true
    }

    @Test
    fun aTextSentIntoABrokenLinkArrivesAfterTheReconnect() {
        sendIntoABrokenLink()
        model.onSocketState(GatewaySocket.State.CLOSED)
        connect()
        assertEquals(listOf("fix it"), arrived)
    }

    @Test
    fun aTextSentIntoABrokenLinkArrivesAfterTheAppWasClosed() {
        sendIntoABrokenLink()
        model = start()
        connect()
        assertEquals(listOf("fix it"), arrived)
    }
}

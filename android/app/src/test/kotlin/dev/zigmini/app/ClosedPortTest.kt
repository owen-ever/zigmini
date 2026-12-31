package dev.zigmini.app

import android.app.Application
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.lifecycle.ViewModelStore
import dev.zigmini.app.ui.AppActions
import dev.zigmini.app.ui.ZigApp
import dev.zigmini.app.ui.ZigTheme
import dev.zigmini.core.ChatItem
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayApi
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import java.time.Duration
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** The gateway closes its unencrypted port while phones are connected, over real sockets. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-mdpi")
class ClosedPortTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val models = ViewModelStore()
    private val open = mutableListOf<TlsGateway>()
    private val client = OkHttpClient()
    private val store by lazy { GatewayStore(RuntimeEnvironment.getApplication(), testKey) }

    @After fun close() {
        models.clear()
        open.forEach { it.close() }
        client.dispatcher.executorService.shutdown()
        client.connectionPool.evictAll()
    }

    private fun gateway(identity: TlsIdentity?) = TlsGateway(identity) { request ->
        when (request.path.substringBefore('?')) {
            "/api/device/status" -> TlsAnswer(200, """{"state":"approved"}""")
            "/ws" -> CHAT_OPENS
            else -> TlsAnswer(404, "{}")
        }
    }.also { open += it }

    /** Waits for [state]. What the socket tells the app arrives through the main looper, which runs only here. */
    private fun until(state: () -> Boolean) = rule.waitUntil(timeoutMillis = 20_000) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(50))
        state()
    }

    /** The app of a phone enrolled at [entry], with its chat open. */
    private fun connected(entry: GatewayEntry): AppModel {
        val app: Application = RuntimeEnvironment.getApplication()
        store.save(GatewayList(listOf(entry), entry.gatewayId))
        store.secrets(entry.gatewayId).save("device.fixture")
        val model = AppModel(app, null, store, client, Dispatchers.Unconfined).also { models.put("model", it) }
        rule.setContent {
            val state by model.ui.collectAsState()
            ZigTheme { ZigApp(state, AppActions()) }
        }
        until { model.ui.value.connection == GatewaySocket.State.OPEN }
        assertEquals(Screen.Chat, model.ui.value.screen)
        return model
    }

    @Test
    fun aPhoneOnTheClosedPortShowsTheFailureAndKeepsItsEnrollment() {
        val plain = gateway(null)
        val entry = GatewayEntry("a".repeat(32), plain.url, 1, name = "Home")
        val model = connected(entry)

        plain.cut()
        until { model.ui.value.screen == Screen.Unreachable }
        assertNotEquals(GatewaySocket.State.OPEN, model.ui.value.connection)
        rule.onNodeWithTag("gateway-unreachable-retry").assertIsDisplayed()

        // The app tries again by itself, and the closed port refuses it.
        until { model.ui.value.gatewayFailure == GatewayFailure.Reason.Refused }
        rule.onNodeWithText("The gateway refused the connection. Check that it’s running.").assertIsDisplayed()
        assertNotEquals(GatewaySocket.State.OPEN, model.ui.value.connection)
        assertEquals(entry, store.list().activeEntry)
        assertEquals("device.fixture", store.secrets(entry.gatewayId).load())
    }

    @Test
    fun aPhoneOnTheEncryptedPortKeepsItsChat() {
        val identity = TlsIdentity.create()
        val encrypted = gateway(identity)
        val plain = gateway(null)
        val model = connected(GatewayEntry("a".repeat(32), encrypted.url, 1, name = "Home", pin = identity.pin))
        val opened = CompletableFuture<Unit>()
        val lost = CompletableFuture<Unit>()
        val other = GatewaySocket(GatewayApi(plain.url, { "other.secret" }, "test", client), "test", object : GatewaySocket.Listener {
            override fun onState(state: GatewaySocket.State) { if (state == GatewaySocket.State.OPEN) opened.complete(Unit) }
            override fun onFailure(state: GatewaySocket.State, failure: GatewaySocket.Failure) { lost.complete(Unit) }
            override fun onEnvelope(envelope: Envelope) = Unit
        })
        try {
            other.start()
            opened.get(20, TimeUnit.SECONDS)
            plain.cut()
            lost.get(20, TimeUnit.SECONDS)
        } finally {
            other.stop()
        }

        encrypted.say("""{"v":1,"id":"e1","seq":1,"ts":"2026-12-31T00:00:00.000Z","conv":"main","type":"message.final","data":{"itemId":"m1","text":"still here"}}""")
        until { model.ui.value.chat.items.any { it is ChatItem.Bot && it.text == "still here" } }
        assertEquals(GatewaySocket.State.OPEN, model.ui.value.connection)
        assertEquals(Screen.Chat, model.ui.value.screen)
        assertEquals("the chat never had to connect again", 1, encrypted.requests.count { it.path == "/ws" })
    }
}

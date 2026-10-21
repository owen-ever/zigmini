package dev.zigmini.app

import android.app.Application
import android.os.Looper
import androidx.lifecycle.ViewModelStore
import dev.zigmini.core.ChatState
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.NotificationMode
import dev.zigmini.core.parseEnvelope
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.IOException

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class NotificationSettingsModelTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val models = ViewModelStore()
    private val a = GatewayEntry("a".repeat(32), "https://a.example", 1)
    private val b = GatewayEntry("b".repeat(32), "https://b.example", 2)
    private val store = GatewayStore(app, testKey).also { it.save(GatewayList(listOf(a, b), a.gatewayId)) }
    private val http = OkHttpClient.Builder().addInterceptor { chain ->
        val path = chain.request().url.encodedPath
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
            .code(if (path == "/ws") 500 else 200).message("fixture")
            .body((if (path == "/api/device/status") """{"state":"pending"}""" else "{}").toResponseBody("application/json".toMediaType())).build()
    }.build()
    private fun drain() = shadowOf(Looper.getMainLooper()).idle()
    private fun update(mode: String): Envelope = parseEnvelope("""{"type":"notifications.updated","conv":"*","data":{"mode":"$mode"}}""")!!
    private fun model(read: suspend () -> NotificationMode, write: suspend (NotificationMode) -> NotificationMode = { it }): AppModel =
        AppModel(app, AppModelTestHooks(
            initialState = UiState(serverUrl = a.baseUrl, activeGateway = a.gatewayId, gateways = listOf(a, b), screen = Screen.Chat,
                connection = GatewaySocket.State.OPEN, chat = ChatState(), notificationMode = NotificationMode.INBOX_ONLY),
            decisions = { _, _ -> dev.zigmini.core.DecisionsPage() }, answerDecision = { _, _ -> null },
            notificationSettings = read, saveNotificationSettings = write,
        ), store, http, Dispatchers.Unconfined).also { models.put("model", it) }
    @After fun close() { models.clear(); http.dispatcher.executorService.shutdownNow(); http.connectionPool.evictAll() }

    @Test fun delayedReadCannotOverwriteEventAndReconnectLoadsAgain() {
        val reads = mutableListOf<CompletableDeferred<NotificationMode>>()
        val model = model({ CompletableDeferred<NotificationMode>().also { reads += it }.await() })
        model.onSocketState(GatewaySocket.State.OPEN); drain()
        assertTrue(model.ui.value.notificationsLoading)
        assertEquals(1, reads.size)
        model.handleEnvelope(update("all-replies"))
        reads[0].complete(NotificationMode.INBOX_ONLY); drain()
        assertEquals(NotificationMode.ALL_REPLIES, model.ui.value.notificationMode)
        assertFalse(model.ui.value.notificationsLoading)
        model.onSocketState(GatewaySocket.State.CLOSED)
        model.onSocketState(GatewaySocket.State.OPEN); drain()
        reads[1].complete(NotificationMode.INBOX_ONLY); drain()
        assertEquals(NotificationMode.INBOX_ONLY, model.ui.value.notificationMode)
    }

    @Test fun writesSerializeAndAnEventDuringPutTriggersAFreshRead() {
        val answer = CompletableDeferred<NotificationMode>()
        var reads = 0
        val writes = mutableListOf<NotificationMode>()
        val model = model({ reads++; NotificationMode.INBOX_ONLY }, { writes += it; answer.await() })
        model.setNotificationMode(NotificationMode.ALL_REPLIES); drain()
        assertTrue(model.ui.value.notificationsSaving)
        assertEquals(NotificationMode.INBOX_ONLY, model.ui.value.notificationMode)
        model.setNotificationMode(NotificationMode.ALL_REPLIES)
        model.handleEnvelope(update("inbox-only"))
        answer.complete(NotificationMode.ALL_REPLIES); drain()
        assertEquals(listOf(NotificationMode.ALL_REPLIES), writes)
        assertEquals(1, reads)
        assertEquals(NotificationMode.INBOX_ONLY, model.ui.value.notificationMode)
        assertFalse(model.ui.value.notificationsSaving)
    }

    @Test fun failedSaveKeepsConfirmedModeAndFailedReadShowsAnError() {
        val model = model({ throw IOException("fixture offline") }, { throw IOException("fixture refused") })
        model.setNotificationMode(NotificationMode.ALL_REPLIES); drain()
        assertEquals(NotificationMode.INBOX_ONLY, model.ui.value.notificationMode)
        assertNotNull(model.ui.value.notificationsError)
        assertFalse(model.ui.value.notificationsSaving)
        model.loadNotificationSettings(); drain()
        assertNotNull(model.ui.value.notificationsError)
        assertFalse(model.ui.value.notificationsLoading)
    }

    @Test fun aSuccessfulWriteUsesTheConfirmedResponseAndRejectsMalformedEvents() {
        val model = model({ NotificationMode.INBOX_ONLY })
        model.setNotificationMode(NotificationMode.ALL_REPLIES); drain()
        assertEquals(NotificationMode.ALL_REPLIES, model.ui.value.notificationMode)
        model.handleEnvelope(update("third-mode"))
        assertEquals(NotificationMode.ALL_REPLIES, model.ui.value.notificationMode)
        assertNull(model.ui.value.notificationsError)
    }

    @Test fun gatewaySwitchResetsModeAndOldNonCancellableReadCannotLeakIntoNewGateway() {
        val pending = CompletableDeferred<NotificationMode>()
        var reads = 0
        val model = model({
            if (reads++ == 0) withContext(NonCancellable) { pending.await() } else NotificationMode.INBOX_ONLY
        })
        model.loadNotificationSettings(); drain()
        model.selectGateway(b.gatewayId); drain()
        assertEquals(b.gatewayId, model.ui.value.activeGateway)
        assertNull(model.ui.value.notificationMode)
        model.onSocketState(GatewaySocket.State.OPEN); drain()
        assertEquals(NotificationMode.INBOX_ONLY, model.ui.value.notificationMode)
        pending.complete(NotificationMode.ALL_REPLIES); drain()
        assertEquals(NotificationMode.INBOX_ONLY, model.ui.value.notificationMode)
        assertFalse(model.ui.value.notificationsLoading)
    }

    @Test fun gatewaySwitchAlsoRejectsOldWriteAndKeepsNewGatewayStatus() {
        val pending = CompletableDeferred<NotificationMode>()
        val model = model({ NotificationMode.INBOX_ONLY }, { withContext(NonCancellable) { pending.await() } })
        model.setNotificationMode(NotificationMode.ALL_REPLIES); drain()
        model.selectGateway(b.gatewayId); drain()
        assertFalse(model.ui.value.notificationsSaving)
        model.onSocketState(GatewaySocket.State.OPEN); drain()
        pending.complete(NotificationMode.ALL_REPLIES); drain()
        assertEquals(NotificationMode.INBOX_ONLY, model.ui.value.notificationMode)
        assertFalse(model.ui.value.notificationsSaving)
    }
}

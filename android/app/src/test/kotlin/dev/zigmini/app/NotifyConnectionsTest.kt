package dev.zigmini.app

import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.os.Looper
import dev.zigmini.core.GatewayApi
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.NotifyTarget
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.gatewayChannelId
import dev.zigmini.core.gatewayNotificationId
import dev.zigmini.core.questionNotificationAck
import kotlinx.coroutines.Dispatchers
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.IOException
import java.util.concurrent.Executor

/**
 * Plan Todo 17 QA (improvement 88): two gateways A ("지그") and B ("바리") with one fake notify socket each, the real
 * [GatewaySocket], [NotifyConnections] and [ReminderNotifier], and the real [AppModel] for the tap. No socket leaves the
 * test: the socket transport and the HTTP client are answered in place.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class NotifyConnectionsTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val notifier = ReminderNotifier(app).also { it.ensureChannels() }
    private val shadow = shadowOf(app.getSystemService(NotificationManager::class.java))

    private class FakeSocket(private val request: Request, val listener: WebSocketListener) : WebSocket {
        val sent = mutableListOf<String>()
        @Volatile var closed = false

        override fun request() = request
        override fun queueSize() = 0L
        override fun send(text: String): Boolean = !closed && sent.add(text)
        override fun send(bytes: ByteString) = false
        override fun close(code: Int, reason: String?): Boolean { closed = true; return true }
        override fun cancel() { closed = true }

        private fun response(code: Int) = Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("fake")
            .body("".toResponseBody("text/plain".toMediaType())).build()

        fun open() = listener.onOpen(this, response(101))
        fun receive(text: String) = listener.onMessage(this, text)
        fun refuse() = listener.onFailure(this, IOException("401"), response(401))
    }

    private val idA = "a".repeat(32)
    private val idB = "b".repeat(32)
    private val opened = mutableMapOf<String, MutableList<FakeSocket>>()
    private val changes = mutableListOf<Map<String, GatewaySocket.State>>()

    private fun target(id: String, host: String, credential: String) = GatewayTarget(GatewayEntry(id, "http://$host:8701", 1), credential)
    private val a = target(idA, "gw-a.local", "a1.secretA")
    private val b = target(idB, "gw-b.local", "b1.secretB")

    private fun sockets(t: GatewayTarget) = opened[t.entry.gatewayId].orEmpty()

    private lateinit var connections: NotifyConnections

    private fun connections() = NotifyConnections(
        open = { t, listener ->
            GatewaySocket(GatewayApi(t.entry.baseUrl, { t.credential }, "test"), "test", listener, notifyOnly = true) { request, socketListener ->
                FakeSocket(request, socketListener).also { opened.getOrPut(t.entry.gatewayId) { mutableListOf() } += it }
            }
        },
        profile = { t -> GatewayProfile(if (t.entry.gatewayId == idA) "지그" else "바리", null) },
        background = Executor { it.run() },
        listener = object : NotifyConnections.Listener {
            override fun onChanged() {
                changes += connections.states()
            }

            override fun onEnvelope(gatewayId: String, profile: GatewayProfile, envelope: dev.zigmini.core.Envelope, send: (String) -> Boolean) {
                notifier.handle(NotifyGateway(gatewayId, profile.label, profile.icon), envelope, send)
            }
        },
    ).also { connections = it }

    private fun question(id: String) =
        """{"v":1,"id":"e-$id","ts":"2026-10-15T01:00:00.000Z","conv":"main","type":"question.notification","data":{"id":"$id","conv":"main","actionId":"action-$id","title":"확인이 필요합니다","text":"계속할까요?"}}"""

    private fun reminder(id: String) =
        """{"v":1,"id":"e-$id","ts":"2026-10-15T01:00:00.000Z","conv":"*","type":"reminder","data":{"id":"$id","title":"회의","start":"2026-10-15T15:00:00.000+09:00","end":null,"allDay":false,"minutesBefore":10,"note":""}}"""

    @Test
    fun everyGatewayGetsItsOwnNotifySocketWithItsOwnCredential() {
        connections().sync(listOf(a, b))

        assertEquals(1, sockets(a).size)
        assertEquals(1, sockets(b).size)
        for ((t, socket) in listOf(a to sockets(a).single(), b to sockets(b).single())) {
            val request = socket.request()
            assertEquals(t.entry.baseUrl.substringAfter("//").substringBefore(':'), request.url.host)
            assertEquals("notify", request.url.queryParameter("role"))
            assertEquals("Bearer ${t.credential}", request.header("Authorization"))
        }
    }

    @Test
    fun aQuestionOfTheInactiveGatewayBPostsOnBsChannelAndItsTapSwitchesToB() {
        val conns = connections()
        conns.sync(listOf(a, b))
        sockets(a).single().open()
        sockets(b).single().open()
        assertEquals(listOf("지그 · connected", "바리 · connected"), conns.lines(UiLanguage.EN))

        sockets(b).single().receive(question("question:b1"))

        val posted = shadow.getNotification("question:b1", gatewayNotificationId(idB, ReminderNotifier.QUESTION_ID))
        assertNotNull("B's question is posted while A is the active gateway", posted)
        assertEquals(gatewayChannelId(ReminderNotifier.CHANNEL_QUESTIONS, idB), posted.channelId)
        assertEquals("바리", posted.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
        assertTrue("B's socket acks it", sockets(b).single().sent.contains(questionNotificationAck("question:b1")))
        assertFalse("A's socket never sees B's ack", sockets(a).single().sent.contains(questionNotificationAck("question:b1")))

        val target = ReminderNotifier.notifyTargetOf(shadowOf(posted.contentIntent).savedIntent)
        assertEquals("the tap names the question by its action id", NotifyTarget(idB, "question", "action-question:b1"), target)
        val model = enrolledModel(active = idA)
        assertEquals(idA, model.ui.value.activeGateway)
        model.openNotification(target!!)
        drainMain()
        assertEquals("the tap made B the active gateway", idB, model.ui.value.activeGateway)
        assertEquals("the tap opened the inbox with B's question", AppPage.Inbox, model.ui.value.page)
        assertEquals("the inbox brings B's question into view", "action-question:b1", model.ui.value.inboxFocus)
        model.inboxFocusHandled()
        assertEquals(null, model.ui.value.inboxFocus)
        assertEquals(idB, store.list().active)
    }

    @Test
    fun aRefusalOfBStopsOnlyBAndAKeepsDelivering() {
        val conns = connections()
        conns.sync(listOf(a, b))
        sockets(a).single().open()
        sockets(b).single().open()

        sockets(b).single().refuse()

        assertEquals(mapOf(idA to GatewaySocket.State.OPEN, idB to GatewaySocket.State.UNAUTHORIZED), conns.states())
        assertFalse("A's socket stays open", sockets(a).single().closed)
        assertEquals("B is not retried on its own", 1, sockets(b).size)
        assertTrue("the service keeps running for A", conns.keepsRunning())
        assertEquals(listOf("지그 · connected", "바리 · authentication refused, enroll again"), conns.lines(UiLanguage.EN))
        sockets(a).single().receive(reminder("rem-a1"))
        assertNotNull(
            "A still delivers after B's refusal",
            shadow.getNotification("rem-a1", gatewayNotificationId(idA, ReminderNotifier.REMINDER_ID)),
        )

        sockets(a).single().refuse()
        assertFalse("no gateway left that can deliver", conns.keepsRunning())

        conns.sync(listOf(a, b))
        assertEquals("a new sync tries refused gateways once more", listOf(2, 2), listOf(sockets(a).size, sockets(b).size))
    }

    @Test
    fun syncStopsRemovedGatewaysAndRestartsChangedOnes() {
        val conns = connections()
        conns.sync(listOf(a, b))
        val firstA = sockets(a).single()
        firstA.open()

        conns.sync(listOf(a))
        assertTrue("removed B's socket is closed", sockets(b).single().closed)
        assertFalse("unchanged A keeps its socket", firstA.closed)
        assertEquals(1, sockets(a).size)

        conns.sync(listOf(GatewayTarget(a.entry, "a2.newSecret")))
        assertTrue("A's old socket is closed after a new credential", firstA.closed)
        assertEquals("Bearer a2.newSecret", sockets(a).last().request().header("Authorization"))

        conns.stopAll()
        assertTrue(sockets(a).last().closed)
        assertEquals(emptyMap<String, GatewaySocket.State>(), conns.states())
    }

    private val store = GatewayStore(app, testKey)

    private fun drainMain() = shadowOf(Looper.getMainLooper()).idle()

    /** The real AppModel over gateways A and B saved in the store; every HTTP call is answered in place, the chat socket fails. */
    private fun enrolledModel(active: String): AppModel {
        store.list()
        store.save(GatewayList(listOf(a.entry, b.entry), active))
        store.secrets(idA).save(a.credential)
        store.secrets(idB).save(b.credential)
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            val path = request.url.encodedPath
            val (code, json) = when {
                request.url.host != "gw-a.local" && request.url.host != "gw-b.local" -> error("no request may leave for ${request.url.host}")
                path == "/ws" -> 500 to ""
                path == "/api/device/status" -> 200 to """{"state":"approved"}"""
                else -> 200 to "{}"
            }
            Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("fake")
                .body(json.toResponseBody("application/json".toMediaType())).build()
        }.build()
        return AppModel(app, null, store, http, Dispatchers.Unconfined).also { drainMain() }
    }

    @Test
    fun aTapOfARemovedGatewayOnlyOpensTheAppAndAReminderTapOpensTheChat() {
        val model = enrolledModel(active = idA)
        model.openPage(AppPage.Inbox)

        model.openNotification(NotifyTarget("c".repeat(32), "question", "question:c1"))
        drainMain()
        assertEquals(idA, model.ui.value.activeGateway)
        assertEquals("an unknown gateway changes nothing", AppPage.Inbox, model.ui.value.page)

        model.openNotification(NotifyTarget(idA, "reminder", "rem-1"))
        drainMain()
        assertEquals(idA, model.ui.value.activeGateway)
        assertEquals("a reminder tap shows the chat", AppPage.Chat, model.ui.value.page)
        assertEquals("a reminder tap focuses no question", null, model.ui.value.inboxFocus)
    }

    @Test
    fun removingAGatewayDeletesItsChannelsGroupAndNotifications() {
        val manager = app.getSystemService(NotificationManager::class.java)
        val model = enrolledModel(active = idA)
        assertTrue(notifier.handle(NotifyGateway(idA, "지그", null), dev.zigmini.core.parseEnvelope(question("question:a1"))!!) { true })
        assertTrue(notifier.handle(NotifyGateway(idB, "바리", null), dev.zigmini.core.parseEnvelope(question("question:b1"))!!) { true })

        model.removeGateway(idB)
        drainMain()

        assertEquals(null, manager.getNotificationChannelGroup(idB))
        assertEquals(null, manager.getNotificationChannel(gatewayChannelId(ReminderNotifier.CHANNEL_QUESTIONS, idB)))
        assertEquals(null, manager.getNotificationChannel(gatewayChannelId(ReminderNotifier.CHANNEL_REMINDERS, idB)))
        assertEquals("A's group and channel stay", "지그", manager.getNotificationChannelGroup(idA).name.toString())
        assertNotNull(manager.getNotificationChannel(gatewayChannelId(ReminderNotifier.CHANNEL_QUESTIONS, idA)))
        assertEquals(listOf(idA), store.list().entries.map { it.gatewayId })
    }
}

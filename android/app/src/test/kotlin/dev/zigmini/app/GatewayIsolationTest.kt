package dev.zigmini.app

import android.app.Application
import android.content.Context
import android.os.Looper
import androidx.lifecycle.ViewModelStore
import dev.zigmini.core.ChatItem
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.ResourceRead
import dev.zigmini.core.Resources
import dev.zigmini.core.TurnStats
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.provisionalGatewayId
import kotlinx.coroutines.Dispatchers
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.net.URLEncoder
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.io.IOException

/**
 * Plan Todo 16 QA through the real [AppModel]: two fake gateways, `zig` and `mac` in a Tailscale network, answered inside the
 * shared OkHttp client (no sockets), each issuing its own credential. Gateway calls run in place (Dispatchers.Unconfined) so the main looper
 * alone orders the work.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class GatewayIsolationTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()

    private class Seen(val path: String, val auth: String?, val cookie: String?)

    private class FakeGateway(val host: String, val id: String, val credential: String, val token: String) {
        val seen = ConcurrentLinkedQueue<Seen>()
        @Volatile var knowsGatewayInfo = true
        val url = "http://$host:8701"

        fun answer(request: Request): Response {
            val auth = request.header("Authorization")
            val body = request.body?.let { Buffer().also(it::writeTo).readUtf8() }.orEmpty()
            val path = request.url.encodedPath
            seen += Seen(path, auth, request.header("Cookie"))
            val authorized = auth == "Bearer $credential"
            val (code, json) = when (path) {
                "/api/enroll/exchange" ->
                    if (body.contains("\"token\":\"$token\"")) 200 to """{"deviceId":"d","credential":"$credential","gatewayId":"$id"}"""
                    else 410 to """{"error":"token_used"}"""
                "/api/gateway" -> when {
                    !knowsGatewayInfo -> 404 to ""
                    authorized -> 200 to """{"gatewayId":"$id","agentName":"$host"}"""
                    else -> 401 to """{"error":"device_not_approved"}"""
                }
                "/ws" -> 500 to ""
                else -> if (authorized) 200 to (if (path == "/api/device/status") """{"state":"approved"}""" else "{}")
                else 401 to """{"error":"device_not_approved"}"""
            }
            return Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(code).message("fake")
                .body(json.toResponseBody("application/json".toMediaType())).build()
        }

        fun statusAuths() = seen.filter { it.path == "/api/device/status" }.map { it.auth }
    }

    private val a = FakeGateway("zig.tail1234.ts.net", "a".repeat(32), "a1.secretA", "A".repeat(43))
    private val b = FakeGateway("mac.tail1234.ts.net", "b".repeat(32), "b1.secretB", "B".repeat(43))
    private val home = FakeGateway("192.168.0.7", "c".repeat(32), "c1.secretC", "C".repeat(43))
    private val models = ViewModelStore()
    private val finishHttpAssertions = CountDownLatch(1)
    private val sentTo = ConcurrentLinkedQueue<String>()
    private val http = OkHttpClient.Builder()
        .addInterceptor { chain ->
            val request = chain.request()
            // Isolate the enrollment HTTP assertions from the asynchronous failure of this fixture's socket.
            if (request.url.encodedPath == "/ws" && !finishHttpAssertions.await(10, TimeUnit.SECONDS)) {
                throw IOException("enrollment assertions did not finish")
            }
            sentTo += request.url.host
            when (request.url.host) {
                a.host -> a.answer(request)
                b.host -> b.answer(request)
                home.host -> home.answer(request)
                else -> error("no request may leave for ${request.url.host}")
            }
        }
        .build()
    private val store = GatewayStore(app, testKey)

    private fun drainMain() = shadowOf(Looper.getMainLooper()).idle()

    private fun model() = AppModel(app, null, store, http, Dispatchers.Unconfined).also { models.put("model", it) }

    @After fun close() {
        models.clear()
        finishHttpAssertions.countDown()
        http.dispatcher.executorService.shutdown()
        http.connectionPool.evictAll()
    }

    private fun payload(gateway: FakeGateway, url: String = gateway.url) =
        "zigmini://enroll?v=1&u=${URLEncoder.encode(url, Charsets.UTF_8)}&t=${gateway.token}&g=${gateway.id}&n=${gateway.host}"

    /** The QA record: each request a gateway saw, its credential shown as the first 4 characters and the length only. */
    private fun report(scenario: String, gateways: List<FakeGateway>) {
        println("QA $scenario")
        for (g in gateways) for (req in g.seen) {
            val auth = req.auth?.removePrefix("Bearer ")?.let { "Bearer ${it.take(4)}…(${it.length})" } ?: "none"
            println("QA   ${g.host} ${req.path} authorization=$auth cookie=${if (req.cookie == null) "none" else "zgw_device=${req.cookie.removePrefix("zgw_device=").take(4)}…"}")
        }
    }

    /** Every request a gateway saw carried its own credential; only the exchange carried none. */
    private fun assertOnlyOwnCredential(gateway: FakeGateway) {
        for (req in gateway.seen) {
            val expected = if (req.path == "/api/enroll/exchange") null else "Bearer ${gateway.credential}"
            assertEquals("${gateway.host} ${req.path}", expected, req.auth)
        }
    }

    // Improvement 173: the work page's switch reuses selectGateway, which leaves the work page for the chat of the other gateway.
    @Test
    fun switchingFromTheStatusScreenChangesTheGatewayAndClosesTheScreen() {
        val model = model()
        model.enrollScanned(payload(a))
        drainMain()
        model.enrollScanned(payload(b))
        drainMain()
        model.openPage(AppPage.Work)
        model.selectGateway(b.id)
        drainMain()
        assertEquals("selecting the active gateway keeps the status screen", AppPage.Work, model.ui.value.page)
        assertEquals(b.id, model.ui.value.activeGateway)
        model.selectGateway(a.id)
        drainMain()
        assertEquals(a.id, model.ui.value.activeGateway)
        assertEquals(AppPage.Chat, model.ui.value.page)
    }

    // Improvement 953: the work page asks every enrolled gateway, each with its own credential.
    @Test
    fun everyGatewayIsAskedForItsResourcesWithItsOwnCredential() {
        val model = model()
        for (gateway in listOf(a, b)) {
            model.enrollScanned(payload(gateway))
            drainMain()
        }
        repeat(2) {
            model.readResources()
            drainMain()
        }
        for (gateway in listOf(a, b)) {
            assertEquals(gateway.host, 2, gateway.seen.count { it.path == "/api/resources" })
            assertOnlyOwnCredential(gateway)
        }
        val nothingRead = ResourceRead.Known(Resources(null, null, null, null))
        assertEquals(mapOf(a.id to nothingRead, b.id to nothingRead), model.ui.value.resources)
    }

    private fun historyPage(vararg events: String) = parseEnvelope(
        """{"v":1,"id":"p","ts":"t","conv":"main","type":"history","data":{"conv":"main","mode":"latest","hasMore":false,"events":[${events.joinToString(",")}]}}""",
    )!!

    private fun storedEvent(seq: Long, type: String, data: String) =
        """{"v":1,"id":"h$seq","ts":"2026-10-21T06:00:00.000Z","conv":"main","type":"$type","seq":$seq,"data":$data}"""

    private fun AppModel.answerStats() = ui.value.chat.items.filterIsInstance<ChatItem.Bot>().associate { it.text to it.stats }

    // Improvement 183: each gateway's chat state is its own, so one gateway's statistics never show on another's answers.
    @Test
    fun answerStatisticsStayWithTheGatewayThatSentThem() {
        val model = model()
        val answerA = storedEvent(2, "message.final", """{"itemId":"m1","text":"A 답"}""")
        val statsA = storedEvent(3, "message.stats", """{"itemId":"m1","messageSeq":2,"turnId":"t1","stats":{"tokensPerSecond":9}}""")
        model.enrollScanned(payload(a))
        drainMain()
        model.handleEnvelope(historyPage(answerA, statsA))
        assertEquals(mapOf("A 답" to TurnStats(9.0, null, null)), model.answerStats())

        model.enrollScanned(payload(b))
        drainMain()
        assertEquals(b.id, model.ui.value.activeGateway)
        assertTrue("gateway B starts with an empty chat", model.ui.value.chat.items.isEmpty())
        model.handleEnvelope(historyPage(storedEvent(2, "message.final", """{"itemId":"m1","text":"B 답"}""")))
        assertEquals("the same item id and seq on gateway B have no statistics", mapOf("B 답" to null), model.answerStats())

        model.selectGateway(a.id)
        drainMain()
        assertTrue("gateway A starts again from its own history", model.ui.value.chat.items.isEmpty())
        model.handleEnvelope(historyPage(answerA, statsA))
        model.handleEnvelope(parseEnvelope(statsA)!!)
        assertEquals(mapOf("A 답" to TurnStats(9.0, null, null)), model.answerStats())
    }

    // Bug 880: each switch starts an empty chat, so the page of the gateway must bring the beginning of its answer.
    @Test
    fun anAnswerThatIsBeingWrittenIsWholeAfterASwitchAndBack() {
        val model = model()
        fun answers() = model.ui.value.chat.items.filterIsInstance<ChatItem.Bot>().map { it.text to it.streaming }
        model.enrollScanned(payload(a))
        drainMain()
        model.feedLive(livePage("latest", "A 하나"), liveDelta(" 둘"))
        assertEquals(listOf("A 하나 둘" to true), answers())
        model.enrollScanned(payload(b))
        drainMain()
        model.feedLive(livePage("latest", "B 하나"))
        assertEquals(listOf("B 하나" to true), answers())
        model.selectGateway(a.id)
        drainMain()
        model.feedLive(livePage("latest", "A 하나 둘 셋"), liveDelta(" 넷"))
        assertEquals(listOf("A 하나 둘 셋 넷" to true), answers())
    }

    @Test
    fun twoEnrolledGatewaysEachGetOnlyTheirOwnCredential() {
        val model = model()
        model.enrollScanned(payload(a))
        drainMain()
        assertEquals(a.id, model.ui.value.activeGateway)
        assertEquals(Screen.Chat, model.ui.value.screen)
        model.enrollScanned(payload(b))
        drainMain()
        assertEquals(b.id, model.ui.value.activeGateway)
        assertEquals(listOf(a.id, b.id), model.ui.value.gateways.map { it.gatewayId })
        model.selectGateway(a.id)
        drainMain()
        assertEquals(a.id, model.ui.value.activeGateway)
        assertEquals(b.url, store.list().entries.last().baseUrl)

        assertEquals(listOf("Bearer a1.secretA", "Bearer a1.secretA"), a.statusAuths())
        assertEquals(listOf("Bearer b1.secretB"), b.statusAuths())
        report("happy: enroll A, enroll B, switch back to A", listOf(a, b))
        assertOnlyOwnCredential(a)
        assertOnlyOwnCredential(b)
        assertTrue("no cookie once enrolled by QR", (a.seen + b.seen).all { it.cookie == null })
        assertEquals("a1.secretA", store.secrets(a.id).load())
        assertEquals("b1.secretB", store.secrets(b.id).load())

        model.removeGateway(a.id)
        drainMain()
        assertEquals(b.id, model.ui.value.activeGateway)
        assertNull(store.secrets(a.id).load())
        model.removeGateway(b.id)
        drainMain()
        assertEquals(Screen.Pairing, model.ui.value.screen)
        assertTrue(store.list().entries.isEmpty())
    }

    @Test
    fun anExternalPlainHttpGatewayIsRefusedBeforeAnyRequest() {
        val model = model()
        model.addGateway("http://203.0.113.5:8701", a.token)
        drainMain()
        assertTrue(model.ui.value.notice.orEmpty(), model.ui.value.notice.orEmpty().startsWith("Addresses outside home must use https"))
        model.dismissNotice()
        model.enrollScanned(payload(a, url = "http://203.0.113.5:8701"))
        drainMain()
        assertTrue(model.ui.value.notice.orEmpty(), model.ui.value.notice.orEmpty().startsWith("Addresses outside home must use https"))
        model.dismissNotice()
        model.enrollScanned("zigmini://enroll?v=2&u=https%3A%2F%2Fa.example&t=${a.token}&g=${a.id}")
        drainMain()
        assertEquals("This is not a Zigmini device enrollment QR code.", model.ui.value.notice)
        println("QA failure: http://203.0.113.5:8701 refused before any request; notices shown; requests sent=${sentTo.size}; saved gateways=${store.list().entries.size}")
        assertTrue(sentTo.toList().toString(), sentTo.isEmpty())
        assertTrue(store.list().entries.isEmpty())
        assertEquals(Screen.Pairing, model.ui.value.screen)
    }

    @Test
    fun aVersionOneTextWithAnUnencryptedHomeAddressIsRefusedBeforeAnyRequest() {
        val model = model()
        val addresses = listOf(
            "http://10.0.0.1:8701", "http://172.16.0.1:8701", "http://192.168.0.7:8701", "http://mac-mini.local:8701", "http://[fd12:3456::1]:8701",
        )
        val shown = addresses.associateWith { url ->
            model.enrollScanned(payload(a, url = url))
            drainMain()
            model.ui.value.notice.also { model.dismissNotice() }
        }
        val words = "This QR code uses the old, unencrypted home Wi-Fi connection, which the app no longer accepts. Update zigmini on the computer, make a new QR code and scan it."
        assertEquals(addresses.associateWith { words }, shown)
        // Pasted into the enrollment form, the text goes the same way.
        model.addGateway("", payload(home))
        drainMain()
        assertEquals(words, model.ui.value.notice)
        assertTrue(sentTo.toList().toString(), sentTo.isEmpty())
        assertTrue(store.list().entries.isEmpty())
        assertEquals(Screen.Pairing, model.ui.value.screen)
    }

    @Test
    fun anUnencryptedHomeAddressStillConnectsAnEnrolledPhoneAndOneEnrolledByHand() {
        store.save(GatewayList(listOf(GatewayEntry(home.id, home.url, 1)), home.id))
        store.secrets(home.id).save(home.credential)
        val model = model()
        drainMain()
        assertEquals(Screen.Chat, model.ui.value.screen)
        assertEquals(listOf("Bearer c1.secretC"), home.statusAuths())
        model.removeGateway(home.id)
        drainMain()
        assertEquals(Screen.Pairing, model.ui.value.screen)
        model.addGateway(home.url, home.token)
        drainMain()
        assertEquals(Screen.Chat, model.ui.value.screen)
        assertEquals(home.url, store.list().entries.single().baseUrl)
        assertOnlyOwnCredential(home)
    }

    @Test
    fun aQrForOneGatewayAnsweredByAnotherIsNotSaved() {
        val model = model()
        model.enrollScanned(payload(a).replace("&g=${a.id}", "&g=${b.id}"))
        drainMain()
        assertEquals("The gateway that answered is not the gateway in the QR code. The device was not enrolled.", model.ui.value.notice)
        assertTrue(store.list().entries.isEmpty())
        assertNull(store.secrets(a.id).load())
        assertNull(store.secrets(b.id).load())
    }

    @Test
    fun theMovedGatewaySendsTheCookieUntilItTellsItsId() {
        app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("server", a.url).commit()
        SecretStore(app, null, testKey).save(a.credential)
        a.knowsGatewayInfo = false
        val model = model()
        drainMain()
        val provisional = provisionalGatewayId(a.url)
        assertEquals(provisional, model.ui.value.activeGateway)
        assertEquals(Screen.Chat, model.ui.value.screen)
        val before = a.seen.first { it.path == "/api/device/status" }
        assertEquals("Bearer a1.secretA" to "zgw_device=a1.secretA", before.auth to before.cookie)

        a.knowsGatewayInfo = true
        a.seen.clear()
        model.refresh()
        drainMain()
        assertEquals(a.id, model.ui.value.activeGateway)
        assertFalse(store.list().activeEntry!!.legacyCookie)
        assertEquals("a1.secretA", store.secrets(a.id).load())
        assertNull(store.secrets(provisional).load())
        assertEquals("the old store keeps the credential", "a1.secretA", SecretStore(app, null, testKey).load())
        val gatewayCall = a.seen.first { it.path == "/api/gateway" }
        assertEquals("zgw_device=a1.secretA", gatewayCall.cookie)
        val after = a.seen.first { it.path == "/api/device/status" }
        assertEquals("Bearer a1.secretA" to null, after.auth to after.cookie)
        model.removeGateway(a.id)
        drainMain()
    }
}

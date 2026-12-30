package dev.zigmini.app

import android.app.Application
import android.os.Looper
import androidx.lifecycle.ViewModelStore
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Runnable
import okhttp3.Call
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
import java.io.IOException
import java.net.URLEncoder
import java.time.Duration
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.coroutines.CoroutineContext

/** The wait for the approval on the computer, through the real [AppModel]; the main looper's clock is the only clock. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class EnrollApprovalTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val id = "d".repeat(32)
    private val other = "e".repeat(32)
    private val claim = "C".repeat(43)
    private val models = ViewModelStore()
    private val finished = CountDownLatch(1)
    private val asked = ConcurrentLinkedQueue<Request>()
    private val withdrawn = ConcurrentLinkedQueue<Request>()
    private val sockets = LinkedBlockingQueue<Call>()
    @Volatile private var withdrawal: () -> Pair<Int, String> = { 200 to """{"ok":true}""" }
    private var code = "4821"
    @Volatile private var progress: () -> Pair<Int, String> = { 200 to """{"state":"pending","code":"4821","msLeft":590000}""" }
    private val http = OkHttpClient.Builder().addInterceptor { chain ->
        val request = chain.request()
        val (status, json) = when (request.url.encodedPath) {
            "/api/enroll/exchange" -> 202 to """{"state":"pending","claim":"$claim","code":"$code","msLeft":600000,"gatewayId":"$id"}"""
            "/api/enroll/request" -> if (request.method == "DELETE") {
                withdrawn += request
                withdrawal()
            } else {
                asked += request
                progress()
            }
            "/api/device/status" -> 200 to """{"state":"approved"}"""
            "/ws" -> {
                sockets += chain.call()
                // The chat socket fails only after the assertions about the screen.
                finished.await(30, TimeUnit.SECONDS)
                500 to ""
            }
            else -> 200 to "{}"
        }
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).code(status).message("fake")
            .body(json.toResponseBody("application/json".toMediaType())).build()
    }.build()
    private val store by lazy { GatewayStore(app, testKey) }

    @After fun close() {
        models.clear()
        finished.countDown()
        http.dispatcher.executorService.shutdown()
        http.connectionPool.evictAll()
    }

    private fun drainMain() = shadowOf(Looper.getMainLooper()).idle()

    private fun pass(seconds: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(seconds))

    /** Runs gateway calls only when told to, so an answer can arrive after the user did something else. */
    private class StepDispatcher : CoroutineDispatcher() {
        private val blocks = ConcurrentLinkedQueue<Runnable>()

        override fun dispatch(context: CoroutineContext, block: Runnable) {
            blocks += block
        }

        fun run() = generateSequence { blocks.poll() }.forEach { it.run() }
    }

    private fun waiting(saved: GatewayList? = null): AppModel {
        store.list()
        saved?.let { list ->
            store.save(list)
            for (entry in list.entries) store.secrets(entry.gatewayId).save("saved.${entry.gatewayId.take(1)}")
        }
        val model = AppModel(app, null, store, http, Dispatchers.Unconfined).also { models.put("model", it) }
        drainMain()
        scan(model)
        return model
    }

    private fun scan(model: AppModel) {
        model.enrollScanned("zigmini://enroll?v=2&u=${URLEncoder.encode("https://192.168.0.7:8702", Charsets.UTF_8)}&f=${"A".repeat(43)}&t=${"T".repeat(43)}&g=$id&n=Zig")
        drainMain()
    }

    private fun assertOver(model: AppModel, message: String?) {
        assertNull(model.ui.value.enrollWait)
        assertEquals(message, model.ui.value.pairingMessage)
        val before = asked.size
        pass(10)
        assertEquals("the app stopped asking", before, asked.size)
    }

    @Test
    fun theNumberShowsUntilTheComputerAllowsThePhone() {
        val model = waiting()
        assertEquals("4821" to 600_000L, model.ui.value.enrollWait?.let { it.code to it.msLeft })
        assertFalse("only the exchange itself is busy", model.ui.value.busy)
        assertTrue(store.list().entries.isEmpty())
        assertTrue(asked.isEmpty())
        pass(2)
        assertEquals(590_000L, model.ui.value.enrollWait?.msLeft)
        assertEquals("Bearer $claim", asked.single().header("Authorization"))
        pass(2)
        assertEquals(2, asked.size)
        progress = { 200 to """{"state":"approved","deviceId":"d","credential":"new.secret","gatewayId":"$id"}""" }
        pass(2)
        assertEquals(Screen.Chat, model.ui.value.screen)
        assertEquals("new.secret", store.secrets(id).load())
        val entry = store.list().activeEntry!!
        assertEquals(listOf(id, "https://192.168.0.7:8702", "A".repeat(43), "Zig"), listOf(entry.gatewayId, entry.baseUrl, entry.pin, entry.name))
        assertOver(model, null)
        assertTrue("nothing to take back", withdrawn.isEmpty())
    }

    @Test
    fun aDeniedOrEndedRequestSaysSoAndSavesNothing() {
        for ((answer, message) in listOf(
            (200 to """{"state":"denied"}""") to "The enrollment was denied on the computer.",
            (410 to """{"error":"request_ended"}""") to "The enrollment request has ended: 10 minutes passed or zigmini restarted. Make a new QR code on the computer and scan it.",
        )) {
            progress = { answer }
            val model = waiting()
            pass(2)
            assertOver(model, message)
            assertTrue(store.list().entries.isEmpty())
            assertTrue("nothing to take back", withdrawn.isEmpty())
            scan(model)
            assertNull("a new enrollment starts clean", model.ui.value.pairingMessage)
            assertEquals("4821", model.ui.value.enrollWait?.code)
            models.clear()
        }
    }

    @Test
    fun cancelTakesTheRequestBackOnceAndLeadsToTheScreenBefore() {
        for (answer in listOf<() -> Pair<Int, String>>({ 200 to """{"ok":true}""" }, { 410 to """{"error":"request_ended"}""" }, { 500 to "" }, { throw IOException("no route") })) {
            withdrawn.clear()
            withdrawal = answer
            val model = waiting(GatewayList(listOf(GatewayEntry(other, "https://a.example", 1)), other))
            model.openMore(MorePage.Gateway)
            model.cancelEnrollment()
            model.cancelEnrollment()
            drainMain()
            assertEquals("Bearer $claim", withdrawn.single().header("Authorization"))
            assertEquals("https://192.168.0.7:8702/api/enroll/request", withdrawn.single().url.toString())
            assertOver(model, null)
            assertEquals("the gateway screen of More is open as before the scan", PagePlace(AppPage.More, MorePage.Gateway), PagePlace(model.ui.value.page, model.ui.value.morePage))
            assertNull("a failed cancel is only logged", model.ui.value.notice)
            models.clear()
        }
    }

    @Test
    fun theConnectionToTheActiveGatewayStaysWhileAnotherOneIsEnrolled() {
        val saved = GatewayList(listOf(GatewayEntry(other, "https://a.example", 1)), other)
        val model = waiting(saved)
        val socket = checkNotNull(sockets.poll(20, TimeUnit.SECONDS)) { "the chat socket never opened" }
        fun untouched(at: String) {
            assertEquals("a.example", socket.request().url.host)
            assertFalse("$at: the chat socket stays", socket.isCanceled())
            assertTrue("$at: no second chat socket", sockets.isEmpty())
            assertEquals(at, other, model.ui.value.activeGateway)
            assertEquals(at, Screen.Chat, model.ui.value.screen)
            assertEquals(at, saved, store.list())
            assertEquals(at, "saved.e", store.secrets(other).load())
        }
        pass(4)
        untouched("waiting")
        model.refresh()
        drainMain()
        assertEquals("a status check of the active gateway leaves the wait alone", "4821", model.ui.value.enrollWait?.code)
        model.cancelEnrollment()
        pass(4)
        untouched("after the cancel")
        assertNull(store.secrets(id).load())
    }

    @Test
    fun enrollingTheSameGatewayAgainKeepsTheOldCredentialUntilTheNewOneIsSaved() {
        val saved = GatewayList(listOf(GatewayEntry(id, "https://a.example", 1)), id)
        val model = waiting(saved)
        pass(2)
        assertEquals("saved.d", store.secrets(id).load())
        model.cancelEnrollment()
        pass(2)
        assertEquals("saved.d", store.secrets(id).load())
        assertEquals(saved, store.list())
        scan(model)
        progress = { 200 to """{"state":"approved","deviceId":"d","credential":"new.secret","gatewayId":"$id"}""" }
        pass(2)
        assertEquals("new.secret", store.secrets(id).load())
        assertEquals("https://192.168.0.7:8702", store.list().entries.single().baseUrl)
    }

    @Test
    fun anAnswerThatArrivesAfterTheCancelIsThrownAway() {
        val saved = GatewayList(listOf(GatewayEntry(other, "https://a.example", 1)), other)
        store.list()
        store.save(saved)
        store.secrets(other).save("saved.e")
        val calls = StepDispatcher()
        val model = AppModel(app, null, store, http, calls).also { models.put("model", it) }
        fun settle() = repeat(4) {
            calls.run()
            drainMain()
        }
        settle()
        scan(model)
        settle()
        assertEquals("4821", model.ui.value.enrollWait?.code)
        progress = {
            model.cancelEnrollment()
            200 to """{"state":"approved","deviceId":"d","credential":"new.secret","gatewayId":"$id"}"""
        }
        pass(2)
        settle()
        assertEquals("the question was on its way", 1, asked.size)
        assertEquals(other, model.ui.value.activeGateway)
        assertEquals(saved, store.list())
        assertNull(store.secrets(id).load())
        assertEquals(1, withdrawn.size)
        assertNull(model.ui.value.enrollWait)
    }

    @Test
    fun aLostConnectionKeepsWaitingAndSaysSo() {
        val pending = progress
        val model = waiting()
        for (failure in listOf<() -> Pair<Int, String>>({ throw IOException("no route") }, { 503 to "" }, { 429 to """{"error":"rate_limited"}""" })) {
            progress = failure
            pass(2)
            assertEquals("4821", model.ui.value.enrollWait?.code)
            assertNull("the time left is not known", model.ui.value.enrollWait?.msLeft)
            assertEquals("The computer cannot be reached right now. The app keeps waiting for its answer.", model.ui.value.enrollWait?.message)
            progress = pending
            pass(2)
            assertNull(model.ui.value.enrollWait?.message)
            assertEquals(590_000L, model.ui.value.enrollWait?.msLeft)
        }
    }

    @Test
    fun anAnswerTheAppCannotReadEndsTheWaitWithAnError() {
        val model = waiting()
        progress = { 200 to """{"state":"other"}""" }
        pass(2)
        assertTrue(model.ui.value.errorNotice.orEmpty(), model.ui.value.errorNotice.orEmpty().contains("malformed_enrollment"))
        assertOver(model, null)
    }

    @Test
    fun closingTheConnectionScreenKeepsWaitingAndASwitchOrARemovalEndsIt() {
        val saved = GatewayList(listOf(GatewayEntry("f".repeat(32), "https://a.example", 1), GatewayEntry(other, "https://b.example", 2)), "f".repeat(32))
        for (end in listOf<(AppModel) -> Unit>({ it.selectGateway(other) }, { it.removeGateway(other) }, { it.removeGateway("f".repeat(32)) })) {
            val model = waiting(saved)
            model.openMore(MorePage.Gateway)
            model.openMore(null)
            model.openPage(AppPage.Chat)
            val before = asked.size
            pass(2)
            assertEquals(before + 1, asked.size)
            withdrawn.clear()
            end(model)
            drainMain()
            assertOver(model, null)
            assertEquals("the computer is told", 1, withdrawn.size)
            models.clear()
        }
    }

    @Test
    fun aNewEnrollmentReplacesTheWaitingOne() {
        val model = waiting()
        code = "7350"
        scan(model)
        assertEquals("7350", model.ui.value.enrollWait?.code)
        val before = asked.size
        pass(2)
        assertEquals("only the new enrollment asks", before + 1, asked.size)
        assertEquals("the first request is taken back", 1, withdrawn.size)
    }
}

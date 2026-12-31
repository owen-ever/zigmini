package dev.zigmini.app

import android.app.Application
import android.graphics.Bitmap
import android.os.Looper
import androidx.lifecycle.ViewModelStore
import dev.zigmini.app.ui.HttpImageLoader
import dev.zigmini.app.ui.ImageAccess
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayApi
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.isPinMismatch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLException

private const val OTHER_COMPUTER = "This isn’t the computer this phone was enrolled with. If zigmini was installed anew there, enroll this phone again."

/** Home Wi-Fi encryption: over real TLS sockets, the app talks only to the computer whose fingerprint it knows. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PinnedGatewayTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val id = "c".repeat(32)
    private val token = "T".repeat(43)
    private val store by lazy { GatewayStore(app, testKey) }
    private val models = ViewModelStore()
    private val open = mutableListOf<TlsGateway>()
    private val finished = CountDownLatch(1)
    @Volatile private var status = """{"state":"approved"}"""
    @Volatile private var exchange = TlsAnswer(200, """{"deviceId":"d","credential":"new.secret","gatewayId":"$id"}""")

    private val png = ByteArrayOutputStream().also { Bitmap.createBitmap(2, 2, Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()

    private fun gateway(identity: TlsIdentity?) = TlsGateway(identity) { request ->
        when (request.path.substringBefore('?')) {
            "/api/enroll/exchange" -> exchange
            "/api/device/status" -> TlsAnswer(200, status)
            "/pic.png" -> TlsAnswer(200, png, "image/png")
            "/ws" -> {
                // The app's own chat socket fails only after the assertions about its screen.
                if (request.headers["user-agent"] != "test") finished.await(30, TimeUnit.SECONDS)
                TlsAnswer(500, "")
            }
            else -> TlsAnswer(404, "{}")
        }
    }.also { open += it }

    @After fun close() {
        models.clear()
        finished.countDown()
        open.forEach { it.close() }
    }

    private fun drainMain() = shadowOf(Looper.getMainLooper()).idle()

    private fun model() = AppModel(app, null, store, ioDispatcher = Dispatchers.Unconfined).also { models.put("model", it) }

    private fun api(gateway: TlsGateway, pin: String?) = GatewayApi(gateway.url, { "old.secret" }, "test", pin = pin)

    private fun payload(url: String, pin: String?) =
        "zigmini://enroll?v=${if (pin == null) 1 else 2}&u=${URLEncoder.encode(url, Charsets.UTF_8)}${pin?.let { "&f=$it" }.orEmpty()}&t=$token&g=$id&n=Zig"

    private fun saved(url: String, pin: String?) {
        store.list()
        store.save(GatewayList(listOf(GatewayEntry(id, url, 1, pin = pin)), id))
        store.secrets(id).save("old.secret")
    }

    /** Connects the chat or notification socket of [api] once and returns why it failed (the fake gateway never upgrades). */
    private fun socketFailure(api: GatewayApi, notifyOnly: Boolean): GatewaySocket.Failure.Transport {
        val failed = CompletableFuture<GatewaySocket.Failure>()
        val socket = GatewaySocket(api, "test", object : GatewaySocket.Listener {
            override fun onState(state: GatewaySocket.State) = Unit
            override fun onFailure(state: GatewaySocket.State, failure: GatewaySocket.Failure) { failed.complete(failure) }
            override fun onEnvelope(envelope: Envelope) = Unit
        }, notifyOnly)
        socket.start()
        return try {
            failed.get(20, TimeUnit.SECONDS) as GatewaySocket.Failure.Transport
        } finally {
            socket.stop()
        }
    }

    private fun image(api: GatewayApi) = runBlocking {
        HttpImageLoader { ImageAccess(api.http, api.authHeaders()) }.load("${api.base}pic.png")
    }

    private fun assertNothingSent(gateway: TlsGateway) {
        assertFalse("the phone connected but sent no request", gateway.nextConnectionHadARequest())
        assertTrue(gateway.requests.isEmpty())
    }

    @Test
    fun aComputerWithAnotherKeySeesAConnectionAndNoRequest() {
        val gateway = gateway(TlsIdentity.create())
        val api = api(gateway, TlsIdentity.create().pin)
        assertTrue(isPinMismatch(assertThrows(IOException::class.java) { api.status() }))
        assertNothingSent(gateway)
        for (notifyOnly in listOf(false, true)) {
            assertTrue(isPinMismatch(socketFailure(api, notifyOnly).cause))
            assertNothingSent(gateway)
        }
        assertNull(image(api))
        assertNothingSent(gateway)
    }

    @Test
    fun theRightComputerGetsEveryKindOfRequestWithTheCredential() {
        val identity = TlsIdentity.create()
        val gateway = gateway(identity)
        val api = api(gateway, identity.pin)
        assertEquals("approved", api.status().state)
        assertEquals(500, socketFailure(api, notifyOnly = false).httpStatus)
        assertEquals(500, socketFailure(api, notifyOnly = true).httpStatus)
        assertNotNull(image(api))
        assertEquals(listOf("/api/device/status", "/ws", "/ws?role=notify", "/pic.png"), gateway.requests.map { it.path })
        assertTrue(gateway.requests.all { it.headers["authorization"] == "Bearer old.secret" })
    }

    @Test
    fun theSameKeyWithANewCertificateIsAccepted() {
        val identity = TlsIdentity.create()
        val renewed = identity.renewed()
        assertNotEquals(identity.certificate, renewed.certificate)
        assertEquals("approved", api(gateway(renewed), identity.pin).status().state)
    }

    @Test
    fun withoutAFingerprintTheNormalCheckRefusesTheSameComputer() {
        val gateway = gateway(TlsIdentity.create())
        val error = assertThrows(SSLException::class.java) { api(gateway, null).status() }
        assertFalse(isPinMismatch(error))
        assertNothingSent(gateway)
    }

    @Test
    fun aFingerprintNeverGoesWithAnUnencryptedAddress() {
        assertThrows(IllegalArgumentException::class.java) { GatewayApi("http://192.168.0.7:8701", { null }, "test", pin = "A".repeat(43)) }
        val plain = gateway(null)
        val pinned = GatewayApi("https://192.168.0.7:8702", { null }, "test", pin = "A".repeat(43)).http
        assertThrows(IOException::class.java) { pinned.newCall(okhttp3.Request.Builder().url(plain.url).build()).execute() }
        assertTrue(plain.requests.isEmpty())
    }

    @Test
    fun theNotificationTargetUsesTheFingerprintAndReconnectsWhenItChanges() {
        val identity = TlsIdentity.create()
        val gateway = gateway(identity)
        fun target(pin: String?) = GatewayTarget(GatewayEntry(id, gateway.url, 1, pin = pin), "old.secret")
        assertEquals("approved", target(identity.pin).api("test").status().state)
        assertTrue(gateway.nextConnectionHadARequest())
        assertThrows(IOException::class.java) { target(TlsIdentity.create().pin).api("test").status() }
        assertFalse(gateway.nextConnectionHadARequest())
        assertEquals(3, listOf(null, "A".repeat(43), "B".repeat(43)).map { target(it).key }.toSet().size)
    }

    @Test
    fun enrollingSavesTheFingerprintAndReplacesTheOldRegistration() {
        val identity = TlsIdentity.create()
        val gateway = gateway(identity)
        saved("http://127.0.0.1:1", null)
        val model = model()
        model.enrollScanned(payload(gateway.url, identity.pin))
        drainMain()
        val entry = store.list().entries.single()
        assertEquals(gateway.url to identity.pin, entry.baseUrl to entry.pin)
        assertEquals("new.secret", store.secrets(id).load())
        assertEquals(Screen.Chat, model.ui.value.screen)
        val sent = gateway.requests.first()
        assertEquals("/api/enroll/exchange", sent.path)
        assertNull(sent.headers["authorization"])
        assertTrue(sent.body, sent.body.contains("\"replaces\":\"old.secret\""))
        assertEquals("Bearer new.secret", gateway.requests.first { it.path == "/api/device/status" }.headers["authorization"])
    }

    @Test
    fun theOldCredentialStaysOnThePhoneForAnotherComputerAndWithoutEncryption() {
        val identity = TlsIdentity.create()
        val gateway = gateway(identity)
        saved("https://127.0.0.1:1", TlsIdentity.create().pin)
        val model = model()
        model.enrollScanned(payload(gateway.url, identity.pin))
        drainMain()
        assertFalse(gateway.requests.first().body.contains("replaces"))
        assertEquals(identity.pin, store.list().activeEntry?.pin)
    }

    @Test
    fun aQrOfAnotherComputerSendsNoTokenAndSavesNothing() {
        val gateway = gateway(TlsIdentity.create())
        val model = model()
        model.enrollScanned(payload(gateway.url, TlsIdentity.create().pin))
        drainMain()
        assertEquals("The gateway that answered is not the gateway in the QR code. The device was not enrolled.", model.ui.value.notice)
        assertFalse(model.ui.value.busy)
        assertNothingSent(gateway)
        assertTrue(store.list().entries.isEmpty())
    }

    @Test
    fun aComputerWithANewKeyAfterEnrollmentShowsItsOwnText() {
        val gateway = gateway(TlsIdentity.create())
        saved(gateway.url, TlsIdentity.create().pin)
        val model = model()
        drainMain()
        assertEquals(Screen.Unreachable, model.ui.value.screen)
        assertEquals(GatewayFailure.Reason.OtherComputer, model.ui.value.gatewayFailure)
        assertEquals(OTHER_COMPUTER, dev.zigmini.core.strings.GatewayFailureStrings.getValue("gateway.failure.OtherComputer").first)
        assertNothingSent(gateway)
        assertEquals("the credential stays for the right computer", "old.secret", store.secrets(id).load())
    }

    @Test
    fun imagesUseTheFingerprintOnlyForTheGateway() {
        val identity = TlsIdentity.create()
        val gateway = gateway(identity)
        val elsewhere = gateway(null)
        saved(gateway.url, identity.pin)
        val model = model()
        drainMain()
        assertNotNull(runBlocking { model.images.load("${gateway.url}/pic.png") })
        assertEquals("Bearer old.secret", gateway.requests.single { it.path == "/pic.png" }.headers["authorization"])
        assertNotNull("a pinned client would refuse this plain address", runBlocking { model.images.load("${elsewhere.url}/pic.png") })
        assertNull(elsewhere.requests.single().headers["authorization"])
    }

    @Test
    fun refusedTokensAreExplainedInWords() {
        val model = model()
        val identity = TlsIdentity.create()
        val gateway = gateway(identity)
        for ((code, start) in listOf(
            "token_used" to "This QR code was used already.", "token_expired" to "This QR code has expired.", "invalid_token" to "The computer does not know this QR code.",
        )) {
            exchange = TlsAnswer(410, """{"error":"$code"}""")
            model.enrollScanned(payload(gateway.url, identity.pin))
            drainMain()
            assertTrue(model.ui.value.notice.orEmpty(), model.ui.value.notice.orEmpty().startsWith(start))
        }
        exchange = TlsAnswer(429, """{"error":"rate_limited"}""")
        model.enrollScanned(payload(gateway.url, identity.pin))
        drainMain()
        assertTrue("other refusals keep their code", model.ui.value.notice.orEmpty().contains("429"))
    }

    @Test
    fun aNewerQrAsksForAnAppUpdateAndAnUnencryptedVersionTwoIsRefused() {
        val model = model()
        val pin = "A".repeat(43)
        for ((text, notice) in listOf(
            payload("https://192.168.0.7:8702", pin).replace("v=2", "v=3") to "This QR code needs a newer app. Update the app.",
            payload("http://192.168.0.7:8701", pin) to "This is not a Zigmini device enrollment QR code.",
            payload("https://192.168.0.7:8702", pin).replace("v=2", "v=1") to "This is not a Zigmini device enrollment QR code.",
        )) {
            model.enrollScanned(text)
            assertEquals(notice, model.ui.value.notice)
            model.dismissNotice()
        }
    }

    @Test
    fun aPhoneOnAnUnencryptedAddressConnectsUntilItIsEnrolledWithEncryption() {
        status = """{"state":"approved","reenroll":true}"""
        val old = gateway(null)
        saved(old.url, null)
        val model = model()
        drainMain()
        assertEquals(Screen.Chat, model.ui.value.screen)
        assertEquals("Bearer old.secret", old.requests.first { it.path == "/api/device/status" }.headers["authorization"])
        val identity = TlsIdentity.create()
        model.enrollScanned(payload(gateway(identity).url, identity.pin))
        drainMain()
        assertEquals(identity.pin, store.list().activeEntry?.pin)
        assertEquals(Screen.Chat, model.ui.value.screen)
    }
}

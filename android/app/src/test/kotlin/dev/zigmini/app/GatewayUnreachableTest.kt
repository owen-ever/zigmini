package dev.zigmini.app

import android.app.Application
import android.net.ConnectivityManager
import android.os.Looper
import androidx.lifecycle.ViewModelStore
import dev.zigmini.core.GatewayEntry
import dev.zigmini.core.GatewayList
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.time.Duration
import javax.net.ssl.SSLHandshakeException
import kotlinx.coroutines.Dispatchers
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Bug 464: every known status failure must release the checking screen without losing enrollment. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class GatewayUnreachableTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val models = ViewModelStore()
    private val primary = GatewayEntry("a".repeat(32), "https://home.example", 1)
    private val alternate = GatewayEntry("b".repeat(32), "https://office.example", 2)
    private val token = "device.fixture"
    private val store by lazy { GatewayStore(app, testKey) }

    @Before fun enroll() {
        store.save(GatewayList(listOf(primary, alternate), primary.gatewayId))
        store.secrets(primary.gatewayId).save(token)
        store.secrets(alternate.gatewayId).save(token)
    }

    @After fun stopModel() = models.clear()

    private fun model(code: Int = 200, statusBody: String = "<html></html>", transport: () -> Unit = {}): AppModel {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            val status = chain.request().url.encodedPath == "/api/device/status"
            if (status) transport()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
                .code(if (status) code else 404).message("fixture").body(statusBody.toResponseBody()).build()
        }.build()
        return AppModel(app, null, store, http, Dispatchers.Unconfined).also {
            models.put("model", it)
            shadowOf(Looper.getMainLooper()).idle()
        }
    }

    private fun verifyUnavailable(model: AppModel, reason: GatewayFailure) {
        val state = model.ui.value
        assertEquals("known status failure must replace Checking", Screen.Unreachable, state.screen)
        assertEquals(reason, state.gatewayFailure)
        assertFalse(state.busy)
        assertEquals(alternate, state.gateways.single { it.gatewayId != state.activeGateway })
        assertEquals(token, store.secrets(primary.gatewayId).load())
    }

    @Test fun dnsFailureLeavesChecking() = verifyUnavailable(model { throw UnknownHostException() }, GatewayFailure.Reason.Address)
    @Test fun unreachableRouteLeavesChecking() = verifyUnavailable(model { throw NoRouteToHostException() }, GatewayFailure.Reason.Route)
    @Test fun refusalLeavesChecking() = verifyUnavailable(model { throw ConnectException() }, GatewayFailure.Reason.Refused)
    @Test fun timeoutLeavesChecking() = verifyUnavailable(model { throw SocketTimeoutException() }, GatewayFailure.Reason.Timeout)
    @Test fun tlsFailureLeavesChecking() = verifyUnavailable(model { throw SSLHandshakeException("fixture") }, GatewayFailure.Reason.Secure)
    @Test fun proxyErrorLeavesChecking() = verifyUnavailable(model(502), GatewayFailure.Http(502))
    @Test fun gatewayErrorLeavesChecking() = verifyUnavailable(model(500), GatewayFailure.Http(500))
    @Test fun unauthorizedLeavesChecking() = verifyUnavailable(model(401), GatewayFailure.Reason.Rejected)
    @Test fun forbiddenLeavesChecking() = verifyUnavailable(model(403), GatewayFailure.Reason.Rejected)
    @Test fun malformedStatusLeavesChecking() = verifyUnavailable(model(), GatewayFailure.Reason.InvalidReply)

    @Test fun offlinePhoneLeavesChecking() {
        shadowOf(app.getSystemService(ConnectivityManager::class.java)).setActiveNetworkInfo(null)
        verifyUnavailable(model { throw ConnectException() }, GatewayFailure.Reason.Offline)
    }

    @Test fun retryImmediatelyUsesTheSavedEnrollment() {
        var failed = true
        val model = model(statusBody = """{"state":"pending","code":"123456"}""") {
            if (failed) throw SocketTimeoutException()
        }
        verifyUnavailable(model, GatewayFailure.Reason.Timeout)

        failed = false
        model.retryGateway()
        shadowOf(Looper.getMainLooper()).idle()

        assertEquals("123456", model.ui.value.pairing?.code)
        assertEquals(Screen.Pairing, model.ui.value.screen)
        assertEquals(null, model.ui.value.gatewayFailure)
        assertEquals(token, store.secrets(primary.gatewayId).load())
    }

    @Test fun backgroundRetryClearsFailureWhenTheGatewayReturns() {
        var failed = true
        val model = model(statusBody = """{"state":"pending","code":"123456"}""") {
            if (failed) throw NoRouteToHostException()
        }
        verifyUnavailable(model, GatewayFailure.Reason.Route)

        failed = false
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(2))

        assertEquals("123456", model.ui.value.pairing?.code)
        assertEquals(Screen.Pairing, model.ui.value.screen)
        assertEquals(null, model.ui.value.gatewayFailure)
    }
}

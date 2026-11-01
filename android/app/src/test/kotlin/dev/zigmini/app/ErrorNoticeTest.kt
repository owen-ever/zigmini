package dev.zigmini.app

import android.app.Application
import android.os.Looper
import dev.zigmini.core.DecisionsPage
import dev.zigmini.core.GatewayException
import dev.zigmini.core.GatewaySocket
import dev.zigmini.core.Memo
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Patch 50: a failed REST request's notice repeats with a count and clears when a later request succeeds or the socket opens. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ErrorNoticeTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val proxy502 = "Intermediate proxy error 502 (not a gateway response)"

    private fun model(initial: UiState = UiState(connection = GatewaySocket.State.OPEN), memo: suspend () -> Memo) = AppModel(app, AppModelTestHooks(
        initialState = initial, decisions = { _, _ -> DecisionsPage() }, answerDecision = { _, _ -> null }, memo = memo,
    ))

    private fun drainMain() = shadowOf(Looper.getMainLooper()).idle()

    @Test
    fun sameFailureCountsUpAndALaterSuccessClearsIt() {
        var fail = true
        val model = model { if (fail) throw GatewayException(502, "http_502") else Memo() }
        model.setMemoOpen(true)
        drainMain()
        assertEquals(proxy502, model.ui.value.notice)
        assertEquals(1, model.ui.value.errorNoticeCount)
        assertTrue(model.ui.value.errorNoticeAt > 0)
        model.setMemoOpen(true)
        drainMain()
        assertEquals(proxy502, model.ui.value.notice)
        assertEquals(2, model.ui.value.errorNoticeCount)
        fail = false
        model.setMemoOpen(true)
        drainMain()
        assertNull(model.ui.value.notice)
        assertEquals(0, model.ui.value.errorNoticeCount)
    }

    @Test
    fun aDifferentFailureRestartsTheCount() {
        var error = "http_502"
        val model = model { throw GatewayException(502, error) }
        model.setMemoOpen(true)
        drainMain()
        model.setMemoOpen(true)
        drainMain()
        error = "summary_timeout"
        model.setMemoOpen(true)
        drainMain()
        assertEquals("Gateway error 502: summary_timeout", model.ui.value.notice)
        assertEquals(1, model.ui.value.errorNoticeCount)
    }

    @Test
    fun socketOpenClearsTheFailedRequestNotice() {
        val model = model { throw GatewayException(502, "http_502") }
        model.setMemoOpen(true)
        drainMain()
        model.setMemoOpen(false)
        assertEquals(proxy502, model.ui.value.notice)
        model.onSocketState(GatewaySocket.State.CLOSED)
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        assertNull(model.ui.value.notice)
    }

    @Test
    fun noticesFromOtherPathsSurviveSuccessAndReconnect() {
        val model = model { Memo() }
        model.addGateway("not a url", "")
        val shown = model.ui.value.notice
        assertEquals("The server address is not valid.", shown)
        model.setMemoOpen(true)
        drainMain()
        model.onSocketState(GatewaySocket.State.CLOSED)
        model.onSocketState(GatewaySocket.State.OPEN)
        drainMain()
        assertEquals(shown, model.ui.value.notice)
        model.dismissNotice()
        assertNull(model.ui.value.notice)
    }

    @Test
    fun anOtherNoticeSetAfterAFailureIsNotClearedByRecovery() {
        var fail = true
        val model = model { if (fail) throw GatewayException(502, "http_502") else Memo() }
        model.setMemoOpen(true)
        drainMain()
        model.addGateway("not a url", "")
        fail = false
        model.setMemoOpen(true)
        drainMain()
        assertEquals("The server address is not valid.", model.ui.value.notice)
    }
}

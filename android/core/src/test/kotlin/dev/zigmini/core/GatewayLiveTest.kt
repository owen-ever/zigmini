package dev.zigmini.core

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.jupiter.api.Assumptions.assumeTrue
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * Drives a real gateway: ZGW_TEST_LAN is its device-login port, ZGW_TEST_TRUSTED its trusted (Mac-only) port.
 * `android/build.sh test-live` starts a throwaway gateway (own data dir, no omo) and sets both.
 */
class GatewayLiveTest {
    private val lan = System.getenv("ZGW_TEST_LAN")
    private val trusted = System.getenv("ZGW_TEST_TRUSTED")
    private val http = OkHttpClient()

    private class Frames : GatewaySocket.Listener {
        val envelopes = LinkedBlockingQueue<Envelope>()
        val states = LinkedBlockingQueue<GatewaySocket.State>()
        override fun onState(state: GatewaySocket.State) { states.add(state) }
        override fun onEnvelope(envelope: Envelope) { envelopes.add(envelope) }

        fun next(type: String, match: (Envelope) -> Boolean = { true }): Envelope {
            val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10)
            while (true) {
                val left = deadline - System.nanoTime()
                if (left <= 0) fail("no $type frame within 10s")
                val e = envelopes.poll(left, TimeUnit.NANOSECONDS) ?: fail("no $type frame within 10s")
                if (e.type == type && match(e)) return e
            }
        }
    }

    private fun trustedPost(path: String) {
        http.newCall(Request.Builder().url("$trusted$path").post(ByteArray(0).toRequestBody()).build()).execute().use {
            assertTrue(it.isSuccessful, "trusted $path -> ${it.code}")
        }
    }

    @Test
    fun pairThenChatAnswerAndMemoOverTheLanPort() {
        assumeTrue(lan != null && trusted != null, "set ZGW_TEST_LAN and ZGW_TEST_TRUSTED (android/build.sh test-live)")
        var credential: String? = null
        val api = GatewayApi(lan!!, { credential }, userAgent = "zigmini-android/test (Android)")

        assertEquals("none", api.status().state)
        assertEquals(401, runCatching { api.memo() }.exceptionOrNull().let { (it as GatewayException).status })

        val pairing = api.requestPairing()
        assertEquals(200, pairing.httpStatus)
        assertEquals("pending", pairing.status.state)
        assertEquals("Android · 지그미니 앱", pairing.status.name)
        assertTrue(pairing.status.code!!.matches(Regex("\\d{4}")))
        credential = assertNotNull(pairing.credential)
        assertEquals("pending", api.status().state)

        trustedPost("/api/devices/${deviceIdOf(credential!!)}/approve")
        assertEquals("approved", api.status().state)

        val frames = Frames()
        val socket = GatewaySocket(api, "test", frames)
        socket.start()
        try {
            frames.next("state.snapshot")
            assertTrue(socket.send(ClientMessages.historyGet(MAIN_CONV)))
            frames.next("history")

            socket.send(ClientMessages.text(MAIN_CONV, "앱에서 보낸 메시지"))
            val user = frames.next("message.user")
            assertEquals("앱에서 보낸 메시지", user.str("text"))
            val state = ChatState().apply(user)
            assertEquals("앱에서 보낸 메시지", (state.items.single() as ChatItem.User).text)

            socket.send(ClientMessages.action(MAIN_CONV, ActionAnswer.Value("a-missing", "Allow once")))
            assertEquals("a-missing", frames.next("error") { it.str("message") == "approval_not_pending" }.str("actionId"))

            val saved = api.saveMemo("앱 쪽지 테스트", clientId = "android-test")
            assertEquals("앱 쪽지 테스트", saved.text)
            val pushed = frames.next("memo.updated")
            assertEquals("android-test", pushed.str("clientId"))
            assertEquals("앱 쪽지 테스트", api.memo().text)

            http.newCall(Request.Builder().url("$trusted/api/devices/${deviceIdOf(credential!!)}").delete().build()).execute().close()
            val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10)
            while (true) {
                val s = frames.states.poll(deadline - System.nanoTime(), TimeUnit.NANOSECONDS) ?: fail("socket was not rejected after delete")
                if (s == GatewaySocket.State.UNAUTHORIZED) break
            }
            assertEquals("none", api.status().state)
        } finally {
            socket.stop()
        }
    }
}

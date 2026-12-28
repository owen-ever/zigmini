package dev.zigmini.core

import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.jupiter.api.Assumptions.assumeTrue
import java.util.UUID
import java.io.File
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/** Real shipped GatewayApi/GatewaySocket against an isolated gateway, auth store and pinned OMO. */
class GatewayLiveTest {
    private val lan = System.getenv("ZGW_TEST_LAN")
    private val trusted = System.getenv("ZGW_TEST_TRUSTED")
    private val control = System.getenv("ZGW_TEST_CONTROL")
    private val pendingId = System.getenv("ZGW_TEST_PENDING_ID")
    private val expiredId = System.getenv("ZGW_TEST_EXPIRED_ID")
    private val permissionId = System.getenv("ZGW_TEST_PERMISSION_ID")
    private val http = OkHttpClient()

    private class Frames : GatewaySocket.Listener {
        val envelopes = LinkedBlockingQueue<Envelope>()
        val states = LinkedBlockingQueue<GatewaySocket.State>()
        override fun onState(state: GatewaySocket.State) { states.add(state) }
        override fun onEnvelope(envelope: Envelope) { envelopes.add(envelope) }

        fun next(type: String, seconds: Long = 30, match: (Envelope) -> Boolean = { true }): Envelope {
            val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(seconds)
            while (true) {
                val left = deadline - System.nanoTime()
                if (left <= 0) fail("no $type frame within ${seconds}s")
                val event = envelopes.poll(left, TimeUnit.NANOSECONDS) ?: fail("no $type frame within ${seconds}s")
                if (event.type == type && match(event)) return event
            }
        }

        fun nextState(expected: GatewaySocket.State, seconds: Long = 30) {
            val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(seconds)
            while (true) {
                val left = deadline - System.nanoTime()
                if (left <= 0) fail("no $expected socket state within ${seconds}s")
                if (states.poll(left, TimeUnit.NANOSECONDS) == expected) return
            }
        }

        fun discardStates() { while (states.poll() != null) Unit }
    }

    /** `POST /api/enroll/tokens` on the trusted web port: the one-time token an enrollment QR would carry. */
    private fun mintEnrollToken(): String =
        http.newCall(Request.Builder().url("${trusted!!}/api/enroll/tokens").post(ByteArray(0).toRequestBody()).build()).execute().use {
            val text = it.body?.string().orEmpty()
            assertTrue(it.isSuccessful, "enroll token -> ${it.code}: $text")
            val token = (GatewayJson.parseToJsonElement(text) as JsonObject).str("token")
            assertTrue(token != null && isEnrollToken(token), "enroll token shape")
            token!!
        }

    private fun controlPost(path: String, body: String = "") {
        http.newCall(Request.Builder().url("${control!!}$path").post(body.toRequestBody()).build()).execute().use {
            assertTrue(it.isSuccessful, "control $path -> ${it.code}: ${it.body?.string()}")
        }
    }

    @Test
    fun realGatewayAuthInboxCasNativePermissionRestartAndRegressions() {
        assumeTrue(listOf(lan, trusted, control, pendingId, expiredId, permissionId).all { !it.isNullOrBlank() }, "run ./android/build.sh test-live")
        println("SCENARIO auth: QR enrollment token from the web port, exchanged on the app port")
        var credential: String? = null
        val api = GatewayApi(lan!!, { credential }, userAgent = "zigmini-android/test-live (Android)")
        val webApi = GatewayApi(trusted!!, { null }, userAgent = "zigmini-web/test-live")

        val unapprovedStatus = assertIs<GatewayException>(runCatching { api.status() }.exceptionOrNull())
        assertEquals(401, unapprovedStatus.status)
        assertEquals("device_not_approved", unapprovedStatus.error)
        assertEquals(401, runCatching { api.memo() }.exceptionOrNull().let { (it as GatewayException).status })
        val enrolled = api.exchange(mintEnrollToken(), "Android · 지그미니 앱", "test-live") as EnrollResult
        assertTrue(isGatewayId(enrolled.gatewayId))
        credential = enrolled.credential
        assertEquals(enrolled.deviceId, deviceIdOf(credential!!))
        assertEquals("approved", api.status().state)

        val frames = Frames()
        val socket = GatewaySocket(api, "task10", frames)
        socket.start()
        try {
            frames.nextState(GatewaySocket.State.OPEN)
            frames.next("state.snapshot")

            println("SCENARIO inbox-list: app and trusted web HTTP observe global counters and keyset paging")
            val appPage = api.decisions(50)
            val webPage = webApi.decisions(50)
            assertEquals(3, appPage.counters.unresolved)
            assertEquals(3, appPage.counters.required)
            assertEquals(setOf(pendingId!!, expiredId!!, permissionId!!), appPage.decisions.map { it.id }.toSet())
            assertEquals(appPage.decisions.map { it.id }.toSet(), webPage.decisions.map { it.id }.toSet())
            val first = api.decisions(1)
            assertEquals(1, first.decisions.size)
            val cursor = assertNotNull(first.nextCursor)
            val second = api.decisions(1, cursor)
            assertEquals(1, second.decisions.size)
            assertNotEquals(first.decisions.single().id, second.decisions.single().id)

            println("SCENARIO chat-memo-regression: shipped socket chat and HTTP memo remain operational")
            assertTrue(socket.send(ClientMessages.historyGet(MAIN_CONV)))
            frames.next("history")
            assertTrue(socket.send(ClientMessages.text(MAIN_CONV, "앱에서 보낸 메시지")))
            val user = frames.next("message.user")
            assertEquals("앱에서 보낸 메시지", user.str("text"))
            assertEquals("앱에서 보낸 메시지", (ChatState().apply(user).items.single() as ChatItem.User).text)
            assertTrue(socket.send(ClientMessages.action(MAIN_CONV, ActionAnswer.Value("a-missing", "Allow once"))))
            assertEquals("a-missing", frames.next("error") { it.str("message") == "approval_not_pending" }.str("actionId"))
            val saved = api.saveMemo("앱 쪽지 테스트", clientId = "android-test")
            assertEquals("앱 쪽지 테스트", saved.text)
            assertEquals("android-test", frames.next("memo.updated").str("clientId"))
            assertEquals("앱 쪽지 테스트", api.memo().text)

            println("SCENARIO cas-native-resume: Android wins, web gets 409, one idempotent submission reaches native OMO")
            val expired = appPage.decisions.single { it.id == expiredId!! }
            assertEquals("expired", expired.bindingState)
            assertTrue("resume" in expired.allowedActions)
            val submission = UUID.randomUUID().toString()
            val request = DecisionAnswerRequest(expired.revision, submission, "resume", DecisionResponse.Value("A"))
            val accepted = assertIs<DecisionAnswerResult.Accepted>(api.answerDecision(expired.id, request)).decision
            assertEquals(submission, accepted.submissionId)
            assertEquals("resume", accepted.submissionMode)
            val submittedUpdate = frames.next("decision.updated") {
                it.decisionUpdate()?.decision?.let { d -> d.id == expired.id && d.submissionId == submission } == true
            }.decisionUpdate()!!.decision
            assertTrue(submittedUpdate.status == "submitted" || submittedUpdate.status == "delivered")
            val replay = assertIs<DecisionAnswerResult.Accepted>(api.answerDecision(expired.id, request)).decision
            assertEquals(submission, replay.submissionId)
            val conflict = assertIs<DecisionAnswerResult.Conflict>(webApi.answerDecision(
                expired.id,
                request.copy(submissionId = UUID.randomUUID().toString()),
            ))
            assertEquals(submission, assertNotNull(conflict.latest).submissionId)
            val delivered = if (submittedUpdate.status == "delivered") submittedUpdate else frames.next("decision.updated", 60) {
                it.decisionUpdate()?.decision?.let { d -> d.id == expired.id && d.status == "delivered" } == true
            }.decisionUpdate()!!.decision
            assertEquals("command_receipt", delivered.reason)
            assertEquals(submission, delivered.submissionId)

            println("SCENARIO permission: expired approval creates a fresh native request without reusing an old answer")
            val permission = api.decisions(50).decisions.single { it.id == permissionId!! }
            assertEquals("expired", permission.bindingState)
            assertTrue(permission.permission)
            assertTrue("request_permission" in permission.allowedActions)
            assertEquals(JsonNull, permission.answer)
            val permissionSubmission = UUID.randomUUID().toString()
            val permissionAccepted = assertIs<DecisionAnswerResult.Accepted>(api.answerDecision(
                permission.id,
                DecisionAnswerRequest(permission.revision, permissionSubmission, "request_permission"),
            )).decision
            assertEquals("submitted", permissionAccepted.status)
            assertEquals(JsonNull, permissionAccepted.answer)
            val fresh = frames.next("decision.updated", 60) {
                it.decisionUpdate()?.decision?.let { d -> d.permission && d.id != permission.id && d.status == "pending" } == true
            }.decisionUpdate()!!.decision
            assertNotEquals(permission.id, fresh.id)
            assertTrue(fresh.permission)
            assertEquals(JsonNull, fresh.answer)
            assertTrue("answer" in fresh.allowedActions)
            val oldAfterFresh = webApi.decisions(50).decisions.single { it.id == permission.id }
            assertEquals("submitted", oldAfterFresh.status)
            assertEquals(JsonNull, oldAfterFresh.answer)
            assertNull(oldAfterFresh.supersededBy)

            println("SCENARIO restart: active socket reconnects and HTTP snapshot retains durable decisions")
            frames.discardStates()
            controlPost("/restart")
            frames.nextState(GatewaySocket.State.CLOSED, 60)
            frames.nextState(GatewaySocket.State.OPEN, 60)
            frames.next("state.snapshot", 60)
            val afterRestart = api.decisions(50)
            assertTrue(afterRestart.decisions.any { it.id == permission.id && it.status == "submitted" })
            assertTrue(afterRestart.decisions.any { it.id == fresh.id && it.permission })

            println("SCENARIO compaction: actual Hub envelopes, duplicate terminal, cancellation and history replay")
            val publicFixture = GatewayJson.parseToJsonElement(
                File("src/test/resources/compaction-envelopes.json").readText(),
            ).jsonObject
            val compactRequestIds = mutableListOf<String>()
            for ((scenario, values) in publicFixture) {
                val expected = values.jsonArray
                val requestId = expected.first().jsonObject.getValue("data").jsonObject.getValue("requestId").jsonPrimitive.content
                compactRequestIds.add(requestId)
                // The listener is subscribed before the fixture inserts native frames.
                controlPost("/scenario", """{"case":"$scenario","requestId":"$requestId"}""")
                for (value in expected) {
                    val envelope = assertNotNull(parseEnvelope(value.toString()))
                    val observed = frames.next(envelope.type, 15) { it.str("requestId") == requestId }
                    assertEquals(envelope.str("kind"), observed.str("kind"))
                    assertEquals(envelope.str("failureKind"), observed.str("failureKind"))
                    assertEquals(envelope.str("action"), observed.str("action"))
                    // Shared shipped-copy equality, not a separate prose snapshot.
                    assertEquals(envelope.str("message"), observed.str("message"))
                    assertTrue(!observed.toString().contains("PRIVATE_FIXTURE"))
                }
            }
            frames.discardStates()
            controlPost("/scenario", """{"case":"reconnect","requestId":"compact-reconnect"}""")
            frames.nextState(GatewaySocket.State.CLOSED, 60)
            frames.nextState(GatewaySocket.State.OPEN, 60)
            frames.next("state.snapshot", 60)
            assertTrue(socket.send(ClientMessages.historyGet(MAIN_CONV)))
            val history = frames.next("history")
            val compactionEvents = history.obj.getValue("events").jsonArray.map { assertNotNull(parseEnvelope(it.toString())) }
                .filter { it.str("requestId") in compactRequestIds && (it.type == "notice" || it.type == "error") }
            assertEquals(6, compactionEvents.size)
            for (requestId in compactRequestIds) assertEquals(2, compactionEvents.count { it.str("requestId") == requestId })
            assertEquals(1, compactionEvents.count { it.str("kind") == "compaction-failed" })
            assertEquals(1, compactionEvents.count { it.str("kind") == "compaction-cancelled" })
            assertEquals(1, compactionEvents.count { it.str("kind") == "compaction-completed" })
            assertTrue(!compactionEvents.toString().contains("PRIVATE_FIXTURE"))

            println("SCENARIO revocation: trusted deletion invalidates the real app HTTP and socket credential")
            http.newCall(Request.Builder().url("${trusted!!}/api/devices/${deviceIdOf(credential!!)}").delete().build()).execute().use {
                assertTrue(it.isSuccessful, "delete device -> ${it.code}")
            }
            frames.nextState(GatewaySocket.State.UNAUTHORIZED)
            val revokedStatus = assertIs<GatewayException>(runCatching { api.status() }.exceptionOrNull())
            assertEquals(401, revokedStatus.status)
            assertEquals("device_not_approved", revokedStatus.error)
            println("TASK10_ANDROID_SCENARIOS_EXECUTED=8 SKIPPED=0")
        } finally {
            socket.stop()
        }
    }

}

package dev.zigmini.core

import com.sun.net.httpserver.HttpServer
import kotlinx.serialization.json.JsonNull
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

class ProtocolTest {
    private class Seen(val method: String, val uri: String, val cookie: String?, val agent: String?, val contentType: String?, val body: String)

    private val seen = ConcurrentLinkedQueue<Seen>()
    private val replies = ConcurrentLinkedQueue<Pair<Int, String>>()
    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
        createContext("/") { ex ->
            val headers = ex.requestHeaders
            seen += Seen(
                ex.requestMethod,
                ex.requestURI.toString(),
                headers.getFirst("Cookie"),
                headers.getFirst("User-Agent"),
                headers.getFirst("Content-Type"),
                ex.requestBody.readBytes().toString(Charsets.UTF_8),
            )
            val (code, json) = replies.poll() ?: (500 to """{"error":"unexpected_request"}""")
            val bytes = json.toByteArray()
            ex.responseHeaders.add("Content-Type", "application/json")
            ex.sendResponseHeaders(code, bytes.size.toLong())
            ex.responseBody.use { it.write(bytes) }
        }
        start()
    }
    private val api = GatewayApi("http://127.0.0.1:${server.address.port}/", { "dev.secret" }, "zigmini-android/test")

    @AfterTest
    fun stop() = server.stop(0)

    @Test
    fun cardAnswersCarryTheKnownRevisionAndSubmissionId() {
        assertEquals(
            """{"type":"input.action","conv":"main","data":{"actionId":"a1","expectedRevision":3,"submissionId":"0f8fad5b-d9cb-469f-a165-70867728950e","value":"Allow once"}}""",
            ClientMessages.action(MAIN_CONV, ActionAnswer.Value("a1", "Allow once"), 3, "0f8fad5b-d9cb-469f-a165-70867728950e"),
        )
        // a card whose decision is not loaded answers as before; the gateway checks the live request itself
        assertEquals("""{"type":"input.action","conv":"main","data":{"actionId":"a1","confirmed":true}}""", ClientMessages.action(MAIN_CONV, ActionAnswer.Confirm("a1", true)))
    }

    @Test
    fun answerBodiesFollowTheGatewayModes() {
        assertEquals(
            """{"expectedRevision":2,"submissionId":"s1","mode":"answer","response":{"value":"B"}}""",
            DecisionAnswerRequest(2, "s1", "answer", DecisionResponse.Value("B")).toJson(),
        )
        assertEquals(
            """{"expectedRevision":2,"submissionId":"s2","mode":"resume","response":{"answers":{"scope":{"selected":["MVP"]},"note":{"selected":[],"text":"직접"}},"comment":"끝"}}""",
            DecisionAnswerRequest(
                2,
                "s2",
                "resume",
                DecisionResponse.Answers(linkedMapOf("scope" to QuestionAnswer(listOf("MVP")), "note" to QuestionAnswer(emptyList(), "직접")), "끝"),
            ).toJson(),
        )
        assertEquals(
            """{"expectedRevision":1,"submissionId":"s3","mode":"answer","response":{"confirmed":false}}""",
            DecisionAnswerRequest(1, "s3", "answer", DecisionResponse.Confirmed(false)).toJson(),
        )
        // control requests carry no answer: an expired approval is asked for again, never re-sent
        assertEquals("""{"expectedRevision":5,"submissionId":"s4","mode":"request_permission"}""", DecisionAnswerRequest(5, "s4", "request_permission").toJson())
        assertEquals("""{"expectedRevision":4,"submissionId":"s5","mode":"recheck"}""", DecisionAnswerRequest(4, "s5", "recheck").toJson())
        // an answer the gateway recorded reads back into the same shape
        for (response in listOf(
            DecisionResponse.Value("B"),
            DecisionResponse.Confirmed(true),
            DecisionResponse.Deferred,
            DecisionResponse.Answers(mapOf("scope" to QuestionAnswer(listOf("MVP"), "메모")), "끝"),
        )) {
            assertEquals(response, responseOf(response.toJson()))
        }
        assertNull(responseOf(JsonNull))
    }

    @Test
    fun reportOnlyTurnsSpeakTheirPublishedMessageAndUserTurnsTheLastAnswer() {
        val finals = mapOf(41L to "작업 A 결과 보고")
        val report = parseEnvelope("""{"type":"turn.completed","conv":"main","seq":42,"data":{"status":"completed","report_event_seq":41}}""")!!
        val user = parseEnvelope("""{"type":"turn.completed","conv":"main","seq":44,"data":{"status":"completed"}}""")!!
        assertEquals(41L, report.reportEventSeq())
        assertNull(user.reportEventSeq())
        assertEquals("작업 A 결과 보고", speechTextForTurn(report, "직전 답") { finals[it] })
        assertNull(speechTextForTurn(report, "관련 없는 직전 답") { null })
        assertEquals("직전 답", speechTextForTurn(user, "직전 답") { finals[it] })
        assertNull(parseEnvelope("""{"type":"message.final","conv":"main","data":{"report_event_seq":41}}""")!!.reportEventSeq())
    }

    @Test
    fun theInboxPagesAndAnswersOverHttpWithTheDeviceCredential() {
        val decision = """{"id":"d/1","revision":4,"status":"submitted","allowedActions":[]}"""
        replies += 200 to """{"decisions":[$decision],"counters":{"pending":0,"submitted":1,"needsReview":0,"unresolved":1,"required":1},"nextCursor":"next-2"}"""
        val listed = api.decisions(INBOX_PAGE, cursor = "next-1")
        assertEquals("d/1", listed.decisions.single().id)
        assertEquals(1, listed.counters.submitted)
        assertEquals("next-2", listed.nextCursor)
        replies += 200 to decision
        assertEquals("d/1", api.decision("d/1").id)

        val request = DecisionAnswerRequest(3, "0f8fad5b-d9cb-469f-a165-70867728950e", "answer", DecisionResponse.Value("B"))
        replies += 200 to decision
        replies += 409 to """{"error":"decision_conflict","decision":$decision}"""
        replies += 503 to """{"error":"decision_unavailable"}"""
        assertEquals(4, assertIs<DecisionAnswerResult.Accepted>(api.answerDecision("d/1", request)).decision.revision)
        assertEquals("decision_conflict", assertIs<DecisionAnswerResult.Conflict>(api.answerDecision("d/1", request)).error)
        assertEquals(DecisionAnswerResult.Unavailable(503, "decision_unavailable"), api.answerDecision("d/1", request))

        val requests = seen.toList()
        assertEquals(
            listOf("GET /api/decisions?limit=50&cursor=next-1", "GET /api/decisions/d%2F1") +
                List(3) { "POST /api/decisions/d%2F1/answer" },
            requests.map { "${it.method} ${it.uri}" },
        )
        for (r in requests) {
            assertEquals("zgw_device=dev.secret", r.cookie)
            assertEquals("zigmini-android/test", r.agent)
        }
        assertTrue(requests[2].contentType.orEmpty().startsWith("application/json"), requests[2].contentType)
        assertEquals(request.toJson(), requests[2].body)
        // resending the same request sends the same submission id, so the gateway applies it once
        assertEquals(setOf(request.toJson()), requests.drop(2).map { it.body }.toSet())
    }

    @Test
    fun theCommandListIsFetchedForTheConversationAndAnOmoOutageIsAGatewayError() {
        replies += 200 to """[{"name":"todo","description":"Show or edit the todo list","source":"extension"},{"name":"skill:frontend","description":"Builds web UI","source":"skill"},{"name":"bare"}]"""
        assertEquals(
            listOf(SlashCommand("todo", "Show or edit the todo list", "extension"), SlashCommand("skill:frontend", "Builds web UI", "skill"), SlashCommand("bare")),
            api.commands("main"),
        )
        replies += 503 to """{"error":"omo_not_ready"}"""
        val outage = assertFailsWith<GatewayException> { api.commands("main") }
        assertEquals(503, outage.status)
        assertEquals("omo_not_ready", outage.error)
        // an object where the list should be is not a menu
        replies += 200 to """{"commands":[]}"""
        assertEquals("malformed_commands", assertFailsWith<GatewayException> { api.commands("main") }.error)

        val requests = seen.toList()
        assertEquals(List(3) { "GET /api/commands?conv=main" }, requests.map { "${it.method} ${it.uri}" })
        assertEquals("zgw_device=dev.secret", requests[0].cookie)
        assertEquals("zigmini-android/test", requests[0].agent)
    }

    @Test
    fun memoPhotosRoundTripAndOnlyTheGivenFieldsArePatched() {
        replies += 200 to """{"text":"쪽지","width":306,"height":280,"images":["up-1.jpg","up-2.png"],"updatedAt":"2026-10-01T00:00:00.000Z"}"""
        assertEquals(listOf("up-1.jpg", "up-2.png"), api.memo().images)
        // a memo saved before photos existed has none
        replies += 200 to """{"text":"옛 쪽지","width":null,"height":null,"updatedAt":null}"""
        assertEquals(emptyList<String>(), api.memo().images)

        replies += 200 to """{"text":"새 쪽지","images":["up-1.jpg"]}"""
        replies += 200 to """{"text":"새 쪽지","images":["up-1.jpg","up-3.webp"]}"""
        replies += 200 to """{"text":"새 쪽지","images":[]}"""
        assertEquals(listOf("up-1.jpg"), api.saveMemo("새 쪽지", "c1").images)
        assertEquals(listOf("up-1.jpg", "up-3.webp"), api.saveMemo(clientId = "c1", images = listOf("up-1.jpg", "up-3.webp")).images)
        assertEquals(emptyList<String>(), api.saveMemo(clientId = "c1", images = emptyList()).images)
        assertFailsWith<IllegalArgumentException> { api.saveMemo(clientId = "c1") }

        val puts = seen.filter { it.method == "PUT" }
        assertEquals(List(3) { "/api/memo" }, puts.map { it.uri })
        // text alone leaves the photos as they are; a photo list alone leaves the text; an empty list clears the photos
        assertEquals("""{"text":"새 쪽지","clientId":"c1"}""", puts[0].body)
        assertEquals("""{"images":["up-1.jpg","up-3.webp"],"clientId":"c1"}""", puts[1].body)
        assertEquals("""{"images":[],"clientId":"c1"}""", puts[2].body)
    }

    @Test
    fun aTransportFailureIsNotAnAnswerResult() {
        val closed = ServerSocket(0, 1, InetAddress.getLoopbackAddress()).use { it.localPort }
        val offline = GatewayApi("http://127.0.0.1:$closed/", { "dev.secret" }, "zigmini-android/test")
        assertFailsWith<IOException> { offline.answerDecision("d", DecisionAnswerRequest(1, "0f8fad5b-d9cb-469f-a165-70867728950e", "recheck")) }
    }

    @Test
    fun dismissWorkPostsTheIdAndChecksGatewayErrorsAndMalformedBodies() {
        replies += 200 to """{"rev":9,"items":[],"slots":[null,null,null,null,null,null],"queued":2}"""
        assertEquals(WorkStatus(9, emptyList(), queued = 2), api.dismissWork("finished"))
        for ((code, error) in listOf(400 to "id_required", 404 to "not_in_slot", 409 to "not_finished")) {
            replies += code to """{"error":"$error"}"""
            val failure = assertFailsWith<GatewayException> { api.dismissWork("finished") }
            assertEquals(code, failure.status)
            assertEquals(error, failure.error)
        }
        for (body in listOf("not JSON", "{}", """{"rev":1,"items":{}}""")) {
            replies += 200 to body
            assertEquals("malformed_work_status", assertFailsWith<GatewayException> { api.dismissWork("finished") }.error)
        }
        val requests = seen.toList()
        assertEquals(List(7) { "POST /api/work-status/dismiss" }, requests.map { "${it.method} ${it.uri}" })
        assertEquals(List(7) { """{"id":"finished"}""" }, requests.map { it.body })
        assertEquals("zgw_device=dev.secret", requests.first().cookie)
    }

    /** Stands in for OkHttp's websocket: each attempt keeps its listener so the test can replay callbacks from a connection the socket already replaced. */
    private class FakeTransport {
        class Attempt(private val wsRequest: Request, val listener: WebSocketListener) : WebSocket {
            val sent = ConcurrentLinkedQueue<String>()
            @Volatile var cancelled = false
            @Volatile var closeCode: Int? = null
            override fun request(): Request = wsRequest
            override fun queueSize(): Long = 0
            override fun send(text: String): Boolean = sent.add(text)
            override fun send(bytes: ByteString): Boolean = false
            override fun close(code: Int, reason: String?): Boolean { closeCode = code; return true }
            override fun cancel() { cancelled = true }
            fun opened() = listener.onOpen(this, Response.Builder().request(wsRequest).protocol(Protocol.HTTP_1_1).code(101).message("Switching Protocols").build())
        }

        val attempts = LinkedBlockingQueue<Attempt>()
        fun open(request: Request, listener: WebSocketListener): WebSocket = Attempt(request, listener).also(attempts::add)
        fun next(): Attempt = attempts.poll(10, TimeUnit.SECONDS) ?: fail("the socket opened no new connection")
    }

    private fun activityText(rev: Int) =
        """{"v":1,"id":"a$rev","ts":"2026-10-02T06:00:00.000Z","conv":"main","type":"activity.updated","data":{"main":false,"works":1,"state":"busy","rev":$rev}}"""

    @Test
    fun aReplacedOrStoppedConnectionReportsNothingAnyMore() {
        val transport = FakeTransport()
        val states = ConcurrentLinkedQueue<GatewaySocket.State>()
        val frames = ConcurrentLinkedQueue<Envelope>()
        val listener = object : GatewaySocket.Listener {
            override fun onState(state: GatewaySocket.State) { states += state }
            override fun onEnvelope(envelope: Envelope) { frames += envelope }
        }
        val socket = GatewaySocket(api, "test", listener, open = transport::open)
        socket.start()
        val first = transport.next()
        assertEquals(GatewaySocket.State.CONNECTING, states.poll())
        first.opened()
        assertEquals(GatewaySocket.State.OPEN, states.poll())
        assertEquals(ClientMessages.hello("test"), first.sent.poll())
        first.listener.onMessage(first, activityText(1))
        assertEquals(1L, frames.poll()?.obj?.long("rev"))
        // the app asks for a fresh connection: the first one is cancelled and replaced
        socket.reconnectNow()
        val second = transport.next()
        assertTrue(first.cancelled)
        assertEquals(GatewaySocket.State.CONNECTING, states.poll())
        // whatever the replaced connection still reports is dropped: no frame, no state, no second hello
        first.listener.onMessage(first, activityText(999))
        first.listener.onFailure(first, IOException("cancelled"), null)
        first.listener.onClosing(first, 1000, "bye")
        first.opened()
        assertNull(frames.poll(), "a replaced connection's frame must be dropped")
        assertNull(states.poll(), "a replaced connection's close must not report a state")
        assertNull(first.sent.poll(), "a replaced connection's late open must not send hello")
        // the current connection works as before
        second.opened()
        assertEquals(GatewaySocket.State.OPEN, states.poll())
        assertEquals(ClientMessages.hello("test"), second.sent.poll())
        second.listener.onMessage(second, activityText(1))
        assertEquals(1L, frames.poll()?.obj?.long("rev"))
        assertNull(frames.poll())
        // stopping closes the current connection; its closing handshake and anything after it are silent too
        socket.stop()
        assertEquals(1000, second.closeCode)
        second.listener.onClosing(second, 1000, "bye")
        second.listener.onFailure(second, IOException("closed"), null)
        second.listener.onMessage(second, activityText(2))
        assertNull(states.poll())
        assertNull(frames.poll())
        assertTrue(transport.attempts.isEmpty())
    }
}

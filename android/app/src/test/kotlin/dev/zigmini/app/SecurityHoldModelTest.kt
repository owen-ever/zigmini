package dev.zigmini.app

import android.app.Application
import android.os.Looper
import androidx.lifecycle.ViewModelStore
import dev.zigmini.core.*
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.JsonObject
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
class SecurityHoldModelTest {
    private val app: Application = RuntimeEnvironment.getApplication()
    private val models = ViewModelStore()
    private val a = GatewayEntry("a".repeat(32), "https://a.example", 1)
    private val b = GatewayEntry("b".repeat(32), "https://b.example", 2)
    private val store = GatewayStore(app, testKey).also { it.save(GatewayList(listOf(a, b), a.gatewayId)) }
    private val http = OkHttpClient.Builder().addInterceptor { chain ->
        val path = chain.request().url.encodedPath
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1)
            .code(if (path == "/ws") 500 else 200).message("fixture")
            .body((if (path == "/api/device/status") """{"state":"pending"}""" else "{}").toResponseBody()).build()
    }.build()
    private fun drain() = shadowOf(Looper.getMainLooper()).idle()
    private fun hold(revision: Int = 1, status: String = "pending") = SecurityHold(
        "h", revision, status = status, occurrences = listOf(SecurityOccurrence(canonicalValue = listOf("fixture", "value").joinToString("-"))),
    )
    private fun initial() = UiState(serverUrl = a.baseUrl, activeGateway = a.gatewayId, gateways = listOf(a, b),
        screen = Screen.Chat, connection = GatewaySocket.State.OPEN,
        security = SecurityHolds(rememberSupported = true).apply(hold()))
    private fun model(
        read: suspend () -> SecurityHoldsPage = { SecurityHoldsPage() },
        write: suspend (String, SecurityHoldRequest) -> SecurityHoldResult = { _, _ -> SecurityHoldResult(200, hold(3, "sent")) },
        detail: suspend (String) -> SecurityHold? = { null },
        state: UiState = initial(),
        answer: suspend (String, DecisionAnswerRequest) -> DecisionAnswerResult? = { _, _ -> null },
        allowed: suspend () -> SecurityAllowedPage = { SecurityAllowedPage(0, emptyList()) },
        remove: suspend (String?, Int) -> Unit = { _, _ -> },
        baseline: suspend () -> SecurityBaselinePage = { SecurityBaselinePage(0, emptyList()) },
        removeTerm: suspend (String, Int) -> Unit = { _, _ -> },
    ): AppModel = AppModel(app, AppModelTestHooks(
        initialState = state, decisions = { _, _ -> DecisionsPage() }, answerDecision = answer,
        securityHolds = read, securityHold = detail, securityRememberSupported = { true }, decideSecurityHold = write,
        securityAllowedValues = allowed, removeSecurityAllowedValue = remove,
        securityBaseline = baseline, removeSecurityBaselineTerm = removeTerm,
    ), store, http, Dispatchers.Unconfined).also { models.put("model", it) }
    @After fun close() { models.clear(); http.dispatcher.executorService.shutdownNow(); http.connectionPool.evictAll() }

    @Test fun clickLocksSynchronouslyAndPostsOneRememberingChoice() {
        val response = CompletableDeferred<SecurityHoldResult>()
        val calls = mutableListOf<Triple<String, Boolean, Boolean?>>()
        val requests = mutableListOf<SecurityHoldRequest>()
        val model = model(write = { id, request ->
            calls += Triple(id, request.send, request.remember)
            requests += request
            withTimeout(2_000) { response.await() }
        })
        model.decideHeld("h", true)
        assertEquals("processing", model.ui.value.security.items.getValue("h").displayStatus)
        model.decideHeld("h", true)
        model.decideHeld("h", false)
        drain()
        assertEquals(listOf(Triple("h", true, true)), calls)
        assertEquals(1, requests.single().expectedRevision)
        assertEquals(requests.single().submissionId, java.util.UUID.fromString(requests.single().submissionId).toString())
        response.complete(SecurityHoldResult(200, hold(3, "sent").copy(remembered = true))); drain()
        assertEquals("sent", model.ui.value.security.items.getValue("h").status)
        assertEquals(true, model.ui.value.security.items.getValue("h").remembered)
    }

    @Test fun wildcardStateResolvesSameChatAndInboxIdentityBeforeConversationFilter() {
        val model = model()
        model.handleEnvelope(parseEnvelope("""{"type":"security-check.state","conv":"*","data":{"id":"h","conv":"main","revision":3,"status":"sent","remembered":true}}""")!!)
        assertEquals("sent", model.ui.value.security.items.getValue("h").status)
        assertEquals("h", model.ui.value.chat.items.filterIsInstance<ChatItem.Held>().single().key)
        assertEquals("sent", model.ui.value.chat.items.filterIsInstance<ChatItem.Held>().single().resolved)
        assertEquals(0, model.ui.value.security.badge)
        model.handleEnvelope(parseEnvelope("""{"type":"decision.updated","conv":"*","data":{"decision":{"id":"other","revision":2,"payload":{"kind":"security-check","heldId":"other"},"status":"needs_review","security":{"id":"other","revision":2,"conv":"work","status":"failed","remembered":true}}}}""")!!)
        assertEquals("failed", model.ui.value.security.items.getValue("other").status)
        assertEquals(true, model.ui.value.security.items.getValue("other").remembered)
    }

    @Test fun realWildcardLegacyResolutionReconcilesWithoutPostingAgain() {
        var reads = 0
        var writes = 0
        val details = mutableListOf<String>()
        val model = model(read = { reads++; SecurityHoldsPage() },
            detail = { details += it; hold(3, "cancelled") },
            write = { _, _ -> writes++; error("unexpected write") })
        model.handleEnvelope(parseEnvelope("""{"type":"security-check.resolved","conv":"*","data":{"id":"h","outcome":"dropped"}}""")!!)
        drain()
        assertEquals(1, reads)
        assertEquals(0, writes)
        assertEquals(listOf("h"), details)
        assertEquals("cancelled", model.ui.value.security.items.getValue("h").status)
    }

    @Test fun newerEventWinsAgainstLateHttpFailureAndNoRawErrorIsShown() {
        val pending = CompletableDeferred<SecurityHoldResult>()
        val model = model(write = { _, _ -> withTimeout(2_000) { pending.await() } })
        model.decideHeld("h", true); drain()
        model.handleEnvelope(parseEnvelope("""{"type":"security-check.state","conv":"*","data":{"id":"h","revision":4,"status":"sent","remembered":true}}""")!!)
        pending.complete(SecurityHoldResult(503, hold(2, "failed"))); drain()
        assertEquals("sent", model.ui.value.security.items.getValue("h").status)
        assertNull(model.ui.value.notice)
    }

    @Test fun reconnectRecoversReceiptWithoutResendingUnknownRequest() {
        var writes = 0
        val model = model(read = { SecurityHoldsPage() }, detail = { hold(3, "sent") },
            write = { _, _ -> writes++; throw IOException("fixture") })
        model.decideHeld("h", true); drain()
        assertEquals("unconfirmed", model.ui.value.security.items.getValue("h").displayStatus)
        model.decideHeld("h", false)
        model.onSocketState(GatewaySocket.State.CLOSED)
        model.onSocketState(GatewaySocket.State.OPEN); drain()
        assertEquals(1, writes)
        assertEquals("sent", model.ui.value.security.items.getValue("h").status)
    }

    @Test fun blocked422KeepsQuestionRevisionAndResponseWhileAddingAnswerHold() {
        val d = DecisionInfo("question", 1, method = "input", allowedActions = listOf("answer"), bindingState = "live")
        val request = DecisionAnswerRequest(1, "submission", "answer", DecisionResponse.Value("fixture draft"))
        val blocked = interpretAnswer(422, GatewayJson.parseToJsonElement(
            """{"error":"security_check_blocked","held":{"id":"answer-h","conv":"work","source":"answer","originalDecisionId":"question"}}""") as JsonObject)
        var answers = 0
        val model = model(state = initial().copy(inbox = InboxState().applyDecision(d)), answer = { _, _ -> answers++; blocked })
        model.submitDecision(d.id, request); drain()
        assertEquals(1, answers)
        assertEquals(d, model.ui.value.inbox.decision(d.id))
        assertEquals(request.response, model.ui.value.inbox.drafts.getValue(d.id).response)
        assertEquals("answer-h", model.ui.value.security.items.getValue("answer-h").id)
        assertTrue(model.ui.value.chat.items.any { it.key == "answer-h" })
    }

    @Test fun oldNonCancellableApprovalCannotPopulateNewGateway() {
        val pending = CompletableDeferred<SecurityHoldResult>()
        val model = model(write = { _, _ -> withContext(NonCancellable) { withTimeout(2_000) { pending.await() } } })
        model.decideHeld("h", true); drain()
        model.selectGateway(b.gatewayId); drain()
        pending.complete(SecurityHoldResult(200, hold(3, "sent"))); drain()
        assertEquals(b.gatewayId, model.ui.value.activeGateway)
        assertTrue(model.ui.value.security.items.isEmpty())
        assertTrue(model.ui.value.chat.items.none { it is ChatItem.Held })
    }

    @Test fun clearLocksSynchronouslyAndLostResponseReconcilesWithGetNotDeleteRetry() {
        val pending = CompletableDeferred<Unit>()
        var reads = 0
        val removals = mutableListOf<Pair<String?, Int>>()
        val model = model(state = initial().copy(allowedValues = SecurityAllowedValues(open = true, revision = 7)),
            allowed = { reads++; SecurityAllowedPage(8, emptyList()) },
            remove = { id, revision -> removals += id to revision; withTimeout(2_000) { pending.await() }; throw IOException("fixture") })
        model.removeAllowedValue(null)
        assertTrue(model.ui.value.allowedValues.busy)
        model.removeAllowedValue(null); drain()
        assertEquals(listOf(null to 7), removals)
        pending.complete(Unit); drain()
        assertEquals(1, reads)
        assertEquals(8, model.ui.value.allowedValues.revision)
        assertFalse(model.ui.value.allowedValues.busy)
    }

    @Test fun allowedReadFailurePreservesValuesAndOffersRetryWithoutExposingException() {
        val value = SecurityAllowedValue("v", "fixture", "fixture", "fixture", "", SecurityApprovedBy("web"), "h")
        var reads = 0
        val model = model(state = initial().copy(allowedValues = SecurityAllowedValues(values = listOf(value))),
            allowed = { if (reads++ == 0) throw IOException("exception-sentinel") else SecurityAllowedPage(1, emptyList()) })
        model.openAllowedValues(); drain()
        assertEquals(listOf(value), model.ui.value.allowedValues.values)
        assertNotNull(model.ui.value.allowedValues.error)
        assertFalse(model.ui.value.allowedValues.error!!.contains("exception-sentinel"))
        model.reloadAllowedValues(); drain()
        assertTrue(model.ui.value.allowedValues.values.isEmpty())
        assertNull(model.ui.value.allowedValues.error)
    }

    @Test fun baselineLoadsAndDeletionUsesDisplayedRevisionThenRefreshesWithoutRetry() {
        val term = SecurityBaselineTerm("term-id", "synthetic-term", "")
        val pending = CompletableDeferred<Unit>()
        val removals = mutableListOf<Pair<String, Int>>()
        var reads = 0
        val model = model(
            baseline = { reads++; SecurityBaselinePage(if (reads == 1) 7 else 8, if (reads == 1) listOf(term) else emptyList()) },
            removeTerm = { id, revision -> removals += id to revision; withTimeout(2_000) { pending.await() } },
        )
        model.openAllowedValues(); drain()
        assertEquals(listOf(term), model.ui.value.securityBaseline.terms)
        model.removeSecurityBaselineTerm(term.id)
        assertTrue(model.ui.value.securityBaseline.busy)
        model.removeSecurityBaselineTerm(term.id); drain()
        assertEquals(listOf(term.id to 7), removals)
        assertEquals(listOf(term), model.ui.value.securityBaseline.terms)
        pending.complete(Unit); drain()
        assertEquals(2, reads)
        assertEquals(8, model.ui.value.securityBaseline.revision)
        assertTrue(model.ui.value.securityBaseline.terms.isEmpty())
        assertFalse(model.ui.value.securityBaseline.busy)
    }

    @Test fun baselineNetworkFailuresKeepTermsShowSafeErrorAndRequireExplicitRefresh() {
        val term = SecurityBaselineTerm("term-id", "synthetic-term", "")
        var failRead = true
        var writes = 0
        val model = model(state = initial().copy(securityBaseline = SecurityBaseline(revision = 7, terms = listOf(term))),
            baseline = { if (failRead) throw IOException("exception-sentinel") else SecurityBaselinePage(8, emptyList()) },
            removeTerm = { _, _ -> writes++; throw IOException("exception-sentinel") })
        model.openAllowedValues(); drain()
        assertEquals(listOf(term), model.ui.value.securityBaseline.terms)
        assertNotNull(model.ui.value.securityBaseline.error)
        assertFalse(model.ui.value.securityBaseline.error!!.contains("exception-sentinel"))
        model.removeSecurityBaselineTerm(term.id)
        assertEquals(0, writes)
        failRead = false
        model.reloadSecurityBaseline(); drain()
        assertNull(model.ui.value.securityBaseline.error)
        assertTrue(model.ui.value.securityBaseline.terms.isEmpty())
    }

    @Test fun baselineDeleteNetworkFailureRetainsListAndDoesNotRetryDestructiveRequest() {
        val term = SecurityBaselineTerm("term-id", "synthetic-term", "")
        var writes = 0
        val model = model(state = initial().copy(securityBaseline = SecurityBaseline(revision = 7, terms = listOf(term))),
            removeTerm = { _, _ -> writes++; throw IOException("exception-sentinel") })
        model.removeSecurityBaselineTerm(term.id); drain()
        assertEquals(listOf(term), model.ui.value.securityBaseline.terms)
        assertFalse(model.ui.value.securityBaseline.busy)
        assertNotNull(model.ui.value.securityBaseline.error)
        assertFalse(model.ui.value.securityBaseline.error!!.contains("exception-sentinel"))
        model.removeSecurityBaselineTerm(term.id); drain()
        assertEquals(1, writes)
    }

    @Test fun lateBaselineReadCannotExposePreviousGatewaysTerms() {
        val pending = CompletableDeferred<SecurityBaselinePage>()
        val model = model(baseline = { withContext(NonCancellable) { withTimeout(2_000) { pending.await() } } })
        model.openAllowedValues(); drain()
        model.selectGateway(b.gatewayId); drain()
        pending.complete(SecurityBaselinePage(7, listOf(SecurityBaselineTerm("term-id", "synthetic-term", "")))); drain()
        assertTrue(model.ui.value.securityBaseline.terms.isEmpty())
        assertEquals(0, model.ui.value.securityBaseline.revision)
    }
}

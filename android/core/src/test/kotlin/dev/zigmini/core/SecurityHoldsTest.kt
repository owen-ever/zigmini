package dev.zigmini.core

import kotlinx.serialization.json.JsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SecurityHoldsTest {
    private fun hold(id: String = "h", revision: Int = 1, status: String = "pending") = SecurityHold(
        id, revision, status = status, occurrences = listOf(SecurityOccurrence(value = "cut", canonicalValue = listOf("fixture", "complete").joinToString("-"))),
    )
    private fun state() = SecurityHolds(rememberSupported = true).apply(hold())

    @Test fun localSlotLocksBothChoicesBeforeAnyRequestStarts() {
        val started = state().begin("h", true, true)!!
        assertNull(started.begin("h", false, true))
        assertNull(started.begin("h", true, true))
        assertEquals("processing", started.items.getValue("h").displayStatus)
    }

    @Test fun higherEventWinsOverAnOlderHttpResponse() {
        val next = state().begin("h", true, true)!!.apply(hold(revision = 3, status = "sent"))
            .settle("h", SecurityHoldResult(202, hold(revision = 2, status = "processing")))
        assertEquals("sent", next.items.getValue("h").status)
        assertTrue(next.items.getValue("h").occurrences.isEmpty())
    }

    @Test fun equalOpaqueStatePreservesCanonicalDetailAndDoesNotUnlockHttp() {
        val next = state().begin("h", true, true)!!.apply(hold().copy(occurrences = emptyList()))
        assertEquals(state().items.getValue("h").occurrences, next.items.getValue("h").occurrences)
        assertFalse(next.items.getValue("h").canChoose)
        assertFalse(next.withPage(SecurityHoldsPage(listOf(hold()))).items.getValue("h").canChoose)
    }

    @Test fun missingAndNotFoundNeverClaimCancellationOrAllowResend() {
        val next = state().begin("h", true, true)!!.settle("h", SecurityHoldResult(404, null))
            .withPage(SecurityHoldsPage())
        assertEquals("unconfirmed", next.items.getValue("h").displayStatus)
        assertNull(next.items.getValue("h").remembered)
        assertNull(next.begin("h", true, true))
    }

    @Test fun explicitRefreshOfPendingCanReleaseLocalUncertainty() {
        val unknown = state().begin("h", true, true)!!.settle("h", null)
        val refreshed = unknown.withPage(SecurityHoldsPage(listOf(hold())))
        assertTrue(refreshed.items.getValue("h").canChoose)
    }

    @Test fun receiptsRecoverResultsAndHiddenTerminalsStayHidden() {
        val sent = hold(revision = 4, status = "sent").copy(remembered = true)
        val next = state().apply(sent, reconcile = true).hide("h").withPage(SecurityHoldsPage())
            .apply(sent, reconcile = true)
        assertTrue(next.sorted.isEmpty())
        assertEquals(true, next.items.getValue("h").remembered)
        assertEquals(0, next.badge)
        assertEquals("sent", next.withPage(SecurityHoldsPage()).items.getValue("h").status)
    }

    @Test fun globalInboxKeepsOtherConversationsAndChatUsesSameIdentity() {
        val next = state().apply(hold("other").copy(conv = "work"))
            .apply(hold("answer").copy(conv = "work", source = "answer"))
        assertEquals(3, next.badge)
        val chat = next.syncChat(next.syncChat(ChatState()))
        assertEquals(setOf("h", "answer"), chat.items.map { it.key }.toSet())
        assertEquals(2, chat.items.size)
        assertEquals(state().items.getValue("h").occurrences.single().canonicalValue, (chat.items.first() as ChatItem.Held).values.single().value)
        val baseline = mapOf("h" to 1)
        val lateSnapshot = next.withPage(SecurityHoldsPage(listOf(hold())), baseline)
        assertTrue(lateSnapshot.items.getValue("other").canChoose)
        assertTrue(lateSnapshot.items.getValue("answer").canChoose)
        val updated = state().apply(hold(revision = 2))
        assertTrue(updated.withPage(SecurityHoldsPage(), baseline).items.getValue("h").canChoose)
    }

    @Test fun blockedAnswerRetainsOriginalDecisionAndItsResponseDraft() {
        val d = DecisionInfo("question", 1, method = "input", allowedActions = listOf("answer"), bindingState = "live")
        val request = DecisionAnswerRequest(1, "submission", "answer", DecisionResponse.Value("fixture draft"))
        val initial = InboxState().applyDecision(d)
        val submitted = initial.begin(d, d.originalActionId, SubmitVia.Http)!!.remember(d.id, request)
        val result = interpretAnswer(422, GatewayJson.parseToJsonElement("""{"error":"security_check_blocked","held":{"id":"held","source":"answer","originalDecisionId":"question"}}""") as JsonObject)
        assertIs<DecisionAnswerResult.Blocked>(result)
        val next = submitted.settle(d.id, result)
        assertEquals(d, next.decision(d.id))
        assertEquals(request.response, next.drafts.getValue(d.id).response)
        assertFalse(next.isSubmitting(d))
    }

    @Test fun failedPersistenceAndUnknownDispatchKeepRememberingSeparate() {
        val failed = state().settle("h", SecurityHoldResult(503, hold(revision = 2, status = "failed").copy(errorCode = "allowlist_persist_failed")))
        assertEquals(false, failed.items.getValue("h").remembered)
        val unknown = state().settle("h", SecurityHoldResult(502, hold(revision = 3, status = "unconfirmed").copy(remembered = true)))
        assertEquals(true, unknown.items.getValue("h").remembered)
        assertFalse(unknown.items.getValue("h").canChoose)
        val pendingError = state().begin("h", true, true)!!.settle("h", SecurityHoldResult(503, hold()))
        assertEquals("unconfirmed", pendingError.items.getValue("h").displayStatus)
        assertNull(pendingError.items.getValue("h").remembered)
        assertFalse(pendingError.items.getValue("h").canChoose)
    }

    @Test fun legacyDetailsAndOfflineCannotApproveButCanCancelOnline() {
        val legacy = SecurityHolds().apply(hold().copy(occurrences = listOf(SecurityOccurrence(value = "incomplete"))))
        assertNull(legacy.begin("h", true, true))
        assertNull(legacy.begin("h", false, false))
        assertTrue(legacy.begin("h", false, true) != null)
    }

    @Test fun staleAllowedListCannotRestoreRemovedEntries() {
        val value = SecurityAllowedValue("v", "fixture", "fixture", "fixture", "", SecurityApprovedBy("android"), "h")
        val next = SecurityAllowedValues().apply(SecurityAllowedPage(4, emptyList()))
            .apply(SecurityAllowedPage(3, listOf(value)))
        assertEquals(4, next.revision)
        assertTrue(next.values.isEmpty())
    }

    @Test fun genericSecurityRowCannotUseNativeAnswerOrDismiss() {
        val d = DecisionInfo("h", 1, payload = GatewayJson.parseToJsonElement("""{"kind":"security-check","heldId":"h"}"""), allowedActions = listOf("answer"))
        assertNull(d.view().mode)
        assertFalse(d.canDismiss)
    }
}

package dev.zigmini.core

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun payloadOf(options: List<String>) = buildJsonObject {
    put("title", "T")
    put("options", JsonArray(options.map { JsonPrimitive(it) }))
}

private fun decision(
    id: String,
    revision: Int,
    status: String = "pending",
    binding: String = "live",
    allowed: List<String> = listOf("answer"),
    createdAt: String = "2026-09-30T03:00:00.000Z",
    permission: Boolean = false,
    legacy: String? = "card-$id",
    options: List<String> = listOf("A", "B"),
    work: DecisionWork? = null,
) = DecisionInfo(
    id = id,
    revision = revision,
    scope = "conv:main",
    sourceRequestId = "src-$id",
    legacyActionId = legacy,
    method = "select",
    permission = permission,
    payload = payloadOf(options),
    bindingState = binding,
    status = status,
    createdAt = createdAt,
    work = work,
    allowedActions = allowed,
)

private fun page(vararg decisions: DecisionInfo, counters: DecisionCounters = DecisionCounters(pending = decisions.size), next: String? = null) =
    DecisionsPage(decisions.toList(), counters, next)

class DecisionStateTest {
    @Test
    fun aToolGrantAnswerReadsBackOnlyWithAKnownChoice() {
        val allow = buildJsonObject { put("toolGrant", buildJsonObject { put("choice", "allow"); put("proposalDigest", "d") }) }
        assertEquals(DecisionResponse.ToolGrant(true, "d"), responseOf(allow))
        assertEquals(allow, DecisionResponse.ToolGrant(true, "d").toJson())
        assertNull(responseOf(buildJsonObject { put("toolGrant", buildJsonObject { put("choice", "maybe"); put("proposalDigest", "d") }) }))
        assertEquals(DecisionResponse.Confirmed(true), responseOf(buildJsonObject { put("confirmed", true) }))
        assertFalse(decision("x", 1).asActionRequest().accepts(DecisionResponse.ToolGrant(true, "d")))
    }
    @Test
    fun decisionsParseTheGatewayShape() {
        val body = """{"decisions":[{"id":"d1","revision":3,"ownerConv":"main","scope":"work:w1","workId":"w1",
            "sourceSessionPath":"/s/w1.jsonl","sourceRequestId":"r1","sourceCommandSeq":2,"legacyActionId":"a1","method":"question",
            "permission":false,"required":true,"payload":{"title":"범위","detail":"","options":[],"questions":[{"id":"scope","header":"범위",
            "question":"어디까지?","options":[{"label":"MVP"},{"label":"전체","description":"끝까지"}],"multiSelect":false,"required":false}],
            "toolCallId":"call_1"},"bindingState":"expired","deadlineAt":1790739729374,"status":"needs_review","submissionId":null,
            "submissionRevision":null,"submissionMode":null,"answer":null,"commandId":null,"answerRoute":null,"supersededBy":null,
            "reason":"timeout","createdAt":"2026-09-30T03:42:09.307Z","updatedAt":"2026-09-30T03:43:09.307Z",
            "work":{"id":"w1","title":"로그인 리팩터링","status":"waiting_input","statusReason":null},"allowedActions":["resume","recheck"]}],
            "counters":{"pending":2,"submitted":1,"needsReview":1,"unresolved":4,"required":4},"nextCursor":"next-1"}"""
        val page = GatewayJson.decodeFromString(DecisionsPage.serializer(), body)
        val d = page.decisions.single()
        assertEquals(3, d.revision)
        assertEquals("needs_review", d.status)
        assertEquals(DecisionWork("w1", "로그인 리팩터링", "waiting_input"), d.work)
        assertEquals("a1", d.originalActionId)
        assertEquals("work:w1::r1", d.copy(legacyActionId = null).originalActionId)
        assertNull(responseOf(d.answer))
        val card = d.asActionRequest()
        assertEquals(listOf("d1", "a1", "question", "범위"), listOf(card.decisionId, card.actionId, card.method, card.title))
        assertEquals(1790739729374, card.deadlineAt)
        val question = card.questions.single()
        assertEquals(listOf("MVP", "전체"), question.options.map { it.label })
        assertFalse(question.required)
        assertEquals(DecisionCounters(pending = 2, submitted = 1, needsReview = 1, unresolved = 4, required = 4), page.counters)
        assertEquals(3, page.counters.badge)
        assertEquals("next-1", page.nextCursor)

        val update = parseEnvelope(
            """{"v":1,"id":"e1","ts":"t","conv":"main","type":"decision.updated","data":{"decision":{"id":"d1","revision":4,"status":"submitted",
            "allowedActions":[]},"counters":{"pending":1,"submitted":2,"needsReview":1,"unresolved":4,"required":4}}}""",
        )!!.decisionUpdate()!!
        assertEquals(4, update.decision.revision)
        assertEquals(2, update.counters?.submitted)
        assertNull(parseEnvelope("""{"type":"notice","conv":"main","data":{"message":"x"}}""")!!.decisionUpdate())
        val conflict = parseEnvelope("""{"type":"error","conv":"main","data":{"message":"decision_conflict","actionId":"a1","decision":{"id":"d1","revision":5}}}""")!!
        assertEquals(5, conflict.errorDecision()?.revision)
        assertNull(parseEnvelope("""{"type":"error","conv":"main","data":{"message":"approval_not_pending","actionId":"a1"}}""")!!.errorDecision())
    }

    @Test
    fun onlyNewerRevisionsApplyAndResolvedDecisionsLeaveTheListButKeepTheirRevision() {
        val d = decision("d", 2)
        var s = InboxState().applyDecision(d)
        assertEquals(listOf("d"), s.sorted.map { it.id })
        // reversed delivery: the delivered revision 4 arrives before the submitted revision 3
        s = s.applyUpdate(DecisionUpdate(d.copy(revision = 4, status = "delivered"), DecisionCounters(pending = 0)))
        s = s.applyUpdate(DecisionUpdate(d.copy(revision = 3, status = "submitted"), DecisionCounters(submitted = 1)))
        assertTrue(s.items.isEmpty())
        assertEquals(4, s.revisions["d"])
        assertEquals(DecisionCounters(pending = 0), s.counters)
        // a stale copy of a listed decision is ignored as well
        val e = decision("e", 5)
        s = s.applyDecision(e).applyDecision(e.copy(revision = 4, status = "submitted"))
        assertEquals(e, s.items["e"])
    }

    @Test
    fun aReconnectSnapshotReplacesTheListYetKeepsWhatNewerEventsShowed() {
        val kept = decision("kept", 1, createdAt = "2026-09-30T03:01:00.000Z")
        val gone = decision("gone", 1, createdAt = "2026-09-30T03:02:00.000Z")
        val answered = decision("answered", 5, createdAt = "2026-09-30T03:03:00.000Z")
        var s = InboxState().withPage(page(kept, gone, answered), reset = true)
        s = s.remember("gone", DecisionAnswerRequest(1, "sub-gone", "answer", DecisionResponse.Value("A")))
        // reconnect: a snapshot is requested and two events overtake it
        s = s.snapshotRequested()
        s = s.applyUpdate(DecisionUpdate(answered.copy(revision = 6, status = "delivered"), DecisionCounters(pending = 2)))
        val fresh = decision("fresh", 1, createdAt = "2026-09-30T03:04:00.000Z")
        s = s.applyUpdate(DecisionUpdate(fresh, DecisionCounters(pending = 3)))
        // the snapshot predates both events; `gone` was resolved while the app was offline
        s = s.withPage(page(kept, answered, counters = DecisionCounters(pending = 2)), reset = true)
        assertEquals(listOf("fresh", "kept"), s.sorted.map { it.id })
        assertEquals(DecisionCounters(pending = 3), s.counters)
        assertTrue(s.drafts.isEmpty())
        assertNull(s.touched)
        // a later snapshot that is current is taken as it is
        s = s.snapshotRequested().withPage(page(fresh, kept, counters = DecisionCounters(pending = 2)), reset = true)
        assertEquals(DecisionCounters(pending = 2), s.counters)
        assertEquals(listOf("fresh", "kept"), s.sorted.map { it.id })
        assertTrue(s.loaded)
    }

    @Test
    fun moreAppendsTheNextPageInServerOrderAndTheBadgeFollowsTheServerCounters() {
        var s = InboxState().withPage(page(decision("b", 1, createdAt = "2026-09-30T03:05:00.000Z"), counters = DecisionCounters(pending = 3), next = "c1"), reset = true)
        assertEquals("c1", s.nextCursor)
        s = s.withPage(
            page(decision("a", 1, createdAt = "2026-09-30T03:01:00.000Z"), decision("c", 1, createdAt = "2026-09-30T03:05:00.000Z"), counters = DecisionCounters(pending = 3)),
            reset = false,
        )
        assertEquals(listOf("c", "b", "a"), s.sorted.map { it.id })
        assertNull(s.nextCursor)
        assertEquals(3, s.badge)
        assertEquals(0, InboxState().badge)
        assertEquals(3, DecisionCounters(pending = 1, submitted = 5, needsReview = 2).badge)
    }

    @Test
    fun presentationFollowsAllowedActionsAndNeverOffersAnExpiredApprovalAgain() {
        assertEquals(DecisionView(DecisionKind.Live, "answer", recheck = false), decision("l", 1).view())
        assertEquals(DecisionKind.Live, decision("lp", 1, permission = true).view().kind)
        assertEquals(DecisionView(DecisionKind.Resume, "resume", recheck = true), decision("r", 1, binding = "expired", allowed = listOf("resume", "recheck")).view())
        val approval = decision("p", 1, binding = "expired", permission = true, allowed = listOf("request_permission", "recheck"))
        assertEquals(DecisionView(DecisionKind.Permission, "request_permission", recheck = true), approval.view())
        assertFalse(approval.view().form)
        // even a stale copy listing answer or resume offers an expired permission only a fresh request
        assertEquals(DecisionKind.Permission, approval.copy(allowedActions = listOf("answer", "resume", "request_permission")).view().kind)
        assertEquals(
            DecisionView(DecisionKind.Recheck, "recheck", recheck = false),
            decision("u", 1, status = "needs_review", binding = "unknown", allowed = listOf("recheck")).view(),
        )
        assertEquals(DecisionView(DecisionKind.Submitted, null, recheck = false), decision("s", 2, status = "submitted", allowed = emptyList()).view())
        val finished = decision("t", 3, binding = "expired", allowed = emptyList(), work = DecisionWork("w", "문서", "completed"))
        assertEquals(DecisionView(DecisionKind.Terminal, null, recheck = false), finished.view())
        assertTrue(finished.work!!.finished)
    }

    @Test
    fun theChatCardAndTheInboxShareOneSubmissionSlotPerDecision() {
        val d = decision("d", 3, legacy = "a1")
        var s = InboxState().applyDecision(d).bindDisplayedCards(listOf(d.asActionRequest()))
        assertEquals(CardGate.Open, s.cardGate("a1"))
        s = s.begin(d, "a1", SubmitVia.Socket)!!
        assertNull(s.begin(d, d.originalActionId, SubmitVia.Http))
        assertEquals(CardGate.Busy, s.cardGate("a1"))
        // a newer decision is the socket answer's receipt
        s = s.applyUpdate(DecisionUpdate(d.copy(revision = 4, status = "submitted", allowedActions = emptyList()), null))
        assertTrue(s.inflight.isEmpty())
        assertEquals(CardGate.Elsewhere(DecisionKind.Submitted), s.cardGate("a1"))

        // a card whose decision is not loaded yet holds an action slot that the decision shares once loaded
        val late = decision("d9", 1, legacy = "a9")
        var t = InboxState().begin(null, "a9", SubmitVia.Socket)!!
        assertEquals(CardGate.Busy, t.cardGate("a9"))
        t = t.applyDecision(late)
        assertTrue(t.isSubmitting(late))
        assertNull(t.begin(late, late.originalActionId, SubmitVia.Http))
        // a socket error frees it; the latest decision the gateway sent replaces ours
        t = t.releaseAction("a9", late.copy(revision = 2, bindingState = "expired", allowedActions = listOf("resume", "recheck")))
        assertFalse(t.isSubmitting(late))
        assertEquals(CardGate.Elsewhere(DecisionKind.Resume), t.cardGate("a9"))

        // a reconnect drops socket slots (the snapshot shows their outcome) but not HTTP ones
        val u = InboxState().applyDecision(d).begin(d, "a1", SubmitVia.Http)!!.begin(null, "a2", SubmitVia.Socket)!!.dropSocketSubmissions()
        assertEquals(mapOf("d" to SubmitVia.Http), u.inflight)
    }

    @Test
    fun aSocketConflictKeepsItsSubmittedDraftForExplicitReconfirmation() {
        val shown = decision("d", 2, legacy = "a1", options = listOf("main", "release"))
        val request = DecisionAnswerRequest(2, "sub-1", "answer", DecisionResponse.Value("release"))
        var state = InboxState().applyDecision(shown)
            .begin(shown, shown.originalActionId, SubmitVia.Socket)!!
            .remember(shown.id, request)

        val latest = shown.copy(revision = 3, payload = payloadOf(listOf("main", "release", "hotfix")))
        state = state.conflictAction(shown.originalActionId, latest)

        assertEquals(DecisionDraft(2, "answer", DecisionResponse.Value("release"), "sub-1"), state.references[shown.id])
        assertEquals(CardGate.Elsewhere(DecisionKind.Live), state.cardGate(shown.originalActionId))
    }

    @Test
    fun anHttpSubmissionKeepsItsChatCardLockedAcrossAValidFirstPageReset() {
        val target = decision("old", 1, legacy = "old-card", createdAt = "2026-09-29T00:00:00.000Z")
        val firstPage = (1..INBOX_PAGE).map { i ->
            decision("new-$i", 1, createdAt = "2026-09-30T${i.toString().padStart(2, '0')}:00:00.000Z")
        }
        var state = InboxState().withPage(
            DecisionsPage(firstPage, DecisionCounters(pending = INBOX_PAGE + 1), nextCursor = "page-2"),
            reset = true,
        ).withPage(
            DecisionsPage(listOf(target), DecisionCounters(pending = INBOX_PAGE + 1)),
            reset = false,
        )
        state = state.begin(target, target.originalActionId, SubmitVia.Http)!!
        assertEquals(CardGate.Busy, state.cardGate(target.originalActionId))

        state = state.snapshotRequested().withPage(
            DecisionsPage(firstPage, DecisionCounters(pending = INBOX_PAGE + 1), nextCursor = "page-2"),
            reset = true,
        )

        assertEquals(CardGate.Busy, state.cardGate(target.originalActionId))
        assertNull(state.begin(null, target.originalActionId, SubmitVia.Socket))
    }

    @Test
    fun countersConvergeAcrossSameRevisionEventsAndOvertakenPagedSnapshots() {
        val answered = decision("answered", 2)
        val request = DecisionAnswerRequest(2, "sub-1", "answer", DecisionResponse.Value("A"))
        var state = InboxState().withPage(
            page(answered, counters = DecisionCounters(pending = 1, unresolved = 1)),
            reset = true,
        ).begin(answered, answered.originalActionId, SubmitVia.Http)!!.remember(answered.id, request)
        state = state.settle(
            answered.id,
            DecisionAnswerResult.Accepted(answered.copy(revision = 3, status = "submitted", allowedActions = emptyList())),
        )
        state = state.applyUpdate(
            DecisionUpdate(
                answered.copy(revision = 3, status = "submitted", allowedActions = emptyList()),
                DecisionCounters(submitted = 1, unresolved = 1),
            ),
        )
        assertEquals(DecisionCounters(submitted = 1, unresolved = 1), state.counters)
        assertEquals(0, state.badge)

        val target = decision("old", 1, createdAt = "2026-09-29T00:00:00.000Z")
        val firstPage = (1..INBOX_PAGE).map { i ->
            decision("new-$i", 1, createdAt = "2026-09-30T${i.toString().padStart(2, '0')}:00:00.000Z")
        }
        state = InboxState().withPage(
            DecisionsPage(firstPage, DecisionCounters(pending = INBOX_PAGE + 1), nextCursor = "page-2"),
            reset = true,
        ).withPage(
            DecisionsPage(listOf(target), DecisionCounters(pending = INBOX_PAGE + 1)),
            reset = false,
        ).snapshotRequested()
        state = state.applyUpdate(
            DecisionUpdate(target.copy(revision = 2, status = "delivered"), DecisionCounters(pending = INBOX_PAGE)),
        )
        state = state.withPage(
            DecisionsPage(firstPage, DecisionCounters(pending = INBOX_PAGE + 1), nextCursor = "page-2"),
            reset = true,
        )
        assertEquals(DecisionCounters(pending = INBOX_PAGE), state.counters)
        assertEquals(INBOX_PAGE, state.badge)
    }

    @Test
    fun identicalRetriesKeepTheSubmissionIdAndAConflictKeepsTheDraftOnlyAsReference() {
        val d = decision("d", 2)
        var ids = 0
        val newId = { "id-${++ids}" }
        var s = InboxState().applyDecision(d)
        val first = assertNotNull(s.requestFor(d, "answer", DecisionResponse.Value("B"), newId))
        assertEquals(DecisionAnswerRequest(2, "id-1", "answer", DecisionResponse.Value("B")), first)
        s = s.begin(d, d.originalActionId, SubmitVia.Http)!!.remember("d", first)

        // No reply: a different answer cannot replace the uncertain request without explicit review.
        s = s.settle("d", null)
        assertEquals(DecisionFailure.NoReply, s.failures["d"])
        assertTrue(s.inflight.isEmpty())
        assertEquals("id-1", assertNotNull(s.requestFor(d, "answer", DecisionResponse.Value("B"), newId)).submissionId)
        assertNull(s.requestFor(d, "answer", DecisionResponse.Value("A"), newId))

        // 503: still the same id for the same answer
        s = s.begin(d, d.originalActionId, SubmitVia.Http)!!.remember("d", first).settle("d", DecisionAnswerResult.Unavailable(503, "decision_unavailable"))
        assertEquals(DecisionFailure.Unavailable(503, "decision_unavailable"), s.failures["d"])
        assertEquals("id-1", assertNotNull(s.requestFor(d, "answer", DecisionResponse.Value("B"), newId)).submissionId)

        // 409: the latest decision replaces ours; the lost draft stays for reference until the user reconfirms
        val latest = d.copy(revision = 3, payload = payloadOf(listOf("A", "B", "C")))
        s = s.begin(d, d.originalActionId, SubmitVia.Http)!!.remember("d", first).settle("d", DecisionAnswerResult.Conflict("decision_conflict", latest))
        assertEquals(latest, s.items["d"])
        assertEquals(DecisionDraft(2, "answer", DecisionResponse.Value("B"), "id-1"), s.references["d"])
        assertEquals(CardGate.Elsewhere(DecisionKind.Live), s.cardGate(d.originalActionId))
        s = s.confirmLatest("d")
        val again = assertNotNull(s.requestFor(latest, "answer", DecisionResponse.Value("B"), newId))
        assertEquals(DecisionAnswerRequest(3, "id-2", "answer", DecisionResponse.Value("B")), again)

        // a conflict whose latest decision is already resolved leaves nothing to reconfirm
        val other = decision("o", 1)
        var o = InboxState().applyDecision(other)
        o = o.remember("o", assertNotNull(o.requestFor(other, "answer", DecisionResponse.Value("A"), newId)))
            .settle("o", DecisionAnswerResult.Conflict("decision_conflict", other.copy(revision = 2, status = "delivered")))
        assertTrue(o.items.isEmpty() && o.references.isEmpty())

        // 400 drops the draft, so the next try is a new submission; 404 forgets the decision
        s = s.begin(latest, latest.originalActionId, SubmitVia.Http)!!.remember("d", again)
            .settle("d", DecisionAnswerResult.Rejected("invalid_decision_answer", null))
        assertEquals(DecisionFailure.Rejected("invalid_decision_answer"), s.failures["d"])
        assertFalse("d" in s.drafts)
        assertNotEquals(again.submissionId, assertNotNull(s.requestFor(latest, "answer", DecisionResponse.Value("B"), newId)).submissionId)
        s = s.settle("d", DecisionAnswerResult.Gone("decision_not_found"))
        assertTrue(s.items.isEmpty())
    }

    @Test
    fun detailCopiesStayCanonicalWithoutJoiningPagedMembership() {
        val detail = decision("detail", 2, binding = "expired", allowed = listOf("resume"), legacy = "card-detail")
        val card = detail.asActionRequest()
        var state = InboxState().withPage(page(counters = DecisionCounters(pending = 7)), reset = true)
            .bindDisplayedCards(listOf(card))

        state = state.applyDetail(detail)
        assertEquals(detail, state.details[detail.id])
        assertFalse(detail.id in state.items)
        assertEquals(DecisionCounters(pending = 7), state.counters)
        assertEquals(CardGate.Elsewhere(DecisionKind.Resume), state.cardGate(card))

        state = state.applyDetail(detail.copy(payload = payloadOf(listOf("same-revision-stale"))))
        assertEquals(detail, state.details[detail.id])

        val delivered = detail.copy(revision = 4, status = "delivered", allowedActions = emptyList())
        state = state.applyUpdate(DecisionUpdate(delivered, DecisionCounters(pending = 6)))
        state = state.applyDetail(detail.copy(payload = payloadOf(listOf("stale"))))
        state = state.applyUpdate(DecisionUpdate(detail, DecisionCounters(pending = 99)))
        assertEquals(delivered, state.details[detail.id])
        assertFalse(detail.id in state.items)
        assertEquals(DecisionCounters(pending = 6), state.counters)
        assertEquals(CardGate.Elsewhere(DecisionKind.Terminal), state.cardGate(card))
    }

    @Test
    fun explicitMissingIdentityNeverFallsBackToAnExactAlias() {
        // Given: a different canonical decision matches the explicit card's action alias.
        val other = decision("other", 2)
        val card = other.asActionRequest().copy(decisionId = "required-id")
        val state = InboxState().applyDecision(other)

        // When: the card is bound and resolved.
        val bound = state.bindDisplayedCards(listOf(card))

        // Then: the explicit missing identity stays unloaded and inert.
        assertNull(bound.decisionForCard(card))
        assertEquals(CardGate.Busy, bound.cardGate(card))
        assertEquals(CardGate.Busy, bound.cardGate(card.actionId))
    }

    @Test
    fun ambiguousAliasesNeverPickOrSubmitAnArbitraryDecision() {
        // Given: two decisions expose the same exact legacy alias.
        val a = decision("a", 2, legacy = "shared")
        val b = decision("b", 2, legacy = "shared")
        val state = InboxState().applyDecision(a).applyDecision(b)

        // When: an id-less card tries to bind that alias.
        val bound = state.bindDisplayedCards(listOf(a.asActionRequest().copy(decisionId = null)))

        // Then: it is neither canonically resolved nor eligible for legacy fallback.
        assertNull(bound.decisionForAction("shared"))
        assertEquals(CardGate.Busy, bound.cardGate("shared"))
    }

    @Test
    fun mountedAliasKeepsTerminalIdentityWhenAReplacementReusesItsAlias() {
        // Given: an id-less card is already bound to the original canonical decision.
        val original = decision("old", 2, legacy = "shared")
        val card = original.asActionRequest().copy(decisionId = null)
        val bound = InboxState().applyDecision(original).bindDisplayedCards(listOf(card))
        val terminal = original.copy(revision = 3, status = "closed", supersededBy = "new", allowedActions = emptyList())

        // When: a replacement and a page reset arrive after closure.
        val state = bound.applyDecision(terminal).applyDecision(decision("new", 1, legacy = "shared"))
            .bindDisplayedCards(listOf(card)).withPage(page(), reset = true)

        // Then: the mounted card never retargets or regains legacy authority.
        assertEquals(terminal, state.decisionForCard(card))
        assertEquals(CardGate.Elsewhere(DecisionKind.Terminal), state.cardGate("shared"))
        assertTrue(original.id in state.details)
    }

    @Test
    fun pageResetPrunesOnlyUnreferencedDetailCopies() {
        val mounted = decision("mounted", 2, legacy = "card-mounted")
        val retrying = decision("retrying", 2)
        val referenced = decision("referenced", 2)
        val orphan = decision("orphan", 2)
        val retry = DecisionAnswerRequest(2, "same-id", "resume", DecisionResponse.Value("A"))
        var state = InboxState()
            .applyDetail(mounted)
            .applyDetail(retrying)
            .applyDetail(referenced)
            .applyDetail(orphan)
            .begin(retrying, retrying.originalActionId, SubmitVia.Http)!!
            .remember(retrying.id, retry)
            .remember(referenced.id, retry.copy(submissionId = "lost-id"))
            .settle(
                referenced.id,
                DecisionAnswerResult.Conflict(
                    "decision_conflict",
                    referenced.copy(revision = 3, payload = payloadOf(listOf("A", "C"))),
                ),
            )
            .bindDisplayedCards(listOf(mounted.asActionRequest()))

        state = state.snapshotRequested().withPage(page(counters = DecisionCounters(pending = 4)), reset = true)

        assertEquals(setOf(mounted.id, retrying.id, referenced.id), state.details.keys)
        assertEquals(retry, state.drafts[retrying.id]?.let {
            DecisionAnswerRequest(it.revision, it.submissionId, it.mode, it.response)
        })
        assertTrue(referenced.id in state.references)
        assertFalse(orphan.id in state.details)
    }

    @Test
    fun prunedDetailReturnsAtRetainedRevisionWithoutChangingCountersOrMembership() {
        // Given: pruning retained the high-water mark but removed the unpaged body.
        val d = decision("d", 2)
        val counters = DecisionCounters(pending = 7)
        val pruned = InboxState(counters = counters).applyDetail(d).bindDisplayedCards(emptyList())
        assertNull(pruned.decision(d.id))
        assertEquals(2, pruned.revisions[d.id])

        // When: a mounted detail returns the same revision again.
        val restored = pruned.bindDisplayedCards(listOf(d.asActionRequest())).applyDetail(d)

        // Then: the body is usable without joining the page or changing global counts.
        assertEquals(d, restored.decision(d.id))
        assertTrue(restored.items.isEmpty())
        assertEquals(counters, restored.counters)
        assertEquals(d, restored.applyDetail(d.copy(payload = payloadOf(listOf("wrong")))).decision(d.id))
        assertNull(pruned.applyDetail(d.copy(revision = 1)).decision(d.id))
    }

    @Test
    fun aPageOrEventCanRestoreAPrunedBodyAtItsRetainedRevision() {
        // Given: both delivery paths have only the retained revision.
        val d = decision("d", 2)
        val pruned = InboxState().applyDetail(d).bindDisplayedCards(emptyList())

        // When: the current body arrives on either authoritative membership path.
        val pageState = pruned.withPage(page(d), reset = true)
        val eventState = pruned.applyUpdate(DecisionUpdate(d))

        // Then: canonical details and unresolved membership both return.
        for (state in listOf(pageState, eventState)) {
            assertEquals(d, state.details[d.id])
            assertEquals(d, state.items[d.id])
        }
    }

    @Test
    fun uncertainRetryKeepsOriginalRequestAfterCanonicalRevisionAdvances() {
        val original = decision("retry", 2, binding = "expired", allowed = listOf("resume"))
        val first = DecisionAnswerRequest(2, "original-id", "resume", DecisionResponse.Value("A"))
        var state = InboxState().applyDetail(original)
            .begin(original, original.originalActionId, SubmitVia.Http)!!
            .remember(original.id, first)
            .settle(original.id, null)
        state = state.applyUpdate(
            DecisionUpdate(
                original.copy(revision = 3, status = "needs_review", allowedActions = listOf("resume")),
                DecisionCounters(needsReview = 1),
            ),
        )

        assertEquals(
            first,
            state.requestFor(state.details.getValue(original.id), "resume", DecisionResponse.Value("A")) { "new-id" },
        )
    }

    @Test
    fun uncertaintySurvivesModeChangesAndRequiresReviewBeforeDifferentAnswers() {
        // Given: answer A has no reply, and the current presentation has become resume.
        val original = decision("d", 2)
        val first = DecisionAnswerRequest(2, "original-id", "answer", DecisionResponse.Value("A"))
        val latest = original.copy(revision = 3, bindingState = "expired", allowedActions = listOf("resume", "recheck"))
        val state = InboxState().applyDetail(original).remember(original.id, first).settle(original.id, null).applyDetail(latest)

        // When: either surface constructs requests from the latest presentation.
        val retry = state.requestFor(latest, "resume", DecisionResponse.Value("A")) { error("retry minted an ID") }
        val changed = state.requestFor(latest, "resume", DecisionResponse.Value("B")) { error("unreviewed answer minted an ID") }
        val recheck = state.requestFor(latest, "recheck", null) { error("control replaced uncertainty") }

        // Then: only the exact original request can be sent.
        assertEquals(first, retry)
        assertNull(changed)
        assertNull(recheck)
        assertEquals(first.submissionId, state.drafts.getValue(original.id).submissionId)
    }

    @Test
    fun explicitReviewRetiresUncertaintyWithoutReplayingTheOldAnswer() {
        // Given: an uncertain answer at revision 2 and reviewed current authority at revision 3.
        val original = decision("d", 2)
        val first = DecisionAnswerRequest(2, "original-id", "answer", DecisionResponse.Value("A"))
        val latest = original.copy(revision = 3, bindingState = "expired", allowedActions = listOf("resume"))
        val state = InboxState().applyDetail(original).remember(original.id, first).settle(original.id, null).applyDetail(latest)

        // When: the user explicitly reviews the latest decision.
        val reviewed = state.confirmLatest(original.id)

        // Then: no old draft remains; a new answer uses the new authority and UUID.
        assertFalse(original.id in reviewed.drafts)
        assertFalse(original.id in reviewed.failures)
        assertEquals(
            DecisionAnswerRequest(3, "new-id", "resume", DecisionResponse.Value("B")),
            reviewed.requestFor(latest, "resume", DecisionResponse.Value("B")) { "new-id" },
        )
    }

    @Test
    fun controlRequestsOmitOldAnswers() {
        // Given: expired permission allows only renewed permission or recheck.
        val permission = decision("p", 3, binding = "expired", permission = true, allowed = listOf("request_permission", "recheck"))
        val state = InboxState().applyDetail(permission)
        val oldAnswer = DecisionResponse.Value("A")

        // When: callers construct both control requests with an old selection.
        val renewal = state.requestFor(permission, "request_permission", oldAnswer) { "renewal" }
        val recheck = state.requestFor(permission, "recheck", oldAnswer) { "recheck" }

        // Then: neither request carries approval authority.
        assertEquals(DecisionAnswerRequest(3, "renewal", "request_permission"), renewal)
        assertEquals(DecisionAnswerRequest(3, "recheck", "recheck"), recheck)
    }

    @Test
    fun answerRepliesBecomeResults() {
        fun body(json: String) = GatewayJson.parseToJsonElement(json).jsonObject
        val latest = """{"id":"d","revision":5,"status":"submitted","allowedActions":[]}"""
        val parsed = GatewayJson.decodeFromString(DecisionInfo.serializer(), latest)
        assertEquals(DecisionAnswerResult.Accepted(parsed), interpretAnswer(200, body(latest)))
        assertEquals(DecisionAnswerResult.Conflict("decision_conflict", parsed), interpretAnswer(409, body("""{"error":"decision_conflict","decision":$latest}""")))
        assertEquals(DecisionAnswerResult.Conflict("submission_conflict", parsed), interpretAnswer(409, body("""{"error":"submission_conflict","decision":$latest}""")))
        assertEquals(
            DecisionAnswerResult.Rejected("invalid_decision_answer", parsed),
            interpretAnswer(400, body("""{"error":"invalid_decision_answer","decision":$latest}""")),
        )
        assertEquals(DecisionAnswerResult.Gone("decision_not_found"), interpretAnswer(404, body("""{"error":"decision_not_found","decision":null}""")))
        assertEquals(DecisionAnswerResult.Unavailable(503, "decision_unavailable"), interpretAnswer(503, body("""{"error":"decision_unavailable"}""")))
        assertEquals(DecisionAnswerResult.Unavailable(401, "device_not_approved"), interpretAnswer(401, body("""{"error":"device_not_approved"}""")))
        assertEquals(DecisionAnswerResult.Unavailable(200, "invalid_body"), interpretAnswer(200, body("{}")))
    }

    @Test
    fun completenessMirrorsTheGatewayRule() {
        val select = ActionRequest(actionId = "a", method = "select", options = listOf("A", "B"))
        assertTrue(select.accepts(DecisionResponse.Value("A")))
        assertFalse(select.accepts(DecisionResponse.Value("Z")))
        assertFalse(select.accepts(DecisionResponse.Confirmed(true)))
        assertTrue(ActionRequest(actionId = "c", method = "confirm").accepts(DecisionResponse.Confirmed(false)))
        assertTrue(ActionRequest(actionId = "i", method = "input").accepts(DecisionResponse.Value("")))
        assertFalse(select.accepts(DecisionResponse.Deferred))

        val questions = ActionRequest(
            actionId = "q",
            method = "question",
            questions = listOf(
                Question("scope", question = "어디까지?", options = listOf(QuestionOption("MVP"), QuestionOption("전체"))),
                Question("db", question = "DB?", options = listOf(QuestionOption("SQLite"), QuestionOption("Postgres")), multiSelect = true),
                Question("note", question = "메모?", required = false),
            ),
        )
        val full = mapOf("scope" to QuestionAnswer(listOf("MVP")), "db" to QuestionAnswer(listOf("SQLite", "Postgres")))
        assertTrue(questions.accepts(DecisionResponse.Answers(full)))
        assertTrue(questions.accepts(DecisionResponse.Answers(full + ("scope" to QuestionAnswer(emptyList(), "직접")))))
        assertFalse(questions.accepts(DecisionResponse.Answers(mapOf("db" to QuestionAnswer(listOf("SQLite"))), "코멘트만")))
        assertFalse(questions.accepts(DecisionResponse.Answers(full + ("scope" to QuestionAnswer(emptyList(), " ")))))
        assertFalse(questions.accepts(DecisionResponse.Answers(full + ("scope" to QuestionAnswer(listOf("MVP", "전체"))))))
        assertFalse(questions.accepts(DecisionResponse.Answers(full + ("scope" to QuestionAnswer(listOf("없음"))))))
        assertFalse(questions.accepts(DecisionResponse.Answers(full + ("db" to QuestionAnswer(listOf("SQLite", "SQLite"))))))
        assertFalse(questions.accepts(DecisionResponse.Answers(full + ("x" to QuestionAnswer(listOf("A"))))))
        assertFalse(ActionRequest(actionId = "e", method = "question").accepts(DecisionResponse.Answers(emptyMap())))
    }

    @Test
    fun deletingCancelsOnlyAQuestionWhoseAskerStillWaits() {
        val running = DecisionWork("w1", "Work", status = "running")
        assertTrue(decision("live", 1).dismissCancels)
        assertTrue(decision("expired", 2, binding = "expired", allowed = listOf("resume", "recheck")).dismissCancels)
        assertTrue(decision("work", 1, work = running).copy(workId = "w1").dismissCancels)
        assertFalse(decision("answered", 3, status = "needs_review", allowed = listOf("recheck")).copy(submissionId = "sub").dismissCancels)
        assertFalse(decision("ended", 2, allowed = emptyList(), work = running.copy(status = "completed")).copy(workId = "w1").dismissCancels)
        assertFalse(decision("unknown-work", 1).copy(workId = "w-gone").dismissCancels)
        assertTrue(decision("pending", 1).canDismiss)
        assertTrue(decision("review", 2, status = "needs_review").canDismiss)
        assertFalse(decision("sent", 2, status = "submitted").canDismiss)
        assertFalse(decision("closed", 4, status = "closed").canDismiss)
    }

    @Test
    fun aReplacementQuestionShowsItsChoicesOnlyInTheStoredCardShape() {
        fun replacement(payload: String) = GatewayJson.decodeFromString(DecisionInfo.serializer(),
            """{"id":"r1","revision":1,"scope":"conv:main","sourceRequestId":"rep-1","method":"question","permission":false,
            "payload":$payload,"bindingState":"closed","status":"pending","reason":"report_only","createdAt":"2026-10-19T00:00:00.000Z",
            "allowedActions":["resume","recheck"]}""")
        val question = """"header":"배포 허가","question":"어디까지?","multiSelect":false,"options":[{"label":"발행까지","description":"a"},{"label":"업데이트까지","description":"b"},{"label":"보류","description":"c"}]"""
        // As 0.8.0-beta.1 stored it (decision f155f872): no question id, so the card decodes no question at all.
        assertEquals(emptyList(), replacement("""{"questions":[{$question}]}""").asActionRequest().questions)
        val card = replacement("""{"title":"배포 허가","detail":"","options":[],"questions":[{"id":"q1",$question}]}""").asActionRequest()
        assertEquals("배포 허가", card.title)
        assertEquals(listOf("발행까지", "업데이트까지", "보류"), card.questions.single().options.map { it.label })
    }
}

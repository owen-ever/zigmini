package dev.zigmini.core

import dev.zigmini.core.strings.ScreensStrings
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private val DIGEST_A = "a".repeat(64)
private val DIGEST_B = "b".repeat(64)

private fun toolPayload(digest: String, purpose: String = "agent_tool_grant") = buildJsonObject {
    put("purpose", purpose)
    put("agentId", "agent-1")
    putJsonObject("toolKey") {
        put("sourceKind", "extension"); put("ownerId", "aside"); put("originalName", "aside_tab_read"); put("registrationDigest", "r1")
    }
    put("operation", "read")
    putJsonObject("scope") { put("tab", "threads") }
    put("proposalDigest", digest)
    put("originKind", "agent_collaboration")
    put("originAgentId", "agent-2")
}

private fun toolDecision(revision: Int = 1, digest: String = DIGEST_A, status: String = "pending", allowed: List<String> = listOf("answer")) =
    DecisionInfo(
        id = "t1", revision = revision, scope = "conv:main", sourceRequestId = "src-t1", legacyActionId = "card-t1",
        method = "confirm", payload = toolPayload(digest), bindingState = "live", status = status, allowedActions = allowed,
    )

class AgentToolPermissionTest {
    private val seen = mutableListOf<Request>()

    private fun api(code: Int, body: String): GatewayApi {
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            seen += chain.request()
            Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("x")
                .body(body.toResponseBody("application/json".toMediaType())).build()
        }.build()
        return GatewayApi("http://gateway.test", { "id.secret" }, "zigmini-android/test", http)
    }

    private fun sentBody(req: Request): JsonObject =
        GatewayJson.parseToJsonElement(Buffer().also { req.body!!.writeTo(it) }.readUtf8()).jsonObject

    @Test fun aToolPurposeDecisionShowsItsServerProposal() {
        val d = toolDecision()
        assertEquals("agent_tool_grant", d.toolPurpose)
        val p = assertNotNull(d.toolGrantProposal())
        assertEquals("agent-1", p.agentId)
        assertEquals("aside_tab_read", p.tool)
        assertEquals("read", p.operation)
        assertEquals(DIGEST_A, p.proposalDigest)
        assertEquals("agent-2", p.originAgentId)
        assertEquals(DecisionKind.Live, d.view().kind)
        assertEquals("answer", d.view().mode)
        assertNull(DecisionInfo(id = "o", revision = 1).toolPurpose)
    }

    @Test fun aMalformedProposalIsReviewedOnTheWebOnly() {
        val d = toolDecision(digest = "short")
        assertEquals("agent_tool_grant", d.toolPurpose)
        assertNull(d.toolGrantProposal())
        assertEquals(DecisionKind.Terminal, d.view().kind)
        assertNull(InboxState().applyDecision(d).requestFor(d, "answer", DecisionResponse.ToolGrant(true, DIGEST_A)) { "s" })
    }

    @Test fun allowAndDenyBuildTheStructuredGrantAnswer() {
        val d = toolDecision(revision = 4)
        val inbox = InboxState().applyDecision(d)
        val allow = assertNotNull(inbox.requestFor(d, "answer", DecisionResponse.ToolGrant(true, DIGEST_A)) { "sub-1" })
        val json = GatewayJson.parseToJsonElement(allow.toJson()).jsonObject
        assertEquals(4, json["expectedRevision"]!!.jsonPrimitive.content.toInt())
        assertEquals("sub-1", json["submissionId"]!!.jsonPrimitive.content)
        assertEquals("answer", json["mode"]!!.jsonPrimitive.content)
        val grant = json["response"]!!.jsonObject["toolGrant"]!!.jsonObject
        assertEquals("allow", grant["choice"]!!.jsonPrimitive.content)
        assertEquals(DIGEST_A, grant["proposalDigest"]!!.jsonPrimitive.content)
        assertEquals(setOf("toolGrant"), json["response"]!!.jsonObject.keys)
        val deny = assertNotNull(inbox.requestFor(d, "answer", DecisionResponse.ToolGrant(false, DIGEST_A)) { "sub-2" })
        assertEquals("deny", GatewayJson.parseToJsonElement(deny.toJson()).jsonObject["response"]!!.jsonObject["toolGrant"]!!.jsonObject["choice"]!!.jsonPrimitive.content)
        assertEquals(DecisionResponse.ToolGrant(true, DIGEST_A), responseOf(json["response"]!!))
    }

    /** Mutation watch: an ordinary confirm or value never becomes a grant answer. */
    @Test fun plainAnswersAreNeverSentForAToolPurpose() {
        val d = toolDecision()
        val inbox = InboxState().applyDecision(d)
        assertNull(inbox.requestFor(d, "answer", DecisionResponse.Confirmed(true)) { "s" })
        assertNull(inbox.requestFor(d, "answer", DecisionResponse.Value("allow")) { "s" })
        assertNull(inbox.requestFor(d, "answer", DecisionResponse.Deferred) { "s" })
        assertNull(inbox.requestFor(d, "resume", DecisionResponse.ToolGrant(true, DIGEST_A)) { "s" })
    }

    /** Mutation watch: an answer built for an older proposal is blocked once the decision moved on. */
    @Test fun anOldRevisionProposalIsBlocked() {
        val old = toolDecision(revision = 1, digest = DIGEST_A)
        val inbox = InboxState().applyDecision(old)
        val sent = assertNotNull(inbox.requestFor(old, "answer", DecisionResponse.ToolGrant(true, DIGEST_A)) { "s1" })
        // The reply was lost; the gateway meanwhile changed the proposal.
        val newer = toolDecision(revision = 2, digest = DIGEST_B)
        val state = inbox.remember(old.id, sent).settle(old.id, null).applyDecision(newer)
        assertNull(state.requestFor(newer, "answer", DecisionResponse.ToolGrant(true, DIGEST_A)) { "s2" })
        assertNull(InboxState().applyDecision(newer).requestFor(newer, "answer", DecisionResponse.ToolGrant(true, DIGEST_A)) { "s3" })
        assertNotNull(InboxState().applyDecision(newer).requestFor(newer, "answer", DecisionResponse.ToolGrant(true, DIGEST_B)) { "s4" })
    }

    @Test fun aGrantAnswerIsNeverSentForAnOrdinaryDecision() {
        val d = DecisionInfo(id = "o1", revision = 1, method = "confirm", allowedActions = listOf("answer"), bindingState = "live")
        assertNull(InboxState().applyDecision(d).requestFor(d, "answer", DecisionResponse.ToolGrant(true, DIGEST_A)) { "s" })
        assertNotNull(InboxState().applyDecision(d).requestFor(d, "answer", DecisionResponse.Confirmed(true)) { "s" })
    }

    @Test fun theChatCardNeverAnswersAToolPurposeOverTheSocket() {
        val d = toolDecision()
        val inbox = InboxState().applyDecision(d).bindDisplayedCards(listOf(d.asActionRequest().copy(decisionId = null)))
        assertIs<CardGate.Elsewhere>(inbox.cardGate("card-t1"))
        assertIs<CardGate.Elsewhere>(inbox.cardGate(d.asActionRequest()))
    }

    @Test fun answersCarryTheFeatureMarkerAndRefusalsAreResults() {
        val accepted = api(200, GatewayJson.encodeToString(DecisionInfo.serializer(), toolDecision(revision = 2, status = "closed", allowed = emptyList())))
            .answerDecision("t1", DecisionAnswerRequest(1, "s", "answer", DecisionResponse.ToolGrant(true, DIGEST_A)))
        assertIs<DecisionAnswerResult.Accepted>(accepted)
        assertEquals(AGENT_TOOL_FEATURE, seen.last().header("X-Zigmini-Features"))
        assertEquals("allow", sentBody(seen.last())["response"]!!.jsonObject["toolGrant"]!!.jsonObject["choice"]!!.jsonPrimitive.content)
        val rejected = api(400, """{"error":"tool_grant_response_required","decision":null}""")
            .answerDecision("t1", DecisionAnswerRequest(1, "s", "answer", DecisionResponse.Confirmed(true)))
        assertEquals("tool_grant_response_required", assertIs<DecisionAnswerResult.Rejected>(rejected).error)
        val conflict = api(409, """{"error":"proposal_digest_mismatch"}""")
            .answerDecision("t1", DecisionAnswerRequest(1, "s", "answer", DecisionResponse.ToolGrant(true, DIGEST_A)))
        assertEquals("proposal_digest_mismatch", assertIs<DecisionAnswerResult.Conflict>(conflict).error)
        api(200, "{}").decisions(50)
        assertEquals(AGENT_TOOL_FEATURE, seen.last().header("X-Zigmini-Features"))
    }

    @Test fun theGrantListFindsTheGrantOfADecision() {
        val body = """{"items":[{"id":"g0","agentId":"agent-1","toolKey":{"originalName":"other"},"operations":["read"],"originDecisionId":"x",
            "state":"active","revision":1},{"id":"g1","agentId":"agent-1","incarnation":1,"authorityEpoch":0,"toolKey":{"sourceKind":"extension",
            "ownerId":"aside","originalName":"aside_tab_read","registrationDigest":"r1"},"operations":["read"],"scope":{"tab":"threads"},
            "originDecisionId":"t1","state":"active","revision":3}],"pending":[],"policy":{"agentId":"agent-1","lifecycleEpoch":1,
            "accessState":"open","authorityEpoch":0,"policyRevision":7},"nextCursor":null}"""
        val list = api(200, body).toolPermissions("agent-1")
        assertEquals("http://gateway.test/api/agents/agent-1/tool-permissions", seen.last().url.toString())
        assertEquals(7, list.policy?.policyRevision)
        val proposal = assertNotNull(toolDecision().toolGrantProposal())
        assertEquals("g1", list.grantFor("t1", proposal)?.id)
        assertEquals("g1", list.grantFor("other-decision", proposal)?.id)
        assertNull(list.copy(items = list.items.map { it.copy(state = "revoked") }).grantFor("t1", proposal))
    }

    /** Mutation watch: revoke sends the revision on screen, and an older revision comes back as a conflict. */
    @Test fun revokeSendsTheShownRevisionAndReportsConflicts() {
        val ok = api(200, """{"grant":{"id":"g1","agentId":"agent-1","state":"revoked","revision":4},"policyRevision":8,"cancelled":[],"running":["inv-1"]}""")
            .revokeToolGrant("agent-1", "g1", "op-1", 3)
        val revoked = assertIs<ToolGrantRevokeResult.Revoked>(ok)
        assertEquals(listOf("inv-1"), revoked.running)
        assertEquals("revoked", revoked.grant.state)
        assertEquals("http://gateway.test/api/agents/agent-1/tool-permissions/g1/revoke", seen.last().url.toString())
        assertEquals("POST", seen.last().method)
        val sent = sentBody(seen.last())
        assertEquals("op-1", sent["operationId"]!!.jsonPrimitive.content)
        assertEquals(3, sent["expectedRevision"]!!.jsonPrimitive.content.toInt())
        assertEquals(AGENT_TOOL_FEATURE, seen.last().header("X-Zigmini-Features"))
        assertEquals("grant_conflict", assertIs<ToolGrantRevokeResult.Conflict>(api(409, """{"error":"grant_conflict"}""").revokeToolGrant("agent-1", "g1", "op-2", 2)).error)
        assertIs<ToolGrantRevokeResult.Gone>(api(404, """{"error":"grant_not_found"}""").revokeToolGrant("agent-1", "g1", "op-3", 3))
        assertEquals(401, assertIs<ToolGrantRevokeResult.Refused>(api(401, """{"error":"device_not_approved"}""").revokeToolGrant("agent-1", "g1", "op-4", 3)).status)
    }

    @Test fun theToolCardTextsExistInBothLanguages() {
        val keys = listOf(
            "screens.tool.title", "screens.tool.agent", "screens.tool.source", "screens.tool.sourceDirect", "screens.tool.sourceCollaboration",
            "screens.tool.tool", "screens.tool.target", "screens.tool.operation", "screens.tool.duration", "screens.tool.untilRevoked",
            "screens.tool.notAgain", "screens.tool.notOther", "screens.tool.allow", "screens.tool.deny", "screens.tool.denied",
            "screens.tool.allowed", "screens.tool.webOnly", "screens.tool.manage", "screens.tool.revoke", "screens.tool.revoking",
            "screens.tool.revoked", "screens.tool.revokedRunning", "screens.tool.conflict", "screens.tool.noGrant", "screens.tool.loadFailed",
            "screens.tool.addedScope",
        )
        for (key in keys) {
            val pair = assertNotNull(ScreensStrings[key], key)
            assertTrue(pair.first.isNotBlank() && pair.second.isNotBlank(), key)
        }
        assertEquals("Do not allow", ScreensStrings["screens.tool.deny"]?.first)
        assertEquals("Allow this scope", ScreensStrings["screens.tool.allow"]?.first)
        assertEquals("이 범위 허용", ScreensStrings["screens.tool.allow"]?.second)
    }

    @Test fun anActionCardConfirmsOneActionOnceAndAGrantCardLastsUntilRevoked() {
        val action = DecisionInfo(id = "a1", revision = 1, payload = toolPayload(DIGEST_A, "agent_tool_action")).toolGrantProposal()
        val copy = assertNotNull(action).cardCopy()
        assertEquals(ToolCardCopy("screens.tool.actionTitle", "screens.tool.actionDuration", "screens.tool.actionNote", "screens.tool.actionRestriction"), copy)
        val grant = assertNotNull(toolDecision().toolGrantProposal()).cardCopy()
        assertEquals(ToolCardCopy("screens.tool.title", "screens.tool.untilRevoked", "screens.tool.notAgain", "screens.tool.notOther"), grant)
        for (key in listOf(copy.title, copy.duration, copy.note, copy.restriction)) {
            val pair = assertNotNull(ScreensStrings[key], key)
            assertTrue(pair.first.isNotBlank() && pair.second.isNotBlank(), key)
            assertTrue(pair.first != ScreensStrings["screens.tool.untilRevoked"]?.first, key)
        }
    }
}

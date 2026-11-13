package dev.zigmini.core

import dev.zigmini.core.strings.ScreensStrings
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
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
import kotlin.test.assertFalse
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

/** A knowledge root outside any home folder: the card must show paths from `knowledge/` on, never the folders above. */
private const val KNOWLEDGE_ROOT = "/opt/zigmini/agents/agent-1/knowledge"
private val WRITABLE = listOf("path:$KNOWLEDGE_ROOT/MEMORY.md", "path:$KNOWLEDGE_ROOT/notes", "path:$KNOWLEDGE_ROOT/outputs")

private fun legacyGrant(tool: String, operations: List<String>, resources: List<String>) = buildJsonObject {
    putJsonObject("toolKey") { put("sourceKind", "builtin"); put("ownerId", "engine"); put("originalName", tool); put("registrationDigest", "legacy:unbound") }
    put("operations", JsonArray(operations.map { JsonPrimitive(it) }))
    put("resources", JsonArray(resources.map { JsonPrimitive(it) }))
}

private fun legacyItem(id: String, source: String, vararg grants: JsonElement) = buildJsonObject {
    put("id", id)
    put("source", source)
    put("grants", JsonArray(grants.toList()))
}

/** The items gateway definition.ts legacyToolScopes lists for an agent whose defaults.md sets `tools.web: true`. */
private fun legacyItems() = JsonArray(
    listOf(
        legacyItem("knowledge_read", "implicit", legacyGrant("read", listOf("read", "list"), listOf("path:$KNOWLEDGE_ROOT"))),
        legacyItem("knowledge_write", "implicit", legacyGrant("write", listOf("write"), WRITABLE), legacyGrant("edit", listOf("write"), WRITABLE)),
        legacyItem("history_search", "implicit", legacyGrant("zgw_agent_history_search", listOf("search"), emptyList())),
        legacyItem("web", "defaults", legacyGrant("web_search", listOf("search"), listOf("provider:engine/web_search"))),
    ),
)

private fun migrationPayload(digest: String = DIGEST_A, items: JsonArray = legacyItems()) = buildJsonObject {
    put("purpose", "agent_tool_migration")
    put("agentId", "agent-1")
    put("items", items)
    put("proposalDigest", digest)
}

private fun migrationDecision(revision: Int = 1, payload: JsonObject = migrationPayload(), answer: JsonElement = JsonNull) =
    DecisionInfo(
        id = "m1", revision = revision, scope = "conv:main", sourceRequestId = "src-m1", legacyActionId = "card-m1", method = "confirm",
        payload = payload, bindingState = "live", status = "pending", allowedActions = listOf("answer"), answer = answer,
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

    @Test fun aMigrationCardListsEveryItemWithItsToolsOperationsAndTargets() {
        val d = migrationDecision()
        assertEquals("agent_tool_migration", d.toolPurpose)
        assertNull(d.toolGrantProposal())
        val p = assertNotNull(d.toolMigrationProposal())
        assertEquals("agent-1", p.agentId)
        assertEquals(DIGEST_A, p.proposalDigest)
        assertEquals(listOf("knowledge_read", "knowledge_write", "history_search", "web"), p.items.map { it.id })
        assertEquals(listOf("implicit", "implicit", "implicit", "defaults"), p.items.map { it.source })
        assertEquals(listOf(ToolMigrationGrant("read", listOf("read", "list"), listOf("path:$KNOWLEDGE_ROOT"))), p.items[0].grants)
        assertEquals(listOf("write", "edit"), p.items[1].grants.map { it.tool })
        assertEquals(DecisionKind.Live, d.view().kind)
        assertEquals("answer", d.view().mode)
        val write = p.items[1].displayLines(UiLanguage.KO)
        assertEquals("지식 폴더에 파일 쓰기, 지식 폴더 파일 고치기", write.tools)
        assertEquals("쓰기", write.operations)
        assertEquals("knowledge/MEMORY.md, knowledge/notes, knowledge/outputs", write.resources)
        assertEquals(ToolMigrationLines("Read the knowledge folder", "Read, List", "knowledge/"), p.items[0].displayLines(UiLanguage.EN))
        assertEquals("", p.items[2].displayLines(UiLanguage.EN).resources)
        assertEquals("engine/web_search", p.items[3].displayLines(UiLanguage.EN).resources)
        assertEquals("웹 검색", migrationItemLabel("web", UiLanguage.KO))
        assertEquals("Write in the knowledge folder (outputs, notes, MEMORY.md)", migrationItemLabel("knowledge_write", UiLanguage.EN))
        assertEquals("Set in defaults.md", migrationSourceLabel("defaults", UiLanguage.EN))
        assertEquals("기본 제공", migrationSourceLabel("implicit", UiLanguage.KO))
        assertEquals("later", migrationItemLabel("later", UiLanguage.KO))
    }

    @Test fun aMigrationAnswerCarriesOneChoicePerItemForTheShownDigest() {
        val d = migrationDecision(revision = 3)
        val inbox = InboxState().applyDecision(d)
        val choices = mapOf("knowledge_read" to true, "knowledge_write" to true, "history_search" to false, "web" to true)
        val request = assertNotNull(inbox.requestFor(d, "answer", DecisionResponse.ToolMigration(DIGEST_A, choices)) { "sub-m" })
        val json = GatewayJson.parseToJsonElement(request.toJson()).jsonObject
        assertEquals(3, json["expectedRevision"]!!.jsonPrimitive.content.toInt())
        assertEquals("sub-m", json["submissionId"]!!.jsonPrimitive.content)
        assertEquals("answer", json["mode"]!!.jsonPrimitive.content)
        val response = json["response"]!!.jsonObject
        assertEquals(setOf("toolMigration"), response.keys)
        val migration = response["toolMigration"]!!.jsonObject
        assertEquals(setOf("proposalDigest", "items"), migration.keys)
        assertEquals(DIGEST_A, migration["proposalDigest"]!!.jsonPrimitive.content)
        assertEquals(
            mapOf("knowledge_read" to "allow", "knowledge_write" to "allow", "history_search" to "deny", "web" to "allow"),
            migration["items"]!!.jsonObject.mapValues { it.value.jsonPrimitive.content },
        )
        assertEquals(DecisionResponse.ToolMigration(DIGEST_A, choices), responseOf(response))
        assertEquals(DecisionResponse.ToolMigration(DIGEST_A, choices), responseOf(migrationDecision(answer = DecisionResponse.ToolMigration(DIGEST_A, choices).toJson()).answer))
        assertNull(responseOf(buildJsonObject { putJsonObject("toolMigration") { put("proposalDigest", DIGEST_A); putJsonObject("items") { put("web", "maybe") } } }))
        assertNull(responseOf(buildJsonObject { putJsonObject("toolMigration") { putJsonObject("items") { put("web", "allow") } } }))
    }

    /** Mutation watch: a migration answer goes out only whole, for exactly the items on screen and the shown digest; a grant answer never does. */
    @Test fun aMigrationAnswerMissingAnItemOrForAnotherDigestIsNeverSent() {
        val d = migrationDecision()
        val inbox = InboxState().applyDecision(d)
        val all = mapOf("knowledge_read" to true, "knowledge_write" to false, "history_search" to true, "web" to false)
        assertNotNull(inbox.requestFor(d, "answer", DecisionResponse.ToolMigration(DIGEST_A, all)) { "s" })
        assertNull(inbox.requestFor(d, "answer", DecisionResponse.ToolMigration(DIGEST_B, all)) { "s" })
        assertNull(inbox.requestFor(d, "answer", DecisionResponse.ToolMigration(DIGEST_A, all - "web")) { "s" })
        assertNull(inbox.requestFor(d, "answer", DecisionResponse.ToolMigration(DIGEST_A, all + ("extra" to true))) { "s" })
        assertNull(inbox.requestFor(d, "answer", DecisionResponse.ToolMigration(DIGEST_A, emptyMap())) { "s" })
        assertNull(inbox.requestFor(d, "answer", DecisionResponse.ToolGrant(true, DIGEST_A)) { "s" })
        assertNull(inbox.requestFor(d, "answer", DecisionResponse.Confirmed(true)) { "s" })
        assertNull(inbox.requestFor(d, "answer", DecisionResponse.Deferred) { "s" })
        assertNull(inbox.requestFor(d, "resume", DecisionResponse.ToolMigration(DIGEST_A, all)) { "s" })
        val grant = toolDecision()
        assertNull(InboxState().applyDecision(grant).requestFor(grant, "answer", DecisionResponse.ToolMigration(DIGEST_A, all)) { "s" })
        val ordinary = DecisionInfo(id = "o1", revision = 1, method = "confirm", allowedActions = listOf("answer"), bindingState = "live")
        assertNull(InboxState().applyDecision(ordinary).requestFor(ordinary, "answer", DecisionResponse.ToolMigration(DIGEST_A, all)) { "s" })
        assertFalse(ordinary.asActionRequest().accepts(DecisionResponse.ToolMigration(DIGEST_A, all)))
        assertIs<CardGate.Elsewhere>(inbox.bindDisplayedCards(listOf(d.asActionRequest())).cardGate(d.asActionRequest()))
    }

    @Test fun aMalformedMigrationIsReviewedOnTheWebOnly() {
        fun kind(payload: JsonObject) = migrationDecision(payload = payload).view().kind
        assertEquals(DecisionKind.Terminal, kind(migrationPayload(digest = "short")))
        assertEquals(DecisionKind.Terminal, kind(migrationPayload(items = JsonArray(emptyList()))))
        val web = legacyItem("web", "agent", legacyGrant("web_search", listOf("search"), emptyList()))
        assertEquals(DecisionKind.Terminal, kind(migrationPayload(items = JsonArray(listOf(web, web)))))
        assertEquals(DecisionKind.Terminal, kind(migrationPayload(items = JsonArray(listOf(legacyItem("web", "agent", buildJsonObject { put("operations", JsonArray(emptyList())) }))))))
        assertEquals(DecisionKind.Terminal, kind(migrationPayload(items = JsonArray(listOf(buildJsonObject { put("id", "web") })))))
        assertEquals(DecisionKind.Terminal, kind(buildJsonObject { put("purpose", "agent_tool_migration"); put("agentId", "agent-1"); put("proposalDigest", DIGEST_A) }))
        val d = migrationDecision(payload = migrationPayload(digest = "short"))
        assertNull(d.toolMigrationProposal())
        assertNull(InboxState().applyDecision(d).requestFor(d, "answer", DecisionResponse.ToolMigration("short", emptyMap())) { "s" })
        // operations and resources are optional: an item without them still names its tool
        val bare = legacyItem("web", "agent", buildJsonObject { putJsonObject("toolKey") { put("originalName", "web_search") } })
        val parsed = assertNotNull(migrationDecision(payload = migrationPayload(items = JsonArray(listOf(bare)))).toolMigrationProposal())
        assertEquals(listOf(ToolMigrationGrant("web_search", emptyList(), emptyList())), parsed.items.single().grants)
    }

    @Test fun everyCatalogToolAndOperationHasAReadableNameInBothLanguages() {
        val names = mapOf(
            "zgw_aside" to ("Aside browser control" to "Aside 브라우저 제어"),
            "web_search" to ("Web search" to "웹 검색"),
            "webfetch" to ("Web page fetch" to "웹 페이지 가져오기"),
            "read" to ("Read the knowledge folder" to "지식 폴더 읽기"),
            "write" to ("Write files in the knowledge folder" to "지식 폴더에 파일 쓰기"),
            "edit" to ("Edit files in the knowledge folder" to "지식 폴더 파일 고치기"),
            "zgw_agent_history_search" to ("Conversation history search" to "대화 기록 검색"),
        )
        assertEquals(names.keys.toList(), AGENT_TOOL_NAMES)
        for (tool in AGENT_TOOL_NAMES) {
            val pair = assertNotNull(ScreensStrings["screens.tool.name.$tool"], tool)
            assertTrue(pair.first.isNotBlank() && pair.second.isNotBlank(), tool)
            assertEquals(names.getValue(tool), pair, tool)
            assertEquals(pair.first, toolDisplayName(tool, UiLanguage.EN))
            assertEquals(pair.second, toolDisplayName(tool, UiLanguage.KO))
        }
        val operations = mapOf(
            "zgw_aside" to listOf("read", "view", "open_owned", "navigate", "click", "fill", "close"),
            "web_search" to listOf("search"), "webfetch" to listOf("fetch"), "read" to listOf("read", "list"),
            "write" to listOf("write"), "edit" to listOf("write"), "zgw_agent_history_search" to listOf("search"),
        )
        assertEquals(AGENT_TOOL_NAMES.toSet(), operations.keys)
        for ((tool, ops) in operations) for (op in ops) for (lang in UiLanguage.entries) {
            val label = operationLabel(tool, op, lang)
            assertTrue(label.isNotBlank() && label != op, "$tool.$op $lang")
        }
        assertEquals("탭 읽기", operationLabel("zgw_aside", "read", UiLanguage.KO))
        assertEquals("Read", operationLabel("read", "read", UiLanguage.EN))
        assertEquals("목록 보기", operationLabel("read", "list", UiLanguage.KO))
        assertEquals("some_tool", toolDisplayName("some_tool", UiLanguage.KO))
        assertEquals("dance", operationLabel("read", "dance", UiLanguage.EN))
        for (id in listOf("knowledge_read", "knowledge_write", "history_search", "web")) for (lang in UiLanguage.entries) {
            assertTrue(migrationItemLabel(id, lang) != id, "$id $lang")
        }
    }

    /** Mutation watch: a path resource shows from `knowledge/` on and never the folders above it. */
    @Test fun resourcesShowFromTheKnowledgeFolderOnAndNeverTheHomePath() {
        assertEquals("knowledge/", resourceText("path:$KNOWLEDGE_ROOT"))
        assertEquals("knowledge/", resourceText("path:$KNOWLEDGE_ROOT/"))
        assertEquals("knowledge/outputs", resourceText("path:$KNOWLEDGE_ROOT/outputs"))
        assertEquals("knowledge/MEMORY.md", resourceText("path:$KNOWLEDGE_ROOT/MEMORY.md"))
        assertEquals("knowledge/notes/today.md", resourceText("path:$KNOWLEDGE_ROOT/notes/today.md"))
        assertEquals("knowledge/notes", resourceText("path:knowledge/notes"))
        assertEquals("reports", resourceText("path:/opt/data/reports"))
        assertEquals("reports", resourceText("path:/opt/data/reports/"))
        assertEquals("knowledgebase", resourceText("path:/opt/data/knowledgebase"))
        assertEquals("-", resourceText("path:"))
        assertEquals("engine/web_search", resourceText("provider:engine/web_search"))
        assertEquals("own_history", resourceText("own_history"))
        for (resource in listOf("path:$KNOWLEDGE_ROOT", "path:$KNOWLEDGE_ROOT/notes/today.md", "path:/opt/data/reports")) {
            assertFalse(resourceText(resource).contains("/opt/"), resource)
        }
    }
}

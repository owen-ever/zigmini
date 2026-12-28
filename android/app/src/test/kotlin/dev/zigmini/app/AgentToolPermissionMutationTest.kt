package dev.zigmini.app

import dev.zigmini.core.AgentAccessInfo
import dev.zigmini.core.AgentToolGrant
import dev.zigmini.core.AgentToolPermissions
import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.GatewayException
import dev.zigmini.core.TOOL_GRANT_STALE_RETRIES
import dev.zigmini.core.ToolGrantLookup
import dev.zigmini.core.ToolKeyInfo
import dev.zigmini.core.findToolGrant
import dev.zigmini.core.DecisionResponse
import dev.zigmini.core.ToolGrantProposal
import dev.zigmini.core.ToolGrantRevokeResult
import dev.zigmini.core.ToolMigrationGrant
import dev.zigmini.core.ToolMigrationItem
import dev.zigmini.core.ToolMigrationLines
import dev.zigmini.core.ToolMigrationProposal
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.I18n
import dev.zigmini.core.closedReasonText
import dev.zigmini.core.strings.GatewayFailureStrings
import dev.zigmini.core.strings.ScreensStrings
import dev.zigmini.core.toolErrorText
import dev.zigmini.core.displayLines
import dev.zigmini.core.resourceText
import dev.zigmini.core.toolAnswerAllowed
import dev.zigmini.core.toolGrantProposal
import dev.zigmini.core.toolGrantRevokeOf
import dev.zigmini.core.toolMigrationProposal
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import kotlin.random.Random

/** The 294 tool permission rules: the shipped core functions or a code mutant of them. */
internal class ToolRule(
    val allowed: (DecisionInfo, String, DecisionResponse?) -> Boolean,
    val proposal: (DecisionInfo) -> ToolGrantProposal?,
    val revoke: (Int, JsonObject) -> ToolGrantRevokeResult,
    val migration: (DecisionInfo) -> ToolMigrationProposal? = { it.toolMigrationProposal() },
    val resource: (String) -> String = ::resourceText,
    val display: (ToolMigrationItem, UiLanguage) -> ToolMigrationLines = { item, lang -> item.displayLines(lang) },
    val lookup: (String, ToolGrantProposal, (String?) -> AgentToolPermissions) -> ToolGrantLookup = ::findToolGrant,
    val errorText: (Int?, String?, UiLanguage) -> String = ::toolErrorText,
    val closedReason: (String?, UiLanguage) -> String = ::closedReasonText,
)

internal val shippedToolRule = ToolRule(::toolAnswerAllowed, { it.toolGrantProposal() }, ::toolGrantRevokeOf)

private val A = "a".repeat(64)
private val B = "b".repeat(64)

/** A knowledge root outside any home folder; the card shows paths from `knowledge/` on. */
private const val ROOT = "/opt/zigmini/agents/agent-1/knowledge"

private fun legacyGrant(tool: String?, operations: List<String>? = emptyList(), resources: List<String>? = emptyList()) = buildJsonObject {
    putJsonObject("toolKey") { tool?.let { put("originalName", it) } }
    operations?.let { put("operations", JsonArray(it.map { op -> JsonPrimitive(op) })) }
    resources?.let { put("resources", JsonArray(it.map { r -> JsonPrimitive(r) })) }
}

private fun legacyItem(id: String?, source: String?, vararg grants: JsonElement) = buildJsonObject {
    id?.let { put("id", it) }
    source?.let { put("source", it) }
    put("grants", JsonArray(grants.toList()))
}

private val WRITABLE = listOf("path:$ROOT/MEMORY.md", "path:$ROOT/notes", "path:$ROOT/outputs")

private fun legacyItems() = JsonArray(
    listOf(
        legacyItem("knowledge_read", "implicit", legacyGrant("read", listOf("read", "list"), listOf("path:$ROOT"))),
        legacyItem("knowledge_write", "implicit", legacyGrant("write", listOf("write"), WRITABLE), legacyGrant("edit", listOf("write"), WRITABLE)),
        legacyItem("history_search", "implicit", legacyGrant("zgw_agent_history_search", listOf("search"))),
        legacyItem("web", "defaults", legacyGrant("web_search", listOf("search"), listOf("provider:engine/web_search"))),
    ),
)

private fun migrationDecision(
    items: JsonElement = legacyItems(), digest: String = A, agentId: String? = "agent-1", purpose: String = "agent_tool_migration",
    status: String = "pending", allowed: List<String> = listOf("answer"), extra: JsonObjectBuilder.() -> Unit = {},
) = DecisionInfo(
    id = "m1", revision = 2, method = "confirm", bindingState = "live", status = status, allowedActions = allowed,
    payload = buildJsonObject {
        put("purpose", purpose)
        agentId?.let { put("agentId", it) }
        put("items", items)
        put("proposalDigest", digest)
        extra()
    },
)

private fun toolDecision(
    digest: String = A, status: String = "pending", allowed: List<String> = listOf("answer"),
    agentId: String? = "agent-1", tool: String? = "aside_tab_read", operation: String? = "read", origin: String? = "agent_collaboration",
) = DecisionInfo(
    id = "t1", revision = 2, method = "confirm", bindingState = "live", status = status, allowedActions = allowed,
    payload = buildJsonObject {
        put("purpose", "agent_tool_grant")
        agentId?.let { put("agentId", it) }
        putJsonObject("toolKey") { tool?.let { put("originalName", it) } }
        operation?.let { put("operation", it) }
        put("proposalDigest", digest)
        origin?.let { put("originKind", it) }
        put("originAgentId", "agent-2")
    },
)

private fun screens(key: String, lang: UiLanguage = UiLanguage.EN) = I18n.t(ScreensStrings, key, lang)

/**
 * Watch (F3-N2): every refusal a tool card or its access sheet can get reads in the web's words for that state, and the code never
 * reaches the text; no reply, this device's own credential refusal and unknown codes each have their own words.
 */
internal fun guardToolErrorText(rule: ToolRule) {
    val expected = listOf(
        Triple(400, "tool_grant_response_required", "response"), Triple(403, "tool_grant_principal_required", "principal"),
        Triple(409, "proposal_digest_mismatch", "digest"), Triple(403, "agent_access_blocked", "blocked"), Triple(409, "grant_conflict", "grant"),
        Triple(404, "grant_not_found", "gone"), Triple(409, "policy_conflict", "policy"), Triple(409, "cursor_stale", "policy"),
        Triple(400, "cursor_invalid", "policy"), Triple(403, "forbidden", "forbidden"), Triple(403, "forbidden_origin", "forbidden"),
        Triple(403, "forbidden_host", "forbidden"), Triple(403, "custom_header_required", "forbidden"), Triple(409, "operation_conflict", "operation"),
        Triple(400, "tool_request_invalid", "invalid"), Triple(409, "lifecycle_epoch_mismatch", "epoch"), Triple(409, "authority_epoch_mismatch", "epoch"),
        Triple(409, "tool_request_conflict", "duplicate"), Triple(404, "decision_not_found", "missing"), Triple(404, "not_found", "missing"),
        // Unknown codes and bodies without one: forbidden only on 403, otherwise the generic words.
        Triple(403, "future_code", "forbidden"), Triple(403, null, "forbidden"), Triple(409, "future_code", "generic"), Triple(500, null, "generic"),
        Triple(401, "future_code", "generic"),
    )
    for ((status, error, key) in expected) {
        for (lang in UiLanguage.entries) {
            val text = rule.errorText(status, error, lang)
            assertEquals("$status $error $lang", screens("screens.tool.error.$key", lang), text)
            assertTrue("$status $error: no code on screen", error == null || !text.contains(error))
        }
    }
    for (lang in UiLanguage.entries) {
        assertEquals("no reply $lang", screens("screens.tool.error.network", lang), rule.errorText(null, null, lang))
        assertEquals("no reply with a code $lang", screens("screens.tool.error.network", lang), rule.errorText(null, "grant_conflict", lang))
        assertEquals("device $lang", I18n.t(GatewayFailureStrings, "gateway.failure.Rejected", lang), rule.errorText(401, "device_not_approved", lang))
        assertEquals("device on 403 $lang", I18n.t(GatewayFailureStrings, "gateway.failure.Rejected", lang), rule.errorText(403, "device_not_approved", lang))
    }
    assertEquals("The gateway didn\u2019t accept this device\u2019s credentials.", rule.errorText(401, "device_not_approved", UiLanguage.EN))
    assertEquals("This permission no longer exists. It may have been revoked already.", rule.errorText(404, "grant_not_found", UiLanguage.EN))
}

/** Watch (F3-N2): a closed card reads how it ended in words; a tool card's tool_grant_<outcome> code and unknown codes never show. */
internal fun guardClosedReason(rule: ToolRule) {
    assertEquals("Tool access allowed", rule.closedReason("tool_grant_allowed", UiLanguage.EN))
    assertEquals("Access was not granted", rule.closedReason("tool_grant_denied", UiLanguage.EN))
    assertEquals("The request was cancelled", rule.closedReason("tool_grant_cancelled", UiLanguage.EN))
    assertEquals("도구 권한을 허용했습니다", rule.closedReason("tool_grant_allowed", UiLanguage.KO))
    assertEquals("The deadline passed", rule.closedReason("timeout", UiLanguage.EN))
    assertEquals("The asker no longer needs an answer", rule.closedReason("no_longer_needed", UiLanguage.EN))
    assertEquals("질문한 쪽이 더 필요 없다고 알렸습니다", rule.closedReason("no_longer_needed", UiLanguage.KO))
    assertEquals("The request ended", rule.closedReason("future_closing_code", UiLanguage.EN))
    assertEquals("The request ended", rule.closedReason(null, UiLanguage.EN))
    assertEquals("요청이 종료됐습니다", rule.closedReason("future_closing_code", UiLanguage.KO))
}

/** Watch 1 (core plainAnswersAreNeverSentForAToolPurpose): only a live structured answer for the shown proposal goes out. */
internal fun guardToolAnswer(rule: ToolRule) {
    val live = toolDecision()
    assertEquals(true, rule.allowed(live, "answer", DecisionResponse.ToolGrant(true, A)))
    assertEquals(true, rule.allowed(live, "answer", DecisionResponse.ToolGrant(false, A)))
    assertEquals("plain confirm", false, rule.allowed(live, "answer", DecisionResponse.Confirmed(true)))
    assertEquals("plain value", false, rule.allowed(live, "answer", DecisionResponse.Value("allow")))
    assertEquals("cancel", false, rule.allowed(live, "answer", DecisionResponse.Deferred))
    assertEquals("no body", false, rule.allowed(live, "answer", null))
    assertEquals("resume mode", false, rule.allowed(live, "resume", DecisionResponse.ToolGrant(true, A)))
    assertEquals("submitted", false, rule.allowed(toolDecision(status = "submitted"), "answer", DecisionResponse.ToolGrant(true, A)))
    assertEquals("not answerable", false, rule.allowed(toolDecision(allowed = emptyList()), "answer", DecisionResponse.ToolGrant(true, A)))
    assertEquals("malformed proposal", false, rule.allowed(toolDecision(digest = "short"), "answer", DecisionResponse.ToolGrant(true, "short")))
    val ordinary = DecisionInfo(id = "o", revision = 1, method = "confirm", bindingState = "live", allowedActions = listOf("answer"))
    assertEquals("grant for an ordinary decision", false, rule.allowed(ordinary, "answer", DecisionResponse.ToolGrant(true, A)))
    assertEquals(true, rule.allowed(ordinary, "answer", DecisionResponse.Confirmed(true)))
    assertEquals(true, rule.allowed(ordinary, "answer", null))
}

/** Watch 2 (core anOldRevisionProposalIsBlocked): an answer for another proposal digest is never sent; the proposal is read exactly. */
internal fun guardOldProposal(rule: ToolRule) {
    assertEquals("older digest", false, rule.allowed(toolDecision(digest = B), "answer", DecisionResponse.ToolGrant(true, A)))
    assertEquals(true, rule.allowed(toolDecision(digest = B), "answer", DecisionResponse.ToolGrant(true, B)))
    val p = rule.proposal(toolDecision())!!
    assertEquals(listOf("agent_tool_grant", "agent-1", "aside_tab_read", "read", A, "agent_collaboration", "agent-2"),
        listOf(p.purpose, p.agentId, p.tool, p.operation, p.proposalDigest, p.originKind, p.originAgentId))
    assertEquals("direct", rule.proposal(toolDecision(origin = null))!!.originKind)
    assertEquals(null, rule.proposal(toolDecision(digest = "A".repeat(64))))
    assertEquals(null, rule.proposal(toolDecision(digest = "a".repeat(63))))
    assertEquals(null, rule.proposal(toolDecision(agentId = null)))
    assertEquals(null, rule.proposal(toolDecision(agentId = "")))
    assertEquals(null, rule.proposal(toolDecision(tool = "")))
    assertEquals(null, rule.proposal(toolDecision(tool = null)))
    assertEquals(null, rule.proposal(toolDecision(operation = null)))
    assertEquals(null, rule.proposal(toolDecision(operation = "")))
    assertEquals(null, rule.proposal(DecisionInfo(id = "o", revision = 1)))
}

/** Watch 3 (core revokeSendsTheShownRevisionAndReportsConflicts): revoke replies map to exactly one result. */
internal fun guardRevoke(rule: ToolRule) {
    fun body(error: String? = null, grant: Boolean = false, running: List<String> = emptyList()) = buildJsonObject {
        error?.let { put("error", it) }
        if (grant) putJsonObject("grant") { put("id", "g1"); put("state", "revoked"); put("revision", 4) }
        put("running", buildJsonArray { running.forEach { add(kotlinx.serialization.json.JsonPrimitive(it)) } })
    }
    val ok = rule.revoke(200, body(grant = true, running = listOf("inv-1")))
    assertTrue(ok is ToolGrantRevokeResult.Revoked)
    ok as ToolGrantRevokeResult.Revoked
    assertEquals(listOf("g1", "revoked", "4"), listOf(ok.grant.id, ok.grant.state, ok.grant.revision.toString()))
    assertEquals(listOf("inv-1"), ok.running)
    assertEquals(emptyList<String>(), (rule.revoke(299, body(grant = true)) as ToolGrantRevokeResult.Revoked).running)
    assertEquals(ToolGrantRevokeResult.Refused(200, "invalid_body"), rule.revoke(200, body()))
    assertEquals(ToolGrantRevokeResult.Conflict("grant_conflict"), rule.revoke(409, body("grant_conflict")))
    assertEquals(ToolGrantRevokeResult.Gone("grant_not_found"), rule.revoke(404, body("grant_not_found")))
    assertEquals(ToolGrantRevokeResult.Gone(null), rule.revoke(410, body()))
    assertEquals(ToolGrantRevokeResult.Refused(401, "device_not_approved"), rule.revoke(401, body("device_not_approved")))
    assertEquals(ToolGrantRevokeResult.Refused(300, null), rule.revoke(300, body(grant = true)))
    assertEquals(ToolGrantRevokeResult.Refused(199, null), rule.revoke(199, body(grant = true)))
    assertEquals(ToolGrantRevokeResult.Refused(408, null), rule.revoke(408, body()))
    assertEquals(ToolGrantRevokeResult.Refused(411, null), rule.revoke(411, body()))
}

/** Watch 4 (core aMigrationAnswerMissingAnItemOrForAnotherDigestIsNeverSent): the migration card is read exactly and answered only whole. */
internal fun guardMigration(rule: ToolRule) {
    val live = migrationDecision()
    val p = rule.migration(live)!!
    assertEquals(listOf("agent-1", A), listOf(p.agentId, p.proposalDigest))
    assertEquals(listOf("knowledge_read", "knowledge_write", "history_search", "web"), p.items.map { it.id })
    assertEquals(listOf("implicit", "implicit", "implicit", "defaults"), p.items.map { it.source })
    assertEquals(listOf(ToolMigrationGrant("read", listOf("read", "list"), listOf("path:$ROOT"))), p.items[0].grants)
    assertEquals(listOf(ToolMigrationGrant("write", listOf("write"), WRITABLE), ToolMigrationGrant("edit", listOf("write"), WRITABLE)), p.items[1].grants)
    assertEquals(listOf(ToolMigrationGrant("zgw_agent_history_search", listOf("search"), emptyList())), p.items[2].grants)
    val one = JsonArray(listOf(legacyItem("web", null, legacyGrant("web_search", null, null))))
    assertEquals("implicit", rule.migration(migrationDecision(items = one))!!.items.single().source)
    assertEquals(listOf(ToolMigrationGrant("web_search", emptyList(), emptyList())), rule.migration(migrationDecision(items = one))!!.items.single().grants)
    assertEquals("agent", rule.migration(migrationDecision(items = JsonArray(listOf(legacyItem("web", "agent", legacyGrant("web_search"))))))!!.items.single().source)
    val all = mapOf("knowledge_read" to true, "knowledge_write" to false, "history_search" to true, "web" to false)
    assertEquals(true, rule.allowed(live, "answer", DecisionResponse.ToolMigration(A, all)))
    assertEquals("other digest", false, rule.allowed(live, "answer", DecisionResponse.ToolMigration(B, all)))
    assertEquals("missing item", false, rule.allowed(live, "answer", DecisionResponse.ToolMigration(A, all - "web")))
    assertEquals("extra item", false, rule.allowed(live, "answer", DecisionResponse.ToolMigration(A, all + ("extra" to true))))
    assertEquals("no items", false, rule.allowed(live, "answer", DecisionResponse.ToolMigration(A, emptyMap())))
    assertEquals("grant answer", false, rule.allowed(live, "answer", DecisionResponse.ToolGrant(true, A)))
    assertEquals("plain confirm", false, rule.allowed(live, "answer", DecisionResponse.Confirmed(true)))
    assertEquals("cancel", false, rule.allowed(live, "answer", DecisionResponse.Deferred))
    assertEquals("no body", false, rule.allowed(live, "answer", null))
    assertEquals("resume mode", false, rule.allowed(live, "resume", DecisionResponse.ToolMigration(A, all)))
    assertEquals("submitted", false, rule.allowed(migrationDecision(status = "submitted"), "answer", DecisionResponse.ToolMigration(A, all)))
    assertEquals("not answerable", false, rule.allowed(migrationDecision(allowed = emptyList()), "answer", DecisionResponse.ToolMigration(A, all)))
    assertEquals("migration answer for a grant card", false, rule.allowed(toolDecision(), "answer", DecisionResponse.ToolMigration(A, all)))
    val ordinary = DecisionInfo(id = "o", revision = 1, method = "confirm", bindingState = "live", allowedActions = listOf("answer"))
    assertEquals("migration answer for an ordinary decision", false, rule.allowed(ordinary, "answer", DecisionResponse.ToolMigration(A, all)))
    // a migration card is never read as a grant card, even when its payload also carries a tool and an operation
    val mixed = migrationDecision { putJsonObject("toolKey") { put("originalName", "read") }; put("operation", "read") }
    assertEquals(null, rule.proposal(mixed))
    assertEquals("grant answer for a mixed migration card", false, rule.allowed(mixed, "answer", DecisionResponse.ToolGrant(true, A)))
    assertEquals(true, rule.allowed(mixed, "answer", DecisionResponse.ToolMigration(A, all)))
    assertEquals(null, rule.migration(migrationDecision(digest = "short")))
    assertEquals(null, rule.migration(migrationDecision(digest = "A".repeat(64))))
    assertEquals(null, rule.migration(migrationDecision(agentId = null)))
    assertEquals(null, rule.migration(migrationDecision(agentId = "")))
    assertEquals(null, rule.migration(migrationDecision(purpose = "agent_tool_grant")))
    assertEquals(null, rule.migration(migrationDecision(items = JsonArray(emptyList()))))
    assertEquals(null, rule.migration(migrationDecision(items = JsonPrimitive("items"))))
    val web = legacyItem("web", "agent", legacyGrant("web_search"))
    assertEquals(null, rule.migration(migrationDecision(items = JsonArray(listOf(web, web)))))
    assertEquals(null, rule.migration(migrationDecision(items = JsonArray(listOf(JsonPrimitive("web"))))))
    assertEquals(null, rule.migration(migrationDecision(items = JsonArray(listOf(legacyItem(null, "agent", legacyGrant("web_search")))))))
    assertEquals(null, rule.migration(migrationDecision(items = JsonArray(listOf(legacyItem("", "agent", legacyGrant("web_search")))))))
    assertEquals(null, rule.migration(migrationDecision(items = JsonArray(listOf(buildJsonObject { put("id", "web") })))))
    assertEquals(null, rule.migration(migrationDecision(items = JsonArray(listOf(legacyItem("web", "agent", JsonPrimitive("grant")))))))
    assertEquals(null, rule.migration(migrationDecision(items = JsonArray(listOf(legacyItem("web", "agent", legacyGrant(null)))))))
    assertEquals(null, rule.migration(migrationDecision(items = JsonArray(listOf(legacyItem("web", "agent", legacyGrant("")))))))
    assertEquals(null, rule.migration(DecisionInfo(id = "o", revision = 1)))
    assertEquals(null, rule.migration(toolDecision()))
}

/** Watch 5 (core resourcesShowFromTheKnowledgeFolderOnAndNeverTheHomePath): a target shows from `knowledge/` on, never the folders above. */
internal fun guardResource(rule: ToolRule) {
    assertEquals("knowledge/", rule.resource("path:$ROOT"))
    assertEquals("knowledge/", rule.resource("path:$ROOT/"))
    assertEquals("knowledge/outputs", rule.resource("path:$ROOT/outputs"))
    assertEquals("knowledge/MEMORY.md", rule.resource("path:$ROOT/MEMORY.md"))
    assertEquals("knowledge/notes/today.md", rule.resource("path:$ROOT/notes/today.md"))
    assertEquals("knowledge/notes", rule.resource("path:knowledge/notes"))
    assertEquals("reports", rule.resource("path:/opt/data/reports"))
    assertEquals("reports", rule.resource("path:/opt/data/reports/"))
    assertEquals("knowledgebase", rule.resource("path:/opt/data/knowledgebase"))
    assertEquals("-", rule.resource("path:"))
    assertEquals("engine/web_search", rule.resource("provider:engine/web_search"))
    assertEquals("own_history", rule.resource("own_history"))
}

/** Watch 6: tool-only migration display keeps each tool and sanitized target once, independent of its operations. */
internal fun guardToolDisplay(rule: ToolRule) {
    val grants = listOf(
        ToolMigrationGrant("zgw_aside", listOf("read", "click"), listOf("path:$ROOT/notes", "provider:engine/web_search")),
        ToolMigrationGrant("zgw_aside", listOf("fill", "future_operation"), listOf("path:$ROOT/notes")),
        ToolMigrationGrant("unknown_tool", emptyList(), listOf("path:$ROOT")),
    )
    val item = ToolMigrationItem("aside", "agent", grants)
    assertEquals(ToolMigrationLines("Aside browser control, unknown_tool", "knowledge/notes, engine/web_search, knowledge/"), rule.display(item, UiLanguage.EN))
    assertEquals(ToolMigrationLines("Aside 브라우저 제어, unknown_tool", "knowledge/notes, engine/web_search, knowledge/"), rule.display(item, UiLanguage.KO))
    assertEquals(rule.display(item, UiLanguage.EN), rule.display(item.copy(grants = grants.map { it.copy(operations = emptyList()) }), UiLanguage.EN))
    assertEquals(ToolMigrationLines("", ""), rule.display(item.copy(grants = emptyList()), UiLanguage.EN))
    assertEquals(ToolMigrationLines("unknown_tool", ""), rule.display(item.copy(grants = listOf(ToolMigrationGrant("unknown_tool", emptyList(), emptyList()))), UiLanguage.EN))
}

private val LOOKUP_KEY = ToolKeyInfo("extension", "aside", "aside_tab_read", "r1")
private val LOOKUP_SCOPE = buildJsonObject { put("tab", "threads") }
private fun lookupProposal(edit: String? = null, purpose: String = "agent_tool_grant") =
    ToolGrantProposal(purpose, "agent-1", "aside_tab_read", "read", LOOKUP_SCOPE, A, "direct", null, LOOKUP_KEY, edit)
private fun lg(id: String, decision: String = "d-$id", key: ToolKeyInfo = LOOKUP_KEY, scope: JsonElement = LOOKUP_SCOPE, agent: String = "agent-1",
    state: String = "active", revision: Int = 1, incarnation: Int = 0, authorityEpoch: Int = 0) =
    AgentToolGrant(id, agent, incarnation, authorityEpoch, toolKey = key, operations = listOf("read"), scope = scope, originDecisionId = decision,
        state = state, revision = revision)
private fun lfill(from: Int, count: Int) = (from until from + count).map { lg("f$it", scope = buildJsonObject { put("tab", "f$it") }) }
private fun lpage(items: List<AgentToolGrant>, next: String? = null, policy: Int? = 7, lifecycle: Int = 0, authority: Int = 0) =
    AgentToolPermissions(items, policy?.let { AgentAccessInfo(agentId = "agent-1", lifecycleEpoch = lifecycle, authorityEpoch = authority, policyRevision = it) }, next)

/** A paged list for the lookup guards: the page for (cursor, how many times that cursor was asked before); every cursor asked, in order. */
private class LookupPages(private val pages: (String?, Int) -> AgentToolPermissions) {
    val asked = mutableListOf<String?>()
    fun load(cursor: String?): AgentToolPermissions {
        val again = asked.count { it == cursor }
        asked.add(cursor)
        return pages(cursor, again)
    }
}

/** Watch 7 (core theFiftyFirstGrantOnPageTwoIsTheCardsGrant, noGrantIsConcludedOnlyAfterTheLastPage): every page, own cursor only. */
internal fun guardLookupPages(rule: ToolRule) {
    val own = lg("own", decision = "t1", revision = 3)
    val two = LookupPages { cursor, _ -> if (cursor == null) lpage(lfill(0, 50), next = "c1") else lpage(listOf(own)) }
    assertEquals(ToolGrantLookup.Found(own, 7), rule.lookup("t1", lookupProposal(), two::load))
    assertEquals(listOf(null, "c1"), two.asked)
    val three = LookupPages { cursor, _ -> when (cursor) { null -> lpage(lfill(0, 50), next = "c1"); "c1" -> lpage(lfill(50, 50), next = "c2"); else -> lpage(lfill(100, 1)) } }
    assertEquals(ToolGrantLookup.NoGrant(7), rule.lookup("t1", lookupProposal(), three::load))
    assertEquals(listOf(null, "c1", "c2"), three.asked)
    assertEquals(ToolGrantLookup.NoGrant(0), rule.lookup("t1", lookupProposal()) { lpage(emptyList(), policy = null) })
    assertEquals(ToolGrantLookup.Found(own, 0), rule.lookup("t1", lookupProposal()) { lpage(listOf(own), policy = null) })
}

/** Watch 8 (core aGrantOfAnotherRegistrationScopeOrAgentIsNeverTheCardsGrant, anEditCardFindsItsGrantByIdOnly): exact identity only. */
internal fun guardLookupIdentity(rule: ToolRule) {
    val others = listOf(
        lg("registration", key = LOOKUP_KEY.copy(registrationDigest = "r2")), lg("owner", key = LOOKUP_KEY.copy(ownerId = "other")),
        lg("source", key = LOOKUP_KEY.copy(sourceKind = "mcp")), lg("name-only", key = ToolKeyInfo(originalName = "aside_tab_read")),
        lg("scope", scope = buildJsonObject { put("tab", "other") }), lg("agent", decision = "t1", agent = "agent-2"), lg("agent-reuse", agent = "agent-2"),
    )
    assertEquals(ToolGrantLookup.NoGrant(7), rule.lookup("t1", lookupProposal()) { lpage(others) })
    val edited = lg("g-edit", decision = "older", scope = buildJsonObject { put("tab", "was") })
    assertEquals(ToolGrantLookup.Found(edited, 7), rule.lookup("t1", lookupProposal(edit = "g-edit")) { lpage(listOf(lg("same-key"), lg("decision", decision = "t1"), edited)) })
    assertEquals(ToolGrantLookup.NoGrant(7), rule.lookup("t1", lookupProposal(edit = "g-edit")) { lpage(listOf(lg("same-key"), lg("decision", decision = "t1"))) })
    val suspended = lg("own", decision = "t1", state = "suspended")
    assertEquals(ToolGrantLookup.NoGrant(7), rule.lookup("t1", lookupProposal()) { if (it == null) lpage(listOf(lg("reused", decision = "older")), next = "c1") else lpage(listOf(suspended)) })
    assertEquals(ToolGrantLookup.NoGrant(7), rule.lookup("t1", lookupProposal()) { lpage(listOf(suspended, lg("reused", decision = "older"))) })
}

/** Watch 9 (core theGrantTheGatewayReusedCountsOnlyAfterTheWholeList): the reused grant counts only after the last page, first one wins. */
internal fun guardLookupReuse(rule: ToolRule) {
    val first = lg("reused-1", decision = "older")
    val second = lg("reused-2", decision = "older-2")
    val own = lg("own", decision = "t1")
    assertEquals(ToolGrantLookup.Found(own, 7), rule.lookup("t1", lookupProposal()) { if (it == null) lpage(listOf(first), next = "c1") else lpage(listOf(own)) })
    assertEquals(ToolGrantLookup.Found(first, 7), rule.lookup("t1", lookupProposal()) { if (it == null) lpage(listOf(first), next = "c1") else lpage(listOf(second)) })
    assertEquals(ToolGrantLookup.Found(first, 7), rule.lookup("t1", lookupProposal()) { lpage(listOf(lg("inactive", decision = "x", state = "suspended"), first, second)) })
    assertEquals(ToolGrantLookup.NoGrant(7), rule.lookup("t1", lookupProposal(purpose = "agent_tool_action")) { lpage(listOf(first)) })
    assertEquals(ToolGrantLookup.NoGrant(7), rule.lookup("t1", lookupProposal(edit = "g-edit")) { lpage(listOf(first)) })
}

/**
 * Watch 13 (core theReusedGrantIsOnlyOneOfTheCurrentIncarnationAndAuthorityEpoch, V-t28-1): the reused grant must be of the list's
 * lifecycle incarnation and authority epoch. Each pair differs in exactly one of the two; the values differ from each other so a
 * swapped field is caught too.
 */
internal fun guardLookupEpochs(rule: ToolRule) {
    val restored = lg("restored", decision = "older", incarnation = 1, authorityEpoch = 3)
    val current = lg("current", decision = "newer", incarnation = 2, authorityEpoch = 3)
    assertEquals(ToolGrantLookup.Found(current, 7), rule.lookup("t1", lookupProposal()) { lpage(listOf(restored, current), lifecycle = 2, authority = 3) })
    assertEquals(ToolGrantLookup.NoGrant(7), rule.lookup("t1", lookupProposal()) { lpage(listOf(restored), lifecycle = 2, authority = 3) })
    assertEquals(ToolGrantLookup.Found(restored, 7), rule.lookup("t1", lookupProposal()) { lpage(listOf(current, restored), lifecycle = 1, authority = 3) })
    val oldEpoch = lg("old-epoch", decision = "older", incarnation = 2, authorityEpoch = 3)
    val newEpoch = lg("new-epoch", decision = "newer", incarnation = 2, authorityEpoch = 4)
    assertEquals(ToolGrantLookup.Found(newEpoch, 7), rule.lookup("t1", lookupProposal()) { lpage(listOf(oldEpoch, newEpoch), lifecycle = 2, authority = 4) })
    assertEquals(ToolGrantLookup.NoGrant(7), rule.lookup("t1", lookupProposal()) { lpage(listOf(oldEpoch), lifecycle = 2, authority = 4) })
    assertEquals(ToolGrantLookup.Found(oldEpoch, 7), rule.lookup("t1", lookupProposal()) { lpage(listOf(newEpoch, oldEpoch), lifecycle = 2, authority = 3) })
    assertEquals(ToolGrantLookup.NoGrant(0), rule.lookup("t1", lookupProposal()) { lpage(listOf(current), policy = null) })
    val own = lg("own", decision = "t1", incarnation = 1, authorityEpoch = 2)
    assertEquals(ToolGrantLookup.Found(own, 7), rule.lookup("t1", lookupProposal()) { lpage(listOf(current, own), lifecycle = 2, authority = 3) })
}

/** Watch 10 (core aStaleCursorDropsTheReadPagesAndStartsFromTheFirstPage, pagesOfTwoPolicyRevisionsAreNeverMixed, aListThatStaysStaleFailsAfterTheRetries). */
internal fun guardLookupStale(rule: ToolRule) {
    val fresh = lg("own", decision = "t1", revision = 4)
    val stale = LookupPages { cursor, again ->
        when {
            cursor == null && again == 0 -> lpage(lfill(0, 50), next = "c1")
            cursor == null -> lpage(listOf(fresh), policy = 8)
            else -> throw GatewayException(409, "cursor_stale")
        }
    }
    assertEquals(ToolGrantLookup.Found(fresh, 8), rule.lookup("t1", lookupProposal(), stale::load))
    assertEquals(listOf(null, "c1", null), stale.asked)
    val mixed = LookupPages { cursor, again ->
        when {
            cursor == null && again == 0 -> lpage(listOf(lg("reused", decision = "older")), next = "c1", policy = 7)
            cursor == null -> lpage(listOf(fresh), policy = 8)
            else -> lpage(lfill(0, 1), policy = 8)
        }
    }
    assertEquals(ToolGrantLookup.Found(fresh, 8), rule.lookup("t1", lookupProposal(), mixed::load))
    assertEquals(listOf(null, "c1", null), mixed.asked)
    val never = LookupPages { cursor, _ -> if (cursor == null) lpage(lfill(0, 50), next = "c1") else throw GatewayException(409, "cursor_stale") }
    assertEquals("cursor_stale", (runCatching { rule.lookup("t1", lookupProposal(), never::load) }.exceptionOrNull() as GatewayException).error)
    assertEquals(2 * (1 + TOOL_GRANT_STALE_RETRIES), never.asked.size)
    // A revision that changes on every read ends like the gateway's own stale cursor: 409 cursor_stale.
    val moving = LookupPages { cursor, again -> if (cursor == null) lpage(lfill(0, 1), next = "c$again", policy = again) else lpage(lfill(1, 1), policy = 100 + again) }
    val ended = runCatching { rule.lookup("t1", lookupProposal(), moving::load) }.exceptionOrNull() as GatewayException
    assertEquals(409 to "cursor_stale", ended.status to ended.error)
    assertEquals(2 * (1 + TOOL_GRANT_STALE_RETRIES), moving.asked.size)
}

/** Watch 11 (core aFailureOnAnyPageThrowsAndIsNeverNoGrant, aRepeatedCursorStopsTheRead): a failure is thrown, never concluded as no grant. */
internal fun guardLookupFailure(rule: ToolRule) {
    for (failure in listOf(GatewayException(401, "device_not_approved"), GatewayException(400, "cursor_invalid"), java.io.IOException("reset"))) {
        val pages = LookupPages { cursor, _ -> if (cursor == null) lpage(lfill(0, 50), next = "c1") else throw failure }
        assertEquals(failure, runCatching { rule.lookup("t1", lookupProposal(), pages::load) }.exceptionOrNull())
        assertEquals(listOf(null, "c1"), pages.asked)
    }
    val loop = LookupPages { _, _ -> lpage(lfill(0, 1), next = "c1") }
    // The gateway answered 200 with a cursor it had already given.
    val repeated = runCatching { rule.lookup("t1", lookupProposal(), loop::load) }.exceptionOrNull() as GatewayException
    assertEquals(200 to "cursor_repeated", repeated.status to repeated.error)
    assertEquals(listOf(null, "c1"), loop.asked)
}

/** Watch 12 (core theProposalCarriesItsWholeToolKey, anEditCardFindsItsGrantByIdOnly): the card names its exact ToolKey and edited grant. */
internal fun guardProposalIdentity(rule: ToolRule) {
    fun card(key: JsonObjectBuilder.() -> Unit, extra: JsonObjectBuilder.() -> Unit = {}) = DecisionInfo(
        id = "t1", revision = 2, method = "confirm", bindingState = "live", status = "pending", allowedActions = listOf("answer"),
        payload = buildJsonObject {
            put("purpose", "agent_tool_grant"); put("agentId", "agent-1"); putJsonObject("toolKey", key); put("operation", "read"); put("proposalDigest", A); extra()
        },
    )
    val full: JsonObjectBuilder.() -> Unit = { put("sourceKind", "extension"); put("ownerId", "aside"); put("originalName", "aside_tab_read"); put("registrationDigest", "r1") }
    val plain = rule.proposal(card(full))!!
    assertEquals(LOOKUP_KEY, plain.toolKey)
    assertEquals(null, plain.editGrantId)
    assertEquals("g-edit", rule.proposal(card(full) { putJsonObject("edit") { put("grantId", "g-edit"); put("baseRevision", 2) } })!!.editGrantId)
    assertEquals(null, rule.proposal(card(full) { putJsonObject("edit") { put("grantId", "") } })!!.editGrantId)
    assertEquals(null, rule.proposal(card(full) { putJsonObject("edit") { put("baseRevision", 2) } })!!.editGrantId)
    assertEquals(null, rule.proposal(card(full) { put("edit", "g-edit") })!!.editGrantId)
    assertEquals(ToolKeyInfo("", "", "aside_tab_read", ""), rule.proposal(card({ put("originalName", "aside_tab_read") }))!!.toolKey)
}

/** As [NotificationMutator.reason]: a return-null replacement of an existing literal null return cannot change behavior. */
private fun CodeMutator.reason(mutant: CodeMutator.Mutant): String? {
    excludedReason(mutant)?.let { return it }
    if (!mutant.id.endsWith(":returnNull")) return null
    val node = org.objectweb.asm.tree.ClassNode()
    org.objectweb.asm.ClassReader(original).accept(node, 0)
    val method = node.methods.single { it.name + it.desc == mutant.method }
    var previous = method.instructions[mutant.index].previous
    while (previous != null && previous.opcode < 0) previous = previous.previous
    return if (previous?.opcode == org.objectweb.asm.Opcodes.ACONST_NULL) "existing literal null return remains null" else null
}

private fun call(method: Method, vararg args: Any?): Any? = try {
    method.invoke(null, *args)
} catch (e: InvocationTargetException) {
    throw e.targetException
}

/** Every rule of one loaded `DecisionsKt` (the shipped class or a mutant), so a mutant is exercised through each entry point that reaches it. */
private fun decisionsRule(decisions: Class<*>): ToolRule {
    val methods = decisions.declaredMethods
    val allowed = methods.single { it.name == "toolAnswerAllowed" }
    val proposal = methods.single { it.name == "toolGrantProposal" }
    val migration = methods.single { it.name == "toolMigrationProposal" }
    val resource = methods.single { it.name == "resourceText" }
    val display = methods.single { it.name == "displayLines" }
    val errorText = methods.single { it.name == "toolErrorText" }
    val closedReason = methods.single { it.name == "closedReasonText" }
    return ToolRule(
        { d, m, b -> call(allowed, d, m, b) as Boolean }, { call(proposal, it) as ToolGrantProposal? }, ::toolGrantRevokeOf,
        { call(migration, it) as ToolMigrationProposal? }, { call(resource, it) as String },
        { item, lang -> call(display, item, lang) as ToolMigrationLines },
        errorText = { s, e, lang -> call(errorText, s, e, lang) as String }, closedReason = { r, lang -> call(closedReason, r, lang) as String },
    )
}

/** The same mutator on the tool card's refusal words and a closed card's reason words in `DecisionsKt` (F3-N2). */
internal object ToolTextMutator : CodeMutator("dev.zigmini.core.DecisionsKt", { it == "toolErrorText" || it == "closedReasonText" }, emptyMap()) {
    fun ruleOf(bytes: ByteArray): ToolRule = decisionsRule(load(bytes))
}

/** The in-house bytecode mutator ([CodeMutator]) on the tool answer rule and the proposal reader in `DecisionsKt`. */
internal object ToolAnswerMutator : CodeMutator("dev.zigmini.core.DecisionsKt", { it == "toolAnswerAllowed" || it == "toolGrantProposal" }, emptyMap()) {
    fun ruleOf(bytes: ByteArray): ToolRule = decisionsRule(load(bytes))
}

/** The same mutator on the migration card reader and the resource text in `DecisionsKt` (work f93e1399). */
internal object ToolMigrationMutator : CodeMutator("dev.zigmini.core.DecisionsKt", { it == "toolMigrationProposal" || it == "resourceText" }, emptyMap()) {
    fun ruleOf(bytes: ByteArray): ToolRule = decisionsRule(load(bytes))
}

/** Actual bytecode mutations of the tool-only migration display. */
internal object ToolDisplayMutator : CodeMutator("dev.zigmini.core.DecisionsKt", { it == "displayLines" }, mapOf(
    // grants and flatMap's ArrayList are Collections: collectionSizeOrDefault always reads size, never its fallback.
    Regex("displayLines@BIPUSH#[02]:10to(9|11)") to "map capacity fallback is unused for the List grants and flatMap ArrayList",
    // The supplied separator and joinToString's default separator are both exactly comma-space.
    Regex("displayLines@BIPUSH#[13]:62to63") to "default mask changes only the separator to the same comma-space value",
    // Bit 8 of mask 62 supplies default limit -1; the passed limit (0, 1 or -1) is never read.
    Regex("displayLines@ICONST_0#(3|10):0to(1|-1)") to "joinToString default mask always replaces the passed limit with -1",
)) {
    fun ruleOf(bytes: ByteArray): ToolRule = decisionsRule(load(bytes))
}

/** The same mutator on the paged grant lookup of a tool card in `ProtocolKt` (todo 28). */
internal object ToolLookupMutator : CodeMutator("dev.zigmini.core.ProtocolKt", { it == "findToolGrant" || it == "readToolGrant" }, mapOf(
    Regex("readToolGrant@ICONST_4#[01]:4to[35]") to
        "GatewayException has one defaulted parameter, detail, and its default is null: the call passes null in that place too, so the mask bit changes nothing (javap -c)",
)) {
    fun ruleOf(bytes: ByteArray): ToolRule {
        val lookup = load(bytes).declaredMethods.single { it.name == "findToolGrant" }
        return ToolRule(::toolAnswerAllowed, { it.toolGrantProposal() }, ::toolGrantRevokeOf, lookup = { id, p, load -> call(lookup, id, p, load) as ToolGrantLookup })
    }
}

/** The same mutator on the revoke reply mapping in `ProtocolKt`. */
internal object ToolRevokeMutator : CodeMutator("dev.zigmini.core.ProtocolKt", { it == "toolGrantRevokeOf" }, emptyMap()) {
    fun ruleOf(bytes: ByteArray): ToolRule {
        val revoke = load(bytes).declaredMethods.single { it.name == "toolGrantRevokeOf" }
        return ToolRule(::toolAnswerAllowed, { it.toolGrantProposal() }, { s, b -> call(revoke, s, b) as ToolGrantRevokeResult })
    }
}

class AgentToolPermissionGuardTest {
    @Test fun onlyALiveStructuredAnswerForTheShownProposalGoesOut() = guardToolAnswer(shippedToolRule)

    @Test fun anAnswerForAnotherProposalIsNeverSent() = guardOldProposal(shippedToolRule)

    @Test fun revokeRepliesMapToOneResult() = guardRevoke(shippedToolRule)

    @Test fun aMigrationCardIsReadExactlyAndAnsweredOnlyWhole() = guardMigration(shippedToolRule)

    @Test fun aTargetShowsFromTheKnowledgeFolderOn() = guardResource(shippedToolRule)

    @Test fun migrationDisplayShowsOnlyDistinctToolsAndTargets() = guardToolDisplay(shippedToolRule)

    @Test fun theLookupReadsEveryPageWithItsOwnCursor() = guardLookupPages(shippedToolRule)

    @Test fun theLookupTakesOnlyTheCardsExactGrant() = guardLookupIdentity(shippedToolRule)

    @Test fun theReusedGrantCountsOnlyAfterTheWholeList() = guardLookupReuse(shippedToolRule)

    @Test fun aStaleListIsReadAgainAndNeverMixed() = guardLookupStale(shippedToolRule)

    @Test fun aFailedReadThrowsAndIsNeverNoGrant() = guardLookupFailure(shippedToolRule)

    @Test fun theCardNamesItsExactToolKeyAndEditedGrant() = guardProposalIdentity(shippedToolRule)

    @Test fun theReusedGrantIsOnlyOfTheCurrentIncarnationAndEpoch() = guardLookupEpochs(shippedToolRule)

    @Test fun aToolRefusalReadsInWordsNeverAsItsCode() = guardToolErrorText(shippedToolRule)

    @Test fun aClosedCardReadsHowItEndedNeverAsItsCode() = guardClosedReason(shippedToolRule)
}

/**
 * Mutation run for the 294 tool permission rules, local only like [InboxRulesMutationTest]: each run picks [MUTANTS] code
 * mutants per target at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs every mutant) and runs the six
 * watch guards against each one. A surviving mutant fails the run; the log goes to build/mutation/agent-tool-permissions.txt.
 */
class AgentToolPermissionMutationTest {
    @Test
    fun seededCodeMutantsOfTheToolPermissionRulesAreKilledByTheWatchGuards() {
        val seed = testSeed("agentToolPermissionMutants", env = "ZGW_MUTATION_SEED")
        val random = Random(seed)
        fun guards(rule: ToolRule) {
            guardToolAnswer(rule)
            guardOldProposal(rule)
            guardRevoke(rule)
            guardMigration(rule)
            guardResource(rule)
            guardToolDisplay(rule)
            guardLookupPages(rule)
            guardLookupIdentity(rule)
            guardLookupReuse(rule)
            guardLookupStale(rule)
            guardLookupFailure(rule)
            guardProposalIdentity(rule)
            guardLookupEpochs(rule)
            guardToolErrorText(rule)
            guardClosedReason(rule)
        }
        guards(ToolAnswerMutator.ruleOf(ToolAnswerMutator.original))
        guards(ToolRevokeMutator.ruleOf(ToolRevokeMutator.original))
        guards(ToolMigrationMutator.ruleOf(ToolMigrationMutator.original))
        guards(ToolDisplayMutator.ruleOf(ToolDisplayMutator.original))
        guards(ToolLookupMutator.ruleOf(ToolLookupMutator.original))
        guards(ToolTextMutator.ruleOf(ToolTextMutator.original))
        val targets = listOf(
            ToolAnswerMutator to ToolAnswerMutator::ruleOf, ToolRevokeMutator to ToolRevokeMutator::ruleOf, ToolMigrationMutator to ToolMigrationMutator::ruleOf,
            ToolDisplayMutator to ToolDisplayMutator::ruleOf, ToolLookupMutator to ToolLookupMutator::ruleOf, ToolTextMutator to ToolTextMutator::ruleOf,
        )
        // build.sh reads the seed from the one line starting with `seed=`; each target gets its own `target=` line.
        val log = StringBuilder("seed=$seed\n")
        val survivors = mutableListOf<String>()
        val pool = Executors.newCachedThreadPool { Thread(it).apply { isDaemon = true } }
        try {
            for ((mutator, ruleOf) in targets) {
                val all = mutator.all()
                val (excluded, candidates) = all.partition { mutator.reason(it) != null }
                val chosen = if (System.getenv("ZGW_MUTANTS") == "all") candidates else candidates.shuffled(random).take(MUTANTS)
                log.append("target=${mutator::class.simpleName} mutants=${all.size} excluded=${excluded.size} chosen=${chosen.size}\n")
                for (mutant in excluded) log.append("excluded ${mutant.id}: ${mutator.reason(mutant)}\n")
                for (mutant in chosen) {
                    val run = pool.submit { guards(ruleOf(mutator.bytesOf(mutant))) }
                    val result = try {
                        run.get(2, TimeUnit.SECONDS)
                        survivors.add(mutant.id)
                        "SURVIVED"
                    } catch (e: ExecutionException) {
                        "killed: ${e.cause?.javaClass?.simpleName}: ${e.cause?.message?.lineSequence()?.first()}"
                    } catch (e: TimeoutException) {
                        run.cancel(true)
                        "killed: timeout"
                    }
                    log.append("${mutant.id} $result\n")
                }
            }
        } finally {
            pool.shutdownNow()
        }
        print(log)
        File("build/mutation").apply { mkdirs() }.resolve("agent-tool-permissions.txt").writeText(log.toString())
        assertTrue("seed=$seed: surviving mutants $survivors (replay: ZGW_MUTATION_SEED=$seed)", survivors.isEmpty())
    }

    private companion object {
        const val MUTANTS = 12
    }
}

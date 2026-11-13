package dev.zigmini.app

import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.DecisionResponse
import dev.zigmini.core.ToolGrantProposal
import dev.zigmini.core.ToolGrantRevokeResult
import dev.zigmini.core.ToolMigrationGrant
import dev.zigmini.core.ToolMigrationItem
import dev.zigmini.core.ToolMigrationLines
import dev.zigmini.core.ToolMigrationProposal
import dev.zigmini.core.UiLanguage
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
    return ToolRule(
        { d, m, b -> call(allowed, d, m, b) as Boolean }, { call(proposal, it) as ToolGrantProposal? }, ::toolGrantRevokeOf,
        { call(migration, it) as ToolMigrationProposal? }, { call(resource, it) as String },
        { item, lang -> call(display, item, lang) as ToolMigrationLines },
    )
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
        }
        guards(ToolAnswerMutator.ruleOf(ToolAnswerMutator.original))
        guards(ToolRevokeMutator.ruleOf(ToolRevokeMutator.original))
        guards(ToolMigrationMutator.ruleOf(ToolMigrationMutator.original))
        guards(ToolDisplayMutator.ruleOf(ToolDisplayMutator.original))
        val targets = listOf(
            ToolAnswerMutator to ToolAnswerMutator::ruleOf, ToolRevokeMutator to ToolRevokeMutator::ruleOf, ToolMigrationMutator to ToolMigrationMutator::ruleOf,
            ToolDisplayMutator to ToolDisplayMutator::ruleOf,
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

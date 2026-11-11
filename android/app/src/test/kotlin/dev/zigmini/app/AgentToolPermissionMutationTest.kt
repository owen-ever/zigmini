package dev.zigmini.app

import dev.zigmini.core.DecisionInfo
import dev.zigmini.core.DecisionResponse
import dev.zigmini.core.ToolGrantProposal
import dev.zigmini.core.ToolGrantRevokeResult
import dev.zigmini.core.toolAnswerAllowed
import dev.zigmini.core.toolGrantProposal
import dev.zigmini.core.toolGrantRevokeOf
import kotlinx.serialization.json.JsonObject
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
)

internal val shippedToolRule = ToolRule(::toolAnswerAllowed, { it.toolGrantProposal() }, ::toolGrantRevokeOf)

private val A = "a".repeat(64)
private val B = "b".repeat(64)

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

/** The in-house bytecode mutator ([CodeMutator]) on the tool answer rule and the proposal reader in `DecisionsKt`. */
internal object ToolAnswerMutator : CodeMutator("dev.zigmini.core.DecisionsKt", { it == "toolAnswerAllowed" || it == "toolGrantProposal" }, emptyMap()) {
    fun ruleOf(bytes: ByteArray): ToolRule {
        val methods = load(bytes).declaredMethods
        val allowed = methods.single { it.name == "toolAnswerAllowed" }
        val proposal = methods.single { it.name == "toolGrantProposal" }
        return ToolRule({ d, m, b -> call(allowed, d, m, b) as Boolean }, { call(proposal, it) as ToolGrantProposal? }, ::toolGrantRevokeOf)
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
}

/**
 * Mutation run for the 294 tool permission rules, local only like [InboxRulesMutationTest]: each run picks [MUTANTS] code
 * mutants per target at random (ZGW_MUTATION_SEED replays a run; ZGW_MUTANTS=all runs every mutant) and runs the three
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
        }
        guards(ToolAnswerMutator.ruleOf(ToolAnswerMutator.original))
        guards(ToolRevokeMutator.ruleOf(ToolRevokeMutator.original))
        val targets = listOf(ToolAnswerMutator to ToolAnswerMutator::ruleOf, ToolRevokeMutator to ToolRevokeMutator::ruleOf)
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

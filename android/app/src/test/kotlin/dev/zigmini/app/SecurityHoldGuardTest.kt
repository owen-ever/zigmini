package dev.zigmini.app

import dev.zigmini.core.*
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.*
import org.junit.Test
import java.lang.reflect.InvocationTargetException

private const val SECURITY_TARGET = "dev.zigmini.core.SecurityHoldsKt"
internal val securityTargets = setOf(
    "securityCanChoose", "securityCanApprove", "securityAcceptRevision", "securityResponseCurrent",
    "securityIntent", "securityBadge", "securityCanonicalComplete", "securityCanHide", "securityHoldResult",
)
private fun isSecurityTarget(name: String) = name in securityTargets
internal object SecurityHoldsMutator : CodeMutator(SECURITY_TARGET, ::isSecurityTarget,
    zeroTestedSites(SECURITY_TARGET, ::isSecurityTarget) +
        illTypedBooleanArguments(SECURITY_TARGET, ::isSecurityTarget) +
        defaultMasks(SECURITY_TARGET, ::isSecurityTarget) +
        mapOf(Regex(Regex.escape("securityCanonicalComplete@IFEQ#1:negate")) to
            "List is a Collection and the preceding not-empty check already passed; skipping all's empty-collection shortcut reaches the same iterator",
            Regex("^" + Regex.escape("securityCanonicalComplete@ICONST_1#1:1to0") + "$") to
                "javap offset 52 is all's empty-collection shortcut. The same list already passed isEmpty at offsets 10-23, with no mutation before the second check at 44-49, so offset 52 is unreachable."))

/** Each guard calls the actual shipped helper, or the same helper with bytecode changed by CodeMutator. */
internal class SecurityRules(bytes: ByteArray) {
    private val methods = SecurityHoldsMutator.load(bytes).declaredMethods.associateBy { it.name }
    fun call(name: String, vararg args: Any?): Any? = try {
        methods.getValue(name).invoke(null, *args)
    } catch (e: InvocationTargetException) { throw e.targetException }
}

internal fun securityGuard(rule: SecurityRules, index: Int) {
    val flags = listOf(false, true)
    when (index) {
        0 -> for (status in listOf("pending", "processing", "sent", "cancelled", "failed", "unconfirmed", "unknown"))
            for (busy in flags) for (unknown in flags) assertEquals(status == "pending" && !busy && !unknown,
                rule.call("securityCanChoose", status, busy, unknown))
        1 -> for (online in flags) for (supported in flags) for (complete in flags) for (selectable in flags)
            assertEquals(online && supported && complete && selectable, rule.call("securityCanApprove", online, supported, complete, selectable))
        2 -> for (current in listOf(1, 2, 10)) for (incoming in listOf(current - 1, current, current + 1))
            assertEquals(incoming >= current, rule.call("securityAcceptRevision", incoming, current))
        3 -> for (start in listOf(1L, 2L, 3L)) for (current in listOf(1L, 2L, 3L))
            for (server in listOf("a", "b")) assertEquals(start == current && server == "a",
                rule.call("securityResponseCurrent", start, current, server, "a"))
        4 -> for (send in flags) for (remember in listOf(null, false, true)) {
            val body = rule.call("securityIntent", send, remember) as JsonObject
            val expected = mutableMapOf("send" to JsonPrimitive(send))
            if (send && remember != null) expected["remember"] = JsonPrimitive(remember)
            assertEquals(JsonObject(expected), body)
        }
        5 -> for (status in listOf("pending", "failed", "unconfirmed", "processing", "sent", "cancelled", "unknown"))
            assertEquals(status in setOf("pending", "failed", "unconfirmed"), rule.call("securityBadge", status))
        6 -> for (values in listOf(emptyList(), listOf(""), listOf("a"), listOf("a", ""), listOf("", "b"), listOf("a", "b"), listOf(" ")))
            assertEquals(values.isNotEmpty() && values.none { it.isEmpty() }, rule.call("securityCanonicalComplete", values))
        7 -> for (terminal in flags) for (processing in flags)
            assertEquals(terminal && !processing, rule.call("securityCanHide", terminal, processing))
        8 -> {
            for (phase in listOf("pending", "processing", "sent", "cancelled", "failed", "unconfirmed")) {
                val hold = JsonObject(mapOf("id" to JsonPrimitive("h"), "revision" to JsonPrimitive(4),
                    "status" to JsonPrimitive(phase), "remembered" to JsonPrimitive(true)))
                for (status in listOf(200, 202, 409, 502, 503)) {
                    val expected = SecurityHoldResult(status, SecurityHold("h", revision = 4, status = phase, remembered = true))
                    assertEquals(expected, rule.call("securityHoldResult", status, hold))
                    assertEquals(expected, rule.call("securityHoldResult", status, JsonObject(mapOf("held" to hold))))
                }
            }
            for (raw in listOf(
                """{"id":"h","outcome":"sent"}""",
                """{"id":"h","revision":3}""",
                """{"id":"h","revision":3,"remembered":true}""",
                """{"id":"h","status":"sent","remembered":true}""",
                """{"id":"h","revision":3,"status":"sent"}""",
                """{"id":"h","revision":3,"status":"sent","remembered":null}""",
                """{"id":"h","revision":3,"status":"future-state","remembered":true}""",
            )) {
                val body = GatewayJson.parseToJsonElement(raw) as JsonObject
                assertEquals(SecurityHoldResult(200, null), rule.call("securityHoldResult", 200, body))
            }
            assertEquals(SecurityHoldResult(404, null), rule.call("securityHoldResult", 404, JsonObject(emptyMap())))
        }
        else -> error("unknown guard")
    }
}

internal fun securityGuards(rule: SecurityRules) { for (index in 0..8) securityGuard(rule, index) }

class SecurityHoldGuardTest {
    private val rule get() = SecurityRules(SecurityHoldsMutator.original)
    @Test fun selectableOnlyPendingWithoutLocalLock() = securityGuard(rule, 0)
    @Test fun approvalRequiresAllFourConditions() = securityGuard(rule, 1)
    @Test fun revisionsAcceptEqualAndRejectOlder() = securityGuard(rule, 2)
    @Test fun responsesRequireSameConnectionAndServer() = securityGuard(rule, 3)
    @Test fun consentIsNeverInferredFromLegacySend() = securityGuard(rule, 4)
    @Test fun badgeCountsOnlyRequiredStates() = securityGuard(rule, 5)
    @Test fun everyCanonicalValueMustBeComplete() = securityGuard(rule, 6)
    @Test fun cannotHideProcessingOrPending() = securityGuard(rule, 7)
    @Test fun errorBodiesStillCarryAuthoritativeState() = securityGuard(rule, 8)
    @Test fun everyGuardedRegionHasMutationCandidates() {
        val candidates = SecurityHoldsMutator.all().filter { SecurityHoldsMutator.excludedReason(it) == null }
        for (name in securityTargets) assertTrue(name, candidates.any { it.method.startsWith("$name(") })
    }
}

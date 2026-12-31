package dev.zigmini.app

import dev.zigmini.core.GatewayException
import dev.zigmini.core.PairingStatus
import dev.zigmini.core.pairingStatusOf
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method

/** Bug 51 rules: the shipped `pairingStatusOf` and `clearsCredential`, or a code mutant of one of them. */
internal class PairingRule(
    val parse: (Int, String) -> PairingStatus,
    val clears: (String, Boolean) -> Boolean,
)

internal val shippedPairing = PairingRule(::pairingStatusOf, ::clearsCredential)

private fun PairingRule.rejects(code: Int, body: String, why: String): GatewayException = try {
    parse(code, body)
    fail("$why: HTTP $code '$body' must throw, not become a pairing answer")
    throw AssertionError()
} catch (e: GatewayException) {
    assertEquals("$why: status", code, e.status)
    e
}

/** Mutation guard 1: only a 2xx JSON object with a string `state` is a pairing answer; everything else throws. */
internal fun guardStatusParsing(rule: PairingRule) {
    assertEquals("2xx none", "none", rule.parse(200, """{"state":"none"}""").state)
    assertEquals("2xx with a key the app no longer reads", "approved", rule.parse(200, """{"state":"approved","reenroll":true}""").state)
    assertEquals("2xx approved", "approved", rule.parse(200, """{"state":"approved"}""").state)
    assertEquals("299 is 2xx", "pending", rule.parse(299, """{"state":"pending"}""").state)
    rule.rejects(502, "<html>Bad gateway</html>", "proxy HTML 502")
    assertEquals("JSON 502 keeps the error", "bad_gateway", rule.rejects(502, """{"error":"bad_gateway"}""", "JSON 502").error)
    assertEquals("non-JSON error names the status", "http_503", rule.rejects(503, "down", "plain 503").error)
    rule.rejects(503, """{"state":"none"}""", "5xx with state none")
    rule.rejects(404, """{"state":"none"}""", "404 with state none")
    rule.rejects(300, """{"state":"none"}""", "300 is not 2xx")
    rule.rejects(199, """{"state":"none"}""", "199 is not 2xx")
    rule.rejects(200, "<html>portal</html>", "non-JSON 200")
    rule.rejects(200, "", "empty 200")
    rule.rejects(200, "[]", "JSON array 200")
    rule.rejects(200, "{}", "200 without state")
    rule.rejects(200, """{"state":1}""", "200 with a number state")
}

/** Mutation guard 2: only the gateway's `none` with a saved credential drops the credential. */
internal fun guardClearDecision(rule: PairingRule) {
    assertTrue("none with a credential clears", rule.clears("none", true))
    assertFalse("none without a credential has nothing to clear", rule.clears("none", false))
    for (state in listOf("approved", "pending", "denied", "trusted")) assertFalse("$state keeps the credential", rule.clears(state, true))
}

internal object PairingParseMutator : CodeMutator("dev.zigmini.core.ProtocolKt", { it == "pairingStatusOf" }, mapOf(
    Regex("pairingStatusOf@ICONST_4#[01]:4to[35]") to
        "GatewayException has one defaulted parameter, detail, and its default is null: the call passes null in that place too, so the mask bit changes nothing (javap -c)",
))

internal object PairingDecisionMutator : CodeMutator("dev.zigmini.app.PairingDecisionKt", { it == "clearsCredential" }, emptyMap())

internal fun invoke(method: Method, vararg args: Any): Any? = try {
    method.invoke(null, *args)
} catch (e: InvocationTargetException) {
    throw e.targetException
}

internal fun pairingRuleOf(parse: ByteArray?, clears: ByteArray?): PairingRule {
    val p = parse?.let { b -> PairingParseMutator.load(b).declaredMethods.single { it.name == "pairingStatusOf" } }
    val c = clears?.let { b -> PairingDecisionMutator.load(b).declaredMethods.single { it.name == "clearsCredential" } }
    return PairingRule(
        if (p == null) shippedPairing.parse else { code, body -> invoke(p, code, body) as PairingStatus },
        if (c == null) shippedPairing.clears else { state, has -> invoke(c, state, has) as Boolean },
    )
}

class PairingStatusGuardTest {
    @Test fun onlyA2xxJsonStateIsAPairingAnswer() = guardStatusParsing(shippedPairing)

    @Test fun onlyTheGatewaysNoneClearsTheCredential() = guardClearDecision(shippedPairing)
}

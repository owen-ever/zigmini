package dev.zigmini.app

import dev.zigmini.core.EnrollAnswer
import dev.zigmini.core.EnrollPending
import dev.zigmini.core.EnrollProgress
import dev.zigmini.core.EnrollResult
import dev.zigmini.core.GatewayException
import dev.zigmini.core.enrollAnswerOf
import dev.zigmini.core.enrollProgressOf
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

/** How the app reads the answers of an enrollment (`EnrollApprovalKt`): the shipped functions or one code mutant. */
internal class ApprovalRule(val answer: (Int, JsonElement) -> EnrollAnswer, val progress: (Int, JsonElement) -> EnrollProgress)

internal val shippedApproval = ApprovalRule(::enrollAnswerOf, ::enrollProgressOf)

private const val ID = "0123456789abcdef0123456789abcdef"
private val CLAIM = "Claim_-" + "x".repeat(36)
private fun json(text: String): JsonElement = Json.parseToJsonElement(text)

private fun refusal(status: Int, error: String, read: () -> Any?) {
    val e = assertThrows(GatewayException::class.java) { read() }
    assertEquals(status to error, e.status to e.error)
}

/** Mutation guard 1: 202 with a whole request waits, another success with a whole credential is finished, the rest is refused. */
internal fun guardExchangeAnswer(rule: ApprovalRule) {
    fun pending(claim: String = CLAIM, code: String = "4821", id: String = ID) =
        json("""{"state":"pending","claim":"$claim","code":"$code","msLeft":600000,"gatewayId":"$id"}""")
    fun result(credential: String = "d.s", id: String = ID) = json("""{"deviceId":"d","credential":"$credential","gatewayId":"$id"}""")
    assertEquals(EnrollPending(CLAIM, "4821", 600_000, ID), rule.answer(202, pending()))
    assertEquals(EnrollResult("d", "d.s", ID), rule.answer(200, result()))
    assertEquals(EnrollResult("d", "d.s", ID), rule.answer(299, result()))
    for (bad in listOf(pending(claim = "short"), pending(code = " "), pending(id = "../x"), result(), JsonNull)) refusal(202, "malformed_enrollment") { rule.answer(202, bad) }
    for (bad in listOf(result(credential = " "), result(id = "../x"), pending(), JsonNull)) refusal(200, "malformed_enrollment") { rule.answer(200, bad) }
    refusal(410, "token_used") { rule.answer(410, json("""{"error":"token_used"}""")) }
    refusal(300, "http_300") { rule.answer(300, result()) }
    refusal(199, "http_199") { rule.answer(199, result()) }
}

/** Mutation guard 2: each state of a waiting enrollment is read as itself and an unknown or broken one is refused. */
internal fun guardProgress(rule: ApprovalRule) {
    assertEquals(EnrollProgress.Waiting("4821", 90_000), rule.progress(200, json("""{"state":"pending","code":"4821","msLeft":90000}""")))
    assertEquals(EnrollProgress.Allowed(EnrollResult("d", "d.s", ID)),
        rule.progress(200, json("""{"state":"approved","deviceId":"d","credential":"d.s","gatewayId":"$ID"}""")))
    assertEquals(EnrollProgress.Denied, rule.progress(200, json("""{"state":"denied"}""")))
    for (bad in listOf("""{"state":"pending","code":"4821"}""", """{"state":"pending","msLeft":1}""", """{"state":"approved"}""", """{"state":"other"}""", "{}", "[]")) {
        refusal(200, "malformed_enrollment") { rule.progress(200, json(bad)) }
    }
    refusal(410, "request_ended") { rule.progress(410, json("""{"error":"request_ended"}""")) }
    refusal(502, "http_502") { rule.progress(502, JsonNull) }
}

internal fun approvalGuards(rule: ApprovalRule) {
    guardExchangeAnswer(rule)
    guardProgress(rule)
}

private const val APPROVAL_TARGET = "dev.zigmini.core.EnrollApprovalKt"

private fun isApprovalTarget(name: String) = listOf("refuseFailure", "enrollAnswerOf", "enrollProgressOf").any { name == it || name.startsWith("$it$") }

/** Equivalent mutants by site, read from the compiled class. */
private val APPROVAL_EQUIVALENT = mapOf(
    Regex("(refuseFailure|enrollAnswerOf|enrollProgressOf)@ICONST_4#0:4to[35]") to
        "GatewayException has one defaulted parameter, detail, and its default is null: the call passes null in that place too, so the mask bit changes nothing",
    Regex("enrollAnswerOf@ICONST_1#2:1to2") to "a boolean that stays non-zero; it is only tested against zero (the IFEQ after a NOP)",
)

internal object ApprovalMutator : CodeMutator(APPROVAL_TARGET, ::isApprovalTarget, APPROVAL_EQUIVALENT)

/** [bytes] as `EnrollApprovalKt` in its own loader, called through reflection. */
internal fun approvalRuleOf(bytes: ByteArray): ApprovalRule {
    val methods = ApprovalMutator.load(bytes).declaredMethods.associateBy { it.name }
    return ApprovalRule(
        { status, json -> invoke(methods.getValue("enrollAnswerOf"), status, json) as EnrollAnswer },
        { status, json -> invoke(methods.getValue("enrollProgressOf"), status, json) as EnrollProgress },
    )
}

class EnrollApprovalGuardTest {
    @Test fun theExchangeEitherFinishesOrWaits() = guardExchangeAnswer(shippedApproval)

    @Test fun everyStateOfAWaitingEnrollmentIsReadAsItself() = guardProgress(shippedApproval)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = approvalGuards(approvalRuleOf(ApprovalMutator.original))
}

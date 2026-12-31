package dev.zigmini.app

import dev.zigmini.core.UiLanguage
import dev.zigmini.core.consentOnMacText
import dev.zigmini.core.UpdateAnswer
import dev.zigmini.core.UpdateSettled
import dev.zigmini.core.updateAnswerOf
import dev.zigmini.core.updateConfirmText
import dev.zigmini.core.updateRefusalText
import dev.zigmini.core.updateRequestBody
import dev.zigmini.core.updateSettledOf
import dev.zigmini.core.pendingQuestionsText
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The app update-button rules of `dev.zigmini.core.GatewayUpdateKt` (plan Todo 48): the shipped functions or one code mutant. */
internal class GatewayUpdateRule(
    val body: (String) -> String,
    val answer: (Int, String) -> UpdateAnswer,
    val refusal: (UpdateAnswer) -> String?,
    val confirm: (String, String) -> String,
    val settled: (JsonElement, Long) -> UpdateSettled?,
    val questions: (Int) -> String?,
)

internal val shippedGatewayUpdate = GatewayUpdateRule(
    ::updateRequestBody, ::updateAnswerOf, { updateRefusalText(it, UiLanguage.KO) }, { current, latest -> updateConfirmText(current, latest, UiLanguage.KO) },
    ::updateSettledOf, { pendingQuestionsText(it, UiLanguage.KO) },
)

/** Mutation guard 1: the request names only the offered version, JSON-escaped. */
internal fun guardUpdateBody(rule: GatewayUpdateRule) {
    assertEquals("""{"version":"0.7.0-beta.15"}""", rule.body("0.7.0-beta.15"))
    assertEquals("""{"version":"a\"b"}""", rule.body("a\"b"))
}

/** Mutation guard 2: only a 2xx answer with a boolean `ok: true` started; code and message are string fields only. */
internal fun guardUpdateAnswer(rule: GatewayUpdateRule) {
    val ok = """{"ok":true,"id":"u1","from":"1","to":"2"}"""
    assertEquals(UpdateAnswer(202, true, null, null), rule.answer(202, ok))
    for (status in listOf(200, 299)) assertTrue("$status", rule.answer(status, ok).started)
    for (status in listOf(199, 300, 409, 500)) assertEquals("$status", UpdateAnswer(status, false, null, null), rule.answer(status, ok))
    for (text in listOf("""{"ok":"true"}""", """{"ok":false}""", "{}", "not json", "[1]", "")) {
        assertEquals(text, UpdateAnswer(202, false, null, null), rule.answer(202, text))
    }
    val consent = """{"ok":false,"code":"consent_on_mac","message":"맥에서 새 권한 안내에 동의해야 합니다"}"""
    assertEquals(UpdateAnswer(409, false, "consent_on_mac", "맥에서 새 권한 안내에 동의해야 합니다"), rule.answer(409, consent))
    assertNull("a numeric code is no code", rule.answer(409, """{"code":1,"message":"m"}""").code)
    assertEquals("m", rule.answer(409, """{"message":"m","error":"e"}""").message)
    assertEquals(" m ", rule.answer(409, """{"message":" m "}""").message)
    for (text in listOf("""{"message":"  ","error":"e"}""", """{"message":1,"error":"e"}""", """{"error":"e"}""")) {
        assertEquals(text, "e", rule.answer(401, text).message)
    }
    for (text in listOf("""{"error":" "}""", """{"error":2}""", """{"message":""}""")) assertNull(text, rule.answer(401, text).message)
}

/** Mutation guard 3: a started update shows nothing; consent_on_mac shows the Mac hint; anything else the server's words. */
internal fun guardUpdateRefusal(rule: GatewayUpdateRule) {
    assertNull(rule.refusal(UpdateAnswer(202, true, null, null)))
    assertNull("a started update wins over any code", rule.refusal(UpdateAnswer(202, true, "consent_on_mac", "m")))
    assertEquals(consentOnMacText(UiLanguage.KO), rule.refusal(UpdateAnswer(409, false, "consent_on_mac", "맥에서 새 권한 안내에 동의해야 합니다")))
    assertEquals(consentOnMacText(UiLanguage.KO), rule.refusal(UpdateAnswer(409, false, "consent_on_mac", null)))
    assertEquals("진행 중인 턴이 끊깁니다", rule.refusal(UpdateAnswer(409, false, "busy", "진행 중인 턴이 끊깁니다")))
    assertEquals("q", rule.refusal(UpdateAnswer(409, false, "pending_questions", "q")))
    assertEquals("m", rule.refusal(UpdateAnswer(202, false, null, "m")))
    assertEquals("업데이트를 시작하지 못했습니다 (HTTP 401)", rule.refusal(UpdateAnswer(401, false, null, null)))
}

/** Mutation guard 4: the confirmation names both versions and the brief restart. */
internal fun guardUpdateConfirm(rule: GatewayUpdateRule) {
    assertEquals(
        "게이트웨이를 0.7.0-beta.14 에서 0.7.0-beta.15 버전으로 업데이트합니다. 업데이트하는 동안 게이트웨이가 잠시 다시 시작됩니다.",
        rule.confirm("0.7.0-beta.14", "0.7.0-beta.15"),
    )
}

private val NOW = java.time.Instant.parse("2026-10-16T00:00:00Z").toEpochMilli()
private const val STALE = 20 * 60_000L

private fun stateAt(atMs: Long?, result: String = "null") = Json.parseToJsonElement(
    """{"id":"u1","from":"1","to":"2","phase":"install",${atMs?.let { "\"at\":\"${java.time.Instant.ofEpochMilli(it)}\"," } ?: ""}"result":$result}""",
)

/** Mutation guard 5: after a reconnect the wait ends on a recorded result or when no update runs (none, unreadable, or stale). */
internal fun guardUpdateSettled(rule: GatewayUpdateRule) {
    val result = """{"ok":false,"from":"1","to":"2","rolledBack":true,"message":"되돌렸습니다"}"""
    val frame = Json.parseToJsonElement(result.replaceFirst("{", """{"id":"u1",""")).jsonObject
    assertEquals("the result names its update like the frame does", UpdateSettled(frame), rule.settled(stateAt(NOW - 1000, result), NOW))
    assertEquals(UpdateSettled(Json.parseToJsonElement(result).jsonObject), rule.settled(Json.parseToJsonElement("""{"result":$result}"""), NOW))
    assertNull("a fresh state without a result still runs", rule.settled(stateAt(NOW - 60_000), NOW))
    assertNull("one millisecond before stale it still runs", rule.settled(stateAt(NOW - STALE + 1), NOW))
    assertNull("a result that is not an object is no result", rule.settled(stateAt(NOW - 1000, "\"x\""), NOW))
    assertEquals("stale at exactly the gateway's limit", UpdateSettled(null), rule.settled(stateAt(NOW - STALE), NOW))
    assertEquals(UpdateSettled(null), rule.settled(stateAt(null), NOW))
    for (state in listOf<JsonElement>(JsonNull, Json.parseToJsonElement("[1]"), Json.parseToJsonElement("""{"at":1,"result":null}"""),
        Json.parseToJsonElement("""{"at":"yesterday","result":null}"""))) {
        assertEquals("$state", UpdateSettled(null), rule.settled(state, NOW))
    }
}

/** Mutation guard 6 (2026-10-18 user decision): waiting inbox questions hold the update with their count; none lets it run. */
internal fun guardPendingQuestions(rule: GatewayUpdateRule) {
    assertEquals("답을 기다리는 질문이 1개 있습니다. 확인함에서 먼저 답해 주세요. 답한 뒤 업데이트할 수 있습니다.", rule.questions(1))
    assertEquals("답을 기다리는 질문이 3개 있습니다. 확인함에서 먼저 답해 주세요. 답한 뒤 업데이트할 수 있습니다.", rule.questions(3))
    assertNull(rule.questions(0))
    assertNull(rule.questions(-1))
}

internal fun gatewayUpdateGuards(rule: GatewayUpdateRule) {
    guardUpdateBody(rule)
    guardUpdateAnswer(rule)
    guardUpdateRefusal(rule)
    guardUpdateConfirm(rule)
    guardUpdateSettled(rule)
    guardPendingQuestions(rule)
}

private const val GATEWAY_UPDATE_TARGET = "dev.zigmini.core.GatewayUpdateKt"
private val GATEWAY_UPDATE_TARGETS = setOf("updateRequestBody", "updateAnswerOf", "updateRefusalText", "updateConfirmText", "updateSettledOf", "pendingQuestionsText")

private fun isGatewayUpdateTarget(name: String) = GATEWAY_UPDATE_TARGETS.any { name == it || (name.startsWith("$it$") && !name.endsWith("\$default")) }

/**
 * Mutants left out of the run, derived from the compiled class: equivalent ones the same way as the enrollment rules
 * (literal `return null` sites, dead default masks) plus zero-tested constants, and the ill-typed boolean arguments.
 */
private val GATEWAY_UPDATE_EQUIVALENT: Map<Regex, String> by lazy {
    nullReturns(GATEWAY_UPDATE_TARGET, ::isGatewayUpdateTarget) + defaultMasks(GATEWAY_UPDATE_TARGET, ::isGatewayUpdateTarget) +
        zeroTestedSites(GATEWAY_UPDATE_TARGET, ::isGatewayUpdateTarget) + illTypedBooleanArguments(GATEWAY_UPDATE_TARGET, ::isGatewayUpdateTarget)
}

/**
 * Mutator rule, not an equivalence: an int constant passed straight to a `boolean` (Z) parameter may only be 0 or 1. A
 * mutant that hands it 2 or -1 is ill-typed bytecode whose outcome depends on where the JVM narrows it (interpreter vs
 * JIT), so the run skips those flips; the flip between 0 and 1 stays a candidate. The constant counts as passed straight
 * when, after it (following `goto`s, skipping `nop`s), only pushes of other arguments come before the call.
 */
internal fun illTypedBooleanArguments(target: String, isTarget: (String) -> Boolean): Map<Regex, String> {
    val bytes = CodeMutator::class.java.classLoader!!.getResourceAsStream(target.replace('.', '/') + ".class")!!.readBytes()
    val node = org.objectweb.asm.tree.ClassNode().also { org.objectweb.asm.ClassReader(bytes).accept(it, 0) }
    val pushes = setOf(
        org.objectweb.asm.Opcodes.ILOAD, org.objectweb.asm.Opcodes.LLOAD, org.objectweb.asm.Opcodes.FLOAD, org.objectweb.asm.Opcodes.DLOAD,
        org.objectweb.asm.Opcodes.ALOAD, org.objectweb.asm.Opcodes.ACONST_NULL, org.objectweb.asm.Opcodes.LDC, org.objectweb.asm.Opcodes.BIPUSH,
        org.objectweb.asm.Opcodes.SIPUSH,
    ) + (org.objectweb.asm.Opcodes.ICONST_M1..org.objectweb.asm.Opcodes.ICONST_5)
    fun next(insn: org.objectweb.asm.tree.AbstractInsnNode): org.objectweb.asm.tree.AbstractInsnNode? {
        var at = insn.next
        while (at != null && (at.opcode < 0 || at.opcode == org.objectweb.asm.Opcodes.NOP)) at = at.next
        return if (at is org.objectweb.asm.tree.JumpInsnNode && at.opcode == org.objectweb.asm.Opcodes.GOTO) next(at.label) else at
    }
    val found = mutableMapOf<Regex, String>()
    for (method in node.methods.filter { isTarget(it.name) }) {
        val seen = mutableMapOf<Int, Int>()
        for (insn in method.instructions.toArray().filter { it.opcode >= 0 }) {
            val n = seen.merge(insn.opcode, 1, Int::plus)!! - 1
            if (insn.opcode != org.objectweb.asm.Opcodes.ICONST_0 && insn.opcode != org.objectweb.asm.Opcodes.ICONST_1) continue
            var above = 0
            var at = next(insn)
            while (at != null && at.opcode in pushes) { above++; at = next(at) }
            val call = at as? org.objectweb.asm.tree.MethodInsnNode ?: continue
            val args = org.objectweb.asm.Type.getArgumentTypes(call.desc)
            if (above >= args.size || args[args.size - 1 - above] != org.objectweb.asm.Type.BOOLEAN_TYPE) continue
            val value = insn.opcode - org.objectweb.asm.Opcodes.ICONST_0
            val to = if (value == 1) 2 else -1
            found[Regex(Regex.escape("${method.name}@ICONST_$value#$n:${value}to$to"))] =
                "ill-typed (mutator rule): a boolean argument of ${call.owner.substringAfterLast('/')}.${call.name} cannot be $to"
        }
    }
    return found
}

/**
 * Int constants whose only reader asks "zero or not", where a mutant that keeps them non-zero changes nothing: the first
 * real instruction after the constant (following `goto`s, skipping `nop`s, which [CodeMutator]'s own check does not) is
 * IFEQ or IFNE. A call is never such a reader: a JIT may keep only bit 0 of a boolean argument.
 */
internal fun zeroTestedSites(target: String, isTarget: (String) -> Boolean): Map<Regex, String> {
    val bytes = CodeMutator::class.java.classLoader!!.getResourceAsStream(target.replace('.', '/') + ".class")!!.readBytes()
    val node = org.objectweb.asm.tree.ClassNode().also { org.objectweb.asm.ClassReader(bytes).accept(it, 0) }
    val o = org.objectweb.asm.Opcodes::class.java
    fun reader(insn: org.objectweb.asm.tree.AbstractInsnNode): org.objectweb.asm.tree.AbstractInsnNode? {
        var at = insn.next
        while (at != null && (at.opcode < 0 || at.opcode == org.objectweb.asm.Opcodes.NOP)) at = at.next
        return if (at is org.objectweb.asm.tree.JumpInsnNode && at.opcode == org.objectweb.asm.Opcodes.GOTO) reader(at.label) else at
    }
    fun zeroOnly(insn: org.objectweb.asm.tree.AbstractInsnNode?): Boolean =
        insn != null && (insn.opcode == org.objectweb.asm.Opcodes.IFEQ || insn.opcode == org.objectweb.asm.Opcodes.IFNE)
    val found = mutableMapOf<Regex, String>()
    for (method in node.methods.filter { isTarget(it.name) }) {
        val seen = mutableMapOf<Int, Int>()
        for (insn in method.instructions.toArray().filter { it.opcode >= 0 }) {
            val n = seen.merge(insn.opcode, 1, Int::plus)!! - 1
            if (insn.opcode !in org.objectweb.asm.Opcodes.ICONST_M1..org.objectweb.asm.Opcodes.ICONST_5) continue
            val value = insn.opcode - org.objectweb.asm.Opcodes.ICONST_0
            if (!zeroOnly(reader(insn))) continue
            val name = o.fields.first { it.type == Int::class.javaPrimitiveType && it.name.startsWith("ICONST_") && it.getInt(null) == insn.opcode }.name
            for (to in listOf(value + 1, value - 1).filter { value != 0 && it != 0 }) {
                found[Regex(Regex.escape("${method.name}@$name#$n:${value}to$to"))] = "non-zero $value and $to: the only reader tests against zero"
            }
        }
    }
    return found
}

internal object GatewayUpdateMutator : CodeMutator(GATEWAY_UPDATE_TARGET, ::isGatewayUpdateTarget, GATEWAY_UPDATE_EQUIVALENT)

private fun callStatic(method: java.lang.reflect.Method, vararg args: Any?): Any? = try {
    method.invoke(null, *args)
} catch (e: java.lang.reflect.InvocationTargetException) {
    throw e.targetException
}

/** [bytes] as `GatewayUpdateKt` in its own loader, called through reflection. */
internal fun gatewayUpdateRuleOf(bytes: ByteArray): GatewayUpdateRule {
    val methods = GatewayUpdateMutator.load(bytes).declaredMethods.associateBy { it.name }
    fun m(name: String) = methods.getValue(name).also { it.isAccessible = true }
    return GatewayUpdateRule(
        { callStatic(m("updateRequestBody"), it) as String },
        { status, text -> callStatic(m("updateAnswerOf"), status, text) as UpdateAnswer },
        { callStatic(m("updateRefusalText"), it, UiLanguage.KO) as String? },
        { current, latest -> callStatic(m("updateConfirmText"), current, latest, UiLanguage.KO) as String },
        { state, now -> callStatic(m("updateSettledOf"), state, now) as UpdateSettled? },
        { callStatic(m("pendingQuestionsText"), it, UiLanguage.KO) as String? },
    )
}

class GatewayUpdateGuardTest {
    @Test fun theRequestNamesOnlyTheOfferedVersion() = guardUpdateBody(shippedGatewayUpdate)

    @Test fun onlyA2xxAnswerWithOkTrueStartedAndRefusalsKeepTheirCodeAndMessage() = guardUpdateAnswer(shippedGatewayUpdate)

    @Test fun consentOnMacShowsTheMacHintAndOtherRefusalsTheServerMessage() = guardUpdateRefusal(shippedGatewayUpdate)

    @Test fun theConfirmationNamesBothVersionsAndTheRestart() = guardUpdateConfirm(shippedGatewayUpdate)

    @Test fun aReconnectEndsTheWaitOnAResultOrWhenNoUpdateRuns() = guardUpdateSettled(shippedGatewayUpdate)

    @Test fun waitingQuestionsHoldTheUpdateWithTheirCount() = guardPendingQuestions(shippedGatewayUpdate)

    /** Mutation guard: a return of a real value is never excluded as equivalent. */
    @Test fun noValueReturnIsExcludedAsEquivalent() {
        val returns = GatewayUpdateMutator.all().filter { it.id.contains("@ARETURN#") }
        val excluded = returns.filter { GatewayUpdateMutator.excludedReason(it) != null }.map { it.id }
        assertTrue(excluded.toString(), excluded.none { it.startsWith("updateRequestBody@") || it.startsWith("updateConfirmText@") || it.startsWith("updateAnswerOf@") })
        assertTrue("the refusal line return is still mutated", returns.any { GatewayUpdateMutator.excludedReason(it) == null && it.method.startsWith("updateRefusalText(") })
    }

    /** Mutation guard: only IFEQ/IFNE-read constants are zero-tested, only their non-zero flips are excluded, and flips to zero stay. */
    @Test fun onlyNonZeroFlipsOfZeroTestedConstantsAreExcluded() {
        val byId = GatewayUpdateMutator.all().associateBy { it.id }
        val patterns = zeroTestedSites(GATEWAY_UPDATE_TARGET, ::isGatewayUpdateTarget).keys
        val sites = byId.keys.filter { id -> patterns.any { it.matches(id) } }
        assertTrue(sites.toString(), sites.isNotEmpty() && sites.size == patterns.size && sites.all { it.endsWith(":1to2") })
        assertTrue("a flip to zero stays a candidate", byId.filterKeys { it.endsWith(":1to0") }.values.all { GatewayUpdateMutator.excludedReason(it) == null })
        val calls = org.objectweb.asm.tree.ClassNode().also { org.objectweb.asm.ClassReader(GatewayUpdateMutator.original).accept(it, 0) }
            .methods.single { it.name == "updateAnswerOf" }.instructions.toArray().filterIsInstance<org.objectweb.asm.tree.MethodInsnNode>()
        assertTrue("no constant reaches Boolean.valueOf(Z) (a JIT keeps only bit 0)", calls.none { it.owner == "java/lang/Boolean" && it.name == "valueOf" })
    }

    /** Mutation guard: only the out-of-range flip of a constant passed as a boolean argument is skipped, with the mutator-rule reason. */
    @Test fun onlyOutOfRangeFlipsOfBooleanArgumentsAreSkipped() {
        val byId = GatewayUpdateMutator.all().associateBy { it.id }
        val patterns = illTypedBooleanArguments(GATEWAY_UPDATE_TARGET, ::isGatewayUpdateTarget).keys
        val skipped = byId.keys.filter { id -> patterns.any { it.matches(id) } }
        assertTrue(skipped.toString(), skipped.size == patterns.size && skipped.all { it.endsWith(":1to2") || it.endsWith(":0to-1") })
        val flag = skipped.single { it.startsWith("updateAnswerOf@ICONST_1#") }
        assertTrue(GatewayUpdateMutator.excludedReason(byId.getValue(flag))!!.startsWith("ill-typed (mutator rule): a boolean argument of UpdateAnswer.<init>"))
        assertNull("the started flag can still become false", GatewayUpdateMutator.excludedReason(byId.getValue(flag.replace(":1to2", ":1to0"))))
    }

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = gatewayUpdateGuards(gatewayUpdateRuleOf(GatewayUpdateMutator.original))
}

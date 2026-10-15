package dev.zigmini.app

import dev.zigmini.core.CONSENT_ON_MAC_TEXT
import dev.zigmini.core.UpdateAnswer
import dev.zigmini.core.updateAnswerOf
import dev.zigmini.core.updateConfirmText
import dev.zigmini.core.updateRefusalText
import dev.zigmini.core.updateRequestBody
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
)

internal val shippedGatewayUpdate = GatewayUpdateRule(::updateRequestBody, ::updateAnswerOf, ::updateRefusalText, ::updateConfirmText)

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
    assertEquals(CONSENT_ON_MAC_TEXT, rule.refusal(UpdateAnswer(409, false, "consent_on_mac", "맥에서 새 권한 안내에 동의해야 합니다")))
    assertEquals(CONSENT_ON_MAC_TEXT, rule.refusal(UpdateAnswer(409, false, "consent_on_mac", null)))
    assertEquals("진행 중인 턴이 끊깁니다", rule.refusal(UpdateAnswer(409, false, "busy", "진행 중인 턴이 끊깁니다")))
    assertEquals("m", rule.refusal(UpdateAnswer(202, false, null, "m")))
    assertEquals("업데이트를 시작하지 못했습니다 (HTTP 401)", rule.refusal(UpdateAnswer(401, false, null, null)))
}

/** Mutation guard 4: the confirmation names both versions and the brief restart. */
internal fun guardUpdateConfirm(rule: GatewayUpdateRule) {
    assertEquals(
        "게이트웨이를 0.7.0-beta.14 에서 0.7.0-beta.15(으)로 업데이트합니다. 업데이트하는 동안 게이트웨이가 잠시 다시 시작됩니다.",
        rule.confirm("0.7.0-beta.14", "0.7.0-beta.15"),
    )
}

internal fun gatewayUpdateGuards(rule: GatewayUpdateRule) {
    guardUpdateBody(rule)
    guardUpdateAnswer(rule)
    guardUpdateRefusal(rule)
    guardUpdateConfirm(rule)
}

private const val GATEWAY_UPDATE_TARGET = "dev.zigmini.core.GatewayUpdateKt"
private val GATEWAY_UPDATE_TARGETS = setOf("updateRequestBody", "updateAnswerOf", "updateRefusalText", "updateConfirmText")

private fun isGatewayUpdateTarget(name: String) = GATEWAY_UPDATE_TARGETS.any { name == it || name.startsWith("$it$") }

/** Equivalent mutants, derived from the compiled class the same way as the enrollment rules: literal `return null` sites and dead default masks. */
private val GATEWAY_UPDATE_EQUIVALENT: Map<Regex, String> by lazy {
    nullReturnSites(GATEWAY_UPDATE_TARGET, ::isGatewayUpdateTarget) + defaultMaskSites(GATEWAY_UPDATE_TARGET, ::isGatewayUpdateTarget) +
        zeroTestedSites(GATEWAY_UPDATE_TARGET, ::isGatewayUpdateTarget)
}

/**
 * Int constants whose only reader asks "zero or not", where a mutant that keeps them non-zero changes nothing: the first
 * real instruction after the constant (following `goto`s, skipping `nop`s, which [CodeMutator]'s own check does not) is
 * IFEQ/IFNE, or `Boolean.valueOf(Z)` (`== true` on a `Boolean?`), which also only tests against zero.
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
    fun zeroOnly(insn: org.objectweb.asm.tree.AbstractInsnNode?): Boolean = when {
        insn == null -> false
        insn.opcode == org.objectweb.asm.Opcodes.IFEQ || insn.opcode == org.objectweb.asm.Opcodes.IFNE -> true
        insn is org.objectweb.asm.tree.MethodInsnNode -> insn.owner == "java/lang/Boolean" && insn.name == "valueOf" && insn.desc == "(Z)Ljava/lang/Boolean;"
        else -> false
    }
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
        { callStatic(m("updateRefusalText"), it) as String? },
        { current, latest -> callStatic(m("updateConfirmText"), current, latest) as String },
    )
}

class GatewayUpdateGuardTest {
    @Test fun theRequestNamesOnlyTheOfferedVersion() = guardUpdateBody(shippedGatewayUpdate)

    @Test fun onlyA2xxAnswerWithOkTrueStartedAndRefusalsKeepTheirCodeAndMessage() = guardUpdateAnswer(shippedGatewayUpdate)

    @Test fun consentOnMacShowsTheMacHintAndOtherRefusalsTheServerMessage() = guardUpdateRefusal(shippedGatewayUpdate)

    @Test fun theConfirmationNamesBothVersionsAndTheRestart() = guardUpdateConfirm(shippedGatewayUpdate)

    /** Mutation guard: a return of a real value is never excluded as equivalent. */
    @Test fun noValueReturnIsExcludedAsEquivalent() {
        val returns = GatewayUpdateMutator.all().filter { it.id.contains("@ARETURN#") }
        val excluded = returns.filter { GatewayUpdateMutator.excludedReason(it) != null }.map { it.id }
        assertTrue(excluded.toString(), excluded.none { it.startsWith("updateRequestBody@") || it.startsWith("updateConfirmText@") || it.startsWith("updateAnswerOf@") })
        assertTrue("the refusal line return is still mutated", returns.any { GatewayUpdateMutator.excludedReason(it) == null && it.method.startsWith("updateRefusalText(") })
    }

    /** Mutation guard: only non-zero flips of zero-tested constants are excluded; a flip to zero and the started flag stay candidates. */
    @Test fun onlyNonZeroFlipsOfZeroTestedConstantsAreExcluded() {
        val byId = GatewayUpdateMutator.all().associateBy { it.id }
        val patterns = zeroTestedSites(GATEWAY_UPDATE_TARGET, ::isGatewayUpdateTarget).keys
        val sites = byId.keys.filter { id -> patterns.any { it.matches(id) } }
        assertTrue(sites.toString(), sites.size == patterns.size && sites.all { it.endsWith(":1to2") })
        assertTrue("a flip to zero stays a candidate", byId.filterKeys { it.endsWith(":1to0") }.values.all { GatewayUpdateMutator.excludedReason(it) == null })
        val constructorFlag = byId.keys.filter { it.startsWith("updateAnswerOf@ICONST_1#") && it.endsWith(":1to2") }.maxBy { it.substringAfter('#').substringBefore(':').toInt() }
        assertNull("the started flag handed to UpdateAnswer is stored, not zero-tested", GatewayUpdateMutator.excludedReason(byId.getValue(constructorFlag)))
    }

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = gatewayUpdateGuards(gatewayUpdateRuleOf(GatewayUpdateMutator.original))
}

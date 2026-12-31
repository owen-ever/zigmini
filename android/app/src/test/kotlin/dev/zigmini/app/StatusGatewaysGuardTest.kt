package dev.zigmini.app

import dev.zigmini.core.UiLanguage
import dev.zigmini.app.ui.statusGatewayLine
import dev.zigmini.app.ui.statusGatewayWord
import dev.zigmini.app.ui.statusGatewaysShown
import dev.zigmini.app.ui.statusSwitchTarget
import dev.zigmini.core.GatewaySocket
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.objectweb.asm.ClassReader
import org.objectweb.asm.tree.ClassNode
import org.objectweb.asm.tree.LdcInsnNode
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method

/** Improvement 173 rules: the shipped status-screen gateway functions, or a code mutant of one of them. */
internal class StatusGatewayRule(
    val shown: (Int, Boolean) -> Boolean,
    val target: (String, String?) -> String?,
    val line: (Boolean, GatewaySocket.State) -> String,
    val word: (GatewaySocket.State) -> String,
)

internal val shippedStatusGateways = StatusGatewayRule(
    ::statusGatewaysShown, ::statusSwitchTarget, { active, state -> statusGatewayLine(active, state, UiLanguage.KO) }, { state -> statusGatewayWord(state, UiLanguage.KO) },
)

/** Mutation guard 1: a list that is only a choice appears with two or more gateways, and one with the values of the computers (improvement 953) with any. */
internal fun guardStatusGatewaysShown(rule: StatusGatewayRule) {
    for (values in listOf(false, true)) {
        assertFalse("no gateway", rule.shown(0, values))
        assertEquals("one gateway shows for its values alone", values, rule.shown(1, values))
        assertTrue("two gateways", rule.shown(2, values))
        assertTrue("three gateways", rule.shown(3, values))
    }
}

/** Mutation guard 2: a tap on another gateway switches to it; a tap on the active one changes nothing. */
internal fun guardStatusSwitchTarget(rule: StatusGatewayRule) {
    assertNull("the active gateway", rule.target("a", "a"))
    assertEquals("another gateway", "b", rule.target("b", "a"))
    assertEquals("no active gateway yet", "a", rule.target("a", null))
}

/** Mutation guard 3: only the active row shows the chat connection state. */
internal fun guardStatusGatewayLine(rule: StatusGatewayRule) {
    assertEquals("사용 중 · 연결됨", rule.line(true, GatewaySocket.State.OPEN))
    assertEquals("사용 중 · 연결하는 중…", rule.line(true, GatewaySocket.State.CONNECTING))
    assertEquals("사용 중 · 연결 끊김", rule.line(true, GatewaySocket.State.CLOSED))
    for (state in GatewaySocket.State.entries) assertEquals("눌러서 전환", rule.line(false, state))
}

/** Mutation guard 4: the row of the gateway in use tells a connection on its way apart from a lost one. */
internal fun guardStatusGatewayWord(rule: StatusGatewayRule) {
    assertEquals("연결됨", rule.word(GatewaySocket.State.OPEN))
    assertEquals("연결하는 중…", rule.word(GatewaySocket.State.CONNECTING))
    assertEquals("연결 끊김", rule.word(GatewaySocket.State.CLOSED))
    assertEquals("연결 끊김", rule.word(GatewaySocket.State.UNAUTHORIZED))
}

private val STATUS_GATEWAY_FUNCTIONS = setOf("statusGatewaysShown", "statusSwitchTarget", "statusGatewayLine", "statusGatewayWord")

internal object StatusGatewaysMutator : CodeMutator("dev.zigmini.app.ui.StatusGatewaysKt", { it in STATUS_GATEWAY_FUNCTIONS }, emptyMap()) {
    /** Each text of a state in the code replaced by the text of another state: the class has no number or jump to change there. */
    fun textMutants(): List<Mutant> = ClassNode().also { ClassReader(original).accept(it, 0) }.methods.filter { it.name in STATUS_GATEWAY_FUNCTIONS }.flatMap { method ->
        val texts = method.instructions.toArray().withIndex().mapNotNull { (index, insn) -> ((insn as? LdcInsnNode)?.cst as? String)?.takeIf { it.startsWith("gateway.") }?.let { index to it } }
        texts.mapIndexed { n, (index, text) ->
            val other = texts[(n + 1) % texts.size].second
            Mutant("${method.name} says $other for $text", method.name + method.desc, index, null) { list, at -> list.set(at, LdcInsnNode(other)) }
        }
    }
}

private fun Method.callStatic(vararg args: Any?): Any? = try {
    invoke(null, *args)
} catch (e: InvocationTargetException) {
    throw e.targetException
}

internal fun statusGatewayRuleOf(bytes: ByteArray?): StatusGatewayRule {
    val methods = bytes?.let { b -> StatusGatewaysMutator.load(b).declaredMethods.filter { it.name in STATUS_GATEWAY_FUNCTIONS }.associateBy { it.name } }
        ?: return shippedStatusGateways
    return StatusGatewayRule(
        { n, values -> methods.getValue("statusGatewaysShown").callStatic(n, values) as Boolean },
        { tapped, active -> methods.getValue("statusSwitchTarget").callStatic(tapped, active) as String? },
        { active, state -> methods.getValue("statusGatewayLine").callStatic(active, state, UiLanguage.KO) as String },
        { state -> methods.getValue("statusGatewayWord").callStatic(state, UiLanguage.KO) as String },
    )
}

class StatusGatewaysGuardTest {
    @Test fun theListAppearsWithTwoOrMoreGatewaysAndForItsValuesWithOne() = guardStatusGatewaysShown(shippedStatusGateways)

    @Test fun aTapOnTheActiveGatewayChangesNothing() = guardStatusSwitchTarget(shippedStatusGateways)

    @Test fun onlyTheActiveRowShowsTheConnectionState() = guardStatusGatewayLine(shippedStatusGateways)

    @Test fun theRowOfTheGatewayInUseTellsConnectingFromLost() = guardStatusGatewayWord(shippedStatusGateways)
}

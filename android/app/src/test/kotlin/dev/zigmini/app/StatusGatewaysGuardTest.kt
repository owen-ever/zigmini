package dev.zigmini.app

import dev.zigmini.core.UiLanguage
import dev.zigmini.app.ui.statusGatewayLine
import dev.zigmini.app.ui.statusGatewaysShown
import dev.zigmini.app.ui.statusSwitchTarget
import dev.zigmini.core.GatewaySocket
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method

/** Improvement 173 rules: the shipped status-screen gateway functions, or a code mutant of one of them. */
internal class StatusGatewayRule(
    val shown: (Int) -> Boolean,
    val target: (String, String?) -> String?,
    val line: (Boolean, GatewaySocket.State) -> String,
)

internal val shippedStatusGateways = StatusGatewayRule(::statusGatewaysShown, ::statusSwitchTarget, { active, state -> statusGatewayLine(active, state, UiLanguage.KO) })

/** Mutation guard 1: the list appears only with two or more gateways. */
internal fun guardStatusGatewaysShown(rule: StatusGatewayRule) {
    assertFalse("no gateway", rule.shown(0))
    assertFalse("one gateway stays hidden", rule.shown(1))
    assertTrue("two gateways", rule.shown(2))
    assertTrue("three gateways", rule.shown(3))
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
    assertEquals("사용 중 · 연결 끊김", rule.line(true, GatewaySocket.State.CLOSED))
    assertEquals("눌러서 전환", rule.line(false, GatewaySocket.State.OPEN))
    assertEquals("눌러서 전환", rule.line(false, GatewaySocket.State.CLOSED))
}

private val STATUS_GATEWAY_FUNCTIONS = setOf("statusGatewaysShown", "statusSwitchTarget", "statusGatewayLine")

internal object StatusGatewaysMutator : CodeMutator("dev.zigmini.app.ui.StatusGatewaysKt", { it in STATUS_GATEWAY_FUNCTIONS }, emptyMap())

private fun Method.callStatic(vararg args: Any?): Any? = try {
    invoke(null, *args)
} catch (e: InvocationTargetException) {
    throw e.targetException
}

internal fun statusGatewayRuleOf(bytes: ByteArray?): StatusGatewayRule {
    val methods = bytes?.let { b -> StatusGatewaysMutator.load(b).declaredMethods.filter { it.name in STATUS_GATEWAY_FUNCTIONS }.associateBy { it.name } }
        ?: return shippedStatusGateways
    return StatusGatewayRule(
        { n -> methods.getValue("statusGatewaysShown").callStatic(n) as Boolean },
        { tapped, active -> methods.getValue("statusSwitchTarget").callStatic(tapped, active) as String? },
        { active, state -> methods.getValue("statusGatewayLine").callStatic(active, state, UiLanguage.KO) as String },
    )
}

class StatusGatewaysGuardTest {
    @Test fun theListAppearsOnlyWithTwoOrMoreGateways() = guardStatusGatewaysShown(shippedStatusGateways)

    @Test fun aTapOnTheActiveGatewayChangesNothing() = guardStatusSwitchTarget(shippedStatusGateways)

    @Test fun onlyTheActiveRowShowsTheConnectionState() = guardStatusGatewayLine(shippedStatusGateways)
}

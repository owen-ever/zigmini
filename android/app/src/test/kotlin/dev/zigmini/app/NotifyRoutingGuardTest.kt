package dev.zigmini.app

import dev.zigmini.core.UiLanguage
import dev.zigmini.core.ConnectionPlan
import dev.zigmini.core.GatewaySocket.State
import dev.zigmini.core.NotifyTarget
import dev.zigmini.core.connectionLine
import dev.zigmini.core.connectionPlan
import dev.zigmini.core.connectionSummary
import dev.zigmini.core.gatewayChannelId
import dev.zigmini.core.gatewayLabel
import dev.zigmini.core.gatewayNotificationId
import dev.zigmini.core.keepsRunning
import dev.zigmini.core.notifyTarget
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** The notification routing rules of `dev.zigmini.core.NotifyRoutingKt` (improvement 88): the shipped functions or one code mutant. */
internal class NotifyRule(
    val channel: (String, String) -> String,
    val id: (String, Int) -> Int,
    val target: (String?, String?, String?) -> NotifyTarget?,
    val label: (String?, String?, String) -> String,
    val line: (String, State) -> String,
    val summary: (Collection<State>) -> String,
    val plan: (Map<String, String>, Map<String, String>) -> ConnectionPlan,
    val keeps: (Collection<State>) -> Boolean,
)

internal val shippedNotifyRouting = NotifyRule(
    ::gatewayChannelId, ::gatewayNotificationId, ::notifyTarget, ::gatewayLabel,
    { label, state -> connectionLine(label, state, UiLanguage.KO) }, { states -> connectionSummary(states, UiLanguage.KO) }, ::connectionPlan, ::keepsRunning,
)

private val ID_A = "a".repeat(32)
private val ID_B = "b".repeat(32)

/** Mutation guard 1: channel ids are `<kind>.<gatewayId>`. */
internal fun guardChannelIds(rule: NotifyRule) {
    assertEquals("questions_v2.$ID_A", rule.channel("questions_v2", ID_A))
    assertEquals("reminders_v3.gw-1", rule.channel("reminders_v3", "gw-1"))
}

/** Mutation guard 2: notification ids keep 28 hash bits above the kind, so kinds and gateways never meet and none is 1. */
internal fun guardNotificationIds(rule: NotifyRule) {
    // Expected values: Java String.hashCode of the id, `and 0x0FFFFFFF`, shifted left by 3, plus the kind.
    assertEquals(778, rule.id("a", 2))
    assertEquals(779, rule.id("a", 3))
    assertEquals(783, rule.id("a", 7))
    assertEquals("a hash of Int.MIN_VALUE keeps no high bit", 2, rule.id("polygenelubricants", 2))
    assertEquals(3, rule.id("polygenelubricants", 3))
    assertEquals(495456258, rule.id(ID_A, 2))
    assertEquals(1917460483, rule.id(ID_B, 3))
    assertEquals(858985699, rule.id("gw-zz9", 3))
    for (kind in listOf(1, 8, 0, -1)) assertThrows("kind $kind", IllegalArgumentException::class.java) { rule.id("a", kind) }
}

/** Mutation guard 3: a tap target needs a valid gateway id and a known item type; a question also needs its id. */
internal fun guardTargets(rule: NotifyRule) {
    assertEquals(NotifyTarget(ID_A, "question", "question:a1"), rule.target(ID_A, "question", "question:a1"))
    assertEquals(NotifyTarget("a", "reminder", "r1"), rule.target("a", "reminder", "r1"))
    assertEquals(NotifyTarget("a", "reminder", null), rule.target("a", "reminder", null))
    assertEquals(NotifyTarget("a", "chat", null), rule.target("a", "chat", " "))
    assertEquals(NotifyTarget("a", "chat", "x"), rule.target("a", "chat", "x"))
    val refused = listOf(
        Triple(null, "chat", null), Triple("a/b", "chat", null), Triple("", "chat", null), Triple("a", "question", null),
        Triple("a", "question", " "), Triple("a", "other", "x"), Triple("a", null, "x"), Triple("a", "QUESTION", "x"),
    )
    for ((gateway, type, item) in refused) assertNull("must refuse $gateway/$type/$item", rule.target(gateway, type, item))
}

/** Mutation guard 4: the label is the agent name, else the enrollment name, else the host, else the raw address. */
internal fun guardLabels(rule: NotifyRule) {
    assertEquals("바리", rule.label("바리", "지그", "http://192.168.0.7:8701"))
    assertEquals("바리", rule.label("  바리 ", null, "http://192.168.0.7:8701"))
    assertEquals("지그", rule.label(" ", "지그 ", "http://192.168.0.7:8701"))
    assertEquals("192.168.0.7", rule.label(null, null, "http://192.168.0.7:8701"))
    assertEquals("gw.example", rule.label("", " ", "https://gw.example/x"))
    assertEquals("not a url", rule.label(null, null, "not a url"))
}

/** Mutation guard 5: one exact line per connection state and the connected count in the summary. */
internal fun guardLines(rule: NotifyRule) {
    assertEquals("지그 · 연결됨", rule.line("지그", State.OPEN))
    assertEquals("지그 · 연결 중", rule.line("지그", State.CONNECTING))
    assertEquals("바리 · 끊김, 다시 연결합니다", rule.line("바리", State.CLOSED))
    assertEquals("바리 · 인증 거부, 다시 등록하세요", rule.line("바리", State.UNAUTHORIZED))
    assertEquals("게이트웨이 3곳 중 2곳 연결됨", rule.summary(listOf(State.OPEN, State.CLOSED, State.OPEN)))
    assertEquals("게이트웨이 1곳 중 0곳 연결됨", rule.summary(listOf(State.UNAUTHORIZED)))
    assertEquals("게이트웨이 0곳 중 0곳 연결됨", rule.summary(emptyList()))
}

/** Mutation guard 6: removed and changed gateways stop, new and changed gateways start, unchanged ones stay. */
internal fun guardPlan(rule: NotifyRule) {
    val plan = rule.plan(mapOf("a" to "k1", "b" to "k2", "c" to "k3"), mapOf("a" to "k1", "b" to "k2x", "d" to "k4"))
    assertEquals(setOf("b", "c"), plan.stop)
    assertEquals(setOf("b", "d"), plan.start)
    assertEquals(ConnectionPlan(emptySet(), emptySet()), rule.plan(mapOf("a" to "k1"), mapOf("a" to "k1")))
    assertEquals(ConnectionPlan(emptySet(), setOf("a")), rule.plan(emptyMap(), mapOf("a" to "k1")))
    assertEquals(ConnectionPlan(setOf("a"), emptySet()), rule.plan(mapOf("a" to "k1"), emptyMap()))
}

/** Mutation guard 7: the service runs while any gateway is not refused, and never with no gateway. */
internal fun guardKeepsRunning(rule: NotifyRule) {
    assertFalse(rule.keeps(emptyList()))
    assertFalse(rule.keeps(listOf(State.UNAUTHORIZED)))
    assertFalse(rule.keeps(listOf(State.UNAUTHORIZED, State.UNAUTHORIZED)))
    assertTrue(rule.keeps(listOf(State.UNAUTHORIZED, State.CLOSED)))
    assertTrue(rule.keeps(listOf(State.OPEN)))
    assertTrue(rule.keeps(listOf(State.CONNECTING)))
}

internal fun notifyRoutingGuards(rule: NotifyRule) {
    guardChannelIds(rule)
    guardNotificationIds(rule)
    guardTargets(rule)
    guardLabels(rule)
    guardLines(rule)
    guardPlan(rule)
    guardKeepsRunning(rule)
}

private val NOTIFY_TARGETS = setOf(
    "gatewayChannelId", "gatewayNotificationId", "notifyTarget", "gatewayLabel", "connectionLine", "connectionSummary", "connectionPlan", "keepsRunning",
)

private const val NOTIFY_TARGET = "dev.zigmini.core.NotifyRoutingKt"

private fun isNotifyTarget(name: String) = NOTIFY_TARGETS.any { name == it || (name.startsWith("$it$") && !name.endsWith("\$default")) }

/**
 * Equivalent mutants of the routing rules, by site. Sites follow the compiled code of NotifyRoutingKt; a recompile that
 * moves them shows up as new survivors or a changed excluded list in the run log.
 */
private val NOTIFY_EQUIVALENT = mapOf(
    Regex("connectionSummary@IFGE#0:boundary") to
        "the overflow check of the inlined count {}: the count was just incremented from >= 0, so it is never 0 and `< 0` equals `<= 0`",
    Regex("(gatewayLabel@ICONST_1#[01]|notifyTarget@ICONST_1#0):1to2") to
        "the inlined isNotEmpty/isNotBlank result stays non-zero; takeIf only tests it against zero (1to0 of the same site is killed)",
) + notifyNullReturns()

/**
 * `return null` sites: replacing the returned value with null changes nothing. A return counts only when nothing jumps
 * between its `aconst_null` and the `areturn`: a shared exit that other paths jump to returns their values too.
 */
private fun notifyNullReturns(): Map<Regex, String> {
    val bytes = CodeMutator::class.java.classLoader!!.getResourceAsStream(NOTIFY_TARGET.replace('.', '/') + ".class")!!.readBytes()
    val node = org.objectweb.asm.tree.ClassNode().also { org.objectweb.asm.ClassReader(bytes).accept(it, 0) }
    return node.methods.filter { isNotifyTarget(it.name) }.flatMap { method ->
        val all = method.instructions.toArray()
        val targets = all.flatMap { insn ->
            when (insn) {
                is org.objectweb.asm.tree.JumpInsnNode -> listOf(insn.label)
                is org.objectweb.asm.tree.TableSwitchInsnNode -> insn.labels + insn.dflt
                is org.objectweb.asm.tree.LookupSwitchInsnNode -> insn.labels + insn.dflt
                else -> emptyList()
            }
        }.toSet()
        val real = all.filter { it.opcode >= 0 }
        real.filter { it.opcode == org.objectweb.asm.Opcodes.ARETURN }.withIndex()
            .filter { (_, insn) ->
                val previous = real[real.indexOf(insn) - 1]
                previous.opcode == org.objectweb.asm.Opcodes.ACONST_NULL &&
                    generateSequence(previous.next) { it.next }.takeWhile { it !== insn }.none { it in targets }
            }
            .map { (n, _) -> Regex(Regex.escape("${method.name}@ARETURN#$n:returnNull")) to "this return already returns null" }
    }.toMap()
}

internal object NotifyRoutingMutator : CodeMutator(NOTIFY_TARGET, ::isNotifyTarget, NOTIFY_EQUIVALENT)

private fun call(method: java.lang.reflect.Method, vararg args: Any?): Any? = try {
    method.invoke(null, *args)
} catch (e: java.lang.reflect.InvocationTargetException) {
    throw e.targetException
}

/** [bytes] as `NotifyRoutingKt` in its own loader, called through reflection. */
@Suppress("UNCHECKED_CAST")
internal fun notifyRuleOf(bytes: ByteArray): NotifyRule {
    val methods = NotifyRoutingMutator.load(bytes).declaredMethods.associateBy { it.name }
    fun m(name: String) = methods.getValue(name).also { it.isAccessible = true }
    return NotifyRule(
        { kind, id -> call(m("gatewayChannelId"), kind, id) as String },
        { id, kind -> call(m("gatewayNotificationId"), id, kind) as Int },
        { id, type, item -> call(m("notifyTarget"), id, type, item) as NotifyTarget? },
        { name, entry, url -> call(m("gatewayLabel"), name, entry, url) as String },
        { label, state -> call(m("connectionLine"), label, state, UiLanguage.KO) as String },
        { states -> call(m("connectionSummary"), states, UiLanguage.KO) as String },
        { running, wanted -> call(m("connectionPlan"), running, wanted) as ConnectionPlan },
        { states -> call(m("keepsRunning"), states) as Boolean },
    )
}

class NotifyRoutingGuardTest {
    @Test fun channelIdsNameTheKindAndTheGateway() = guardChannelIds(shippedNotifyRouting)

    @Test fun notificationIdsSeparateKindsAndGatewaysAndNeverHitTheConnectionId() = guardNotificationIds(shippedNotifyRouting)

    @Test fun tapTargetsNeedAValidGatewayAndAKnownItem() = guardTargets(shippedNotifyRouting)

    @Test fun labelsPreferTheAgentNameThenTheEnrollmentNameThenTheHost() = guardLabels(shippedNotifyRouting)

    @Test fun connectionLinesAndSummaryNameEveryState() = guardLines(shippedNotifyRouting)

    @Test fun thePlanStopsAndStartsOnlyWhatChanged() = guardPlan(shippedNotifyRouting)

    @Test fun theServiceRunsWhileAnyGatewayIsNotRefused() = guardKeepsRunning(shippedNotifyRouting)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = notifyRoutingGuards(notifyRuleOf(NotifyRoutingMutator.original))
}

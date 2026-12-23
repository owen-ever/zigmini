package dev.zigmini.app

import dev.zigmini.app.ui.sendModeStackDp
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.SendMode
import dev.zigmini.core.SlashCommand
import dev.zigmini.core.offeredModes
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.sendModeOf
import dev.zigmini.core.sendModesSupported
import dev.zigmini.core.sessionChangesAfter
import dev.zigmini.core.takesMode
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/** Improvement 696 send mode rules: the shipped functions of core `SendMode.kt`, or a code mutant of them. */
internal class SendModeRules(
    val known: (String?) -> SendMode?,
    val takes: (String) -> Boolean,
    val offered: (String, List<SlashCommand>?, Boolean, Boolean, Boolean) -> List<SendMode>,
    val supported: (JsonElement?) -> Boolean,
    val sessionChanges: (Set<String>, Envelope) -> Set<String>,
)

private val ULTRA_SKILL = SlashCommand("skill:ultrawork", "Works until the criteria pass", "skill")
private val SWARM_SKILL = SlashCommand("skill:mass-ulw", "Runs the parts at the same time", "skill")
private val OTHER_COMMAND = SlashCommand("todo", "Show or edit the todo list", "extension")
private val BOTH_MODES = listOf(SendMode.Ultra, SendMode.Swarm)
private val NO_MODE = emptyList<SendMode>()

/** Mutation guard 1: a stored message's mode is read from its own value; any other value, a skill's name too, is no mode. */
internal fun guardKnownMode(rules: SendModeRules) {
    assertEquals(SendMode.Ultra, rules.known("ultra"))
    assertEquals(SendMode.Swarm, rules.known("swarm"))
    for (value in listOf(null, "", "Ultra", "ultra ", "skill:ultrawork", "mass-ulw", "1")) assertNull(value, rules.known(value))
}

/** Mutation guard 2: a draft takes a mode when it holds words and is no command; a "/" counts only at its start. */
internal fun guardTakesMode(rules: SendModeRules) {
    for (draft in listOf("a", "고쳐 줘", "  x  ", "0", ".x", "a/b", "x /skill:ultrawork")) assertTrue(draft, rules.takes(draft))
    for (draft in listOf("", " ", "\n\t", "/", "/todo", "  /skill:ultrawork go", "/ x")) assertFalse(draft, rules.takes(draft))
}

/** Mutation guard 3: words, no open menu, no running session change and a known command list, each on its own. */
internal fun guardOfferedWhileTheComposerIsFree(rules: SendModeRules) {
    val all = listOf(OTHER_COMMAND, ULTRA_SKILL, SWARM_SKILL)
    assertEquals(BOTH_MODES, rules.offered("고쳐 줘", all, false, false, true))
    for (draft in listOf("", "   ", "/", "/todo")) assertEquals(draft, NO_MODE, rules.offered(draft, all, false, false, true))
    assertEquals(NO_MODE, rules.offered("고쳐 줘", all, true, false, true))
    assertEquals(NO_MODE, rules.offered("고쳐 줘", all, false, true, true))
    assertEquals(NO_MODE, rules.offered("고쳐 줘", null, false, false, true))
}

/** Mutation guard 4: a gateway that did not answer sendModes would drop the mode, so it is offered none. */
internal fun guardOfferedOnlyByAGatewayThatReadsModes(rules: SendModeRules) {
    val all = listOf(ULTRA_SKILL, SWARM_SKILL)
    assertEquals(NO_MODE, rules.offered("고쳐 줘", all, false, false, false))
    assertEquals(BOTH_MODES, rules.offered("고쳐 줘", all, false, false, true))
}

/** Mutation guard 5: each mode needs its own skill in the list, by name and by source; the order is Ultra, then Swarm. */
internal fun guardOfferedPerSkill(rules: SendModeRules) {
    fun offered(vararg commands: SlashCommand) = rules.offered("고쳐 줘", commands.toList(), false, false, true)
    assertEquals(listOf(SendMode.Ultra), offered(ULTRA_SKILL, OTHER_COMMAND))
    assertEquals(listOf(SendMode.Swarm), offered(OTHER_COMMAND, SWARM_SKILL))
    assertEquals(BOTH_MODES, offered(SWARM_SKILL, ULTRA_SKILL, ULTRA_SKILL))
    assertEquals(NO_MODE, offered())
    assertEquals(NO_MODE, offered(OTHER_COMMAND, SlashCommand("skill:frontend", "", "skill")))
    assertEquals(NO_MODE, offered(SlashCommand("skill:ultrawork", "", "extension"), SlashCommand("skill:mass-ulw", "", "prompt")))
}

private fun sendModesAnswer(value: String) = GatewayJson.parseToJsonElement("""{"capabilities":{"sendModes":$value}}""")

/** Mutation guard 6: only the JSON number 1 answers sendModes. */
internal fun guardSendModesNumber(rules: SendModeRules) {
    assertTrue(rules.supported(sendModesAnswer("1")))
    for (value in listOf("0", "2", "-1", "1.0", "\"1\"", "true", "null", "[]", "{}")) assertFalse("wrong answer $value", rules.supported(sendModesAnswer(value)))
}

/** Mutation guard 7: a snapshot without the answer, as an older gateway sends it, says no. */
internal fun guardSendModesMissing(rules: SendModeRules) {
    for (data in listOf(
        null, "null", "[]", "{}", """{"capabilities":null}""", """{"capabilities":1}""", """{"capabilities":{}}""",
        """{"capabilities":{"hostFileAttachments":1}}""",
    )) {
        assertFalse(data, rules.supported(data?.let { GatewayJson.parseToJsonElement(it) }))
    }
}

/** Mutation guard 8: a session change runs from its start frame to its end frame, a snapshot lists them all, and nothing else changes them. */
internal fun guardSessionChanges(rules: SendModeRules) {
    fun frame(type: String, conv: String, data: String) = parseEnvelope("""{"type":"$type","conv":"$conv","data":$data}""")!!
    val started = rules.sessionChanges(emptySet(), frame("session.transition", "main", """{"active":true,"label":"Switching session"}"""))
    assertEquals(setOf("main"), started)
    assertEquals(setOf("main", "a1"), rules.sessionChanges(started, frame("session.transition", "a1", """{"active":true}""")))
    assertEquals(emptySet<String>(), rules.sessionChanges(started, frame("session.transition", "main", """{"active":false,"label":null}""")))
    for (data in listOf("""{"active":"false"}""", """{"active":1}""", """{"active":null}""", """{"label":null}""")) {
        assertEquals(data, started, rules.sessionChanges(started, frame("session.transition", "main", data)))
    }
    assertEquals(started, rules.sessionChanges(started, frame("message.user", "main", """{"text":"x"}""")))
    assertEquals(setOf("a1", "a2"), rules.sessionChanges(started, frame("state.snapshot", "*", """{"sessionTransitions":["a1",7,"a2"]}""")))
    for (data in listOf("""{"omo":"ready"}""", """{"sessionTransitions":"main"}""")) {
        assertEquals(data, emptySet<String>(), rules.sessionChanges(started, frame("state.snapshot", "*", data)))
    }
}

/** Mutation guard 9: every pill takes its 44dp and the 10dp under it over the message area. */
internal fun guardStack(stack: (Int) -> Int) {
    assertEquals(0, stack(0))
    assertEquals(54, stack(1))
    assertEquals(108, stack(2))
}

internal fun sendModeGuards(rules: SendModeRules) {
    guardKnownMode(rules)
    guardTakesMode(rules)
    guardOfferedWhileTheComposerIsFree(rules)
    guardOfferedOnlyByAGatewayThatReadsModes(rules)
    guardOfferedPerSkill(rules)
    guardSendModesNumber(rules)
    guardSendModesMissing(rules)
    guardSessionChanges(rules)
}

internal val shippedSendMode = SendModeRules(::sendModeOf, ::takesMode, ::offeredModes, ::sendModesSupported, ::sessionChangesAfter)

private const val SEND_MODE_TARGET = "dev.zigmini.core.SendModeKt"
private val SEND_MODE_TARGETS = setOf("sendModeOf", "takesMode", "offeredModes", "sendModesSupported", "sessionChangesAfter")

private fun isSendModeTarget(name: String) = SEND_MODE_TARGETS.any { name == it || name.startsWith("$it$") }

/**
 * Mutants left out of the run, found in the compiled class by the rule the gateway update guards use (bug 266), never by a
 * hand-written site number: a constant that stays non-zero where its only reader asks "zero or not".
 */
private val SEND_MODE_EQUIVALENT: Map<Regex, String> by lazy { zeroTestedSites(SEND_MODE_TARGET, ::isSendModeTarget) }

internal object SendModeMutator : CodeMutator(SEND_MODE_TARGET, ::isSendModeTarget, SEND_MODE_EQUIVALENT) {
    /** [bytes] as `SendModeKt` in its own loader, called through reflection. */
    @Suppress("UNCHECKED_CAST")
    fun rulesOf(bytes: ByteArray): SendModeRules {
        val methods = load(bytes).declaredMethods.filter { it.name in SEND_MODE_TARGETS }.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? =
            try { methods.getValue(name).invoke(null, *args) } catch (e: InvocationTargetException) { throw e.targetException }
        return SendModeRules(
            { call("sendModeOf", it) as SendMode? },
            { call("takesMode", it) as Boolean },
            { draft, commands, menu, session, supported -> call("offeredModes", draft, commands, menu, session, supported) as List<SendMode> },
            { call("sendModesSupported", it) as Boolean },
            { changes, e -> call("sessionChangesAfter", changes, e) as Set<String> },
        )
    }
}

/** The pill stack of `ui/SendModes.kt`, which lifts the scroll buttons and decides whether the pills fit the message area. */
internal object SendModeStackMutator : CodeMutator("dev.zigmini.app.ui.SendModesKt", { it == "sendModeStackDp" }, emptyMap()) {
    fun stackOf(bytes: ByteArray): (Int) -> Int {
        val method = load(bytes).declaredMethods.single { it.name == "sendModeStackDp" }
        return { count -> try { method.invoke(null, count) as Int } catch (e: InvocationTargetException) { throw e.targetException } }
    }
}

class SendModeGuardTest {
    @Test fun aStoredModeIsReadFromItsOwnValue() = guardKnownMode(shippedSendMode)

    @Test fun onlyWordsThatAreNoCommandTakeAMode() = guardTakesMode(shippedSendMode)

    @Test fun aModeIsOfferedOnlyWhileTheComposerIsFree() = guardOfferedWhileTheComposerIsFree(shippedSendMode)

    @Test fun aGatewayThatDidNotAnswerSendModesIsOfferedNone() = guardOfferedOnlyByAGatewayThatReadsModes(shippedSendMode)

    @Test fun eachModeNeedsItsOwnSkill() = guardOfferedPerSkill(shippedSendMode)

    @Test fun onlyTheNumberOneAnswersSendModes() = guardSendModesNumber(shippedSendMode)

    @Test fun aSnapshotWithoutTheAnswerSaysNo() = guardSendModesMissing(shippedSendMode)

    @Test fun aSessionChangeRunsFromItsStartFrameToItsEndFrame() = guardSessionChanges(shippedSendMode)

    @Test fun everyPillTakesItsHeightAndTheGapUnderIt() = guardStack(::sendModeStackDp)

    @Test
    fun theUnmutatedClassesLoadedApartPassEveryGuard() {
        sendModeGuards(SendModeMutator.rulesOf(SendModeMutator.original))
        guardStack(SendModeStackMutator.stackOf(SendModeStackMutator.original))
    }

    @Test
    fun theMutatorsFindMutantsInEveryRule() {
        val mutated = SendModeMutator.all().map { it.method.substringBefore('(') }.toSet()
        assertTrue("every rule has mutants: $mutated", mutated.containsAll(SEND_MODE_TARGETS))
        assertTrue(SendModeStackMutator.all().isNotEmpty())
    }
}

package dev.zigmini.app

import dev.zigmini.core.ClientMessages
import dev.zigmini.core.Envelope
import dev.zigmini.core.GatewayJson
import dev.zigmini.core.MessageReference
import dev.zigmini.core.Outbox
import dev.zigmini.core.OutboxEntry
import dev.zigmini.core.OutboxState
import dev.zigmini.core.SendMode
import dev.zigmini.core.after
import dev.zigmini.core.encoded
import dev.zigmini.core.frameOf
import dev.zigmini.core.nextToSend
import dev.zigmini.core.offline
import dev.zigmini.core.opened
import dev.zigmini.core.parseEnvelope
import dev.zigmini.core.queues
import dev.zigmini.core.removed
import dev.zigmini.core.restoredOutbox
import dev.zigmini.core.retried
import dev.zigmini.core.sent
import dev.zigmini.core.textReceiptsSupported
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/** Bug 717 outbox rules: the shipped functions of core `Outbox.kt`, or a code mutant of them. */
internal class OutboxRules(
    val queues: (Outbox) -> Boolean,
    val opened: (Outbox) -> Outbox,
    val offline: (Outbox) -> Outbox,
    val next: (Outbox) -> OutboxEntry?,
    val frame: (Outbox, OutboxEntry) -> String,
    val sent: (Outbox, String) -> Outbox,
    val removed: (Outbox, String) -> Outbox,
    val retried: (Outbox, String) -> Outbox,
    val after: (Outbox, Envelope) -> Outbox,
    val supported: (JsonElement?) -> Boolean,
    val encoded: (Outbox) -> String?,
    val restored: (String?) -> Outbox,
)

private fun text(id: String, state: OutboxState = OutboxState.Sending, sentOn: Long? = null) =
    OutboxEntry(id, "main", "text $id", emptyList(), emptyList(), null, 1, state, sentOn)

private fun live(type: String, data: String) = parseEnvelope("""{"type":"$type","conv":"main","data":$data}""")!!

private val CONFIRMS = live("state.snapshot", """{"capabilities":{"textReceipts":1}}""")
private val OLDER = live("state.snapshot", """{"omo":"ready"}""")

/** Mutation guard 1: a new connection waits for its snapshot, and only the snapshot says whether texts are confirmed. */
internal fun guardConnectionSteps(rules: OutboxRules) {
    val entries = listOf(text("a", sentOn = 2))
    val ready = Outbox(entries, 2, waiting = false, receipts = true)
    assertEquals(Outbox(entries, 2, waiting = true, receipts = false), rules.offline(ready))
    val opened = rules.opened(ready)
    assertEquals(Outbox(entries, 3, waiting = true, receipts = false), opened)
    assertEquals(Outbox(entries, 3, waiting = false, receipts = true), rules.after(opened, CONFIRMS))
    assertTrue(rules.queues(ready))
    assertTrue(rules.queues(opened))
    assertFalse("without receipts a text goes out as before", rules.queues(Outbox(entries, 2)))
}

/** Mutation guard 2: the oldest text that has not gone out on this connection is next, and none while the snapshot is missing. */
internal fun guardSendOrder(rules: OutboxRules) {
    val entries = listOf(text("failed", OutboxState.Failed), text("here", sentOn = 2), text("earlier", sentOn = 1), text("new"))
    var outbox = Outbox(entries, 2, receipts = true)
    assertNull(rules.next(outbox.copy(waiting = true)))
    assertEquals(entries[2], rules.next(outbox))
    outbox = rules.sent(outbox, "earlier")
    assertEquals(Outbox(listOf(entries[0], entries[1], entries[2].copy(sentOn = 2), entries[3]), 2, receipts = true), outbox)
    assertEquals(entries[3], rules.next(outbox))
    assertNull("nothing goes out twice on one connection", rules.next(rules.sent(outbox, "new")))
}

/** Mutation guard 3: without receipts only a text an earlier connection took becomes unknown; with them nothing changes. */
internal fun guardOlderGatewaySnapshot(rules: OutboxRules) {
    val earlier = text("earlier", sentOn = 1)
    val rest = listOf(text("here", sentOn = 2), text("new"), text("failed", OutboxState.Failed, sentOn = 1))
    val opened = Outbox(listOf(earlier) + rest, 2, waiting = true)
    assertEquals(Outbox(listOf(earlier.copy(state = OutboxState.Unknown)) + rest, 2), rules.after(opened, OLDER))
    assertEquals(Outbox(listOf(earlier) + rest, 2, receipts = true), rules.after(opened, CONFIRMS))
}

/** Mutation guard 4: a receipt or the stored message ends the wait of its own text, an error with the id fails it. */
internal fun guardAnswers(rules: OutboxRules) {
    val a = text("a", sentOn = 2)
    val b = text("b", sentOn = 2)
    val outbox = Outbox(listOf(a, b), 2, receipts = true)
    for (state in listOf("stored", "done", "held")) {
        assertEquals(state, Outbox(listOf(b), 2, receipts = true), rules.after(outbox, live("input.receipt", """{"submissionId":"a","state":"$state"}""")))
    }
    assertEquals(Outbox(listOf(a), 2, receipts = true), rules.after(outbox, live("message.user", """{"submissionId":"b"}""")))
    assertEquals(Outbox(listOf(a.copy(state = OutboxState.Failed), b), 2, receipts = true), rules.after(outbox, live("error", """{"submissionId":"a"}""")))
    for (e in listOf(
        live("input.receipt", """{"submissionId":"other"}"""), live("message.user", """{"text":"x"}"""),
        live("error", """{"message":"x"}"""), live("message.final", """{"submissionId":"a"}"""),
    )) assertSame(e.type, outbox, rules.after(outbox, e))
}

/** Mutation guard 5: only a failed text goes again, with the same id behind the waiting ones; removing takes one text. */
internal fun guardRetryAndRemove(rules: OutboxRules) {
    val refused = text("refused", OutboxState.Failed, sentOn = 2)
    val sending = text("sending", sentOn = 2)
    val unknown = text("unknown", OutboxState.Unknown, sentOn = 1)
    val outbox = Outbox(listOf(refused, unknown, sending), 2, receipts = true)
    assertEquals(Outbox(listOf(unknown, sending, text("refused")), 2, receipts = true), rules.retried(outbox, "refused"))
    assertEquals(Outbox(listOf(refused, sending, text("unknown")), 2, receipts = true), rules.retried(outbox, "unknown"))
    for (id in listOf("sending", "other")) assertSame(id, outbox, rules.retried(outbox, id))
    assertEquals(Outbox(listOf(refused, sending), 2, receipts = true), rules.removed(outbox, "unknown"))
}

/** Mutation guard 6: the id goes only to a gateway that confirms texts; any other gets the old frame and the text leaves. */
internal fun guardFrame(rules: OutboxRules) {
    val entry = OutboxEntry("s1", "main", "고쳐 줘", listOf("p.jpg"), listOf(MessageReference(7, "user", "앞 글")), SendMode.Ultra, 1)
    val confirming = Outbox(listOf(entry), 2, receipts = true)
    val older = Outbox(listOf(entry, text("next")), 2)
    assertEquals(
        ClientMessages.text("main", "고쳐 줘", listOf("p.jpg"), listOf(7L), submissionId = "s1", mode = SendMode.Ultra), rules.frame(confirming, entry),
    )
    assertEquals(ClientMessages.text("main", "고쳐 줘", listOf("p.jpg"), listOf(7L), mode = SendMode.Ultra), rules.frame(older, entry))
    assertEquals(Outbox(listOf(text("next")), 2), rules.sent(older, "s1"))
}

/** Mutation guard 7: only the JSON number 1 in the snapshot's capabilities says that texts are confirmed. */
internal fun guardTextReceiptsAnswer(rules: OutboxRules) {
    fun answer(data: String?) = rules.supported(data?.let { GatewayJson.parseToJsonElement(it) })
    assertTrue(answer("""{"capabilities":{"textReceipts":1}}"""))
    for (value in listOf("0", "2", "1.0", "\"1\"", "true", "null", "[]", "{}")) assertFalse(value, answer("""{"capabilities":{"textReceipts":$value}}"""))
    for (data in listOf(null, "null", "[]", "{}", """{"capabilities":1}""", """{"capabilities":{"sendModes":1}}""")) assertFalse(data, answer(data))
}

/** Mutation guard 8: every text comes back in order and state, as sent on an earlier connection; what cannot be read is left out alone. */
internal fun guardSavedCopy(rules: OutboxRules) {
    val entries = listOf(text("a", OutboxState.Failed, sentOn = 2), text("b"))
    val saved = rules.encoded(Outbox(entries, 2, receipts = true))!!
    val back = Outbox(listOf(text("a", OutboxState.Failed, sentOn = 0), text("b", sentOn = 0)), 0, waiting = true)
    assertEquals(back, rules.restored(saved))
    assertEquals(back, rules.restored(saved.replaceFirst("[", "[7,")))
    assertNull(rules.encoded(Outbox(emptyList(), 2, receipts = true)))
    for (broken in listOf(null, "", "{", "{}", "[]", "[1]")) assertEquals(broken, Outbox(), rules.restored(broken))
}

/** Mutation guard 9: after the app was closed only a text still on its way goes out by itself; a failed one waits for the user. */
internal fun guardReopened(rules: OutboxRules) {
    val closed = Outbox(listOf(text("refused", OutboxState.Failed), text("unknown", OutboxState.Unknown), text("sending")), 4, receipts = true)
    val reopened = rules.after(rules.opened(rules.restored(rules.encoded(closed))), CONFIRMS)
    assertEquals("sending", rules.next(reopened)?.id)
    val settled = rules.sent(reopened, "sending")
    assertNull(rules.next(settled))
    val saved = rules.restored(rules.encoded(rules.retried(settled, "refused")))
    assertEquals(listOf("unknown" to OutboxState.Unknown, "sending" to OutboxState.Sending, "refused" to OutboxState.Sending), saved.entries.map { it.id to it.state })
}

internal fun outboxGuards(rules: OutboxRules) {
    guardConnectionSteps(rules)
    guardSendOrder(rules)
    guardOlderGatewaySnapshot(rules)
    guardAnswers(rules)
    guardRetryAndRemove(rules)
    guardFrame(rules)
    guardTextReceiptsAnswer(rules)
    guardSavedCopy(rules)
    guardReopened(rules)
}

internal val shippedOutbox = OutboxRules(
    { it.queues() }, { it.opened() }, { it.offline() }, { it.nextToSend() }, { outbox, entry -> outbox.frameOf(entry) },
    { outbox, id -> outbox.sent(id) }, { outbox, id -> outbox.removed(id) }, { outbox, id -> outbox.retried(id) },
    { outbox, e -> outbox.after(e) }, ::textReceiptsSupported, { it.encoded() }, ::restoredOutbox,
)

private const val OUTBOX_TARGET = "dev.zigmini.core.OutboxKt"
private val OUTBOX_CALLED = setOf(
    "queues", "opened", "offline", "nextToSend", "frameOf", "sent", "removed", "retried", "after", "textReceiptsSupported", "encoded", "restoredOutbox",
)

private fun isOutboxTarget(name: String) = name in OUTBOX_CALLED || name == "holding"

/** Mutants no input can tell apart: found by rule in the compiled class, plus the capacity hint `map` gives its new list. */
private val OUTBOX_EQUIVALENT: Map<Regex, String> by lazy {
    zeroTestedSites(OUTBOX_TARGET, ::isOutboxTarget) +
        (Regex("(?:frameOf|sent|after)@BIPUSH#\\d+:10to(?:11|9)") to "the initial capacity hint of a mapped list; its elements are the same")
}

internal object OutboxMutator : CodeMutator(OUTBOX_TARGET, ::isOutboxTarget, OUTBOX_EQUIVALENT) {
    /** [bytes] as `OutboxKt` in its own loader, called through reflection. */
    fun rulesOf(bytes: ByteArray): OutboxRules {
        val methods = load(bytes).declaredMethods.filter { it.name in OUTBOX_CALLED }.associateBy { it.name }
        fun call(name: String, vararg args: Any?): Any? =
            try { methods.getValue(name).invoke(null, *args) } catch (e: InvocationTargetException) { throw e.targetException }
        return OutboxRules(
            { call("queues", it) as Boolean },
            { call("opened", it) as Outbox },
            { call("offline", it) as Outbox },
            { call("nextToSend", it) as OutboxEntry? },
            { outbox, entry -> call("frameOf", outbox, entry) as String },
            { outbox, id -> call("sent", outbox, id) as Outbox },
            { outbox, id -> call("removed", outbox, id) as Outbox },
            { outbox, id -> call("retried", outbox, id) as Outbox },
            { outbox, e -> call("after", outbox, e) as Outbox },
            { call("textReceiptsSupported", it) as Boolean },
            { call("encoded", it) as String? },
            { call("restoredOutbox", it) as Outbox },
        )
    }
}

class OutboxGuardTest {
    @Test fun aNewConnectionWaitsForItsSnapshot() = guardConnectionSteps(shippedOutbox)

    @Test fun textsGoOutInOrderAndOncePerConnection() = guardSendOrder(shippedOutbox)

    @Test fun anOlderGatewayMakesOnlyAnEarlierTextUnknown() = guardOlderGatewaySnapshot(shippedOutbox)

    @Test fun anAnswerSettlesOnlyItsOwnText() = guardAnswers(shippedOutbox)

    @Test fun aFailedTextGoesAgainBehindTheOthersOrLeaves() = guardRetryAndRemove(shippedOutbox)

    @Test fun theIdGoesOnlyToAGatewayThatConfirms() = guardFrame(shippedOutbox)

    @Test fun onlyTheNumberOneAnswersTextReceipts() = guardTextReceiptsAnswer(shippedOutbox)

    @Test fun savedTextsComeBackInOrderAndABrokenCopyIsLeftOut() = guardSavedCopy(shippedOutbox)

    @Test fun aFailedTextWaitsForTheUserAfterTheAppWasClosed() = guardReopened(shippedOutbox)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = outboxGuards(OutboxMutator.rulesOf(OutboxMutator.original))

    @Test
    fun theMutatorFindsMutantsInEveryRule() {
        val mutated = OutboxMutator.all().map { it.method.substringBefore('(') }.toSet()
        assertTrue("every rule has mutants: $mutated", mutated.containsAll(OUTBOX_CALLED))
    }
}

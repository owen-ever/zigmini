package dev.zigmini.app

import dev.zigmini.app.ui.DeadlineLine
import dev.zigmini.app.ui.InboxChip
import dev.zigmini.app.ui.cardOpen
import dev.zigmini.app.ui.cardWaits
import dev.zigmini.app.ui.deadlineLineOf
import dev.zigmini.app.ui.inboxChipOf
import org.junit.Assert.assertEquals
import org.junit.Test
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method

/** The rules of the new look of an inbox item and of a chat card (work 52664c6d): the shipped functions, or a code mutant of them. */
internal class InboxLook(
    val chip: (Boolean, String) -> InboxChip?,
    val deadline: (Boolean, String) -> DeadlineLine?,
    val open: (Boolean, Boolean, Boolean, Boolean) -> Boolean,
    val waits: (Boolean, Boolean) -> Boolean,
)

internal val shippedInboxLook = InboxLook(::inboxChipOf, ::deadlineLineOf, ::cardOpen, ::cardWaits)

/** Mutation guard 1: the chip says sending while an answer goes out, delivering once the gateway took it, and that a check is needed in every other state. */
internal fun guardInboxChip(look: InboxLook) {
    assertEquals(InboxChip.Sending, look.chip(true, "pending"))
    assertEquals("sending is said before the status", InboxChip.Sending, look.chip(true, "submitted"))
    assertEquals(InboxChip.Delivering, look.chip(false, "submitted"))
    assertEquals(InboxChip.NeedsCheck, look.chip(false, "pending"))
    assertEquals(InboxChip.NeedsCheck, look.chip(false, "needs_review"))
}

/** Mutation guard 2: a deadline shows as its time, and as passed once the request expired; without one only a live request says that there is none. */
internal fun guardDeadlineLine(look: InboxLook) {
    assertEquals(DeadlineLine.Time, look.deadline(true, "live"))
    assertEquals(DeadlineLine.Time, look.deadline(true, "closed"))
    assertEquals(DeadlineLine.Passed, look.deadline(true, "expired"))
    assertEquals(DeadlineLine.None, look.deadline(false, "live"))
    assertEquals("an expired request without a deadline has no row", DeadlineLine.Hidden, look.deadline(false, "expired"))
    assertEquals(DeadlineLine.Hidden, look.deadline(false, "unknown"))
}

/** Mutation guard 3: a known decision alone says whether its card is open; before that a bound card waits, and an unbound one is open until it was resolved. */
internal fun guardCardOpen(look: InboxLook) {
    fun at(known: Boolean, unresolved: Boolean, bound: Boolean, resolved: Boolean) = look.open(known, unresolved, bound, resolved)
    assertEquals(true, at(known = true, unresolved = true, bound = false, resolved = true))
    assertEquals(false, at(known = true, unresolved = false, bound = true, resolved = false))
    assertEquals(true, at(known = false, unresolved = false, bound = true, resolved = true))
    assertEquals(true, at(known = false, unresolved = false, bound = false, resolved = false))
    assertEquals(false, at(known = false, unresolved = false, bound = false, resolved = true))
}

/** Mutation guard 4: the head of a card says that an answer is needed only while its decision is unresolved and takes an answer. */
internal fun guardCardWaits(look: InboxLook) {
    assertEquals(true, look.waits(true, true))
    assertEquals("a request that only rechecks or renews", false, look.waits(true, false))
    assertEquals("an answered or ended decision", false, look.waits(false, true))
    assertEquals(false, look.waits(false, false))
}

internal fun guardInboxLook(look: InboxLook) {
    guardInboxChip(look)
    guardDeadlineLine(look)
    guardCardOpen(look)
    guardCardWaits(look)
}

private fun call(method: Method, vararg args: Any?): Any? = try {
    method.invoke(null, *args)
} catch (e: InvocationTargetException) {
    throw e.targetException
}

/** The in-house bytecode mutator ([CodeMutator]) on the rules of an item in `InboxScreenKt`. */
internal object InboxItemLookMutator : CodeMutator("dev.zigmini.app.ui.InboxScreenKt", { it == "inboxChipOf" || it == "deadlineLineOf" }, emptyMap()) {
    /** The look with the two rules of an item taken from [bytes]; the rules of a card are the shipped ones. */
    fun lookOf(bytes: ByteArray): InboxLook {
        val methods = load(bytes).declaredMethods
        val chip = methods.single { it.name == "inboxChipOf" }
        val deadline = methods.single { it.name == "deadlineLineOf" }
        return InboxLook({ a, b -> call(chip, a, b) as InboxChip? }, { a, b -> call(deadline, a, b) as DeadlineLine? }, ::cardOpen, ::cardWaits)
    }
}

/** The same mutator on the rules of a card in `CardsKt`. */
internal object CardLookMutator : CodeMutator("dev.zigmini.app.ui.CardsKt", { it == "cardOpen" || it == "cardWaits" }, emptyMap()) {
    /** The look with the two rules of a card taken from [bytes]; the rules of an item are the shipped ones. */
    fun lookOf(bytes: ByteArray): InboxLook {
        val methods = load(bytes).declaredMethods
        val open = methods.single { it.name == "cardOpen" }
        val waits = methods.single { it.name == "cardWaits" }
        return InboxLook(::inboxChipOf, ::deadlineLineOf, { a, b, c, d -> call(open, a, b, c, d) as Boolean }, { a, b -> call(waits, a, b) as Boolean })
    }
}

class InboxLookGuardTest {
    @Test fun theChipSaysSendingDeliveringOrThatACheckIsNeeded() = guardInboxChip(shippedInboxLook)

    @Test fun theDeadlineRowShowsATimeThatItPassedThatThereIsNoneOrNothing() = guardDeadlineLine(shippedInboxLook)

    @Test fun aCardIsOpenByItsDecisionAndUntilThenWhileNothingResolvedIt() = guardCardOpen(shippedInboxLook)

    @Test fun theHeadAsksForAnAnswerOnlyWhileOneCanBeGiven() = guardCardWaits(shippedInboxLook)

    @Test fun theRulesLoadedApartPassTheSameGuards() {
        guardInboxLook(InboxItemLookMutator.lookOf(InboxItemLookMutator.original))
        guardInboxLook(CardLookMutator.lookOf(CardLookMutator.original))
    }
}

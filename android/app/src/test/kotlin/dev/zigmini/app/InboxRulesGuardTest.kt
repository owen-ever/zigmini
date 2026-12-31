package dev.zigmini.app

import org.junit.Assert.assertEquals
import org.junit.Test
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method

/** The bug 166 inbox rules: the shipped functions in `InboxRules.kt` or a code mutant of them. */
internal class InboxRule(
    val notice: (Boolean, Boolean, Boolean, Boolean, Boolean) -> InboxNotice,
    val focusDone: (Boolean, Boolean, Boolean, Boolean, Boolean) -> Boolean,
    val focusIndex: (String, List<String>, List<Pair<String, String>>) -> Int,
)

internal val shippedInboxRule = InboxRule(::inboxNoticeOf, ::inboxFocusDone, ::inboxFocusIndex)

/** Mutation guard 1: connected states read error, loading or nothing; before any list the inbox is connecting, never offline. */
internal fun guardInboxNotice(rule: InboxRule) {
    fun at(online: Boolean, connecting: Boolean, loaded: Boolean, loading: Boolean, failed: Boolean) =
        rule.notice(online, connecting, loaded, loading, failed)
    assertEquals(InboxNotice.Error, at(online = true, connecting = false, loaded = true, loading = false, failed = true))
    assertEquals(InboxNotice.Error, at(online = true, connecting = false, loaded = false, loading = true, failed = true))
    assertEquals(InboxNotice.Loading, at(online = true, connecting = false, loaded = false, loading = true, failed = false))
    assertEquals(InboxNotice.None, at(online = true, connecting = false, loaded = true, loading = true, failed = false))
    assertEquals(InboxNotice.None, at(online = true, connecting = false, loaded = false, loading = false, failed = false))
    assertEquals(InboxNotice.None, at(online = true, connecting = false, loaded = true, loading = false, failed = false))
    assertEquals("a fresh start", InboxNotice.Connecting, at(online = false, connecting = false, loaded = false, loading = false, failed = false))
    assertEquals(InboxNotice.Connecting, at(online = false, connecting = false, loaded = false, loading = true, failed = true))
    assertEquals("reconnecting over an old list", InboxNotice.Connecting, at(online = false, connecting = true, loaded = true, loading = false, failed = false))
    assertEquals("dropped over an old list", InboxNotice.Offline, at(online = false, connecting = false, loaded = true, loading = false, failed = false))
    assertEquals(InboxNotice.Offline, at(online = false, connecting = false, loaded = true, loading = true, failed = true))
}

/** Mutation guard 2: a listed question is always done; an unlisted one only once the list is connected, loaded, idle and fine. */
internal fun guardInboxFocus(rule: InboxRule) {
    fun at(found: Boolean, online: Boolean, loaded: Boolean, loading: Boolean, failed: Boolean) =
        rule.focusDone(found, online, loaded, loading, failed)
    assertEquals(true, at(found = true, online = false, loaded = false, loading = true, failed = true))
    assertEquals(true, at(found = true, online = true, loaded = true, loading = false, failed = false))
    assertEquals("answered elsewhere: the current list lacks it", true, at(found = false, online = true, loaded = true, loading = false, failed = false))
    assertEquals("an old list while offline", false, at(found = false, online = false, loaded = true, loading = false, failed = false))
    assertEquals("no list yet", false, at(found = false, online = true, loaded = false, loading = false, failed = false))
    assertEquals("the new list is on its way", false, at(found = false, online = true, loaded = true, loading = true, failed = false))
    assertEquals("the new list failed", false, at(found = false, online = true, loaded = true, loading = false, failed = true))
}

/** Mutation guard 3 (bug 975): the held messages stand above the other cards, so a card's place counts all of them. */
internal fun guardInboxFocusIndex(rule: InboxRule) {
    val held = listOf("h-1", "h-2")
    val cards = listOf("d-1" to "conv:main::r-1", "d-2" to "card-2")
    fun at(focus: String, holds: List<String> = held) = rule.focusIndex(focus, holds, cards)
    assertEquals(0, at("h-1"))
    assertEquals(1, at("h-2"))
    assertEquals("the first card stands below both held messages", 2, at("conv:main::r-1"))
    assertEquals(3, at("card-2"))
    assertEquals("a card by its decision id", 3, at("d-2"))
    assertEquals("no held message", 1, at("d-2", emptyList()))
    assertEquals(0, at("d-1", emptyList()))
    assertEquals("answered elsewhere", -1, at("card-9"))
}

/** The in-house bytecode mutator ([CodeMutator]) on the rules in `InboxRulesKt`. */
internal object InboxRulesMutator : CodeMutator(
    "dev.zigmini.app.InboxRulesKt",
    { it == "inboxNoticeOf" || it == "inboxFocusDone" || it == "inboxFocusIndex" },
    // held is a List, so map() reads its size and never this fallback.
    mapOf(Regex("inboxFocusIndex@BIPUSH#0:10to(9|11)") to "the initial capacity hint of a mapped list; its elements are the same"),
) {
    fun ruleOf(bytes: ByteArray): InboxRule {
        val methods = load(bytes).declaredMethods
        fun m(name: String) = methods.single { it.name == name }
        val notice = m("inboxNoticeOf")
        val focus = m("inboxFocusDone")
        val index = m("inboxFocusIndex")
        return InboxRule(
            { a, b, c, d, e -> call(notice, a, b, c, d, e) as InboxNotice },
            { a, b, c, d, e -> call(focus, a, b, c, d, e) as Boolean },
            { a, b, c -> call(index, a, b, c) as Int },
        )
    }

    private fun call(method: Method, vararg args: Any?): Any? = try {
        method.invoke(null, *args)
    } catch (e: InvocationTargetException) {
        throw e.targetException
    }
}

class InboxRulesGuardTest {
    @Test fun theInboxSaysConnectingBeforeItsFirstListAndOfflineOnlyOverAnOldOne() = guardInboxNotice(shippedInboxRule)

    @Test fun aTappedQuestionKeepsItsFocusUntilACurrentListArrives() = guardInboxFocus(shippedInboxRule)

    @Test fun aTappedCardIsFoundWhereTheInboxDrawsIt() = guardInboxFocusIndex(shippedInboxRule)
}

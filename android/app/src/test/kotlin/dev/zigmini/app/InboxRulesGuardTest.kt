package dev.zigmini.app

import org.junit.Assert.assertEquals
import org.junit.Test
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method

/** The bug 166 inbox rules: the shipped functions in `InboxRules.kt` or a code mutant of them. */
internal class InboxRule(
    val notice: (Boolean, Boolean, Boolean, Boolean, Boolean) -> InboxNotice,
    val focusDone: (Boolean, Boolean, Boolean, Boolean, Boolean) -> Boolean,
)

internal val shippedInboxRule = InboxRule(::inboxNoticeOf, ::inboxFocusDone)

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

/** The in-house bytecode mutator ([CodeMutator]) on the rules in `InboxRulesKt`. */
internal object InboxRulesMutator : CodeMutator("dev.zigmini.app.InboxRulesKt", { it == "inboxNoticeOf" || it == "inboxFocusDone" }, emptyMap()) {
    fun ruleOf(bytes: ByteArray): InboxRule {
        val methods = load(bytes).declaredMethods
        fun m(name: String) = methods.single { it.name == name }
        val notice = m("inboxNoticeOf")
        val focus = m("inboxFocusDone")
        return InboxRule(
            { a, b, c, d, e -> call(notice, a, b, c, d, e) as InboxNotice },
            { a, b, c, d, e -> call(focus, a, b, c, d, e) as Boolean },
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
}

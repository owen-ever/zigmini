package dev.zigmini.app

import dev.zigmini.core.ChatBottomRows
import dev.zigmini.core.chatBottomRowsOf
import org.junit.Assert.assertEquals
import org.junit.Test

/** The chat's bottom-row rule of `dev.zigmini.core.MemoLayoutKt`: the shipped function or one code mutant. */
internal typealias MemoLayoutRule = (Boolean, Boolean) -> ChatBottomRows

internal val shippedMemoLayout: MemoLayoutRule = ::chatBottomRowsOf

/** Mutation guard 1: the open memo hides the composer and the app-update notice, offered or not. */
internal fun guardOpenMemo(rule: MemoLayoutRule) {
    assertEquals(ChatBottomRows(composer = false, appUpdate = false), rule(true, true))
    assertEquals(ChatBottomRows(composer = false, appUpdate = false), rule(true, false))
}

/** Mutation guard 2: with the memo closed the composer shows, and the notice shows only when an update is offered. */
internal fun guardClosedMemo(rule: MemoLayoutRule) {
    assertEquals(ChatBottomRows(composer = true, appUpdate = true), rule(false, true))
    assertEquals(ChatBottomRows(composer = true, appUpdate = false), rule(false, false))
}

internal fun memoLayoutGuards(rule: MemoLayoutRule) {
    guardOpenMemo(rule)
    guardClosedMemo(rule)
}

private const val MEMO_LAYOUT_TARGET = "dev.zigmini.core.MemoLayoutKt"

internal object MemoLayoutMutator : CodeMutator(MEMO_LAYOUT_TARGET, { it == "chatBottomRowsOf" || it.startsWith("chatBottomRowsOf$") }, emptyMap())

/** [bytes] as `MemoLayoutKt` in its own loader, called through reflection. */
internal fun memoLayoutRuleOf(bytes: ByteArray): MemoLayoutRule {
    val method = MemoLayoutMutator.load(bytes).declaredMethods.single { it.name == "chatBottomRowsOf" }.also { it.isAccessible = true }
    return { open, offered ->
        try {
            method.invoke(null, open, offered) as ChatBottomRows
        } catch (e: java.lang.reflect.InvocationTargetException) {
            throw e.targetException
        }
    }
}

class MemoLayoutGuardTest {
    @Test fun theOpenMemoHidesTheComposerAndTheAppUpdateNotice() = guardOpenMemo(shippedMemoLayout)

    @Test fun theClosedMemoShowsTheComposerAndAnOfferedNotice() = guardClosedMemo(shippedMemoLayout)

    @Test fun theUnmutatedClassLoadedApartPassesEveryGuard() = memoLayoutGuards(memoLayoutRuleOf(MemoLayoutMutator.original))
}

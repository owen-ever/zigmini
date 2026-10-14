package dev.zigmini.app

import dev.zigmini.core.chatOrderIndex
import org.junit.Assert.assertEquals
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/** The bug 82 row placement rule: the shipped `chatOrderIndex` in `Chat.kt` or a code mutant of it. */
internal typealias OrderIndex = (orders: List<Long?>, order: Long) -> Int

internal val shippedOrderIndex: OrderIndex = ::chatOrderIndex

/** Mutation guard 1: after a reconnect, a missed stored event goes above the streaming answer (null) at the tail. */
internal fun guardOrderAboveStreamingRow(index: OrderIndex) {
    assertEquals(2, index(listOf(12L, 23L, null), 29L))
    assertEquals(3, index(listOf(12L, 23L, 29L, null), 39L))
    assertEquals(0, index(listOf(null, null), 1L))
    assertEquals(0, index(emptyList(), 7L))
}

/** Mutation guard 2: an older event goes between the rows around its seq, or first; a newer one goes last. */
internal fun guardOrderBetweenRows(index: OrderIndex) {
    assertEquals(1, index(listOf(1L, 100L), 50L))
    assertEquals(0, index(listOf(10L, 20L), 4L))
    assertEquals(2, index(listOf(1L, 100L), 200L))
    assertEquals(1, index(listOf(10L), 11L))
}

/** Mutation guard 3: a tie goes after the earlier rows of the same place (a seq-less notice keeps arrival order). */
internal fun guardOrderTies(index: OrderIndex) {
    assertEquals(3, index(listOf(5L, 10L, 10L), 10L))
    assertEquals(1, index(listOf(5L, 10L, 10L), 5L))
    assertEquals(3, index(listOf(5L, 10L, 10L, null), 10L))
}

internal object ChatOrderMutator : CodeMutator("dev.zigmini.core.ChatKt", { it == "chatOrderIndex" }, emptyMap()) {
    fun indexOf(bytes: ByteArray): OrderIndex {
        val method = load(bytes).declaredMethods.single { it.name == "chatOrderIndex" }
        return { orders, order ->
            try {
                method.invoke(null, orders, order) as Int
            } catch (e: InvocationTargetException) {
                throw e.targetException
            }
        }
    }
}

class ChatOrderGuardTest {
    @Test fun missedStoredEventGoesAboveTheStreamingAnswer() = guardOrderAboveStreamingRow(shippedOrderIndex)

    @Test fun olderAndNewerEventsGoToTheirSeqPlace() = guardOrderBetweenRows(shippedOrderIndex)

    @Test fun tiesKeepArrivalOrder() = guardOrderTies(shippedOrderIndex)
}

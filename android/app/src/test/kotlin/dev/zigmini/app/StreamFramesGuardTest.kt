package dev.zigmini.app

import dev.zigmini.core.DeltaBuffer
import dev.zigmini.core.Envelope
import dev.zigmini.core.mergeDelta
import dev.zigmini.core.streamFrameOf
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.lang.reflect.InvocationTargetException

/** Bug 119 live frame rules: the shipped `streamFrameOf`, `mergeDelta` and `DeltaBuffer`, or a code mutant of them. */
internal typealias FrameKind = (Envelope) -> String
internal typealias DeltaMerge = (Envelope, Envelope) -> Envelope?

/** One fresh buffer: `add` answers whether a flush timer starts; `drain` empties it. */
internal class BufferOps(val add: (Envelope) -> Boolean, val drain: () -> List<Envelope>)

internal fun streamEnvelope(type: String, item: String? = "m1", delta: String = "", seq: Long? = null, conv: String = "main", ts: String = "t") =
    Envelope(type, conv, ts, buildJsonObject {
        item?.let { put("itemId", JsonPrimitive(it)) }
        put("delta", JsonPrimitive(delta))
    }, seq)

private fun deltaText(e: Envelope) = "${e.str("itemId")}:${e.str("delta")}"

/** Mutation guard 1: thinking is dropped, a live message delta is coalesced, everything else (stored too) is applied. */
internal fun guardFrameKinds(kind: FrameKind) {
    assertEquals("Drop", kind(streamEnvelope("thinking.delta")))
    assertEquals("Coalesce", kind(streamEnvelope("message.delta")))
    assertEquals("Apply", kind(streamEnvelope("message.delta", seq = 4)))
    for (type in listOf("message.final", "thinking.final", "turn.completed", "action.request", "notice")) {
        assertEquals(type, "Apply", kind(streamEnvelope(type)))
    }
}

/** Mutation guard 2: deltas merge only within one answer of one conversation; the first frame's time stays. */
internal fun guardMerge(merge: DeltaMerge) {
    val merged = merge(streamEnvelope("message.delta", delta = "안녕", ts = "t1"), streamEnvelope("message.delta", delta = "하세요", ts = "t2"))
    assertEquals("m1:안녕하세요", merged?.let(::deltaText))
    assertEquals("t1", merged?.ts)
    assertEquals("main", merged?.conv)
    assertNull(merge(streamEnvelope("message.delta", delta = "a"), streamEnvelope("message.delta", item = "m2", delta = "b")))
    assertNull(merge(streamEnvelope("message.delta", delta = "a"), streamEnvelope("message.delta", delta = "b", conv = "work")))
    assertNull(merge(streamEnvelope("message.delta", item = null, delta = "a"), streamEnvelope("message.delta", item = null, delta = "b")))
}

/** Mutation guard 3: only the first held frame starts a timer; arrival order across answers stays; drain empties. */
internal fun guardBuffer(fresh: () -> BufferOps) {
    val buffer = fresh()
    val started = listOf("a" to "m1", "b" to "m1", "c" to "m2", "d" to "m1", "e" to "m1").map { (text, item) ->
        buffer.add(streamEnvelope("message.delta", item = item, delta = text))
    }
    assertEquals(listOf(true, false, false, false, false), started)
    assertEquals(listOf("m1:ab", "m2:c", "m1:de"), buffer.drain().map(::deltaText))
    assertEquals(emptyList<String>(), buffer.drain().map(::deltaText))
    assertEquals(true, buffer.add(streamEnvelope("message.delta", delta = "f")))
    assertEquals(listOf("m1:f"), buffer.drain().map(::deltaText))
}

internal val shippedFrameKind: FrameKind = { streamFrameOf(it).name }
internal val shippedMerge: DeltaMerge = ::mergeDelta
internal val shippedBuffer: () -> BufferOps = { DeltaBuffer().let { b -> BufferOps(b::add, b::drain) } }

private fun rethrow(e: InvocationTargetException): Nothing = throw e.targetException

internal object StreamFramesMutator : CodeMutator(
    "dev.zigmini.core.StreamFramesKt", { it == "streamFrameOf" || it == "mergeDelta" },
    mapOf(Regex("mergeDelta@ARETURN#[012]:returnNull") to "the three early exits of mergeDelta already return null; null in place of null changes nothing"),
) {
    fun kindOf(bytes: ByteArray): FrameKind {
        val method = load(bytes).declaredMethods.single { it.name == "streamFrameOf" }
        return { e -> try { (method.invoke(null, e) as Enum<*>).name } catch (x: InvocationTargetException) { rethrow(x) } }
    }

    fun mergeOf(bytes: ByteArray): DeltaMerge {
        val method = load(bytes).declaredMethods.single { it.name == "mergeDelta" }
        return { a, b -> try { method.invoke(null, a, b) as Envelope? } catch (x: InvocationTargetException) { rethrow(x) } }
    }
}

internal object DeltaBufferMutator : CodeMutator("dev.zigmini.core.DeltaBuffer", { it == "add" || it == "drain" }, emptyMap()) {
    fun bufferOf(bytes: ByteArray): () -> BufferOps {
        val type = load(bytes)
        val add = type.getMethod("add", Envelope::class.java)
        val drain = type.getMethod("drain")
        return {
            val buffer = type.getDeclaredConstructor().newInstance()
            @Suppress("UNCHECKED_CAST")
            BufferOps(
                { e -> try { add.invoke(buffer, e) as Boolean } catch (x: InvocationTargetException) { rethrow(x) } },
                { try { drain.invoke(buffer) as List<Envelope> } catch (x: InvocationTargetException) { rethrow(x) } },
            )
        }
    }
}

class StreamFramesGuardTest {
    @Test fun thinkingIsDroppedLiveDeltasAreCoalescedTheRestIsApplied() = guardFrameKinds(shippedFrameKind)

    @Test fun deltasMergeOnlyWithinOneAnswer() = guardMerge(shippedMerge)

    @Test fun theBufferKeepsArrivalOrderAndStartsOneTimer() = guardBuffer(shippedBuffer)
}

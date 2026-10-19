package dev.zigmini.core

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Bug 119: what the app does with one live frame before any chat or card work. */
enum class StreamFrame { Drop, Coalesce, Apply }

/**
 * `thinking.delta` is never shown in the app, so it is dropped (an older gateway still sends it). A live `message.delta`
 * (no seq) is held briefly and coalesced; every other frame is applied at once, after the deltas held so far.
 */
fun streamFrameOf(e: Envelope): StreamFrame = when {
    e.type == "thinking.delta" -> StreamFrame.Drop
    e.type == "message.delta" && e.seq == null -> StreamFrame.Coalesce
    else -> StreamFrame.Apply
}

/** [next]'s text appended to [last] when both are deltas of the same answer in the same conversation; null otherwise. */
fun mergeDelta(last: Envelope, next: Envelope): Envelope? {
    if (last.conv != next.conv) return null
    val id = last.str("itemId") ?: return null
    if (next.str("itemId") != id) return null
    val text = last.str("delta").orEmpty() + next.str("delta").orEmpty()
    return last.copy(data = JsonObject(last.obj + ("delta" to JsonPrimitive(text))))
}

/** Live deltas held until the next flush, in arrival order; consecutive deltas of one answer become one frame. */
class DeltaBuffer {
    private val frames = ArrayList<Envelope>()

    /** Holds [e]; true when the buffer was empty before, so the caller starts one flush timer. */
    fun add(e: Envelope): Boolean {
        val wasEmpty = frames.isEmpty()
        val merged = frames.lastOrNull()?.let { mergeDelta(it, e) }
        if (merged != null) frames[frames.lastIndex] = merged else frames.add(e)
        return wasEmpty
    }

    fun drain(): List<Envelope> {
        val out = frames.toList()
        frames.clear()
        return out
    }
}

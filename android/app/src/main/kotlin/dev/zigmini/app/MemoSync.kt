package dev.zigmini.app

import dev.zigmini.core.Memo
import dev.zigmini.core.MemoDraft
import dev.zigmini.core.MemoState
import dev.zigmini.core.prepared
import dev.zigmini.core.saved
import dev.zigmini.core.taken
import dev.zigmini.core.written
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/** The memo's requests, on the gateway that is in use now. Both are answered with the whole memo. */
internal interface MemoCalls {
    suspend fun read(): Memo
    /** Saves the text or the photo list, never both in one request. */
    suspend fun save(text: String?, images: List<String>?): Memo
}

/**
 * Keeps the memo with the gateway (bug 979). What was written here stays until the gateway has it: it is saved after a [pause] in
 * the typing, and what could not be saved goes out once the gateway can be reached again ([load]).
 *
 * [connection]: the number of the open connection, null without one. [io] runs requests and says when they failed. [changed] shows
 * the state and keeps its draft on the phone.
 */
internal class MemoSync(
    private val calls: MemoCalls,
    private val connection: () -> Long?,
    private val scope: () -> CoroutineScope,
    private val io: (suspend () -> Unit) -> Job,
    private val changed: (MemoState) -> Unit,
    private val pause: suspend () -> Unit,
) {
    var state = MemoState()
        private set
    private var typing: Job? = null
    private var saving: Job? = null
    private val isTyping: Boolean get() = typing?.isActive == true

    private fun change(next: MemoState) {
        state = next
        changed(next)
    }

    /** Another gateway is in use, or the app has opened: [draft] is what the phone kept for that gateway. */
    fun start(draft: MemoDraft?) = change(MemoState(draft = draft))

    /** The field says its words also when only its cursor moved. */
    fun write(text: String) {
        if (text == state.text) return
        change(state.written(text))
        typing?.cancel()
        typing = scope().launch {
            pause()
            typing = null
            save()
        }
    }

    /** Another device saved [memo]. */
    fun noticed(memo: Memo) = change(state.taken(memo, asked = null))

    /** Reads the memo, then saves what waits here. */
    fun load() {
        io {
            ask { calls.read() }
            save()
        }
    }

    private suspend fun ask(request: suspend () -> Memo): Memo {
        val asked = state.known
        val on = connection()
        val answer = try {
            request()
        } catch (e: Exception) {
            // The gateway may have done it all the same, so the next save reads first.
            state = state.copy(readOn = null)
            throw e
        }
        change(state.taken(answer, asked).copy(readOn = on))
        return answer
    }

    /** What the gateway has now may be from another device, and nothing is saved over that unseen. */
    private suspend fun catchUp(on: Long?) {
        if (on == null || state.readOn != on) ask { calls.read() }
    }

    /**
     * Saves what was written here, one save at a time: the gateway could get two in the wrong order. A save that hung on a lost
     * connection may fail only when the next one is open already. Nothing else would start it again then, so it is made again.
     */
    private fun save() {
        if (saving?.isActive == true) return
        saving = io {
            while (state.draft != null && !isTyping) {
                val on = connection()
                try {
                    catchUp(on)
                    // Another device's words go in at the next pause, not while a syllable is being composed.
                    if (isTyping) break
                    change(state.prepared())
                    val text = state.draft?.text ?: break
                    val answer = ask { calls.save(text, null) }
                    change(state.saved(answer))
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    val now = connection()
                    if (now == null || now == on) throw e
                }
            }
        }
    }

    /** Saves what [next] makes of the photos the gateway has now; false when it makes nothing of them (null). */
    suspend fun savePhotos(next: (List<String>) -> List<String>?): Boolean {
        catchUp(connection())
        val images = next(state.images) ?: return false
        ask { calls.save(null, images) }
        return true
    }
}

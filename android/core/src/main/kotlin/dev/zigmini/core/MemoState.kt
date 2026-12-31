package dev.zigmini.core

import kotlinx.serialization.Serializable

/**
 * Words written in the memo on this phone that the gateway has not confirmed (bug 979). [base]: the gateway's words they were
 * written over, null when the phone had not read its memo yet. [sent]: the words of a save without an answer, so the gateway
 * may have them.
 */
@Serializable
data class MemoDraft(val text: String, val base: String? = null, val sent: String? = null)

/**
 * The memo of one gateway as this phone has it. [known]: the newest one the gateway sent, null until the first. [draft]: null
 * when nothing waits to be saved. [readOn]: the connection ([Outbox.connection]) on which the gateway last answered. While that
 * one stays open, its notices keep [known] up to date; after it, only another answer says what the gateway has.
 */
data class MemoState(val known: Memo? = null, val draft: MemoDraft? = null, val readOn: Long? = null) {
    /** The words to show: what was written here stays until the gateway has it. */
    val text: String get() = draft?.text ?: known?.text.orEmpty()
    val images: List<String> get() = known?.images.orEmpty()
}

fun MemoState.written(text: String): MemoState = copy(draft = draft?.copy(text = text) ?: MemoDraft(text, known?.text))

/**
 * A memo from an answer or a notice of the gateway. They can arrive in another order than the gateway saved them, so one that is
 * older than [MemoState.known] is left out: it would bring back what was replaced. [asked]: what was known when the phone asked,
 * null for a notice. An answer is never older than that, also when the gateway's clock was set back.
 */
fun MemoState.taken(memo: Memo, asked: Memo?): MemoState =
    if (known != asked && memo.updatedAt.orEmpty() < known?.updatedAt.orEmpty()) this else copy(known = memo)

/** Ready to save the draft, once [MemoState.known] is up to date; no draft is left when the gateway has all of it already. */
fun MemoState.prepared(): MemoState {
    val stored = known?.text ?: return this
    val text = draft?.over(stored) ?: return this
    return copy(draft = if (text == stored) null else MemoDraft(text, base = stored, sent = text))
}

/** The save of [MemoDraft.sent] was answered with [memo]; words written meanwhile wait for the next one. */
fun MemoState.saved(memo: Memo): MemoState = copy(draft = draft?.takeIf { it.text != it.sent }?.let { MemoDraft(it.text, memo.text) })

/**
 * These words over [stored], which the gateway has now. When another device changed them meanwhile, neither side is lost: what was
 * added here goes below, as the web does it (`take` in web/memo.js). After a change further up, that is everything written here.
 */
private fun MemoDraft.over(stored: String): String {
    if (stored == base || stored == sent) return text
    val added = "$text\n".removePrefix(base.orEmpty().trimEnd('\n') + "\n").removeSuffix("\n")
    return when {
        added.isEmpty() || "\n$stored\n".contains("\n$added\n") -> stored
        stored.isEmpty() -> added
        else -> "$stored\n$added"
    }
}

/** The draft as the phone keeps it, so closing the app loses none of it. */
fun MemoDraft.encoded(): String = GatewayJson.encodeToString(MemoDraft.serializer(), this)

/** The draft an app start finds in [saved]; null without one that can be read. */
fun restoredMemoDraft(saved: String?): MemoDraft? =
    saved?.let { runCatching { GatewayJson.decodeFromString(MemoDraft.serializer(), it) }.getOrNull() }

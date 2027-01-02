package dev.zigmini.core

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull

/**
 * The one bookmark of the main chat, which the gateway keeps for the web page and every app: the stored [seq] of its message, or null while
 * none is set. [notices]: this gateway also takes one of main's notices before longer work (bug 1105); an older one refuses it.
 */
data class Bookmark(val seq: Long?, val notices: Boolean = false)

/** The bookmark a `state.snapshot` carries. Null: the gateway is older and says nothing of one, so none is offered. */
fun snapshotBookmark(snapshot: JsonElement): Bookmark? = bookmarkIn(snapshot, "bookmark", "bookmarkNotice")

/** The bookmark of a live `bookmark.updated`. */
fun bookmarkOf(data: JsonElement): Bookmark? = bookmarkIn(data, "seq", "notice")

/* The rules are written with one way out and no default arguments on purpose: BookmarkMutationTest changes their code, and a second way out makes changes that nobody can see. */

/** The gateway tells a marked notice under a key of its own, [notice], and sends that one in any case once it can take one. */
private fun bookmarkIn(data: JsonElement, message: String, notice: String): Bookmark? {
    val noted = seqIn(data, notice)
    return seqIn(data, message)?.let { Bookmark(it.seq ?: noted?.seq, noted != null) }
}

/** What the gateway says under one key: a seq, or that there is none. */
internal class SeqSaid(val seq: Long?)

/** Null: it says neither under this [key]. */
private fun seqIn(data: JsonElement, key: String): SeqSaid? =
    when (val value = (data as? JsonObject)?.get(key)) {
        JsonNull -> SeqSaid(null)
        is JsonPrimitive -> if (value.isString) null else value.longOrNull?.let { SeqSaid(it) }
        else -> null
    }

/** The stored seq under which this message can have the bookmark. What can be referred to can have it, and so can a notice, which can't be referred to. */
fun ChatItem.bookmarkSeq(): Long? = if (this is ChatItem.Bot && precomment) sourceSeq else reference()?.seq

/** That seq where the bookmark is offered on [item] now, else null. */
fun Bookmark.offeredOn(item: ChatItem): Long? = if (item is ChatItem.Bot && item.precomment && !notices) null else item.bookmarkSeq()

/** Where the chat goes: to the message with the stored seq [bookmark], else to the row with the key [action]. -1 while it is not loaded or nothing is asked for. */
fun List<ChatItem>.rowInFocus(action: String?, bookmark: Long?): Int =
    indexOfFirst { if (bookmark != null) it.bookmarkSeq() == bookmark else it.key == action }

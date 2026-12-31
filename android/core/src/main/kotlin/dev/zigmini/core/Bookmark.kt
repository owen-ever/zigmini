package dev.zigmini.core

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.longOrNull

/** The one bookmark of the main chat, which the gateway keeps for the web page and every app: the stored [seq] of its message, or null while none is set. */
data class Bookmark(val seq: Long?)

/** The bookmark a `state.snapshot` carries. Null: the gateway is older and says nothing of one, so none is offered. */
fun snapshotBookmark(snapshot: JsonElement): Bookmark? = bookmarkIn(snapshot, "bookmark")

/** The bookmark of a live `bookmark.updated`. */
fun bookmarkOf(data: JsonElement): Bookmark? = bookmarkIn(data, "seq")

/* Both rules are written with one way out and no default arguments on purpose: BookmarkMutationTest changes their code, and a second way out makes changes that nobody can see. */
private fun bookmarkIn(data: JsonElement, key: String): Bookmark? =
    when (val value = (data as? JsonObject)?.get(key)) {
        JsonNull -> Bookmark(null)
        is JsonPrimitive -> if (value.isString) null else value.longOrNull?.let { Bookmark(it) }
        else -> null
    }

/** Where the chat goes: to the message with the stored seq [bookmark], else to the row with the key [action]. -1 while it is not loaded or nothing is asked for. */
fun List<ChatItem>.rowInFocus(action: String?, bookmark: Long?): Int =
    indexOfFirst { if (bookmark != null) it.reference()?.seq == bookmark else it.key == action }

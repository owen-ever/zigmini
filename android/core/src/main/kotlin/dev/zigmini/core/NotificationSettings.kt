package dev.zigmini.core

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

enum class NotificationMode(val wire: String) {
    INBOX_ONLY("inbox-only"),
    ALL_REPLIES("all-replies"),
}

/** Unknown or malformed settings are errors, not a phone-local default. */
fun notificationModeOf(data: JsonElement): NotificationMode? {
    val obj = data as? JsonObject ?: return null
    if (obj.keys != setOf("mode")) return null
    val value = obj["mode"] as? JsonPrimitive ?: return null
    if (!value.isString) return null
    return when (value.content) {
        "inbox-only" -> NotificationMode.INBOX_ONLY
        "all-replies" -> NotificationMode.ALL_REPLIES
        else -> null
    }
}

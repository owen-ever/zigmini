package dev.zigmini.core

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

data class ReplyNotification(val id: String, val conv: String, val title: String, val text: String, val workId: String? = null)

fun Envelope.replyNotification(): ReplyNotification? {
    if (type != "reply.notification") return null
    val payload = data as? JsonObject ?: return null
    fun field(key: String): String? = (payload[key] as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotBlank() }
    val id = field("id") ?: return null
    val conv = field("conv") ?: return null
    val title = field("title") ?: return null
    val text = field("text") ?: return null
    val workId = if ("workId" in payload) field("workId") ?: return null else null
    return ReplyNotification(id, conv, title, text, workId)
}

fun replyNotificationAck(id: String): String = buildJsonObject {
    put("type", "reply.notification.ack")
    put("data", buildJsonObject { put("id", id) })
}.toString()

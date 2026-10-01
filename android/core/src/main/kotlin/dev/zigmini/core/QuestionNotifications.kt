package dev.zigmini.core

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** A pending work question the gateway asks a paired app to surface to the user. */
@Serializable
data class QuestionNotification(
    val id: String,
    val conv: String,
    val actionId: String,
    val title: String,
    val text: String,
)

/** The payload carried by a `question.notification` envelope, or null for malformed/foreign frames. */
fun Envelope.questionNotification(): QuestionNotification? {
    if (type != "question.notification") return null
    val payload = data as? JsonObject ?: return null
    val notification = runCatching {
        GatewayJson.decodeFromJsonElement(QuestionNotification.serializer(), payload)
    }.getOrNull() ?: return null
    return notification.takeIf {
        it.id.isNotBlank() && it.conv.isNotBlank() && it.actionId.isNotBlank()
    }
}

fun questionNotificationAck(id: String): String =
    buildJsonObject {
        put("type", "question.notification.ack")
        put("data", buildJsonObject { put("id", id) })
    }.toString()

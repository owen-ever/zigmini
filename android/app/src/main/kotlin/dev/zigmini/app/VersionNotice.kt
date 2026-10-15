package dev.zigmini.app

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

/** Plan Todo 22: a newer zigmini version the active gateway announced. Only an npm install can update itself ([updatable]). */
data class VersionNotice(val current: String, val latest: String, val updatable: Boolean)

private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotBlank() }

/** A `version.available` payload or a `GET /api/update/status` body with a newer version; null for anything else. */
internal fun versionNoticeOf(data: JsonElement?): VersionNotice? {
    val body = data as? JsonObject ?: return null
    val available = body["available"] as? JsonPrimitive
    if (available != null && !available.isString && available.booleanOrNull == false) return null
    val current = body.text("current") ?: return null
    val latest = body.text("latest") ?: return null
    val updatable = (body["updatable"] as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull == true
    return VersionNotice(current, latest, updatable)
}

internal fun versionNoticeText(notice: VersionNotice): String = "새 버전 ${notice.latest}이 나왔습니다 (지금 ${notice.current})."

/** A `GET /api/update/status` started when [eventsAtStart] `version.available` frames had arrived applies only if none came since. */
internal fun appliesUpdateRead(eventsAtStart: Int, eventsNow: Int): Boolean = eventsAtStart == eventsNow

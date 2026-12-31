package dev.zigmini.app

import dev.zigmini.core.I18n
import dev.zigmini.core.UiLanguage
import dev.zigmini.core.strings.VersionNoticeStrings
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

/** Improvement 114: the running version a `GET /api/update/status` body names (`current`), with or without a newer one. */
internal fun gatewayVersionOf(data: JsonElement?): String? = (data as? JsonObject)?.text("current")

internal fun versionNoticeText(notice: VersionNotice, lang: UiLanguage = UiLanguage.EN): String =
    I18n.t(VersionNoticeStrings, "version.new", lang, "latest" to notice.latest, "current" to notice.current)

/** The update an `update.result` payload tells about. */
internal fun updateIdOf(data: JsonElement?): String? = (data as? JsonObject)?.text("id")

/**
 * Plan Todo 23: the line for an `update.progress` payload, or for an `update.result` that failed; null for anything else. A
 * finished update has none (bug 961): the gateway's version tells it. The gateway words the step in the UI language, so [lang]
 * has no default: a caller that left it out mixed an English frame with a Korean step.
 */
internal fun updateLineOf(type: String, data: JsonElement?, lang: UiLanguage): String? {
    val body = data as? JsonObject ?: return null
    val from = body.text("from") ?: return null
    val to = body.text("to") ?: return null
    return when (type) {
        "update.progress" -> body.text("label")?.let { I18n.t(VersionNoticeStrings, "update.progress", lang, "from" to from, "to" to to, "label" to it) }
        "update.result" -> if ((body["ok"] as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull != false) null
            else body.text("message") ?: I18n.t(VersionNoticeStrings, "update.failed", lang, "from" to from, "to" to to)
        else -> null
    }
}

/** A `GET /api/update/status` started when [eventsAtStart] `version.available` frames had arrived applies only if none came since. */
internal fun appliesUpdateRead(eventsAtStart: Int, eventsNow: Int): Boolean = eventsAtStart == eventsNow

package dev.zigmini.app

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

/** The gateway's answer decides. One that says nothing (null) keeps the [last] one, so a failed read never brings the voice controls back (bug 1074). */
internal fun voiceAvailableOf(enabled: Boolean?, last: Boolean): Boolean = enabled ?: last

/** The setting a `voice.updated` frame carries in `data.enabled`, or null when the frame has no boolean there. */
internal fun voiceUpdateOf(data: JsonElement): Boolean? {
    val enabled = (data as? JsonObject)?.get("enabled") as? JsonPrimitive ?: return null
    return if (enabled.isString) null else enabled.booleanOrNull
}

/** Answers are read aloud only while the user's voice-reply choice is on and the gateway's voice setting allows it. */
internal fun speaksReplies(ttsEnabled: Boolean, voiceAvailable: Boolean): Boolean = ttsEnabled && voiceAvailable

/** A `GET /api/settings/voice` started when [eventsAtStart] `voice.updated` frames had arrived applies only if none came since. */
internal fun appliesVoiceRead(eventsAtStart: Int, eventsNow: Int): Boolean = eventsAtStart == eventsNow

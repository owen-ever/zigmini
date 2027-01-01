package dev.zigmini.app

import dev.zigmini.core.voiceEnabledOf
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.InvocationTargetException
import java.lang.reflect.Method

/** Improvement 71 rules: the shipped voice-setting functions, or a code mutant of one of them. */
internal class VoiceRule(
    val parse: (Int, String) -> Boolean?,
    val available: (Boolean?, Boolean) -> Boolean,
    val update: (JsonElement) -> Boolean?,
    val speaks: (Boolean, Boolean) -> Boolean,
    val applies: (Int, Int) -> Boolean,
)

internal val shippedVoice = VoiceRule(::voiceEnabledOf, ::voiceAvailableOf, ::voiceUpdateOf, ::speaksReplies, ::appliesVoiceRead)

/** Mutation guard 1: only a 2xx object with a boolean `enabled` is a setting; anything else is unknown. */
internal fun guardVoiceSettingRead(rule: VoiceRule) {
    assertEquals("2xx on", true, rule.parse(200, """{"enabled":true}"""))
    assertEquals("2xx off", false, rule.parse(200, """{"enabled":false}"""))
    assertEquals("299 is 2xx", false, rule.parse(299, """{"enabled":false}"""))
    for (code in listOf(199, 300, 403, 404, 503)) assertNull("HTTP $code is unknown", rule.parse(code, """{"enabled":false}"""))
    for (body in listOf("", "<html>portal</html>", "[]", "{}", """{"enabled":"false"}""", """{"enabled":0}""", """{"enabled":null}""")) {
        assertNull("200 '$body' is unknown", rule.parse(200, body))
    }
}

/** Mutation guard 2: a `voice.updated` frame counts only with a boolean `data.enabled`. */
internal fun guardVoiceUpdate(rule: VoiceRule) {
    assertEquals("frame off", false, rule.update(buildJsonObject { put("enabled", false) }))
    assertEquals("frame on", true, rule.update(buildJsonObject { put("enabled", true) }))
    assertNull("string enabled", rule.update(buildJsonObject { put("enabled", "false") }))
    assertNull("no enabled", rule.update(buildJsonObject { put("other", false) }))
    assertNull("null data", rule.update(JsonNull))
    assertNull("array data", rule.update(JsonArray(listOf(JsonPrimitive(false)))))
}

/** Mutation guard 3: replies are spoken only when both switches are on; a read applies only when no frame came since it started. */
internal fun guardSpeechAndStaleReads(rule: VoiceRule) {
    assertTrue("both on speaks", rule.speaks(true, true))
    assertFalse("voice off never speaks", rule.speaks(true, false))
    assertFalse("voice reply off never speaks", rule.speaks(false, true))
    assertFalse("both off", rule.speaks(false, false))
    assertTrue("no frame since the read began", rule.applies(0, 0))
    assertTrue("no frame since the read began (later)", rule.applies(3, 3))
    assertFalse("a newer frame wins", rule.applies(0, 1))
    assertFalse("a newer frame wins (later)", rule.applies(2, 5))
}

/** Mutation guard 4: an answer wins over what was known; without one the last value stays. */
internal fun guardLastVoiceAnswer(rule: VoiceRule) {
    for (last in listOf(true, false)) {
        assertTrue("on is available, last $last", rule.available(true, last))
        assertFalse("off hides voice, last $last", rule.available(false, last))
        assertEquals("no answer keeps the last one", last, rule.available(null, last))
    }
}

private const val NULL_FOR_NULL = "an early `return null`: replacing the returned null with null changes nothing"

internal object VoiceParseMutator : CodeMutator(
    "dev.zigmini.core.ProtocolKt", { it == "voiceEnabledOf" },
    // ARETURN #0-#2 are the non-2xx, non-object and missing-`enabled` exits; #3 returns the parsed value and is not excluded.
    mapOf(Regex("voiceEnabledOf@ARETURN#[012]:returnNull") to NULL_FOR_NULL),
)

private val VOICE_APP_FUNCTIONS = setOf("voiceAvailableOf", "voiceUpdateOf", "speaksReplies", "appliesVoiceRead")

internal object VoiceAppMutator : CodeMutator(
    "dev.zigmini.app.VoiceAvailabilityKt", { it in VOICE_APP_FUNCTIONS },
    // ARETURN #0 is the no-boolean-`enabled` exit; #1 returns the frame's value and is not excluded.
    mapOf(Regex("voiceUpdateOf@ARETURN#0:returnNull") to NULL_FOR_NULL),
)

private fun Method.callStatic(vararg args: Any?): Any? = try {
    invoke(null, *args)
} catch (e: InvocationTargetException) {
    throw e.targetException
}

internal fun voiceRuleOf(parse: ByteArray?, app: ByteArray?): VoiceRule {
    val p = parse?.let { b -> VoiceParseMutator.load(b).declaredMethods.single { it.name == "voiceEnabledOf" } }
    val methods = app?.let { b -> VoiceAppMutator.load(b).declaredMethods.filter { it.name in VOICE_APP_FUNCTIONS }.associateBy { it.name } }
    return VoiceRule(
        if (p == null) shippedVoice.parse else { code, body -> p.callStatic(code, body) as Boolean? },
        methods?.getValue("voiceAvailableOf")?.let { m -> { enabled: Boolean?, last: Boolean -> m.callStatic(enabled, last) as Boolean } } ?: shippedVoice.available,
        methods?.getValue("voiceUpdateOf")?.let { m -> { data: JsonElement -> m.callStatic(data) as Boolean? } } ?: shippedVoice.update,
        methods?.getValue("speaksReplies")?.let { m -> { tts: Boolean, voice: Boolean -> m.callStatic(tts, voice) as Boolean } } ?: shippedVoice.speaks,
        methods?.getValue("appliesVoiceRead")?.let { m -> { start: Int, now: Int -> m.callStatic(start, now) as Boolean } } ?: shippedVoice.applies,
    )
}

class VoiceAvailabilityGuardTest {
    @Test fun onlyABooleanEnabledIsASetting() = guardVoiceSettingRead(shippedVoice)

    @Test fun aVoiceUpdatedFrameNeedsABooleanEnabled() = guardVoiceUpdate(shippedVoice)

    @Test fun repliesNeedBothSwitchesAndAStaleReadLosesToANewerFrame() = guardSpeechAndStaleReads(shippedVoice)

    @Test fun anAnswerWinsAndWithoutOneTheLastValueStays() = guardLastVoiceAnswer(shippedVoice)
}

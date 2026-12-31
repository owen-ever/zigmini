package dev.zigmini.core

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import dev.zigmini.core.strings.GatewayUpdateStrings

/**
 * Plan Todo 48: the app's update button. `POST /api/update` answers 202 `{ ok: true, id, from, to }` when the helper
 * started, or `{ ok: false, code, message }` when the gateway refused (409 `consent_on_mac` when the new version needs a
 * new consent, which only the Mac's web settings take).
 */
data class UpdateAnswer(val status: Int, val started: Boolean, val code: String?, val message: String?)

/** The English line; [consentOnMacText] gives it in the UI language. */
val CONSENT_ON_MAC_TEXT: String = consentOnMacText(UiLanguage.EN)

fun consentOnMacText(lang: UiLanguage = UiLanguage.EN): String = I18n.t(GatewayUpdateStrings, "update.consentOnMac", lang)

/** The `POST /api/update` body: the version the notice offered. The gateway tells an app request by its port. */
fun updateRequestBody(version: String): String = buildJsonObject { put("version", version) }.toString()

/** [status] and the body [text] of a `POST /api/update` answer; a body that is not a JSON object carries no code or message. */
fun updateAnswerOf(status: Int, text: String): UpdateAnswer {
    val body = runCatching { GatewayJson.parseToJsonElement(text) }.getOrNull() as? JsonObject
    val ok = (body?.get("ok") as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull ?: false
    val message = (body?.get("message") as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotBlank() }
        ?: (body?.get("error") as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotBlank() }
    val code = (body?.get("code") as? JsonPrimitive)?.takeIf { it.isString }?.content
    return UpdateAnswer(status, status in 200..299 && ok, code, message)
}

/** The line to show for [answer]: null when the update started (its progress events follow), otherwise why it did not. */
fun updateRefusalText(answer: UpdateAnswer, lang: UiLanguage = UiLanguage.EN): String? = when {
    answer.started -> null
    answer.code == "consent_on_mac" -> consentOnMacText(lang)
    else -> answer.message ?: I18n.t(GatewayUpdateStrings, "update.startFailed", lang, "status" to answer.status.toString())
}

/** An update that ended, or never ran: [result] is the payload of its `update.result` frame when the helper recorded one. */
data class UpdateSettled(val result: JsonObject?)

/** The gateway's `STALE_MS` (src/update/state.ts): a state without a result older than this is no running update. */
const val UPDATE_STALE_MS = 20 * 60_000L

/**
 * A `GET /api/update/state` body read when a connection opens (the `update.result` frame is sent once):
 * null while an update still runs (no result, started less than [UPDATE_STALE_MS] before [nowMs]), otherwise how it settled.
 */
fun updateSettledOf(state: JsonElement, nowMs: Long): UpdateSettled? {
    val body = state as? JsonObject ?: return UpdateSettled(null)
    val result = body["result"] as? JsonObject
    if (result != null) return UpdateSettled(JsonObject(body["id"]?.let { mapOf("id" to it) }.orEmpty() + result))
    val at = (body["at"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return UpdateSettled(null)
    val started = runCatching { java.time.Instant.parse(at).toEpochMilli() }.getOrNull() ?: return UpdateSettled(null)
    if (nowMs - started < UPDATE_STALE_MS) return null
    return UpdateSettled(null)
}

/**
 * 2026-10-18 user decision: the update waits while inbox questions wait for the user ([count] is [DecisionCounters.badge]);
 * the gateway refuses it with 409 `pending_questions`. The line, or null when the update may run.
 */
fun pendingQuestionsText(count: Int, lang: UiLanguage = UiLanguage.EN): String? =
    if (count > 0) I18n.t(GatewayUpdateStrings, "update.pendingQuestions", lang, "count" to count.toString()) else null

fun updateConfirmText(current: String, latest: String, lang: UiLanguage = UiLanguage.EN): String =
    I18n.t(GatewayUpdateStrings, "update.confirm", lang, "current" to current, "latest" to latest)

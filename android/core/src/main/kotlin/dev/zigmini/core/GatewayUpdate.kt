package dev.zigmini.core

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Plan Todo 48: the app's update button. `POST /api/update` answers 202 `{ ok: true, id, from, to }` when the helper
 * started, or `{ ok: false, code, message }` when the gateway refused (409 `consent_on_mac` when the new version needs a
 * new consent, which only the Mac's web settings take).
 */
data class UpdateAnswer(val status: Int, val started: Boolean, val code: String?, val message: String?)

const val CONSENT_ON_MAC_TEXT = "맥의 웹 설정에서 새 안내문에 동의한 뒤 업데이트하세요."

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
fun updateRefusalText(answer: UpdateAnswer): String? = when {
    answer.started -> null
    answer.code == "consent_on_mac" -> CONSENT_ON_MAC_TEXT
    else -> answer.message ?: "업데이트를 시작하지 못했습니다 (HTTP ${answer.status})"
}

/** An update that ended, or never ran: [result] is the helper's `update.result` payload when it recorded one. */
data class UpdateSettled(val result: JsonObject?)

/** The gateway's `STALE_MS` (src/update/state.ts): a state without a result older than this is no running update. */
const val UPDATE_STALE_MS = 20 * 60_000L

/**
 * A `GET /api/update/state` body read after a reconnect while the button waits (the `update.result` frame is sent once):
 * null while an update still runs (no result, started less than [UPDATE_STALE_MS] before [nowMs]), otherwise how it settled.
 */
fun updateSettledOf(state: JsonElement, nowMs: Long): UpdateSettled? {
    val body = state as? JsonObject ?: return UpdateSettled(null)
    val result = body["result"] as? JsonObject
    if (result != null) return UpdateSettled(result)
    val at = (body["at"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return UpdateSettled(null)
    val started = runCatching { java.time.Instant.parse(at).toEpochMilli() }.getOrNull() ?: return UpdateSettled(null)
    if (nowMs - started < UPDATE_STALE_MS) return null
    return UpdateSettled(null)
}

/**
 * 2026-10-18 user decision: the update waits while inbox questions wait for the user ([count] is [DecisionCounters.badge]);
 * the gateway refuses it with 409 `pending_questions`. The line, or null when the update may run.
 */
fun pendingQuestionsText(count: Int): String? =
    if (count > 0) "답을 기다리는 질문이 ${count}개 있습니다. 확인함에서 먼저 답해 주세요. 답한 뒤 업데이트할 수 있습니다." else null

fun updateConfirmText(current: String, latest: String): String =
    "게이트웨이를 $current 에서 $latest(으)로 업데이트합니다. 업데이트하는 동안 게이트웨이가 잠시 다시 시작됩니다."

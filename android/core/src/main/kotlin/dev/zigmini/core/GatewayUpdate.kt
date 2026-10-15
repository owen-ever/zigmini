package dev.zigmini.core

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
    val ok = (body?.get("ok") as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull == true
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

fun updateConfirmText(current: String, latest: String): String =
    "게이트웨이를 $current 에서 $latest(으)로 업데이트합니다. 업데이트하는 동안 게이트웨이가 잠시 다시 시작됩니다."

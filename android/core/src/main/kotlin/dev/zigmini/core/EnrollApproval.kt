package dev.zigmini.core

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

/** Where an enrollment that waits for the computer stands (`GET /api/enroll/request`). */
sealed interface EnrollProgress {
    data class Waiting(val code: String, val msLeft: Long) : EnrollProgress
    data class Allowed(val result: EnrollResult) : EnrollProgress
    data object Denied : EnrollProgress
}

private val CLAIM = Regex("^[A-Za-z0-9_-]{43}$")

private fun refuseFailure(status: Int, json: JsonElement) {
    if (status !in 200..299) throw GatewayException(status, (json as? JsonObject)?.str("error") ?: "http_$status")
}

/** The exchange's answer: 202 is a request to be allowed on the computer, any other success the finished enrollment. */
fun enrollAnswerOf(status: Int, json: JsonElement): EnrollAnswer {
    refuseFailure(status, json)
    val answer: EnrollAnswer? = runCatching {
        if (status == 202) GatewayJson.decodeFromJsonElement(EnrollPending.serializer(), json).takeIf { CLAIM.matches(it.claim) && it.code.isNotBlank() }
        else GatewayJson.decodeFromJsonElement(EnrollResult.serializer(), json).takeIf { it.credential.isNotBlank() }
    }.getOrNull()
    return answer?.takeIf { isGatewayId(it.gatewayId) } ?: throw GatewayException(status, "malformed_enrollment")
}

/** The state of a waiting enrollment; one that has ended is the refusal `request_ended`. */
fun enrollProgressOf(status: Int, json: JsonElement): EnrollProgress {
    refuseFailure(status, json)
    val body = json as? JsonObject
    val code = body?.str("code")
    val msLeft = body?.long("msLeft")
    return when (body?.str("state")) {
        "pending" -> if (code != null && msLeft != null) EnrollProgress.Waiting(code, msLeft) else null
        "approved" -> (enrollAnswerOf(200, json) as? EnrollResult)?.let { EnrollProgress.Allowed(it) }
        "denied" -> EnrollProgress.Denied
        else -> null
    } ?: throw GatewayException(status, "malformed_enrollment")
}

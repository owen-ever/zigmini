package dev.zigmini.core.strings

/** Failed REST request notices (app/ErrorNotice.kt): key to (English, Korean). */
val ErrorNoticeStrings: Map<String, Pair<String, String>> = mapOf(
    "error.proxy" to ("Intermediate proxy error {status} (not a gateway response)" to "중간 프록시 오류 {status} (게이트웨이 응답 아님)"),
    "error.gateway" to ("Gateway error {status}: {error}" to "게이트웨이 오류 {status}: {error}"),
    "error.action" to ("{action} failed · {what}" to "{action} 실패 · {what}"),
)

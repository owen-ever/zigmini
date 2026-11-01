package dev.zigmini.core.strings

/** Foreground connection notification lines (core/NotifyRouting.kt): key to (English, Korean). */
val NotifyRoutingStrings: Map<String, Pair<String, String>> = mapOf(
    "connection.open" to ("connected" to "연결됨"),
    "connection.connecting" to ("connecting" to "연결 중"),
    "connection.closed" to ("disconnected, reconnecting" to "끊김, 다시 연결합니다"),
    "connection.unauthorized" to ("authentication refused, enroll again" to "인증 거부, 다시 등록하세요"),
    "connection.summary" to ("{open} of {total} gateways connected" to "게이트웨이 {total}곳 중 {open}곳 연결됨"),
)

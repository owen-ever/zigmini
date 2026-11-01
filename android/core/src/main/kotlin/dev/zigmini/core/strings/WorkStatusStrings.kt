package dev.zigmini.core.strings

/** Relative times of the work status (core/WorkStatus.kt): key to (English, Korean). */
val WorkStatusStrings: Map<String, Pair<String, String>> = mapOf(
    "ago.now" to ("just now" to "방금"),
    "ago.minutes" to ("{count} min ago" to "{count}분 전"),
    "ago.hours" to ("{count} h ago" to "{count}시간 전"),
    "ago.days" to ("{count} d ago" to "{count}일 전"),
)

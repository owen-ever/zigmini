package dev.zigmini.core.strings

/** The line under a completed answer and its TalkBack description (core/TurnStats.kt): key to (English, Korean). */
val TurnStatsStrings: Map<String, Pair<String, String>> = mapOf(
    "turnstats.model" to ("model {seconds} s" to "모델 처리 {seconds}초"),
    "turnstats.cache" to ("cache hit {percent}%" to "캐시 적중 {percent}%"),
    "turnstats.spoken.tps" to ("{value} tokens per second" to "초당 {value}토큰"),
    "turnstats.spoken.model" to ("model processing time {seconds} seconds" to "모델 처리 시간 {seconds}초"),
    "turnstats.spoken.cache" to ("cache hit rate {percent} percent" to "캐시 적중률 {percent}퍼센트"),
    "turnstats.spoken.prefix" to ("Answer statistics: {parts}" to "답변 통계: {parts}"),
)

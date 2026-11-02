package dev.zigmini.core.strings

/** Version notice and update progress lines (app/VersionNotice.kt): key to (English, Korean). */
val VersionNoticeStrings: Map<String, Pair<String, String>> = mapOf(
    "version.new" to ("A new version {latest} is available (now {current})." to "새 버전 {latest}이 나왔습니다 (지금 {current})."),
    "update.progress" to ("Updating ({from} → {to}): {label}" to "업데이트 중 ({from} → {to}): {label}"),
    "update.done" to ("Update finished: {from} → {to}" to "업데이트를 마쳤습니다: {from} → {to}"),
    "update.failed" to ("Update failed: {from} → {to}" to "업데이트에 실패했습니다: {from} → {to}"),
)

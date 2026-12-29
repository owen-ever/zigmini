package dev.zigmini.core.strings

/**
 * The screens that open from the More page (app ui/Pairing.kt, ui/StatusGateways.kt): key to (English, Korean). Only what those screens say anew stands here; a text an older screen already had stays in its own
 * dictionary.
 */
val MorePageStrings: Map<String, Pair<String, String>> = mapOf(
    "more.gateway.list" to ("Where to connect" to "연결할 곳"),
    "more.gateway.inUse" to ("In use" to "사용 중"),
    "more.gateway.enroll" to ("New enrollment" to "새로 등록"),
    "more.gateway.version" to ("Version" to "버전"),
    "more.gateway.newVersion" to ("{current} · New version {latest}" to "{current} · 새 버전 {latest}"),

    "more.voice.mac" to ("Voice on the Mac" to "맥의 음성"),
    "more.readOnly" to ("View only" to "보기만"),
)

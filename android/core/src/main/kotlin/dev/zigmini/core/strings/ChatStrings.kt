package dev.zigmini.core.strings

/** Chat rows, held-message outcomes and answer labels (core/Chat.kt): key to (English, Korean). */
val ChatStrings: Map<String, Pair<String, String>> = mapOf(
    "chat.image.one" to ("[1 image]" to "[이미지 1장]"),
    "chat.image.many" to ("[{count} images]" to "[이미지 {count}장]"),
    "chat.held.sent" to ("Sent." to "보냈습니다."),
    "chat.held.lost" to ("The gateway restarted and the held message was lost. It was not sent to the engine." to "게이트웨이가 다시 시작해 보류 메시지가 사라졌습니다. 엔진에는 보내지 않았습니다."),
    "chat.held.dropped" to ("Not sent. The message was discarded." to "보내지 않았습니다. 메시지를 버렸습니다."),
    "chat.notice" to ("Notice: {message}" to "알림: {message}"),
    // F4-B3: the web's agents.warning.skillMissingSdk.
    "chat.agentWarning.skillMissingSdk" to (
        "The {name} skill can't run: it needs an engine toolkit that agents aren't given." to
            "{name} 스킬은 실행할 수 없습니다. 에이전트에게 주지 않는 엔진 도구 모음이 필요합니다."
        ),
    "chat.error" to ("Error: {message}" to "오류: {message}"),
    "chat.option.Allow once" to ("Allow once" to "승인"),
    "chat.option.Allow always" to ("Allow always" to "항상 승인"),
    "chat.option.Deny" to ("Deny" to "거절"),
    "chat.option.Deny with feedback" to ("Deny with feedback" to "이유와 함께 거절"),
    "chat.resolved.value" to ("Selected: {value}" to "선택: {value}"),
    "chat.resolved.yes" to ("Yes" to "예"),
    "chat.resolved.no" to ("No" to "아니오"),
    "chat.resolved.answer" to ("Answer: {answer}" to "답변: {answer}"),
    "chat.resolved.none" to ("(none)" to "(없음)"),
    "chat.resolved.cancelled" to ("Cancelled" to "취소됨"),
    "chat.resolved.timeout" to (" (expired)" to " (기한 만료)"),
    "chat.resolved.autoCancelled" to (" (auto-cancelled)" to " (자동 취소)"),
)

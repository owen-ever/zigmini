package dev.zigmini.core.strings

/** AI subscription usage texts (core/Usage.kt, app/ui/Usage.kt), in the words of the web page (web/i18n/insight.js): key to (English, Korean). */
val UsageStrings: Map<String, Pair<String, String>> = mapOf(
    "usage.title" to ("AI subscription usage" to "AI 구독 사용량"),
    "usage.side" to ("Show what is used or what is left" to "쓴 양 또는 남은 양 보기"),
    "usage.side.used" to ("Used" to "사용"),
    "usage.side.left" to ("Left" to "남음"),
    "usage.pace.used" to (
        "Suggested usage {percent}%\nYou'd have used this by now at an even pace to the reset." to
            "추천 사용량 {percent}%\n초기화까지 고르게 쓸 때, 지금까지의 양입니다."
        ),
    "usage.pace.left" to (
        "Suggested left {percent}%\nYou'd have this left now at an even pace to the reset." to
            "추천 남은 양 {percent}%\n초기화까지 고르게 쓸 때, 지금 남아 있을 양입니다."
        ),
    "usage.session" to ("{provider} · 5-hour" to "{provider} · 5시간"),
    "usage.weekly" to ("{provider} · Weekly" to "{provider} · 주간"),
    "usage.model" to ("{provider} · {model}" to "{provider} · {model}"),
    "usage.accounts" to ("{count} accounts" to "계정 {count}개"),
    "usage.accounts.one" to ("1 account" to "계정 1개"),
    "usage.details" to ("Details" to "상세 보기"),
    "usage.details.title" to ("{provider} accounts" to "{provider} 계정"),
    "usage.back" to ("Back" to "돌아가기"),
    "usage.back.label" to ("Back to the usage summary" to "사용량 요약으로 돌아가기"),
    "usage.account" to ("Account {number}" to "{number}번 계정"),
    "usage.value.left" to ("{percent}% left" to "{percent}% 남음"),
    "usage.value.used" to ("{percent}% used" to "{percent}% 사용"),
    "usage.resets" to ("resets in {time}" to "{time} 뒤 초기화"),
    "usage.resetLine" to ("Resets in {time} · {date}" to "{time} 뒤 초기화 · {date}"),
    "usage.noReset" to ("No reset time reported" to "초기화 시각 정보 없음"),
    "usage.asOf" to ("as of {time}" to "{time} 기준"),
    "usage.readAt" to ("Read at {time}" to "{time}에 읽음"),
    "usage.pinned" to ("Pinned" to "고정됨"),
    "usage.state.failed" to ("Not read" to "읽지 못함"),
    "usage.state.none" to ("No limits" to "한도 정보 없음"),
    "usage.state.reset" to ("Reset" to "초기화됨"),
    "usage.note.reset" to ("This limit has reset. Its new value has not been read yet." to "이 한도는 초기화되었습니다. 새 값은 아직 읽지 못했습니다."),
    "usage.signIn" to ("Sign in" to "로그인"),
    "usage.signIn.label" to ("Sign in to account {number}" to "{number}번 계정 로그인"),
    "usage.note.failed" to ("The usage of this account could not be read." to "이 계정의 사용량을 읽지 못했습니다."),
    "usage.note.sign_in" to ("Sign in to this account again to read its usage." to "사용량을 읽으려면 이 계정에 다시 로그인해 주세요."),
    "usage.note.not_shared" to ("This sign-in does not report its limits." to "이 로그인은 한도를 알려 주지 않습니다."),
    "usage.note.not_shared.again" to (
        "This sign-in does not report its limits. Sign in to this account again under Model accounts to see them." to
            "이 로그인은 한도를 알려 주지 않습니다. 모델 계정에서 이 계정에 다시 로그인하면 한도가 보입니다."
        ),
    "usage.note.none" to ("No limit was reported for this account." to "이 계정의 한도 정보가 없습니다."),
    "usage.note.stale" to ("The provider refused this read. These are the values of {time}." to "이번 읽기는 거절되었습니다. {time}에 읽은 값입니다."),
    "usage.window.weekly" to ("Weekly" to "주간"),
    "usage.window.model" to ("{model} · Weekly" to "{model} · 주간"),
    "usage.window.days" to ("{count}-day" to "{count}일"),
    "usage.window.hours" to ("{count}-hour" to "{count}시간"),
    // The web page takes these words from the browser (Intl unit names); they are the same.
    "usage.time.day" to ("{count} day" to "{count}일"),
    "usage.time.days" to ("{count} days" to "{count}일"),
    "usage.time.hour" to ("{count} hour" to "{count}시간"),
    "usage.time.hours" to ("{count} hours" to "{count}시간"),
    "usage.time.minute" to ("{count} minute" to "{count}분"),
    "usage.time.minutes" to ("{count} minutes" to "{count}분"),
    "usage.loading" to ("Reading the usage…" to "사용량을 읽는 중입니다."),
    "usage.empty" to ("No Claude or ChatGPT account is signed in." to "로그인한 Claude, ChatGPT 계정이 없습니다."),
    "usage.empty.open" to ("Open model accounts" to "모델 계정 열기"),
    "usage.failed" to ("Could not read the usage." to "사용량을 읽지 못했습니다."),
    "usage.failed.kept" to ("Could not read the usage again. These are the values of {time}." to "사용량을 새로 읽지 못했습니다. {time}에 읽은 값입니다."),
    "usage.held" to ("The gateway is busy for a moment. The usage is read again soon." to "게이트웨이가 잠시 바쁩니다. 사용량은 곧 다시 읽습니다."),
    "usage.retry" to ("Retry" to "다시 시도"),
    // The fold of the side column and the strip that stays in its place (app/ui/SideColumn.kt).
    "usage.fold.label" to ("Fold the side column" to "오른쪽 칸 접기"),
    "strip.unfold" to ("Unfold the side column" to "오른쪽 칸 펼치기"),
    "strip.usage" to ("Usage" to "사용량"),
    "strip.usage.pinned" to (
        "Usage: {value}. The weekly limit of {provider} account {number} (the pinned account), which the default agent's model uses" to
            "사용량: {value}. 기본 에이전트의 모델이 쓰는 {provider} {number}번 계정(고정한 계정)의 주간 한도"
        ),
    "strip.usage.recent" to (
        "Usage: {value}. The weekly limit of {provider} account {number} (the account used last), which the default agent's model uses" to
            "사용량: {value}. 기본 에이전트의 모델이 쓰는 {provider} {number}번 계정(가장 최근에 쓴 계정)의 주간 한도"
        ),
    "strip.usage.average" to (
        "Usage: {value}. The average weekly limit of the {count} {provider} accounts, which the default agent's model uses" to
            "사용량: {value}. 기본 에이전트의 모델이 쓰는 {provider} 계정 {count}개의 평균, 주간 한도"
        ),
    "strip.usage.single" to (
        "Usage: {value}. The weekly limit of the one {provider} account, which the default agent's model uses" to
            "사용량: {value}. 기본 에이전트의 모델이 쓰는 {provider} 계정 하나의 주간 한도"
        ),
    "strip.usage.none" to ("Usage: no weekly limit to show for the default agent's model" to "사용량: 기본 에이전트의 모델이 쓰는 계정의 주간 한도가 없습니다"),
    "strip.usage.reached" to (
        "{provider} account {number} has used all of its 5-hour limit. It resets at {time}." to
            "{provider} {number}번 계정이 5시간 제한을 다 썼습니다. {time}에 초기화됩니다."
        ),
    "strip.usage.reached.open" to ("{provider} account {number} has used all of its 5-hour limit." to "{provider} {number}번 계정이 5시간 제한을 다 썼습니다."),
    "strip.works" to ("Works" to "작업"),
    "strip.works.label" to ("Works: {count}" to "작업 {count}개"),
)

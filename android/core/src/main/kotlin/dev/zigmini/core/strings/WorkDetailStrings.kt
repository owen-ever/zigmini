package dev.zigmini.core.strings

/** Texts of the detail of a work (core/WorkDetail.kt, app/ui/WorkDetail.kt), in the words of the web page (web/i18n/insight.js): key to (English, Korean). */
val WorkDetailStrings: Map<String, Pair<String, String>> = mapOf(
    "workpage.title" to ("Work details" to "작업 상세"),
    "workpage.count" to ("{state} {count}" to "{state} {count}"),
    "workpage.legend" to ("Colours of the states" to "상태 색"),
    "workpage.inbox" to ("Handle it in the inbox" to "확인함에서 조치하기"),
    "workpage.owner" to ("Owner" to "담당"),
    "workpage.started" to ("Started" to "시작"),
    "workpage.active" to ("Last activity" to "마지막 활동"),
    "workpage.heavy" to ("Heavy slot" to "헤비슬롯"),
    "workpage.today" to ("Today {time}" to "오늘 {time}"),
    "workpage.yesterday" to ("Yesterday {time}" to "어제 {time}"),
    "workpage.reading" to ("Reading…" to "읽는 중…"),
    "workpage.unknown" to ("Unknown" to "알 수 없음"),
    "workpage.none" to ("No record" to "기록 없음"),
    "workpage.activity" to ("Recent activity" to "최근 활동"),
    "workpage.activity.empty" to ("No reports yet." to "아직 보고가 없습니다."),
    "workpage.activity.failed" to ("Could not read the details of this work." to "이 작업의 상세를 읽지 못했습니다."),
    "workpage.retry" to ("Retry" to "다시 시도"),
    "workpage.problems" to ("{count} other problems" to "다른 문제 {count}개"),
    "workpage.problems.one" to ("1 other problem" to "다른 문제 1개"),
    "workpage.offline.title" to ("The work details show again once connected" to "연결되면 작업 상세가 다시 보입니다"),
    "workpage.offline.text" to ("No news arrives right now." to "지금은 새 소식을 받지 못합니다."),
)

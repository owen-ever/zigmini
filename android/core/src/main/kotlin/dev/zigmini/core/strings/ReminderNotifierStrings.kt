package dev.zigmini.core.strings

/** Notification channel names and reminder times (app/ReminderNotifier.kt): key to (English, Korean). */
val ReminderNotifierStrings: Map<String, Pair<String, String>> = mapOf(
    "channel.connection" to ("Staying connected" to "연결 유지"),
    "channel.reminders" to ("Reminders" to "일정 알림"),
    "channel.questions" to ("Confirmation requests" to "확인 요청"),
    "reminder.today" to ("Today" to "오늘"),
    "reminder.date" to ("{monthName} {day}" to "{month}월 {day}일"),
    "reminder.lead" to (" (reminder {minutes} min before)" to " 시작 ({minutes}분 전 알림)"),
    "reminder.allDay" to ("{day} all-day event" to "{day} 종일 일정"),
)

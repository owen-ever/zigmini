package dev.zigmini.core.strings

/** The chat page of the app (app ui/ChatScreen.kt, ui/Composer.kt): its day lines and the clip menu of its composer: key to (English, Korean). */
val ChatPageStrings: Map<String, Pair<String, String>> = mapOf(
    // The line above the first message of a day, in the web's words (web/rows.js dayLabel). The three date entries are java.time patterns.
    "chatPage.day.today" to ("Today" to "오늘"),
    "chatPage.day.yesterday" to ("Yesterday" to "어제"),
    "chatPage.day.near" to ("{word} · {date}" to "{word} · {date}"),
    "chatPage.day.date" to ("MMMM d" to "M월 d일"),
    "chatPage.day.weekday" to ("EEEE, MMMM d" to "M월 d일 EEEE"),
    "chatPage.day.year" to ("EEEE, MMMM d, yyyy" to "yyyy년 M월 d일 EEEE"),
    // The clip of the composer and its menu, in the web's attach.menu.* words.
    "chatPage.clip" to ("Attach or refer" to "첨부와 참조"),
    "chatPage.clip.photos" to ("Attach photos" to "사진 첨부"),
    "chatPage.clip.photos.limit" to ("Up to {max}" to "최대 {max}장"),
    "chatPage.clip.file" to ("Attach a file of the computer" to "컴퓨터의 파일 첨부"),
    "chatPage.clip.file.windows" to ("Attaching files does not work on Windows yet." to "윈도우에서는 아직 파일 첨부를 지원하지 않습니다."),
    "chatPage.clip.file.waiting" to (
        "Still connecting to the gateway. Try again once it is connected." to
            "게이트웨이에 연결하는 중입니다. 연결된 뒤 다시 누르세요."
        ),
    "chatPage.clip.file.unsupported" to (
        "This gateway cannot attach files of the computer. You can still attach photos." to
            "이 게이트웨이는 컴퓨터의 파일 첨부를 지원하지 않습니다. 사진은 첨부할 수 있습니다."
        ),
    "chatPage.clip.reference" to ("Refer to a message" to "메시지 참조"),
    "chatPage.clip.reference.how" to ("Swipe a message to the left." to "메시지를 왼쪽으로 미세요."),
    "chatPage.clip.reference.limit" to ("Up to {max}" to "최대 {max}개"),
    "chatPage.clip.bookmark" to ("Bookmark a message" to "메시지 북마크"),
    "chatPage.clip.bookmark.how" to ("Swipe a message to the right." to "메시지를 오른쪽으로 미세요."),
    "chatPage.clip.bookmark.limit" to ("Only 1" to "1개"),
    "chatPage.clip.command" to ("Pick a skill or command" to "스킬과 명령 고르기"),
    // What TalkBack says for the round button on a picture of an answer.
    "chatPage.image.save" to ("Save to Photos" to "사진에 저장"),
)

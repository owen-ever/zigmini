package dev.zigmini.core.strings

/** Texts of a work's own conversation (core/WorkChat.kt, app/ui/WorkTalkPage.kt), in the words of the web page (web/i18n/workchat.js): key to (English, Korean). */
val WorkChatStrings: Map<String, Pair<String, String>> = mapOf(
    "workchat.details" to ("Work details" to "작업 상세"),
    "workchat.tool.more" to ("{first} and {count} more lines" to "{first} 외 {count}줄"),
    "workchat.loading" to ("Loading the conversation." to "대화를 불러오고 있습니다."),
    "workchat.empty" to ("No conversation yet." to "아직 대화가 없습니다."),
    "workchat.new" to ("New messages" to "새 글 보기"),
    "workchat.speaker" to ("zigmini ({id})" to "지그미니({id})"),
    "workchat.tag.direct" to ("Written directly" to "직접 쓴 글"),
    "workchat.tag.instruction" to ("Instruction from main" to "main의 지시"),
    "workchat.delivery.Sending" to ("Sending" to "보내는 중"),
    "workchat.delivery.Waiting" to ("Waiting for delivery" to "전달 대기"),
    "workchat.delivery.Sent" to ("Delivered" to "전달됨"),
    "workchat.delivery.Refused" to ("Not delivered" to "전달 안 됨"),
    "workchat.delivery.Unknown" to ("Checking delivery" to "전달 확인 중"),
    "workchat.failed.Network" to ("This message was not sent. Check the connection." to "이 글을 보내지 못했습니다. 연결을 확인해 주세요."),
    "workchat.failed.Error" to ("The gateway did not take this message." to "게이트웨이가 이 글을 받지 않았습니다."),
    "workchat.failed.FolderMissing" to ("This message was not sent because the work folder is missing." to "작업 폴더가 없어서 이 글을 보내지 못했습니다."),
    "workchat.failed.Held" to ("The security check is holding this message. Decide on its card in the inbox." to "보안검사가 이 글을 붙잡고 있습니다. 확인함의 카드에서 정해 주세요."),
    "workchat.failed.Picture" to ("A photo was not uploaded, so this message was not sent." to "사진을 올리지 못해서 이 글을 보내지 못했습니다."),
    "workchat.retry" to ("Send again" to "다시 보내기"),
    "workchat.remove" to ("Remove" to "지우기"),
    "workchat.note.Stopped" to ("The answer was stopped." to "답을 멈췄습니다."),
    "workchat.note.Error" to ("The answer ended with an error." to "오류로 답이 끊겼습니다."),
    "workchat.note.errorText" to ("The answer ended with an error: {text}" to "오류로 답이 끊겼습니다: {text}"),
    "workchat.note.Compacted" to ("The earlier conversation was summarised." to "앞의 대화를 요약했습니다."),
    "workchat.answering" to ("The work is writing an answer." to "작업이 답을 쓰고 있습니다."),
    "workchat.stopAnswer" to ("Stop this answer" to "지금 답만 멈추기"),
    "workchat.stopWork" to ("Stop the whole work" to "작업 전체 멈추기"),
    "workchat.stopWork.ask" to (
        "Stopping the whole work cancels it. Its answer, its background jobs and its sub tasks stop too." to
            "작업 전체를 멈추면 이 작업은 취소됩니다. 쓰던 답과 뒤에서 돌던 일, 하위 작업도 함께 멈춥니다."
        ),
    "workchat.stopWork.keep" to ("Keep it running" to "그대로 두기"),
    "workchat.stop.failed" to ("The stop request did not arrive. Try again." to "멈추라는 요청이 닿지 않았습니다. 다시 눌러 주세요."),
    "workchat.clearSlot" to ("Empty the slot" to "칸 비우기"),
    "workchat.composer.placeholder" to ("Write to this work" to "이 작업에 글 쓰기"),
    "workchat.send" to ("Send" to "보내기"),
    "workchat.reopen" to ("Reopen" to "다시 열기"),
    "workchat.ended" to (
        "This work has ended. It answers your message and stays ended. To give it more to do, send with Reopen." to
            "끝난 작업입니다. 보낸 글에 답만 하고 끝난 상태로 남습니다. 일을 더 시키려면 다시 열기로 보내세요."
        ),
    "workchat.readonly.folder_missing" to (
        "You cannot write to this work because its folder is missing. You can still read the conversation." to
            "작업 폴더가 없어서 이 작업에는 글을 쓸 수 없습니다. 대화는 볼 수 있습니다."
        ),
    "workchat.picture" to ("Picture" to "사진"),
    // The kinds of a step by the name of its tool, in the words of the web's chat (web/i18n/main.js progress.*). Any other tool shows its own name.
    "workchat.step.bash" to ("Command" to "명령"),
    "workchat.step.eval" to ("Run code" to "코드 실행"),
    "workchat.step.write" to ("Write file" to "파일 쓰기"),
    "workchat.step.edit" to ("Edit file" to "파일 수정"),
    "workchat.step.read" to ("Read file" to "파일 읽기"),
    "workchat.step.ask_user_question" to ("Question" to "질문"),
    "workchat.step.zgw_work_report" to ("Report to main" to "main에 보고"),
    "workchat.step.InProgress" to ("Running" to "진행 중"),
    "workchat.step.Completed" to ("Done" to "완료"),
    "workchat.step.Failed" to ("Failed" to "실패"),
)

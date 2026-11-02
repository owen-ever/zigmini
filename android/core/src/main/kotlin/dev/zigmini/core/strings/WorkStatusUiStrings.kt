package dev.zigmini.core.strings

/** Work status panel texts (app/ui/WorkStatus.kt): key to (English, Korean). */
val WorkStatusUiStrings: Map<String, Pair<String, String>> = mapOf(
    "workstate.Running" to ("In progress" to "진행 중"),
    "workstate.WaitingInput" to ("Waiting for input" to "입력 대기"),
    "workstate.Broken" to ("Broken" to "고장"),
    "workstate.Waiting" to ("Waiting" to "대기 중"),
    "workstate.Unresponsive" to ("Not responding" to "응답 없음"),
    "workstate.Unknown" to ("Checking" to "확인 중"),
    "workstate.Idle" to ("Idle" to "쉬는 중"),
    "workstate.Completed" to ("Done" to "완료"),
    "workstate.Failed" to ("Failed" to "실패"),
    "workstate.Cancelled" to ("Cancelled" to "취소됨"),
    "workstate.children" to ("Waiting for sub-works" to "하위 작업 대기"),
    "ws.checking" to ("Checking the work status." to "작업 상태를 확인하는 중입니다."),
    "ws.none" to ("No work is running right now." to "지금 하고 있는 작업이 없습니다."),
    "ws.title" to ("Work status" to "작업 상태"),
    "ws.empty" to ("Empty" to "빈 칸"),
    "ws.overflow" to ("+{count} waiting" to "+{count} 대기"),
    "ws.user" to ("User" to "사용자"),
    "ws.clearSlot" to ("Clear slot" to "칸 비우기"),
    "ws.showName" to ("Show name" to "이름 보기"),
    "ws.tapToClear" to ("Tap to clear" to "눌러 비우기"),
    "ws.idCopied" to ("ID copied" to "ID 복사함"),
    "ws.copyId" to ("Copy ID" to "ID 복사"),
    "ws.copyWorkId" to ("Copy work ID" to "작업 ID 복사"),
    "ws.workId" to ("Work ID" to "작업 ID"),
)

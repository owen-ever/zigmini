package dev.zigmini.core.strings

/** Forced new session: the confirm dialog and the status line (core/ForceSession.kt): key to (English, Korean). */
val ForceSessionStrings: Map<String, Pair<String, String>> = mapOf(
    "force.title" to ("Force a new session" to "강제 새 세션"),
    "force.intro" to (
        "The transcript on screen stays. The new session gets a handoff note and continues the work." to
            "화면 기록은 그대로 남습니다. 새 세션은 인계 메모를 받고 일을 이어서 합니다."
        ),
    "force.when" to ("When" to "언제 바꾸나요"),
    "force.when.scheduled" to ("A forced change is already scheduled (requested {time})." to "강제 교체가 이미 예약되어 있습니다(요청 {time})."),
    "force.when.turn" to ("A turn is running now. The session changes right after this turn ends." to "지금 차례가 진행 중입니다. 이 차례가 끝나면 바로 바꿉니다."),
    "force.when.holds" to ("{count} open confirmations or questions must close first." to "열린 확인 창이나 질문 {count}개가 먼저 닫혀야 합니다."),
    "force.when.now" to ("Now." to "바로 바꿉니다."),
    "force.carry" to ("Moves to the new session" to "새 세션으로 넘어가는 것"),
    "force.carry.recent" to ("Part of the recent conversation" to "최근 대화 일부"),
    "force.carry.works" to ("Open works: {count}" to "열린 작업 {count}개"),
    "force.carry.decisions" to ("Open decisions: {count}" to "열린 결정 {count}개"),
    "force.carry.goal" to ("Unfinished goal: {objective}" to "끝나지 않은 목표: {objective}"),
    "force.carry.todos" to ("Unfinished todo items: {count}" to "끝나지 않은 할 일 {count}개"),
    "force.carry.children" to ("Subtasks that keep running: {count} (reconnected to the new session)" to "계속 도는 하위 작업 {count}개(새 세션에 다시 연결)"),
    "force.cut" to ("Stops when the old session closes" to "이전 세션이 닫힐 때 멈추는 것"),
    "force.cut.cells" to ("Eval cells: {count}" to "eval 셀 {count}개"),
    "force.cut.terminals" to ("Background terminals: {count}" to "백그라운드 터미널 {count}개"),
    "force.cut.monitors" to ("Monitors: {count}" to "감시 {count}개"),
    "force.cut.tools" to ("Tool calls without a result: {count}" to "결과 없는 도구 호출 {count}개"),
    "force.cut.inProcess" to ("Subtasks inside the main session: {count}" to "main 안에서 도는 하위 작업 {count}개"),
    "force.cut.other" to ("Other background work: {count}" to "다른 백그라운드 작업 {count}개"),
    "force.cut.nothing" to ("Nothing stops." to "멈추는 일이 없습니다."),
    "force.cut.wait" to (
        "The gateway waits up to {minutes} min for these to end, then closes the old session." to
            "게이트웨이는 이 일들이 끝나기를 최대 {minutes}분 기다린 뒤 이전 세션을 닫습니다."
        ),
    "force.unknown" to ("Some state could not be read: {items}." to "일부 상태를 읽지 못했습니다: {items}."),
    "force.confirm" to ("Force change" to "강제 교체"),
    "force.reason.agent" to ("An agent conversation cannot be forced. Use New session." to "에이전트 대화는 강제 교체를 쓸 수 없습니다. 새 세션을 쓰세요."),
    "force.reason.engine_not_ready" to ("The engine is not ready. Try again later." to "엔진이 아직 준비되지 않았습니다. 잠시 뒤 다시 시도하세요."),
    "force.reason.maintenance" to ("An update or maintenance is running. Try again later." to "업데이트나 유지보수가 진행 중입니다. 잠시 뒤 다시 시도하세요."),
    "force.status.scheduled" to ("Forced change scheduled" to "강제 교체 예약됨"),
    "force.status.waiting" to ("Forced change: waiting for background work (until {time})" to "강제 교체: 백그라운드 작업을 기다리는 중({time}까지)"),
)

package dev.zigmini.core.strings

/**
 * New session: the plain confirm, the dialog of a change the gateway holds and the status line of a forced change
 * (core/ForceSession.kt): key to (English, Korean).
 */
val ForceSessionStrings: Map<String, Pair<String, String>> = mapOf(
    "force.title" to ("New session" to "새 세션"),
    "force.plain.ask" to ("Start a new engine session for this conversation?" to "이 대화의 엔진 세션을 새로 시작할까요?"),
    "force.plain.note" to (
        "The transcript on screen stays, and part of the recent conversation is handed to the new session." to
            "화면의 기록은 그대로 남고, 최근 대화 일부를 새 세션에 넘겨 줍니다."
        ),
    "force.held.title" to ("New session is held" to "새 세션이 막혀 있습니다"),
    "force.held.intro" to (
        "A plain new session waits until these end. Change anyway: the gateway schedules the change, and the new session continues the work with a handoff note." to
            "보통 새 세션은 이 일들이 끝날 때까지 기다립니다. 강제로 바꾸면 게이트웨이가 교체를 예약하고, 새 세션이 인계 메모로 일을 이어서 합니다."
        ),
    "force.held.why" to ("Why it is held" to "막힌 이유"),
    "force.held.why.main_turn" to ("A turn is running" to "차례가 진행 중입니다"),
    "force.held.why.dialog" to ("An approval dialog is open" to "승인 창이 열려 있습니다"),
    "force.held.why.question" to ("A question is open" to "질문이 열려 있습니다"),
    "force.held.why.goal" to ("An unfinished goal" to "끝나지 않은 목표가 있습니다"),
    "force.held.why.todo" to ("Unfinished todo items" to "끝나지 않은 할 일이 있습니다"),
    "force.held.why.children" to ("Subtasks are running" to "하위 작업이 돌고 있습니다"),
    "force.held.why.eval_cells" to ("Eval cells are running" to "eval 셀이 돌고 있습니다"),
    "force.held.why.terminals" to ("Background terminals are running" to "백그라운드 터미널이 돌고 있습니다"),
    "force.held.why.tool_calls" to ("A tool call has no result yet" to "결과를 기다리는 도구 호출이 있습니다"),
    "force.held.why.in_process_children" to ("Subtasks run inside the main session" to "main 안에서 하위 작업이 돌고 있습니다"),
    "force.held.why.other" to ("Other background work" to "다른 백그라운드 작업이 있습니다"),
    "force.held.confirm" to ("Change anyway" to "강제로 바꾸기"),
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
    "force.reason.engine_not_ready" to ("The engine is not ready. Try again later." to "엔진이 아직 준비되지 않았습니다. 잠시 뒤 다시 시도하세요."),
    "force.reason.maintenance" to ("An update or maintenance is running. Try again later." to "업데이트나 유지보수가 진행 중입니다. 잠시 뒤 다시 시도하세요."),
    "force.status.scheduled" to ("Forced change scheduled" to "강제 교체 예약됨"),
    "force.status.waiting" to ("Forced change: waiting for background work (until {time})" to "강제 교체: 백그라운드 작업을 기다리는 중({time}까지)"),
)

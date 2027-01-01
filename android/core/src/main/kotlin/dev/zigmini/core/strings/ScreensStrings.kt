package dev.zigmini.core.strings

/**
 * The app's screens (app ui/Frame.kt and the screen files beside it): key to (English, Korean). Server codes map through `screens.<group>.<code>`
 * (source, primary, binding, workStatus, route, reason); a code with no key is shown as it is.
 */
val ScreensStrings: Map<String, Pair<String, String>> = mapOf(
    "screens.loading" to ("Checking the gateway…" to "게이트웨이 확인 중…"),
    "screens.close" to ("Close" to "닫기"),
    "screens.back" to ("Back" to "뒤로"),
    "screens.cancel" to ("Cancel" to "취소"),
    "screens.send" to ("Submit" to "보내기"),
    "screens.sending" to ("Sending…" to "보내는 중…"),
    "screens.retry" to ("Try again" to "다시 시도"),
    "screens.yes" to ("Yes" to "예"),
    "screens.no" to ("No" to "아니오"),
    "screens.delete" to ("Delete" to "삭제"),
    "screens.loadingList" to ("Loading…" to "불러오는 중…"),
    "screens.collapse" to ("Collapse" to "접기"),
    "screens.me" to ("Me" to "나"),
    "screens.checkState" to ("Check state" to "상태 확인"),
    "screens.question" to ("Question" to "질문"),
    "screens.permission" to ("Permission" to "권한"),
    "screens.permissionRequest" to ("Permission request" to "권한 요청"),
    "screens.noDeadline" to ("No deadline" to "기한 없음"),
    "screens.deadline" to ("Due {time}" to "기한 {time}"),

    "screens.appVersion" to ("App version" to "앱 버전"),
    "screens.versionName" to ("Version name" to "버전 이름"),
    "screens.versionCode" to ("Version code" to "버전 코드"),
    "screens.gatewayVersion" to ("Gateway version" to "게이트웨이 버전"),
    "screens.unknown" to ("Unknown" to "알 수 없음"),

    "screens.pair.title" to ("Enroll this device" to "이 기기를 등록해야 합니다"),
    "screens.pair.gateways" to ("Gateways" to "게이트웨이"),
    "screens.pair.confirmRemove" to ("Confirm delete" to "삭제 확인"),
    "screens.pair.scan" to ("Enroll with a QR code" to "QR로 등록"),
    "screens.pair.manualHint" to (
        "Can't scan the code? On the computer, press Create under Settings > Phone and access > Device enrollment, then Copy the enrollment text. Send that text to this phone and paste it below. You can leave the address empty." to
            "QR을 찍을 수 없으면 컴퓨터의 설정 > 폰과 외부 접속 > 기기 등록에서 생성을 누른 뒤 등록 글 복사를 누르세요. 복사한 글을 이 폰으로 보내 아래에 붙여 넣으세요. 주소는 비워 두어도 됩니다."
        ),
    // In the place of the hint while the camera cannot be used (app/CameraHelp.kt); the hint is then its last part.
    "screens.pair.camera.title" to ("The camera can't be used" to "카메라를 쓸 수 없습니다"),
    "screens.pair.camera.ask" to (
        "The QR code is scanned with this phone's camera, and the app isn't allowed to use it yet. Press the button below. When the phone asks, allow the camera." to
            "폰의 카메라로 QR을 찍는데, 이 앱은 아직 카메라를 쓰도록 허용되지 않았습니다. 아래 버튼을 누르고, 폰이 물으면 허용하세요."
        ),
    "screens.pair.camera.ask.button" to ("Allow the camera" to "카메라 허용하기"),
    "screens.pair.camera.settings" to (
        "The QR code is scanned with this phone's camera, and the app isn't allowed to use it. You can allow it in the phone's settings. Press the button below, then Permissions, then Camera, and allow it." to
            "폰의 카메라로 QR을 찍는데, 이 앱은 카메라를 쓰도록 허용되지 않았습니다. 폰의 설정에서 허용할 수 있습니다. 아래 버튼을 누르고 권한, 카메라를 차례로 누른 뒤 허용하세요."
        ),
    "screens.pair.camera.settings.button" to ("Open the phone's settings" to "폰의 설정 열기"),
    "screens.pair.camera.none" to (
        "No camera was found on this phone, so it can't scan the QR code. You can enroll it without one." to
            "이 폰에서 카메라를 찾지 못해 QR을 찍을 수 없습니다. 카메라 없이도 등록할 수 있습니다."
        ),
    "screens.pair.camera.manual.button" to ("Enroll without the camera" to "카메라 없이 등록하기"),
    "screens.pair.address" to ("Gateway address" to "게이트웨이 주소"),
    "screens.pair.token" to ("Paste the enrollment text" to "등록 글 붙여 넣기"),
    "screens.pair.enroll" to ("Enroll" to "등록"),
    "screens.pair.approveHint" to (
        "Look at the computer. If it shows the same number, press Allow there." to
            "컴퓨터 화면을 보세요. 같은 번호가 보이면 컴퓨터에서 허용을 누르세요."
        ),
    "screens.pair.timeLeft" to ("About {minutes} min left" to "남은 시간 약 {minutes}분"),

    "screens.source.skill" to ("Skill" to "스킬"),
    "screens.source.extension" to ("Command" to "명령"),
    "screens.source.prompt" to ("Template" to "템플릿"),
    "screens.slash.failed" to ("Could not load the engine commands and skills. {error}" to "엔진 명령과 스킬을 불러오지 못했습니다. {error}"),
    "screens.slash.loading" to ("Loading the engine commands and skills…" to "엔진 명령과 스킬을 불러오는 중…"),
    "screens.slash.empty" to ("No command or skill matches." to "맞는 명령이나 스킬이 없습니다."),

    "screens.status.reconnecting" to ("Reconnecting to the gateway" to "게이트웨이 재연결 중"),
    "screens.status.engineDown" to ("Engine disconnected" to "엔진 끊김"),
    "screens.status.engineUp" to ("Connected" to "연결됨"),
    "screens.status.checking" to ("Checking the work state" to "작업 상태 확인 중"),
    "screens.status.manage" to ("Manage gateway connections" to "게이트웨이 연결 관리"),
    "screens.status.version" to ("Show the app version" to "앱 버전 보기"),
    "screens.inbox" to ("Inbox" to "확인함"),
    "screens.inbox.withCount" to ("Inbox, {count} need a check" to "확인함, 확인 필요 {count}건"),
    "screens.model.switching" to ("Switching…" to "바꾸는 중…"),
    "screens.model.pending" to ("{current} → {pending} (after compaction with the next message)" to "{current} → {pending} (다음 메시지 때 압축 뒤)"),
    "screens.model" to ("Model" to "모델"),
    // The thinking level beside the model, in the web's words.
    "screens.thinking" to ("Thinking level" to "추론 수준"),
    "screens.thinking.now" to (
        "Thinking level: {level}. A change applies from the next request." to "추론 수준: {level}. 바꾸면 다음 요청부터 적용됩니다."
        ),
    "screens.thinking.changed" to (
        "The new model doesn't offer the old thinking level. It's {level} now." to "새 모델에는 쓰던 수준이 없어 추론 수준을 바꿨습니다: {level}"
        ),
    "screens.thinkingLevel.off" to ("Off" to "끄기"),
    "screens.thinkingLevel.minimal" to ("Minimal" to "최소"),
    "screens.thinkingLevel.low" to ("Low" to "낮음"),
    "screens.thinkingLevel.medium" to ("Medium" to "보통"),
    "screens.thinkingLevel.high" to ("High" to "높음"),
    "screens.thinkingLevel.xhigh" to ("Very high" to "매우 높음"),
    "screens.thinkingLevel.max" to ("Maximum" to "최대"),
    "screens.toStatus" to ("Show the work status" to "작업 상태 보기"),

    // The four pages of the bar and the rail (work 52664c6d), in the web's nav.* words; the inbox keeps "screens.inbox".
    "screens.page.chat" to ("Chat" to "딸깍"),
    "screens.page.work" to ("Work" to "작업"),
    "screens.page.more" to ("More" to "더보기"),
    // The list of the More page: its groups, its rows, and the lines that say the present state of a row.
    "screens.more.connection" to ("Connection" to "연결"),
    "screens.more.settings" to ("Settings" to "설정"),
    "screens.more.help" to ("Help" to "도움"),
    "screens.more.gateway" to ("Gateway" to "게이트웨이"),
    "screens.more.language" to ("Language and notifications" to "언어와 알림"),
    "screens.more.accountCount" to ("{name} {count}" to "{name} {count}개"),
    "screens.more.engineCheck.on" to ("Message check on" to "메시지 검사 켜짐"),
    "screens.more.engineCheck.off" to ("Message check off" to "메시지 검사 꺼짐"),
    "screens.more.outputCheck.on" to ("Output check on" to "결과물 검사 켜짐"),
    "screens.more.outputCheck.off" to ("Output check off" to "결과물 검사 꺼짐"),
    "screens.more.voice" to ("Voice answers" to "음성 답변"),
    "screens.more.voice.hint" to ("Reads answers aloud" to "답변을 소리로 읽습니다"),
    "screens.more.lowSpec" to ("Low-spec mode" to "저사양 모드"),
    "screens.more.lowSpec.hint" to (
        "Turns the see-through buttons and their waves into plain buttons. Turn it on when the phone is slow." to
            "투명한 버튼과 물결을 끄고 단순한 버튼으로 바꿉니다. 폰이 느릴 때 켜세요."
        ),
    // Improvement 900: the hand that holds the phone (app ui/Hand.kt).
    "screens.more.hand" to ("Preferred hand" to "쓰는 손"),
    "screens.more.hand.hint" to (
        "With the left hand, these buttons in Chat change sides: Send, Ultra and Swarm send, Stop, Memo, attach and ▲▼." to
            "왼손을 고르면 딸깍의 전송, 울트라·스웜 전송, 중단, 쪽지, 첨부, ▲▼ 버튼의 좌우 자리가 바뀝니다."
        ),
    "screens.more.hand.left" to ("Left hand" to "왼손"),
    "screens.more.hand.right" to ("Right hand" to "오른손"),
    // The theme of this device, on the language screen of More, in the web's settings.theme.* words.
    "screens.theme.title" to ("Colour theme" to "화면 테마"),
    "screens.theme.system" to ("Follow the device" to "기기 설정 따르기"),
    "screens.theme.light" to ("Light" to "밝게"),
    "screens.theme.dark" to ("Dark" to "어둡게"),

    "screens.tag.voice" to ("Voice" to "음성"),
    "screens.tag.note" to ("Note" to "안내"),
    "screens.read" to ("Read" to "읽음"),
    // Bug 717: a text the gateway has not confirmed (ui/OutboxRows.kt).
    "screens.outbox.sending" to ("Sending" to "보내는 중"),
    "screens.outbox.failed" to ("Not delivered" to "전해지지 않음"),
    "screens.outbox.unknown" to ("Delivery unknown" to "전해졌는지 모름"),
    "screens.outbox.resend" to ("Send again" to "다시 보내기"),
    "screens.outbox.discard" to ("Remove" to "지우기"),
    "screens.bookmark.open" to ("To the bookmarked message" to "북마크한 메시지로"),
    "screens.reference.remove" to ("Remove" to "제거"),
    "screens.reference.removeLabel" to ("Remove reference: {preview}" to "참조 제거: {preview}"),

    "screens.held.title" to ("Security check result" to "보안검사 결과"),
    "screens.held.titleAnswer" to ("Security check result (inbox answer)" to "보안검사 결과 (확인함 답)"),
    "screens.held.position" to ("{label}  {value}  (line {line}, column {column})" to "{label}  {value}  ({line}줄 {column}칸)"),
    "screens.held.ask" to (
        "May these values be shown? Send passes the original message to the engine as it is." to
            "이 값들을 노출해도 되겠습니까? 보내기를 누르면 원래 메시지를 그대로 엔진에 보냅니다."
        ),
    "screens.held.update" to ("Update the gateway, then check the state." to "게이트웨이 업데이트 후 상태를 확인하세요."),

    "screens.card.title" to ("Confirmation request" to "확인 요청"),
    "screens.card.newQuestion" to ("Show the new question" to "새 질문 보기"),
    "screens.card.loadFailed" to ("Could not load the question state. Try again." to "질문 상태를 불러오지 못했습니다. 다시 시도해 주세요."),
    "screens.card.checking" to ("Checking…" to "확인 중…"),
    "screens.card.delivered" to ("The answer was delivered." to "답변을 전달했습니다."),
    "screens.card.superseded" to (
        "The question changed and a new question replaced it. Answer on the new card." to
            "질문이 바뀌어 새 질문으로 대체됐습니다. 새 카드에서 답해 주세요."
        ),
    "screens.card.ended" to ("The request ended" to "요청이 종료됐습니다"),
    "screens.card.closed" to ("{reason}. You can no longer answer." to "{reason}. 더 이상 답할 수 없습니다."),
    "screens.answer.direct" to ("Type an answer (optional)" to "직접 입력 (선택)"),
    "screens.answer.comment" to ("Add a note (optional)" to "덧붙일 말 (선택)"),
    "screens.answer.lockedByChoice" to ("A choice is picked, so you can't type your own answer. You can still add a note." to "선택지를 골라서 직접 입력은 막혔습니다. 덧붙일 말은 쓸 수 있습니다."),
    "screens.answer.lockedByText" to ("You typed your own answer, so the choices are off. Clear it to pick a choice." to "직접 입력을 써서 선택지는 막혔습니다. 입력을 지우면 다시 고를 수 있습니다."),
    "screens.answer.input" to ("Type an answer" to "답변 입력"),

    "screens.primary.answer" to ("Send the answer" to "답변 보내기"),
    "screens.primary.resume" to ("Answer and continue" to "답변하고 이어가기"),
    "screens.primary.request_permission" to ("Ask for a new approval" to "새 승인 요청"),
    "screens.primary.recheck" to ("Check the current state" to "현재 상황 확인"),
    "screens.binding.live" to ("Waiting for an answer" to "답 기다리는 중"),
    "screens.binding.expired" to ("Deadline passed" to "기한 만료"),
    "screens.binding.closed" to ("Request ended" to "요청 종료"),
    "screens.binding.unknown" to ("State unknown" to "상태 불명"),
    "screens.binding.waiting" to ("Waiting for an answer" to "답변 대기"),
    "screens.workStatus.submitted" to ("Received" to "접수됨"),
    "screens.workStatus.running" to ("In progress" to "실행 중"),
    "screens.workStatus.waiting" to ("Waiting" to "대기 중"),
    "screens.workStatus.waiting_input" to ("Waiting for an answer" to "답변 기다리는 중"),
    "screens.workStatus.completed" to ("Done" to "완료"),
    "screens.workStatus.failed" to ("Failed" to "실패"),
    "screens.workStatus.cancelled" to ("Cancelled" to "취소됨"),
    "screens.workStatus.unknown" to ("State unknown" to "상태 불명"),
    "screens.route.live_response" to ("It goes straight to the running request" to "실행 중인 요청에 바로 전달합니다"),
    "screens.route.follow_up_command" to ("It goes as a follow-up instruction" to "후속 지시로 전달합니다"),
    "screens.reason.receipt_unknown" to ("No delivery receipt came back" to "전달 확인을 받지 못했습니다"),
    "screens.reason.user_deferred" to ("You chose to answer later" to "나중에 답하기로 미뤘습니다"),
    "screens.reason.user_cancelled" to ("You deleted it from the inbox and cancelled the question" to "확인함에서 삭제해 질문을 취소했습니다"),
    "screens.reason.user_dismissed" to ("You deleted it from the inbox" to "확인함에서 삭제했습니다"),
    "screens.reason.source_changed" to ("The question changed" to "질문 내용이 바뀌었습니다"),
    "screens.reason.recheck_incomplete" to ("The recheck result has not come yet" to "재확인 결과가 아직 오지 않았습니다"),
    "screens.reason.engine_wait_closed" to ("The original request ended without an answer" to "원래 요청이 답 없이 끝났습니다"),
    "screens.reason.engine_wait_cancelled" to ("The original request was cancelled" to "원래 요청이 취소됐습니다"),
    "screens.reason.request_missing" to ("The original request cannot be found" to "원래 요청을 찾을 수 없습니다"),
    "screens.reason.owner_disconnected" to ("The owning session disconnected" to "담당 세션 연결이 끊겼습니다"),
    "screens.reason.owner_unknown" to ("The current owner cannot be checked" to "지금 담당을 확인할 수 없습니다"),
    "screens.reason.binding_unknown" to ("The state of the original request is unknown" to "원래 요청 상태를 알 수 없습니다"),
    "screens.reason.timeout" to ("The deadline passed" to "기한이 지났습니다"),
    "screens.reason.report_only" to ("The current owner asked this question again" to "현재 담당이 다시 낸 질문입니다"),
    "screens.reason.main_released" to ("This question waits for an answer" to "답을 기다리는 질문입니다"),
    "screens.reason.context_changed" to ("New instructions came after the question" to "질문 이후 새 지시가 추가됐습니다"),
    "screens.reason.recheck_requested" to ("A check of the current state was requested" to "현재 상황 확인을 요청했습니다"),
    "screens.reason.request_permission_requested" to ("A new approval request was sent" to "새 승인 요청을 보냈습니다"),
    "screens.reason.command_pending" to ("A follow-up instruction is on its way" to "후속 지시를 보내는 중입니다"),
    "screens.reason.owner_unavailable" to ("The work session cannot take it yet" to "작업 세션이 아직 받을 수 없습니다"),
    "screens.reason.git_guard_expired" to ("No answer came in time, so the git command stayed blocked. Run it again to get a new card" to "제한 시간 안에 답이 없어 git 명령은 막힌 채 끝났습니다. 다시 실행하면 새 카드가 뜹니다"),
    "screens.reason.git_guard_ended" to ("Closed before an answer came: the task was stopped, or its session was replaced or restarted. The git command stayed blocked. Run it again to get a new card" to "답이 오기 전에 작업이 중단됐거나 세션이 바뀌거나 다시 시작돼 닫았습니다. git 명령은 막힌 채로 남았습니다. 다시 실행하면 새 카드가 뜹니다"),
    "screens.reason.git_guard_unsent" to ("Closed: your answer did not arrive, because the git check no longer waited for it. The git command stayed blocked. Run it again to get a new card" to "답이 전달되지 않아 닫았습니다. git 검사가 더는 답을 기다리지 않았습니다. git 명령은 막힌 채로 남았습니다. 다시 실행하면 새 카드가 뜹니다"),
    "screens.reason.git_guard_replaced" to ("Closed: git was run again with changed files, and a new card asks about them" to "파일이 바뀐 뒤 git을 다시 실행해서 닫았습니다. 바뀐 내용은 새 카드가 묻습니다"),
    "screens.reason.replacement_rejected" to ("The gateway refused the recheck result the work sent" to "작업이 보낸 재확인 결과를 게이트웨이가 받지 않았습니다"),
    "screens.reason.no_longer_needed" to ("The asker no longer needs an answer" to "질문한 쪽이 더 필요 없다고 알렸습니다"),
    // How the owner answered a tool card (the store closes it with tool_grant_<outcome>): the web's decisions.tool.outcome.* words.
    "screens.reason.tool_grant_allowed" to ("Tool access allowed" to "도구 권한을 허용했습니다"),
    "screens.reason.tool_grant_denied" to ("Access was not granted" to "권한을 허용하지 않았습니다"),
    "screens.reason.tool_grant_cancelled" to ("The request was cancelled" to "확인을 취소했습니다"),

    "screens.inbox.counters" to ("Need a check {badge} · Delivering {submitted}" to "확인 필요 {badge} · 전달 중 {submitted}"),
    "screens.inbox.securityLoading" to ("Loading the security check state…" to "보안 확인 상태를 불러오는 중…"),
    "screens.inbox.more" to ("Show more" to "더 보기"),
    "screens.inbox.offline" to (
        "The gateway connection is lost. The list is the last one received, and answers can be sent after the app reconnects." to
            "게이트웨이 연결이 끊겼습니다. 목록은 마지막으로 받은 내용이고, 답변은 다시 연결된 뒤에 보낼 수 있습니다."
        ),
    "screens.inbox.connecting" to (
        "Connecting to the gateway. The list loads once the app is connected." to "게이트웨이에 연결하는 중입니다. 연결되면 목록을 불러옵니다."
    ),
    "screens.inbox.error" to ("Could not load the list. {error}" to "목록을 불러오지 못했습니다. {error}"),
    "screens.inbox.empty" to ("Nothing waits for an answer." to "답을 기다리는 항목이 없습니다."),
    "screens.inbox.emptyHint" to ("Past answers are in the original chat history." to "지난 답변은 원래 대화 기록에서 볼 수 있습니다."),

    "screens.dismiss.label" to ("Delete from the inbox" to "확인함에서 삭제"),
    "screens.dismiss.cancels" to (
        "This question still waits for an answer. If you delete it, the work that asked gets a cancel, and it may go on without an answer or stop." to
            "아직 답을 기다리는 질문입니다. 지우면 질문을 낸 작업에 취소로 전달되고, 그 작업은 답 없이 진행하거나 멈출 수 있습니다."
        ),
    "screens.dismiss.plain" to (
        "This removes the item from the inbox. The question and answer history stays." to
            "확인함에서 지웁니다. 질문과 답변 기록은 남습니다."
        ),
    "screens.dismiss.deleting" to ("Deleting…" to "지우는 중…"),
    "screens.dismiss.cancelAndDelete" to ("Cancel the question and delete" to "질문 취소하고 삭제"),
    "screens.dismiss.keep" to ("Keep it" to "그대로 두기"),

    "screens.tool.title" to ("Tool access request" to "도구 사용 허가"),
    "screens.tool.agent" to ("Agent" to "에이전트"),
    "screens.tool.source" to ("Request source" to "요청 경로"),
    "screens.tool.sourceDirect" to ("Direct request" to "직접 요청"),
    "screens.tool.sourceCollaboration" to ("Request from collaborating agent {agent}" to "협업 에이전트 {agent}의 의뢰"),
    "screens.tool.tool" to ("Tool" to "도구"),
    "screens.tool.target" to ("Target" to "대상"),
    "screens.tool.duration" to ("Duration" to "유지 기간"),
    "screens.tool.untilRevoked" to ("Until revoked" to "권한을 회수할 때까지"),
    "screens.tool.notAgain" to (
        "Allowing lets this agent use every function of this tool until you revoke access. It will not ask again within this tool." to
            "허용하면 권한을 회수할 때까지 이 에이전트가 이 도구의 모든 기능을 사용할 수 있습니다. 이 도구 안에서는 다시 묻지 않습니다."
        ),
    "screens.tool.notOther" to (
        "Other tools ask for permission separately." to
            "다른 도구는 별도로 사용 허가를 요청합니다."
        ),
    "screens.tool.addedScope" to ("Approve the added scope" to "추가 범위를 확인합니다"),
    "screens.tool.actionTitle" to ("Confirm one action" to "동작 한 번 확인"),
    "screens.tool.actionDuration" to ("This action only, once" to "이 동작 한 번만"),
    "screens.tool.actionNote" to (
        "Allowing runs exactly this action on this element once. A changed element or value asks again." to
            "허용하면 이 요소에 이 동작을 정확히 한 번 실행합니다. 요소나 값이 바뀌면 다시 묻습니다."
        ),
    "screens.tool.actionRestriction" to ("Nothing else is clicked, typed or posted." to "다른 클릭, 입력, 게시는 하지 않습니다."),
    "screens.tool.allow" to ("Allow this tool" to "이 도구 허용"),
    "screens.tool.deny" to ("Do not allow" to "허용하지 않음"),
    "screens.tool.allowed" to ("Access allowed." to "권한을 허용했습니다."),
    "screens.tool.denied" to ("Access was not granted. Nothing was run." to "권한을 허용하지 않았습니다. 도구는 실행하지 않았습니다."),
    "screens.tool.webOnly" to ("Review this access request on the web" to "이 권한은 웹에서 확인해 주세요"),
    "screens.tool.manage" to ("Manage access" to "권한 관리"),
    "screens.tool.revoke" to ("Revoke access" to "권한 회수"),
    "screens.tool.revoking" to ("Revoking…" to "회수하는 중…"),
    "screens.tool.revoked" to ("Access revoked." to "권한을 회수했습니다."),
    "screens.tool.revokedRunning" to (
        "Access revoked. Stopping the running operation." to
            "권한을 회수했습니다. 실행 중인 작업의 중단을 확인하고 있습니다."
        ),
    "screens.tool.conflict" to (
        "This access changed on another screen. Check the current state and try again." to
            "다른 화면에서 권한이 바뀌었습니다. 현재 상태를 확인하고 다시 시도해 주세요."
        ),
    "screens.tool.noGrant" to ("No active access for this request." to "이 요청으로 유지 중인 권한이 없습니다."),
    "screens.tool.loadFailed" to ("Could not load the access state. {error}" to "권한 상태를 불러오지 못했습니다. {error}"),
    // A tool access refusal in plain words (core toolErrorText): the web's decisions.tool.error.* and agents.tool.error.network.
    "screens.tool.error.response" to (
        "Use the Allow this tool or Do not allow button to answer this request." to
            "이 요청은 '이 도구 허용' 또는 '허용하지 않음' 버튼으로 답해 주세요."
        ),
    "screens.tool.error.principal" to (
        "This screen's confirmation credential could not be verified. Reload the page and try again." to
            "이 화면의 확인 자격을 확인하지 못했습니다. 화면을 새로 고친 뒤 다시 시도해 주세요."
        ),
    "screens.tool.error.digest" to ("The request changed. Check the latest content and answer again." to "요청 내용이 바뀌었습니다. 최신 내용을 확인한 뒤 다시 답해 주세요."),
    "screens.tool.error.blocked" to (
        "All tool access of this agent is blocked. Check the agent settings first." to
            "이 에이전트의 도구 접근이 전체 차단되어 있습니다. 에이전트 설정에서 먼저 확인해 주세요."
        ),
    "screens.tool.error.grant" to (
        "This permission changed in the meantime. Check the current state and try again." to
            "이 권한이 그사이 바뀌었습니다. 현재 상태를 확인한 뒤 다시 시도해 주세요."
        ),
    "screens.tool.error.gone" to ("This permission no longer exists. It may have been revoked already." to "이 권한을 더 찾을 수 없습니다. 이미 회수되었을 수 있습니다."),
    "screens.tool.error.policy" to (
        "The permission policy changed in the meantime. Reload the list and try again." to
            "권한 정책이 그사이 바뀌었습니다. 목록을 다시 불러온 뒤 시도해 주세요."
        ),
    "screens.tool.error.forbidden" to (
        "Tool access cannot be confirmed from this screen. Use the web screen opened directly at the gateway address." to
            "이 화면에서는 도구 권한을 확인할 수 없습니다. 게이트웨이 주소로 직접 연 웹 화면에서 확인해 주세요."
        ),
    "screens.tool.error.operation" to (
        "The same operation was already processed with different content. Check the current state." to
            "같은 작업이 다른 내용으로 이미 처리되었습니다. 현재 상태를 확인해 주세요."
        ),
    "screens.tool.error.invalid" to (
        "The gateway did not accept the request format. Reload the page and try again." to
            "요청 형식을 게이트웨이가 받지 않았습니다. 화면을 새로 고친 뒤 다시 시도해 주세요."
        ),
    "screens.tool.error.epoch" to (
        "The agent was recreated or its access was revoked, so this request is no longer valid." to
            "에이전트가 다시 만들어지거나 권한이 전체 회수되어 이 요청은 더 유효하지 않습니다."
        ),
    "screens.tool.error.duplicate" to (
        "The same tool request is already being handled. Check the latest inbox item." to
            "같은 도구 요청이 이미 처리 중입니다. 확인함의 최신 항목을 확인해 주세요."
        ),
    "screens.tool.error.missing" to ("This confirmation item no longer exists." to "이 확인 항목을 더 찾을 수 없습니다."),
    "screens.tool.error.generic" to ("The gateway could not process the request. Try again in a moment." to "게이트웨이가 요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요."),
    "screens.tool.error.network" to ("Could not reach the gateway. Nothing changed." to "게이트웨이에 연결하지 못했습니다. 바뀐 것은 없습니다."),
    // Display names of the catalog tools (core AGENT_TOOL_NAMES); the same names as the web dictionary.
    "screens.tool.name.zgw_aside" to ("Aside browser control" to "Aside 브라우저 제어"),
    "screens.tool.name.web_search" to ("Web search" to "웹 검색"),
    "screens.tool.name.webfetch" to ("Web page fetch" to "웹 페이지 가져오기"),
    "screens.tool.name.read" to ("Read the knowledge folder" to "지식 폴더 읽기"),
    "screens.tool.name.write" to ("Write files in the knowledge folder" to "지식 폴더에 파일 쓰기"),
    "screens.tool.name.edit" to ("Edit files in the knowledge folder" to "지식 폴더 파일 고치기"),
    "screens.tool.name.zgw_agent_history_search" to ("Conversation history search" to "대화 기록 검색"),
    "screens.tool.name.thread_close" to ("Close session" to "세션 닫기"),
    "screens.tool.name.thread_archive" to ("Archive session" to "세션 보관"),
    // The migration card (purpose agent_tool_migration): one choice per existing scope.
    "screens.tool.migration.title" to ("Confirm existing tool access" to "기존 도구 권한 확인"),
    "screens.tool.migration.intro" to (
        "This agent has used the tools below since before access cards existed. Choose for each item whether it keeps that access." to
            "이 에이전트는 권한 카드가 생기기 전부터 아래 도구를 써 왔습니다. 항목마다 계속 허용할지 정해 주세요."
        ),
    "screens.tool.migration.knowledge_read" to ("Read the knowledge folder" to "지식 폴더 읽기"),
    "screens.tool.migration.knowledge_write" to ("Write in the knowledge folder (outputs, notes, MEMORY.md)" to "지식 폴더에 쓰기(outputs, notes, MEMORY.md)"),
    "screens.tool.migration.history_search" to ("Conversation history search" to "대화 기록 검색"),
    "screens.tool.migration.web" to ("Web search" to "웹 검색"),
    "screens.tool.migration.source" to ("Source" to "출처"),
    "screens.tool.migration.source.implicit" to ("Built in" to "기본 제공"),
    "screens.tool.migration.source.defaults" to ("Set in defaults.md" to "defaults.md 설정"),
    "screens.tool.migration.source.agent" to ("Set in agent.md" to "agent.md 설정"),
    "screens.tool.migration.allow" to ("Allow" to "허용"),
    "screens.tool.migration.deny" to ("Do not allow" to "허용 안 함"),
    "screens.tool.migration.send" to ("Send choices" to "선택 보내기"),
    "screens.tool.migration.incomplete" to ("Choose for every item first." to "모든 항목을 먼저 선택해 주세요."),
    "screens.tool.migration.answered" to ("Allowed {allowed} of {total} items." to "{total}개 항목 중 {allowed}개를 허용했습니다."),

    "screens.tag.sending" to ("Sending" to "보내는 중"),
    "screens.tag.delivering" to ("Delivering" to "전달 중"),
    "screens.tag.needsCheck" to ("Needs a check" to "확인 필요"),
    "screens.tag.required" to ("Required" to "필수"),
    "screens.kind.select" to ("Choice" to "선택"),
    "screens.kind.confirm" to ("Confirmation" to "확인"),
    "screens.kind.input" to ("Input" to "입력"),

    "screens.work.label" to ("Work · {title}" to "작업 · {title}"),
    "screens.work.main" to ("Main conversation" to "메인 대화"),
    "screens.work.conversation" to ("Conversation · {conv}" to "대화 · {conv}"),
    "screens.times.passed" to (" (passed)" to " (지남)"),

    "screens.wait.finished" to (
        "The work is {status}, so it cannot run further. Only the original and its history can be viewed." to
            "작업이 {status} 상태라 더 실행할 수 없습니다. 원문과 이력만 볼 수 있습니다."
        ),
    "screens.wait.submitted" to ("The answer is on its way." to "답변을 전달하는 중입니다."),
    "screens.wait.ownerUnavailable" to (
        "The work session cannot take it now, for example while it moves to the updated gateway. The gateway sends it by itself when the session opens again. You do not need to answer again." to
            "작업 세션이 지금은 받을 수 없습니다(예: 업데이트로 세션을 옮기는 중). 세션이 다시 열리면 게이트웨이가 저절로 전달합니다. 다시 답하지 않아도 됩니다."
        ),
    "screens.wait.needsReviewFallback" to ("It needs another check" to "다시 확인이 필요합니다"),
    "screens.wait.checkCurrent" to ("{reason}. Check the current state." to "{reason}. 현재 상황을 확인해 주세요."),
    "screens.wait.live" to ("It waits for your answer now." to "지금 답을 기다리고 있습니다."),
    "screens.wait.permissionExpired" to (
        "The approval request passed its deadline. The earlier approval is not used again; a new approval request for the current run is needed." to
            "승인 요청 기한이 지났습니다. 이전 승인은 다시 쓰지 않고, 현재 실행 내용으로 새 승인 요청을 받아야 합니다."
        ),
    "screens.wait.expired" to (
        "The deadline passed, but a decision is still needed. If you answer, it goes on to the work as it is now." to
            "기한은 지났지만 결정은 아직 필요합니다. 답하면 현재 작업 상황에 맞춰 이어서 전달합니다."
        ),
    "screens.wait.workBroken" to (
        "The gateway asks this because a work is broken. Main gets your answer and does it." to
            "작업이 고장 나서 게이트웨이가 묻는 질문입니다. 답하면 main이 그대로 처리합니다."
        ),
    "screens.wait.reportOnly" to (
        "The current owner asked this question again. If you answer, it is passed on as it is." to
            "현재 담당이 다시 낸 질문입니다. 답하면 그대로 전달합니다."
        ),
    "screens.wait.mainReleased" to (
        "This question waits for an answer. The conversation does not stop meanwhile. If you answer, it is passed on as it is." to
            "답을 기다리는 질문입니다. 그동안 대화는 멈추지 않습니다. 답하면 그대로 전달합니다."
        ),
    "screens.wait.unknownFallback" to ("The request state cannot be checked" to "요청 상태를 확인할 수 없습니다"),
    "screens.wait.workState" to ("{why} Work state: {status}{detail}." to "{why} 작업 상태: {status}{detail}."),
    "screens.answer.later" to ("Later" to "나중에"),

    "screens.context.toggle" to ("Conversation context ({count}) {action}" to "대화 맥락 ({count}) {action}"),
    "screens.context.show" to ("Show" to "보기"),
    "screens.detail.showAll" to ("Show all" to "전체 보기"),
    "screens.conflict.notice" to (
        "It was not sent: it was handled elsewhere first, or the question changed. The answer below is for reference only; check the latest content and choose again to send." to
            "다른 곳에서 먼저 처리됐거나 질문이 바뀌어 보내지 못했습니다. 아래 답은 참고용이고, 최신 내용을 확인한 뒤 다시 골라야 보낼 수 있습니다."
        ),
    "screens.conflict.lost" to ("Answer you tried to send: {answer}" to "보내려던 답: {answer}"),
    "screens.reconfirm" to ("Answer again with the latest content" to "최신 내용으로 다시 답하기"),
    "screens.unsupported" to (
        "The app cannot answer this question type. Use \"Check the current state\" instead." to
            "이 질문 형식은 앱에서 답할 수 없습니다. 현재 상황 확인을 이용해 주세요."
        ),
    "screens.originalChoices" to ("Original choices" to "원래 선택지"),
    "screens.question.multi" to ("(more than one can be chosen)" to "(여러 개 선택 가능)"),
    "screens.question.optional" to ("(optional)" to "(선택)"),
    "screens.failure.noReply" to (
        "No answer came from the gateway, so it is not known whether the answer was delivered. Sending the same answer again is handled only once." to
            "게이트웨이 응답을 받지 못해 전달됐는지 알 수 없습니다. 같은 답을 다시 보내면 한 번만 처리됩니다."
        ),
    "screens.failure.unavailable" to (
        "Gateway error ({status}{error}). Your chosen answer stays; send it again in a moment." to
            "게이트웨이 오류 ({status}{error}). 고른 답은 그대로 있으니 잠시 뒤 다시 보내 주세요."
        ),
    "screens.failure.rejected" to (
        "The gateway did not accept this answer ({error}). Check the choices again." to
            "게이트웨이가 이 답을 받지 않았습니다 ({error}). 선택지를 다시 확인해 주세요."
        ),
    "screens.myAnswer" to ("My answer: {answer}" to "내 답변: {answer}"),
    "screens.showOriginal" to ("Show the original" to "원문 보기"),
    "screens.hint.required" to ("Answer every required question to send." to "필수 질문에 모두 답해야 보낼 수 있습니다."),
    "screens.hint.uncertain" to (
        "It is not known whether the answer was delivered, so only the same answer can be sent again. Choose another answer after \"Answer again with the latest content\"." to
            "답이 전달됐는지 알 수 없어 같은 답만 다시 보낼 수 있습니다. 다른 답은 최신 내용으로 다시 답하기 뒤에 고르세요."
        ),

    "screens.memo.title" to ("Memo" to "쪽지"),
    "screens.memo.autosave" to ("Saved automatically" to "자동 저장"),
    "screens.memo.photosFull" to ("All {max} memo photos are used" to "쪽지 사진 {max}장 모두 채움"),
    "screens.memo.addPhoto" to ("Add a memo photo" to "쪽지 사진 추가"),
    "screens.memo.copied" to ("Copied" to "복사됨"),
    "screens.memo.copy" to ("Copy" to "복사"),
    "screens.memo.uploadingPhoto" to ("Memo photo being uploaded" to "올리는 중인 쪽지 사진"),
    "screens.memo.fullHint" to ("The memo holds up to {max} photos. Remove one to add more." to "사진은 {max}장까지입니다. 더 넣으려면 한 장을 지우세요."),
    "screens.memo.placeholder" to ("Write prompts or notes you use often." to "자주 쓰는 프롬프트나 메모를 적어 두세요."),
    "screens.memo.photo" to ("Memo photo" to "쪽지 사진"),
    "screens.memo.savePhoto" to ("Save photo" to "이미지 저장"),
    "screens.photo.uploading" to ("Uploading" to "올리는 중"),
    "screens.photo.remove" to ("Remove photo" to "사진 지우기"),
    "screens.photo.attached" to ("Attached photo" to "첨부한 사진"),

    "screens.ptt.recording" to ("Recording · tap to send" to "녹음 중 · 눌러서 보내기"),
    "screens.ptt.recognizing" to ("Recognizing" to "인식 중"),
    "screens.ptt.idle" to ("Tap to talk" to "눌러서 말하기"),
    "screens.composer.references" to ("References {count}/4" to "참조 {count}/4"),
    "screens.composer.placeholder" to ("Send a message" to "메시지 보내기"),
    "screens.composer.send" to ("Send" to "전송"),
    "screens.composer.interrupt" to ("Stop" to "중단"),
    // Ultra send and Swarm send (improvement 696): the names and help texts of the web's sendmode.* strings.
    "screens.sendMode.ultra" to ("Ultra send" to "울트라 전송"),
    "screens.sendMode.ultra.tag" to ("Ultra" to "울트라"),
    "screens.sendMode.ultra.help" to (
        "Starts a new work that sets pass criteria and works until they are checked (ultrawork). Uses more tokens than a plain send." to
            "새 작업을 띄웁니다. 그 작업은 통과 기준을 정하고, 직접 확인될 때까지 합니다 (ultrawork). 그냥 전송보다 토큰을 더 씁니다."
        ),
    "screens.sendMode.swarm" to ("Swarm send" to "스웜 전송"),
    "screens.sendMode.swarm.tag" to ("Swarm" to "스웜"),
    "screens.sendMode.swarm.help" to (
        "Starts a new work that splits the job and runs the parts at the same time (mass-ulw). Uses more tokens than a plain send." to
            "새 작업을 띄웁니다. 그 작업은 일을 나눠서 동시에 돌립니다 (mass-ulw). 그냥 전송보다 토큰을 더 씁니다."
        ),
    "screens.sendMode.showHelp" to ("Show what it does" to "설명 보기"),
    // The radial skill buttons (ui/RadialSkills.kt): the plain send between them, and what TalkBack says when they open.
    "screens.sendMode.plain" to ("Plain send" to "일반 전송"),
    "screens.sendMode.plain.tag" to ("Plain" to "일반"),
    "screens.sendMode.title" to ("Ways to send" to "보내는 방법"),

    "screens.voiceStatus.title" to ("Voice" to "음성"),
    "screens.voiceStatus.hint" to ("Install voice and turn it on or off in the web settings on the Mac." to "음성 설치와 켜기·끄기는 맥의 웹 설정에서 합니다."),
    "screens.voiceStatus.notInstalled" to ("Not installed · about {size} GB" to "설치 안 됨 · 약 {size}GB"),
    "screens.voiceStatus.installing" to ("Installing {percent}%" to "설치 중 {percent}%"),
    "screens.voiceStatus.installedOn" to ("Installed · On" to "설치됨 · 켜짐"),
    "screens.voiceStatus.installedOff" to ("Installed · Off" to "설치됨 · 꺼짐"),
    "screens.voiceStatus.hostOn" to ("On · voice set up on the Mac" to "켜짐 · 맥의 음성 구성"),
    "screens.voiceStatus.hostOff" to ("Off · voice set up on the Mac" to "꺼짐 · 맥의 음성 구성"),
    "screens.voiceStatus.lastFailure" to ("Last install failed: {error}" to "지난 설치 실패: {error}"),

    "screens.update.title" to ("Gateway update" to "게이트웨이 업데이트"),
    "screens.update.button" to ("Update" to "업데이트"),
    "screens.update.busy" to ("Updating" to "업데이트 중"),
    "screens.update.dismiss" to ("Close the new version notice" to "새 버전 알림 닫기"),
    "screens.update.close" to ("Close the update notice" to "업데이트 알림 닫기"),
    "screens.update.openInbox" to ("Open the inbox" to "확인함 열기"),
    "screens.appUpdate.version" to ("New app version {version}" to "새 앱 버전 {version}"),
    "screens.appUpdate.permission" to ("Permission to install unknown apps is needed" to "출처를 알 수 없는 앱 설치 허가가 필요합니다"),
    "screens.appUpdate.download" to ("Download" to "내려받기"),
    "screens.notice.repeat" to ("{time} · {count} times" to "{time} · {count}회"),
    "screens.notice.dismiss" to ("Close the notice" to "안내 닫기"),
)

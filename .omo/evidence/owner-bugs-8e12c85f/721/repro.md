# 버그 721: 부모 재개가 하위 작업의 직접 Stop을 해제함

기준: `a12e735cc`, OMO 5.1.188 / Senpi 2026.12.23-4.
아래 `packages/…` 줄 번호는 이 트리가 고정한 각 엔진의 원본 소스 기준입니다. 패치에서 바뀐 부분은 패치 파일의 줄 번호를 따로 적었습니다.

## 원인과 호출 경로

- 확인됨(코드): Senpi `packages/coding-agent/src/core/run-holds.ts:67-74,84-96`에서 `stamp()`는 `session_hold:<localSeq>`에 `{ localSeq }`만 남깁니다. 누가 눌렀는지는 따로 저장하지 않습니다. `inherit()`는 별도 `inherited_hold`에 `parentSessionId`, `runRef`, `highWater`를 저장합니다. 자식 원장의 번호를 부모에게 돌려줍니다.
- 확인됨(코드): `packages/coding-agent/src/core/engine-turn-hold.ts:23-25,72-92,189-233`에서 해당 기록을 `session-hold`의 추가·해제로 저장합니다. 추가에는 종류, 키, 데이터, 정지 번호, 시각이 있습니다. 작성자 필드는 없습니다. 재오픈은 기록을 순서대로 읽어 원장을 복원합니다.
- 확인됨(코드): 이전 `run-holds.js:69-81`의 후속 코드는 `run-holds.ts:118-129`의 `releaseInherited()`입니다. 부모와 정지 번호를 확인한 뒤 `localSeq <= childSeqCutoff`인 `session_hold`까지 `inherited_hold`와 함께 해제합니다. 관측한 번호는 해당 Stop을 누가 해제할 수 있는지를 말하지 않습니다.
- 확인됨(코드): 웹 Stop은 `web/app.js:3131` → `src/main.ts:869` → `Hub.interrupt()`(`src/hub.ts:4056`) → `Hub.stopSession()`(`:4167`)입니다. 등록 에이전트는 `src/engine/owned-execution.ts:28`에서 `interrupt { background: "session" }`을 보냅니다. `senpi/agent-isolation-t18.patch:24-27,350-360`의 `interruptRunningTurn()` → `holdForUserStop()`이 `stamp()`를 호출합니다. 등록 에이전트가 아닌 대화는 이 경로에서 일반 `abort`를 보내므로 직접 Stop을 기록한다고 볼 수 없습니다.
- 확인됨(코드): 엔진의 명시적 Stop은 TUI `packages/coding-agent/src/modes/interactive/interactive-mode.ts:8443` 또는 RPC `connection-handler.ts:1648-1709`의 `intent: "stop"`을 거칩니다. RPC는 그 의도에 대해 `interactive_user` 권한을 요구합니다. `AgentSession.stop()`(`packages/coding-agent/src/core/agent-session.ts:10865-10874`)도 `stamp()`를 호출한 다음 중단합니다. 일반 `abort()`는 이 표식을 찍지 않습니다.
- 확인됨(코드): 엔진 RPC `packages/coding-agent/src/modes/rpc/run-hold-commands.ts:12-21,37-57`은 `task_parent` 권한이 있는 요청을 `pauseForRun()`과 `resumeForRun()`으로 넘깁니다. `AgentSession.pauseForRun()`(`agent-session.ts:9733-9737`)은 Stop을 찍지 않고 부모 hold만 기록합니다.
- 확인됨(코드): 업데이트는 `src/omo/generations.ts:290-296`과 `senpi/update-background.patch:208-216,294-303,576-600`의 `handOffSession()` → `requestStepHandoff()`를 거칩니다. 이전 세션은 `host-drain`으로 자동 턴을 멈춥니다. 새 세션의 `_continueAfterHostRestart()`는 인계 표식을 읽습니다. 이 경로는 `RunHolds.releaseInherited()`의 Stop 선별 조건을 바꾸지 않습니다.

## 관련 패치와 표시

- 확인됨(코드): `senpi/resume-release-barrier.patch:9-18,43-83`(버그 459, 두 번째 Resume이 새 Stop을 놓침)는 `AgentSession.beginResume()`과 `EngineTurnHold`의 해제 장벽을 연결합니다. 먼저 시작한 해제가 정리된 뒤 사람의 다음 Resume이 새 Stop을 풀 수 있습니다. 부모의 `releaseInherited()`에는 이 장벽을 쓰지 않습니다.
- 확인됨(코드): `senpi/run-resume-repeat.patch:23-68,96-122`(버그 448, 늦은 자식 Resume을 부모가 거절로 해석함)는 부모 재시도의 영수증과 10초 응답을 추가합니다. 이미 관측한 직접 Stop의 일괄 해제는 그대로 둡니다. `otherHoldLive`가 참이면 새 턴을 시작하지 않습니다. 거짓이면 `host-drain` 등의 호스트 hold를 정리하고 재개할 수 있습니다.
- 확인됨(코드): `omo/run-resume-repeat.patch:69-134`는 인프로세스 및 RPC 자식에서 `otherHoldLive`와 늦게 붙는 `turnId`를 구분합니다. OMO `packages/senpi-task/src/manager/run-pause.ts:222-236`은 `otherHoldLive`면 자식 배정을 다시 대기 상태로 두고, 아니면 작업을 `unpause`한 뒤 턴을 추적합니다.
- 확인됨(코드): OMO `packages/omo-senpi/src/components/task/engine-run-pause.ts:184-188,201-213`과 `packages/senpi-task/src/pause/run-controller.ts:341-345`에서 부모는 `held_by_user` 상태를 받습니다. 엔진 쪽은 `AgentSession.pauseView`에 `kind`, `key`, 해당 시 `parentSessionId`를 제공하지만 작성자 필드는 없습니다(`agent-session.ts:9833-9851`).
- 확인됨(코드): `engine-turn-hold.ts:217-234`는 마지막 실질 hold가 없어질 때만 `session_resumed`를 보냅니다. RPC 상태도 이 이벤트를 hold 변경으로 처리합니다(`packages/coding-agent/src/modes/rpc/session-status.ts:246-254`). 엔진 TUI는 `interactive-mode.ts:6346-6349`에서 상태를 갱신합니다. `pause-footer.ts:10-16`은 직접 Stop이 남으면 일반 `Paused`를 표시하며, 누가 눌렀는지 표시하지 않습니다.
- 확인됨(코드): `omo/stop-session-work.patch:23-49,66-75,86-98`의 `stopSessionWork()`는 `session_stop`에서 소유 워크플로, 워크풀, 하위 작업을 취소합니다. 같은 취소 요청은 결과를 공유합니다. 이는 영구 취소이며, 한 자식의 `session_hold`를 `inherited_hold`와 함께 해제하는 코드가 아닙니다.

## 최소 수정 권고

- 추정(수정 미실행): `host/omo-check/source/senpi/person-stop-kept.patch`를 추가합니다. `host/omo-check/source/series.json:61-62`의 Senpi `run-resume-repeat` 바로 뒤에 둡니다. `packages/coding-agent/src/core/run-holds.ts`의 `RunHolds.releaseInherited()`만 고쳐 소유권 검증 후 `[INHERITED_KEY]`만 해제합니다. 남은 `session_hold`는 `otherHoldLive`로 알립니다. 쓰이지 않게 된 `localSeq()` 읽기 헬퍼만 제거합니다.
- 확인됨(코드): `session_hold:<localSeq>`와 `inherited_hold`가 이미 구분되므로 새 필드나 마이그레이션이 필요하지 않습니다. `childSeqCutoff` RPC 필드, 부모 ID·정지 번호 검증, `lastRelease` 재시도, 10초 응답, `host-drain` 후처리, 전체 취소는 유지합니다.
- 확인됨(코드): 사람의 Resume과 사람의 입력은 `AgentSession.beginResume()` / `_resumeOnce()`와 `_beginPersonInput()` / `_holdForRun()`에서 직접 Stop을 해제합니다(`agent-session.ts:7389-7409,7441-7459,9302-9377`). 부모의 hold는 이 경로가 해제하지 않습니다. `interrupted-run`과 같은 기존 호스트 복구 표식도 부모가 새로 해제하게 만들지 않습니다.
- 추정(대안): cutoff를 앞당기면 재오픈과 재시도에서 같은 잘못을 다시 만들 수 있습니다. `resumeForRun()`에서 먼저 거절하면 부모의 hold까지 남습니다. 게이트웨이에서 Stop을 다시 찍으면 자식이 이미 시작한 턴을 막을 수 없습니다. 셋 다 권고하지 않습니다.
- 추정(표시 후속): 엔진 TUI에서 사람의 Stop을 명시해야 한다면 `packages/coding-agent/src/modes/interactive/pause-footer.ts`의 `pauseFooterText()`에서 직접 Stop 키를 확인할 수 있습니다. 부모의 기존 `held_by_user` 계약은 재사용합니다. 모든 `otherHoldLive`가 사람의 Stop이라고 표시하면 안 됩니다. 이 값에는 다른 hold도 포함됩니다.

## 메시지 묶음 작업 7a5c98a4

- 확인됨(코드): `src/hub.ts:3766,3827,3901`의 `Hub.prompt()`와 `:2557,2605-2620`의 `Hub.reconcileMainUsers()`는 권고 패치에서 건드리지 않습니다. 후자는 `resume_queued_input`의 발행 지점입니다.
- 확인됨(코드): `packages/agent/src/agent-loop.ts`, `packages/agent/src/agent.ts`, `packages/coding-agent/src/core/agent-session.ts`, RPC `rpc-session-command-types.ts:32`와 `connection-handler.ts:1538`, Anthropic 구독 `session-turn-attempt.ts`에도 수정이 필요 없습니다. 사람의 새 메시지 검사는 `AgentSession.prompt()`가 더 이상 해제하지 않는 회귀를 검출해야 합니다.

## session_hold를 기록하는 곳 (수정 작업에서 확인)

기준: 모든 우리 패치를 순서대로 얹은 Senpi 소스(`series.json` 72개, 이 수정 포함). 줄 번호는 그 소스 기준입니다.
질문: 부모의 run Resume이 풀어 주기를 기대하는 자동 Stop이 있는가. 결론: 없습니다(확인됨, 코드 흐름). 그래서 두 종류를 나누는 표식은 필요하지 않습니다.

| 기록하는 곳 | 부르는 곳 | 누가 | 부모 재개와의 관계 |
|---|---|---|---|
| `RunHolds.stamp()` (`core/run-holds.ts:66-73`), 키 `session_hold:<번호>` | 아래 두 곳뿐(전체 소스 검색, `_runHolds.stamp`는 2건) | | |
| `AgentSession.holdForUserStop()` (`core/agent-session.ts:7128-7132`) | `interruptRunningTurn()`의 `background: "session"` (`modes/rpc/session-control-actions-data.ts:78-83`) | 게이트웨이의 소유자 Stop: `Hub.stopSession(…, "owner")`(`src/hub.ts:4167-4176`)만 `"session"`을 보냅니다. 부르는 곳은 `Hub.interrupt()`(`src/hub.ts:4079,4097,4098`, 웹 Stop)와 Stop이 프롬프트 전송 중에 눌린 경우(`src/hub.ts:3907-3910`) | 사람의 Stop |
| `AgentSession.stop()` (`core/agent-session.ts:12010-12019`) | RPC `abort`/`interrupt`의 `intent: "stop"`(`modes/rpc/connection-handler.ts:1831,1847,1859-1879`, `interactive_user` 권한 필요), 터미널 연결의 `abort`(`modes/interactive/session-control-rpc-commands.ts:235-245`, 같은 권한), TUI의 중단 키(`modes/interactive/interactive-mode.ts:4560,5055` → `8437-8443`) | 사람의 Stop | 사람의 Stop |
| `AgentSession._addInterruptedRunHold()` (`core/agent-session.ts:11094-11101`), 키 `interrupted-run` | 다시 연 세션의 끊긴 실행 표시(`:11109,11121`) | 호스트 복구(자동) | `localSeq`가 없어 수정 전에도 `releaseInherited()`가 풀지 않았습니다(옛 코드의 `?? Number.POSITIVE_INFINITY`). 풀리는 길은 `resume_session`의 `mode: "interrupted"`(`:10258` 부근)입니다. 수정으로 바뀌지 않습니다 |
| `EngineTurnHold.abandonRelease()` / `rejectInput()` (`core/engine-turn-hold.ts:312-323`) | 해제를 되돌릴 때 같은 키와 데이터로 다시 넣음 | 새 Stop이 아님 | 원래 기록의 종류를 그대로 둡니다 |

- 확인됨(코드): 정책 거절 묶음의 hold는 이름 주석과 달리 종류가 `blocked_by_history`입니다(`core/agent-session.ts:11084`, `core/policy-refusal-streak.ts:10-11`). `session_hold`가 아니므로 이 수정과 관계없습니다.
- 확인됨(코드): `update-background`의 `host-drain`과 `closing`은 `unattended` 종류입니다(`core/agent-session.ts`의 `addHold("unattended", …)`). `resumeForRun()`이 `otherHoldLive`가 거짓일 때만 `unattended`와 `host-drain`을 풉니다(`run-resume-repeat`). 이 수정은 `otherHoldLive`를 `session_hold`만으로 정하므로 그 길은 그대로입니다. 가드 "also one an update host gave up"이 이를 지킵니다.
- 확인됨(코드), 후속 검토 후보: `interrupt`의 `background: "session"`은 `intent: "stop"`이 없어도 `holdForUserStop()`에 닿고, 이 분기에는 `interactive_user` 확인이 없습니다(`modes/rpc/connection-handler.ts:1892-1903`). 지금 그것을 보내는 쪽은 게이트웨이의 소유자 Stop뿐이라 사람의 Stop입니다. OMO 작업 관리자 소스에는 `intent: "stop"`이나 `background: "session"`을 보내는 곳이 없습니다(`packages/senpi-task/src` 검색).

## 수정 결과 (person-stop-kept)

- 확인됨(코드): `RunHolds.releaseInherited()`(`core/run-holds.ts:117-129`)는 이제 `[INHERITED_KEY]`만 풉니다. `otherHoldLive`는 남은 `session_hold`가 하나라도 있으면 참입니다. 쓰이지 않게 된 `localSeq()`를 지웠습니다. `childSeqCutoff` 필드와 부모·정지 번호 검증, `lastRelease` 반복 답은 그대로입니다.
- 확인됨(코드): 부모 쪽. `resumeForRun()`은 `otherHoldLive`이면 턴을 시작하지 않고 바로 답합니다(`core/agent-session.ts`, `run-resume-repeat`). OMO `run-pause.ts:224-227`은 그 답에서 자식을 다시 대기(park)로 두고 `unpause`하지 않습니다. `engine-run-pause.ts:186-187,208-211`이 `held_by_user`로 바꾸고, `run-controller.ts:341-345`가 참가자 상태를 `held_by_user`로 기록합니다. 부모의 재개는 그 참가자에서 끝나며(오류도 재시도도 아님) 자식을 다시 시작하지 않습니다. OMO 쪽 동작은 `omo-run-resume-repeat` 가드(`otherHoldLive: true` → held, 시작 0회)가 지킵니다.
- 확인됨(코드): 게이트웨이 화면. 작업 카드는 `omo.task.updated`의 하위 작업 가운데 상태가 `pending`이나 `running`인 것만 셉니다(`src/work-watch.ts:1101-1110`). 이렇게 멈춘 자식은 OMO 기록에서 `paused`로 남으므로(`run-pause.ts:224-227`은 `unpause`하지 않음) 세지 않습니다. 그래서 카드는 "하위 작업을 기다림"이나 그 모델을 보이지 않고, 사람이 멈췄다는 표시도 없습니다. 게이트웨이 소스에는 `held_by_user`를 읽는 곳이 없습니다(`src/`, `web/` 검색 0건).
- 추정: OMO의 하위 작업 목록(task 도구의 목록)은 그 자식을 `paused`로 보입니다. 목록 출력은 이 작업에서 실행해 보지 않았습니다.
- 재현 기록과 다르게 정한 것: 가드의 `without` 엔진은 `run-resume-repeat`까지의 엔진입니다(이웃 가드와 같은 규칙). `update-background`가 그 엔진에 없어, 업데이트 인계가 들어간 세 경우는 `PATCH_GUARDS`에 넣지 않고 모든 패치를 얹은 엔진에서만 돌립니다. 첫 뮤테이션 실행(시드 1705447706)에서 `otherHoldLive` 줄의 변이 4개가 살아남았습니다. 확인됨(코드·실행): `resumeForRun()`이 해제 뒤 `isHeld()`를 다시 보므로, 남은 Stop은 어느 쪽이든 "held"로 답합니다. 그 값이 정하는 것은 자식의 `unattended`와 `host-drain`을 먼저 푸는지입니다. 열린 세션은 열 때 `host-drain`을 풀어서(`restart-contract.guards.ts:456,582`), 업데이트가 자식을 `requestStepHandoff()`로 세운 경우 두 가지를 가드에 더했습니다. Stop이 없으면 부모가 drain hold를 풀고, Stop이 있으면 Stop과 drain hold가 함께 남습니다. 그 뒤 7개 변이가 모두 잡혔습니다(시드 1628506159).

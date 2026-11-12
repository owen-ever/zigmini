# F2 코드 품질 리뷰 2차 (plan gate F2)

- 대상: `~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc`, 브랜치 `feat/agent-collaboration-292-5b22e7fc`, HEAD eb8c6305
- diff: `git diff origin/dev...HEAD -- src host web` (38개 파일, +5885/-114)
- 제외 범위: 294 소유 파일(`src/agent/tool-permissions.ts`, `src/agent/tool-delivery.ts`, `host/omo-bridge/agent-tool-*.ts`), 293 소유 `src/attachments/**`, Q-07(권한 보류 협업의 292-294 연결, 사용자 결정 대기)
- 방식: 읽기 전용으로 검토했습니다. 테스트와 heavy 명령은 실행하지 않았습니다. 수정된 경로만 정독했습니다(`src/hub.ts` 255, 663-760, 1600-1630, 2541-2559 / `src/store.ts` 1700-1730 / `src/decisions.ts` 210-225 / `web/agents.js` 1116 / `web/app.js` 5771-5795 / `web/decisions.js` 843-965). 새로 추가된 계약 테스트 본문은 보지 않았습니다.
- remove-ai-slops / programming 스킬: 이 세션에서는 불러올 수 없어서 문서화된 기준만 적용했습니다. 읽은 프로덕션 코드에서 불필요한 추상화나 untyped escape hatch는 찾지 못했습니다. 테스트 과적합 여부는 테스트를 보지 않았으므로 판정하지 않았습니다.

## 판정: APPROVE

1차 리뷰의 두 차단 사유는 모두 원인 지점에서 고쳐졌습니다. 새 코드에서도 CRITICAL이나 HIGH 결함은 찾지 못했습니다.

## 1차 blocker 확인

### blocker 1 (dispatch의 unhandled rejection): 해결됨 - CONFIRMED
- `src/hub.ts:745-760`: `.catch`가 더 이상 오류를 다시 던지지 않습니다.
  - 세대가 바뀐 경우, omo가 준비되지 않은 경우, `MaintenanceError`, `DISPATCH_NOT_READY`(`src/hub.ts:255`, `omo_not_ready`/`stale_open_session`/`session_rotating`/`omo_owner_not_ready`/`agent_busy`)는 `console.info`를 남기고 끝냅니다. 입력은 큐에 남아 다음 dispatch에서 다시 시도됩니다.
  - 그 밖의 오류는 `console.error`를 남기고 `agent.collaboration.blocked`(`dispatch_failed` 또는 store 오류 코드)를 emit합니다.
- `.finally` 안의 재dispatch 뒤에도 마지막 `.catch`(`:760`)가 붙어 있어서 flight promise는 reject되지 않습니다. 오류를 삼키지 않고 로그를 남기는지도 확인했습니다.

### blocker 2 (사용자 중지가 협업 실행을 정산하지 못함): 해결됨 - CONFIRMED
- 1차에서 권장한 (가)안대로 고쳤습니다. `interrupt`(`src/hub.ts:2541-2559`)는 현재 턴의 입력이 바인딩된 activation의 협업 입력인지 확인한 뒤, abort를 보내기 전에 `cancelStoppedAgentExecution`(`src/store.ts:1704-1714`)으로 cancel_requested를 기록합니다. 이 기록은 트랜잭션 안에서 revision을 검사하므로 경쟁 상황에서도 한쪽만 이깁니다.
- 정산 쪽(`src/hub.ts:1610-1613`)의 `cancelInterrupted`는 이 cancel 기록이나 `agentReplyWithoutExecution`(실행 요청이 없는 응답, `src/store.ts:1716-1720`)을 aborted 종료로 인정합니다. 그 뒤 `consumeMainInput` → `settleAgentActivation` → `finalizeCollaboration`이 한 번만 이어지고, `!activation.quiesced` 조건 때문에 두 번 정산되지 않습니다.

## 새 코드 검토

### web: 대상 권한 회수 뒤 열린 편집기 갱신 - 문제없음, CONFIRMED
- `web/agents.js:1116-1120`: 같은 agent이고 `definitionSha`가 바뀐 경우에만 동작합니다. 수정하지 않은 편집기는 `reload`, 수정 중인 편집기는 `changed`(편집 내용 유지, 경고 표시)입니다.
- `web/app.js:5778-5793`: 응답을 받은 뒤 `load` 토큰, 저장 중 여부, 편집기 id, dirty를 다시 확인하므로 늦게 온 응답이 편집 내용을 덮어쓰지 않습니다. catch는 오류 상태를 화면에 표시하므로 오류를 삼키지 않습니다.

### artifact 검토 카드 - 문제없음, CONFIRMED
- `src/decisions.ts:216-218`: hold가 `pending`일 때만 `answer`를 허용합니다. 일반 응답 경로는 여전히 거절하고, 답은 소유자 hold 라우트로만 받습니다.
- `web/decisions.js:929-936`: 화면에 보이는 revision과 매번 새로 만든 `submissionId`를 보냅니다.
- `web/decisions.js:944-963`: 200 응답이고 상태가 인정된 값일 때만 성공으로 표시합니다. 그 밖의 경우는 모두 거절 문장으로 바꾸므로 거짓 성공 표시가 없습니다.

## 발견 사항

### CRITICAL / HIGH
없습니다.

### MEDIUM
없습니다.

### LOW 1. 중지를 누른 시점에 omo가 준비되지 않았으면 cancel만 기록되고 abort는 보내지 않습니다 - GUESS
- 위치: `src/hub.ts:2554-2556`, `src/hub.ts:663-668`(`omoStatus !== "ready"`이면 `continue`)
- 문제: cancel은 기록되지만 이번 클릭으로는 실행이 멈추지 않습니다. 다만 재연결 뒤 cancel 경로나 정상 종료로 정산되므로 결과가 유실되지는 않습니다.
- 수정(선택): 건너뛴 경우 로그를 남기거나 abort RPC 실패를 호출자에게 알리십시오.

### LOW 2. 요청이 이미 종결 상태인데 activation이 아직 정산되지 않았을 때 중지하는 경우 - GUESS
- 위치: `src/store.ts:1711`(종결 상태 요청이면 null 반환) → 일반 abort → `src/hub.ts:1610-1613`
- 문제: 이 상태에서는 `cancelInterrupted`가 참이 되지 않습니다. 같은 activation이 실제로 이 상태에 머물 수 있는지는 확인하지 못했습니다. 머물 수 있다면 activation이 정산되지 않고 남을 수 있습니다.
- 수정(선택): 종결 상태 요청에 묶인 activation의 aborted 종료도 정산하도록 조건을 넓히고, 이를 테스트 하나로 고정하십시오.

### LOW 3 (1차 minor 5, 유지). 요청 목록 GET은 trusted만 확인합니다 - 수용 가능
- 위치: `src/agent/collaboration.ts:121-129`
- 판단: 계획서 116/120/402행의 trusted-listener 모델과 일치합니다. 목록은 읽기 전용 요약이고, 상태를 바꾸거나 바이트를 내보내는 cancel/download/review 경로는 owner 검사를 거칩니다. 의도된 설계로 보고 결함으로 판정하지 않습니다.

## 차단 사유
없습니다.

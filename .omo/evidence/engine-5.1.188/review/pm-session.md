# 패치 이식 위치 조사: 세션, 재시작, 권한 (pm-session)

- 맡은 패치 7개: settle-order, restart-contract, resume-release-barrier, required-question-safe-point, session-held-reopen, thinking-scope, agent-tool-authority
- 읽은 자료: `host/omo-check/patches/omo-5.1.79-<이름>.patch`, 같은 폴더의 `README.md`, `SCRATCH/maps/*.json`, `SCRATCH/dl/senpi-CHANGELOG-2026.12.23-4.md`, senpi-old(v2026.11.18-3), senpi-188(v2026.12.23-4)
- 방법: 옛 함수와 대상 함수를 줄 단위로 비교했습니다. 표의 줄 번호와 변화는 직접 열어 확인했습니다(확인됨). 시험은 돌리지 않았습니다.
- 표의 줄은 고칠 줄이거나, 새 코드를 넣을 자리의 기준 줄입니다. 한 행은 한 함수 또는 한 삽입 묶음입니다.
- 패치 판정은 행 판정 가운데 가장 손이 많이 가는 것을 따릅니다. 판정이 `그대로 옮김`이어도 타입 추가는 필요할 수 있습니다.
- 맡은 패치 가운데 `.d.ts`를 고치는 것은 agent-tool-authority뿐입니다. 따로 행을 두지 않고 해당 절에 적었습니다.
- 설치 파일 경로의 `senpi/`는 `@code-yeongyu/senpi/`, `senpi-codemode/`는 `@code-yeongyu/senpi-codemode/`입니다.

## settle-order

- 목적: RPC `agent_settled`를 확장 처리기 뒤에 보내, 늦은 처리기가 다음 입력의 연결을 지우지 않게 합니다 (README 794-798행).
- 패치 판정: 충돌 예상. 대상도 RPC 이벤트를 확장 처리기보다 먼저 보냅니다 (senpi-188:packages/coding-agent/src/core/agent-session.ts:4164). 흡수되지 않았습니다.
- 행 수: 모두 1. 그대로 옮김 0, 충돌 예상 1, 흡수 후보 0, 새로 써야 함 0

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `senpi/dist/core/agent-session.js` | `_emitAgentSettled` (emit 줄을 4182행 앞으로 옮김) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:3526` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:4164` | 확장 이벤트에 `deliveryDone`이 추가되고 finally에서 풀림. 순서는 여전히 RPC 먼저 | 충돌 예상 |

옮길 때 주의

- 확인됨: 4164행의 `_emit`을 지우고, 처리기 대기 블록이 끝난 뒤인 4182행 앞에 넣습니다. 4166행의 확장 이벤트 `agent_settled`는 남깁니다.
- 확인됨: `deliveryDone`은 finally(4188행)에서 풀립니다. 이 줄보다 뒤로 RPC 이벤트를 옮기지 않습니다.
- 확인됨: 새 `deliveryDone`은 config-reload 확장이 씁니다 (senpi-188:packages/coding-agent/src/core/extensions/builtin/config-reload/index.ts:571). 이벤트 순서와 별개이므로 인자를 보존합니다.
- 시험: 확장 처리기가 늦을 때 다음 입력의 연결이 유지되는지, 사람 입력이 처리기를 양보시킬 때 이벤트가 양보 뒤에 한 번만 나가는지 확인합니다.

## restart-contract

- 목적: 재시작 뒤 엔진이 세션을 스스로 다시 열거나 park 기록을 남기지 않게 합니다. 세대 인계 때의 park만 남깁니다 (README 800-809행).
- 패치 판정: 충돌 예상. upstream은 resident 기록과 정지 때의 park를 계속 씁니다 (senpi-188:packages/coding-agent/src/modes/rpc/session-router-residency.ts:130, senpi-188:packages/coding-agent/src/modes/rpc/session-router-close.ts:293). 할 일이 있는 세션은 여전히 스스로 다시 엽니다.
- 행 수: 모두 7. 그대로 옮김 3, 충돌 예상 4, 흡수 후보 0, 새로 써야 함 0

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `senpi/dist/modes/rpc/host-gc.js` | `gcEndpoint` (증거 읽기 앞에 park 확인) | `senpi-old:packages/coding-agent/src/modes/rpc/host-gc.ts:141` | `senpi-188:packages/coding-agent/src/modes/rpc/host-gc.ts:173` | `paths` 변수 분리, `keepDeadNamingSessions` 보존 조건과 `beforeStaleStop` 인자 추가 | 충돌 예상 |
| `senpi/dist/modes/rpc/host-gc.js` | 새 함수 `holdsHandoverParks` (`removeEndpoint` 앞) | `senpi-old:packages/coding-agent/src/modes/rpc/host-gc.ts:188` | `senpi-188:packages/coding-agent/src/modes/rpc/host-gc.ts:232` | `removeEndpoint` 본문 같음 | 그대로 옮김 |
| `senpi/dist/modes/rpc/host-handover-reopen.js` | `inheritedParks` (죽은 writer의 resident 기록 버리기) | `senpi-old:packages/coding-agent/src/modes/rpc/host-handover-reopen.ts:147` | `senpi-188:packages/coding-agent/src/modes/rpc/host-handover-reopen.ts:245` | 함수 같음 | 그대로 옮김 |
| `senpi/dist/modes/rpc/session-router-close.js` | `dispose` (drain일 때만 park 기록) | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-close.ts:251` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-close.ts:292` | `closeCause` 추가, 기록 호출에 `live` 인자 `true` 추가, finalizer 합류 추가 | 충돌 예상 |
| `senpi/dist/modes/rpc/session-router-open.js` | `reopenParked` (`keepParkedRecord` 전달) | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-open.ts:74` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-reopen.ts:22` | 새 파일로 이동. `wake`, `continued`, `unattached` 추가. 호출 경로가 세 곳으로 늘어남 | 충돌 예상 |
| `senpi/dist/modes/rpc/session-router-open.js` | `open` (park 정리를 reopenOne에 맡김) | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-open.ts:229` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-open.ts:221` | fork, retirement, 이전 세대 라우팅, 잠든 핸들 처리가 함수에 추가됨 | 충돌 예상 |
| `senpi/dist/modes/rpc/session-router-residency.js` | `syncRetainedRecord` (resident 기록 끄기) | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-residency.ts:72` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-residency.ts:129` | 함수 같음. 부르는 `recordRetainedSession`은 `live`, `listing` 기록으로 확장됨 | 그대로 옮김 |

옮길 때 주의

- 확인됨: 변경 기록 #7776, #7976, #8552에 따라 할 일이 없는 세션은 park로 남습니다. 판정은 senpi-188:packages/coding-agent/src/modes/rpc/host-handover-reopen.ts:294에 있습니다. 이 변화는 패치 목적의 일부만 덮으므로 흡수가 아닙니다.
- 확인됨: `reopenParked`는 재개 감시 외에 잠든 세션 깨우기(senpi-188:packages/coding-agent/src/modes/rpc/session-router-dormant.ts:242)와 이전 세대 전환(senpi-188:packages/coding-agent/src/modes/rpc/predecessor-switch.ts:55)도 부릅니다. 뒤의 두 경로에는 성공 뒤 park를 지우는 코드가 없습니다. `keepParkedRecord`를 늘 켜면 park가 남으므로, 재개 감시에서 부를 때만 켜는 인자가 필요합니다.
- 확인됨: park 기록은 이제 `list_sessions`에 `status: "open"`, `dormant: true` 행으로 나옵니다 (senpi-188:packages/coding-agent/src/modes/rpc/session-router-dormant.ts:216-228). 이 핸들로 명령을 보내면 세션이 깨어납니다. 게이트웨이가 이 행을 실행 중 세션으로 읽는지는 따로 확인해야 합니다.
- 확인됨: `HostGcKeptReason` 타입(senpi-188:packages/coding-agent/src/modes/rpc/host-gc.ts:60)에 `parked_sessions`를 더해야 합니다. `open`의 옵션 타입(senpi-188:packages/coding-agent/src/modes/rpc/session-router-open.ts:79)에도 `keepParkedRecord`를 더합니다. `dispose`의 기록 호출은 다섯째 인자 `true`를 보존합니다.
- 순서와 시험: rpc-port가 같은 `dispose`와 `open`을 먼저 고칩니다. 정지, 강제 종료, 세대 인계, 인계 중 다시 인계, 잠든 세션 깨우기 뒤의 park 기록을 각각 시험합니다.

## resume-release-barrier

- 목적: 앞선 Resume이 정리되는 동안 새 Stop이 생겨도, 두 번째 Resume이 그 정지를 풀게 합니다 (README 648-677행, 버그 459).
- 패치 판정: 충돌 예상. 대상의 `releaseAll`도 장벽이 올라가 있으면 바로 끝납니다 (senpi-188:packages/coding-agent/src/core/engine-turn-hold.ts:279). 정리 완료 신호는 없습니다.
- 행 수: 모두 7. 그대로 옮김 6, 충돌 예상 1, 흡수 후보 0, 새로 써야 함 0

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `senpi/dist/core/agent-session.js` | `beginResume` (장벽이 내려갈 때까지 대기) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:8045` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:9305` | 첫 줄이 조건문으로 바뀜. `interrupted`, `unlessStopped` 요청은 사람 입력으로 세지 않음 | 충돌 예상 |
| `senpi/dist/core/engine-turn-hold.js` | `EngineTurnHold` 필드 `barrierLowered` | `senpi-old:packages/coding-agent/src/core/engine-turn-hold.ts:56` | `senpi-188:packages/coding-agent/src/core/engine-turn-hold.ts:62` | 필드 같음 | 그대로 옮김 |
| `senpi/dist/core/engine-turn-hold.js` | `releaseAll` (신호 만들기) | `senpi-old:packages/coding-agent/src/core/engine-turn-hold.ts:267` | `senpi-188:packages/coding-agent/src/core/engine-turn-hold.ts:282` | 함수 같음 | 그대로 옮김 |
| `senpi/dist/core/engine-turn-hold.js` | 새 메서드 `releaseSettled`, `lowerBarrier` (`releaseAll` 끝 바로 뒤) | `senpi-old:packages/coding-agent/src/core/engine-turn-hold.ts:276` | `senpi-188:packages/coding-agent/src/core/engine-turn-hold.ts:291` | 앞뒤 메서드 같음 | 그대로 옮김 |
| `senpi/dist/core/engine-turn-hold.js` | `abandonRelease` | `senpi-old:packages/coding-agent/src/core/engine-turn-hold.ts:280` | `senpi-188:packages/coding-agent/src/core/engine-turn-hold.ts:295` | 함수 같음 | 그대로 옮김 |
| `senpi/dist/core/engine-turn-hold.js` | `rejectInput` | `senpi-old:packages/coding-agent/src/core/engine-turn-hold.ts:287` | `senpi-188:packages/coding-agent/src/core/engine-turn-hold.ts:302` | 함수 같음 | 그대로 옮김 |
| `senpi/dist/core/engine-turn-hold.js` | `finish` | `senpi-old:packages/coding-agent/src/core/engine-turn-hold.ts:310` | `senpi-188:packages/coding-agent/src/core/engine-turn-hold.ts:325` | 함수 같음 | 그대로 옮김 |

옮길 때 주의

- 확인됨: `unlessStopped` 요청은 장벽이 올라가 있으면 `not_paused`로 답합니다 (senpi-188:packages/coding-agent/src/core/agent-session.ts:9377). 대기를 모든 요청에 넣으면 이 새 계약이 바뀝니다.
- 추정: 9305행과 같은 조건, 곧 사람이 보낸 Resume에만 대기를 넣는 것이 안전합니다. 옮길 때 요청 종류별로 결정해야 합니다.
- 확인됨: 장벽을 내리는 곳은 옛 소스와 같이 세 곳입니다 (295, 302, 325행). 세 곳 모두 `lowerBarrier`를 써야 합니다. 하나라도 빠지면 대기가 끝나지 않습니다.
- 순서: W704의 run-resume-repeat도 재개 요청을 다룹니다. 두 패치의 재개 응답 시험을 함께 돌립니다.
- 시험: 버그 459 순서, 정리 뒤의 두 번째 Resume, 새 정지가 없는 일반 Resume, `unlessStopped` 요청을 확인합니다.

## required-question-safe-point

- 목적: 필수 질문을 기다리는 동안 무진행 제한을 멈추고, 그 상태의 세션도 세대 인계 때 안전하게 넘깁니다 (README 569-585행, 버그 511).
- 패치 판정: 충돌 예상. 질문 유무를 묻는 함수 하나만 겹칩니다. 제한 시간 멈춤은 `renew`(senpi-188:packages/coding-agent/src/core/turn-deadline.ts:183)에 없고, 질문 대기 중 인계는 `selectDrainVerdicts`(senpi-188:packages/coding-agent/src/modes/rpc/session-drain.ts:32)에 없습니다.
- 행 수: 모두 15. 그대로 옮김 8, 충돌 예상 6, 흡수 후보 1, 새로 써야 함 0

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `senpi/dist/core/extensions/builtin/ask-user/registry.js` | `hasPendingRequiredQuestion` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/ask-user/registry.ts:40` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/ask-user/registry.ts:48` | 같은 판정을 하는 `hasBlockingQuestion`이 생김 (senpi-188:packages/coding-agent/src/core/extensions/builtin/ask-user/registry.ts:48) | 흡수 후보 |
| `senpi/dist/core/extensions/builtin/ask-user/registry.js` | `requiredListeners`, `onRequiredQuestionChange` (모듈 상단) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/ask-user/registry.ts:26` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/ask-user/registry.ts:29` | 상단 선언 같음. 변경 알림은 upstream에 없음 | 그대로 옮김 |
| `senpi/dist/core/extensions/builtin/ask-user/registry.js` | `registerPendingQuestion` (등록과 해제 때 알림) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/ask-user/registry.ts:49` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/ask-user/registry.ts:57` | 함수 같음 | 그대로 옮김 |
| `senpi/dist/core/turn-deadline.js` | import 추가 (모듈 상단) | `senpi-old:packages/coding-agent/src/core/turn-deadline.ts:1` | `senpi-188:packages/coding-agent/src/core/turn-deadline.ts:1` | 상단 같음 | 그대로 옮김 |
| `senpi/dist/core/turn-deadline.js` | `AgentDeadlineTracker.arm` | `senpi-old:packages/coding-agent/src/core/turn-deadline.ts:156` | `senpi-188:packages/coding-agent/src/core/turn-deadline.ts:174` | 고치는 줄 사이에 `unsettledValue` 초기화가 추가됨 | 충돌 예상 |
| `senpi/dist/core/turn-deadline.js` | `AgentDeadlineTracker.renew` | `senpi-old:packages/coding-agent/src/core/turn-deadline.ts:167` | `senpi-188:packages/coding-agent/src/core/turn-deadline.ts:186` | 함수 같음 | 그대로 옮김 |
| `senpi/dist/core/turn-deadline.js` | `AgentDeadlineTracker.disarm` | `senpi-old:packages/coding-agent/src/core/turn-deadline.ts:173` | `senpi-188:packages/coding-agent/src/core/turn-deadline.ts:192` | 함수 같음 | 그대로 옮김 |
| `senpi/dist/core/turn-deadline.js` | `AgentDeadlineTracker.expire` | `senpi-old:packages/coding-agent/src/core/turn-deadline.ts:208` | `senpi-188:packages/coding-agent/src/core/turn-deadline.ts:230` | 고치는 블록 같음. 함수 끝에 강제 정리(`abandonTurnForDeadline`)가 추가됨 | 그대로 옮김 |
| `senpi/dist/modes/rpc/session-drain.js` | `selectDrainVerdicts` (`questionWaits` 반환, 반환형과 import 포함) | `senpi-old:packages/coding-agent/src/modes/rpc/session-drain.ts:31` | `senpi-188:packages/coding-agent/src/modes/rpc/session-drain.ts:32` | 폴더 확인이 `directoryRemoved` 인자로, 목록이 `sweepRows`로 바뀜 | 충돌 예상 |
| `senpi/dist/modes/rpc/session-drain.js` | `handoffBusy`를 `drainActivity`로 확장 | `senpi-old:packages/coding-agent/src/modes/rpc/session-drain.ts:48` | `senpi-188:packages/coding-agent/src/modes/rpc/session-drain.ts:49` | 본문 같음. `export`가 붙고 `session-drain-late-input.ts:42`가 참거짓 값으로 새로 씀 | 충돌 예상 |
| `senpi/dist/modes/rpc/session-router-close.js` | `abortForHostShutdownWithin` 내보내기 | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-close.ts:17` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-close.ts:20` | 함수 같음 | 그대로 옮김 |
| `senpi/dist/modes/rpc/session-router-occupancy.js` | import 추가 (모듈 상단) | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:3` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:3` | 고치는 import 줄 같음 | 그대로 옮김 |
| `senpi/dist/modes/rpc/session-router-occupancy.js` | `sweepDrain`의 park 호출 (대상은 `drainOnce`) | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:48` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:89` | 비동기 `drainOnce`로 분리됨. 판정 앞에 await가 있고 `refusedParks`, `opensInFlight` 조건이 추가됨 | 충돌 예상 |
| `senpi/dist/modes/rpc/session-router-occupancy.js` | `parkForHandoff` (닫기 직전 재확인) | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:65` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:137` | `export` 제거, `sweepDrain`이 비동기로 바뀜. 진행 중 요청 판정은 `requestInFlight`로 넓어짐 | 충돌 예상 |
| `senpi/dist/modes/rpc/session-router-occupancy.js` | `evictIdleSession` (중단 기록 뒤 턴 종료) | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:141` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:258` | `parkRecordCompletable` 조건과 `live` 기록 인자가 추가되고 `export` 제거 | 충돌 예상 |

옮길 때 주의

- 확인됨: `DeadlineSessionOwner`(senpi-188:packages/coding-agent/src/core/turn-deadline.ts:108)에 `sessionId`가 없습니다. 패치가 이 값을 읽으므로 타입에 더해야 합니다. 구현인 `AgentSession`에는 이미 있습니다 (senpi-188:packages/coding-agent/src/core/agent-session.ts:6896).
- 확인됨: `handoffBusy`를 `session-drain-late-input.ts:42`도 씁니다. 문자열을 돌려주는 `drainActivity`로 바꿀 때 참거짓 함수 `handoffBusy`를 남기거나 이 호출을 함께 고칩니다.
- 확인됨: `parkForHandoff`의 재확인은 `activeRequests`만 보면 부족합니다. 대상은 응답 전 prompt도 `requestInFlight`(senpi-188:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:186)로 셉니다. `opensInFlight`와 `refusedParks` 규칙(75-77행)도 맞춰야 합니다.
- 확인됨: 질문 대기 중 보낸 메시지는 이제 그 질문의 답이 됩니다 (변경 기록 #8229). 추정: 인계 직전에 온 메시지가 질문을 끝내면 재확인이 park를 취소해야 합니다.
- 순서와 시험: `interruptRequiredQuestionsForHostShutdown`은 rpc-port가 만들므로 rpc-port를 먼저 옮깁니다. update-background와 command-keeper도 occupancy 파일을 고칩니다. 추정: 중단된 질문 세션은 인계 뒤 할 일이 있는 세션으로 판정됩니다. 질문이 한 번만 다시 나오는지 시험합니다.

## session-held-reopen

- 목적: 다른 실행 슬롯이 세션을 잡고 있을 때 재개 시도 횟수를 쓰지 않고 기다립니다 (README 541-567행, 버그 562).
- 패치 판정: 충돌 예상. 대상의 재개 감시는 여전히 `session_path_in_use`만 대기로 봅니다 (senpi-188:packages/coding-agent/src/modes/rpc/host-handover-reopen.ts:316). `session_held`는 `open_failed`로 바뀝니다 (senpi-188:packages/coding-agent/src/modes/rpc/multi-session-host.ts:251).
- 행 수: 모두 4. 그대로 옮김 3, 충돌 예상 1, 흡수 후보 0, 새로 써야 함 0

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `senpi/dist/modes/rpc/host-handover-reopen.js` | 새 `HELD_REFUSALS`, `parkedReopenRefusal` (`inheritedParks` 끝 바로 뒤) | `senpi-old:packages/coding-agent/src/modes/rpc/host-handover-reopen.ts:151` | `senpi-188:packages/coding-agent/src/modes/rpc/host-handover-reopen.ts:249` | 앞 함수 같음 | 그대로 옮김 |
| `senpi/dist/modes/rpc/host-handover-reopen.js` | `reopenOne` (`session_held`도 대기로 처리) | `senpi-old:packages/coding-agent/src/modes/rpc/host-handover-reopen.ts:194` | `senpi-188:packages/coding-agent/src/modes/rpc/host-handover-reopen.ts:316` | 독립 프로세스 보유 확인과 작업 유무 판정이 open 앞에 추가되고 인자가 객체로 묶임. 대기 조건은 그대로 `session_path_in_use`뿐 | 충돌 예상 |
| `senpi/dist/modes/rpc/multi-session-host.js` | import 두 줄 (모듈 상단, 대상 34행과 73행) | `senpi-old:packages/coding-agent/src/modes/rpc/multi-session-host.ts:32` | `senpi-188:packages/coding-agent/src/modes/rpc/multi-session-host.ts:34` | 두 import 모두 그대로 있음 | 그대로 옮김 |
| `senpi/dist/modes/rpc/multi-session-host.js` | `createHostCore`의 재개 콜백 | `senpi-old:packages/coding-agent/src/modes/rpc/multi-session-host.ts:229` | `senpi-188:packages/coding-agent/src/modes/rpc/multi-session-host.ts:249` | 콜백 본문 같음. 뒤의 옵션에 `onProgress`만 추가됨 | 그대로 옮김 |

옮길 때 주의

- 확인됨: 이전 세대 전환 경로는 `session_held`도 기다립니다 (senpi-188:packages/coding-agent/src/modes/rpc/predecessor-switch.ts:59). 재개 감시 경로에는 같은 처리가 없으므로 흡수 후보로 보지 않았습니다.
- 확인됨: 보유자 가운데 `host_instance`가 없는 프로세스가 있으면 재개하지 않고 park를 지웁니다 (senpi-188:packages/coding-agent/src/modes/rpc/host-handover-reopen.ts:285-290). 다른 호스트가 잡은 세션은 이 판정에서 빠집니다. 추정: 게이트웨이의 다른 슬롯은 호스트이므로 계속 대기 대상입니다. 실제 보유 기록에 `host_instance`가 있는지 시험해야 합니다.
- 확인됨: 할 일이 없다고 판정된 세션은 열기를 시도하지 않고 park로 남습니다 (senpi-188:packages/coding-agent/src/modes/rpc/host-handover-reopen.ts:294-297). 기존 시험이 쉬는 세션으로 40번 대기를 확인한다면 할 일이 있는 세션으로 바꿔야 합니다.
- 순서: restart-contract와 같은 `inheritedParks` 근처를 고칩니다. restart-contract를 먼저 옮깁니다. `RpcSessionRegistryError` import는 콜백에서만 쓰이므로 함께 지웁니다.

## thinking-scope

- 목적: 게이트웨이 세션의 추론 단계를 그 세션에만 두고, 이 맥의 다른 OMO와 공유하는 모델별 기억을 읽거나 쓰지 않습니다 (README 872-904행, 버그 369).
- 패치 판정: 충돌 예상. 대상의 모델 전환도 공유 기억을 읽습니다 (senpi-188:packages/coding-agent/src/core/agent-session.ts:12302). 세션 전용으로 막는 설정은 찾지 못했습니다.
- 행 수: 모두 10. 그대로 옮김 9, 충돌 예상 1, 흡수 후보 0, 새로 써야 함 0

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `senpi/dist/core/agent-session.js` | `AgentSession` 생성자 (`_scopedThinkingLevel`) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:1926` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:2239` | 고치는 자리 같음. 바로 앞에 `_grants`가 추가됨 | 그대로 옮김 |
| `senpi/dist/core/agent-session.js` | `_setThinkingLevel` | `senpi-old:packages/coding-agent/src/core/agent-session.ts:10192` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:12176` | 고치는 블록 같음. 뒤쪽 설정 갱신 메시지 추가 방식만 바뀜 | 그대로 옮김 |
| `senpi/dist/core/agent-session.js` | `_getThinkingForModelSwitch` | `senpi-old:packages/coding-agent/src/core/agent-session.ts:10311` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:12297` | `ephemeral` 인자가 `priority`(`fallback` 또는 `explicit`)로 바뀌고 명시 단계가 먼저 적용됨 | 충돌 예상 |
| `senpi/dist/core/sdk.js` | `createAgentSession` (설정 기본값을 먼저 적용) | `senpi-old:packages/coding-agent/src/core/sdk.ts:419` | `senpi-188:packages/coding-agent/src/core/sdk.ts:444` | 고치는 블록 같음 | 그대로 옮김 |
| `senpi/dist/core/settings-manager.js` | 새 메서드 `isThinkingSessionScoped` (`setDefaultThinkingLevel` 끝 바로 뒤) | `senpi-old:packages/coding-agent/src/core/settings-manager.ts:1673` | `senpi-188:packages/coding-agent/src/core/settings-manager.ts:1940` | 앞뒤 메서드 같음 | 그대로 옮김 |
| `senpi/dist/core/settings-manager.js` | `getAllModelThinkingLevels` | `senpi-old:packages/coding-agent/src/core/settings-manager.ts:1676` | `senpi-188:packages/coding-agent/src/core/settings-manager.ts:1943` | 함수 같음 | 그대로 옮김 |
| `senpi/dist/core/settings-manager.js` | `getModelThinkingLevel` | `senpi-old:packages/coding-agent/src/core/settings-manager.ts:1681` | `senpi-188:packages/coding-agent/src/core/settings-manager.ts:1948` | 함수 같음 | 그대로 옮김 |
| `senpi/dist/core/settings-manager.js` | `setModelThinkingLevel` | `senpi-old:packages/coding-agent/src/core/settings-manager.ts:1695` | `senpi-188:packages/coding-agent/src/core/settings-manager.ts:1962` | 함수 같음 | 그대로 옮김 |
| `senpi/dist/core/settings-manager.js` | `getModelLastOnThinkingLevel` | `senpi-old:packages/coding-agent/src/core/settings-manager.ts:1717` | `senpi-188:packages/coding-agent/src/core/settings-manager.ts:1984` | 함수 같음 | 그대로 옮김 |
| `senpi/dist/core/settings-manager.js` | `setModelLastOnThinkingLevel` | `senpi-old:packages/coding-agent/src/core/settings-manager.ts:1727` | `senpi-188:packages/coding-agent/src/core/settings-manager.ts:1994` | 함수 같음 | 그대로 옮김 |

옮길 때 주의

- 확인됨: `ephemeral` 인자가 `priority`로 바뀌었습니다. 세션 전용 후보 목록은 `priority` 분기 다음에 넣습니다. 명시 단계를 준 전환은 앞 분기가 이미 처리합니다.
- 확인됨: 이제 명시 단계 전환은 `explicit`을 넘깁니다 (senpi-188:packages/coding-agent/src/core/agent-session.ts:11784). 명시 단계가 없으면 후보 목록으로 내려오므로 `_scopedThinkingLevel`이 여전히 필요합니다.
- 확인됨: 세션 재개가 모델별 추론 단계를 되살리는 코드로 바뀌었습니다 (senpi-188:packages/coding-agent/src/core/sdk.ts:413-433, 변경 기록 #3839). 추정: 다른 모델로 재개하면 세션 단계 대신 설정 기본값이 쓰일 수 있습니다.
- 순서: fallback-restore가 `isThinkingSessionScoped`와 `_scopedThinkingLevel`을 씁니다. thinking-scope를 먼저 옮깁니다.
- 시험: 다른 세션의 단계 변경, 모델 전환, 대체 모델, 다른 모델로 재개한 세션을 각각 확인합니다.

## agent-tool-authority

- 목적: 등록 에이전트의 모든 도구 호출을 게이트웨이가 준 권한으로 먼저 확인하고, 보류한 호출을 한 번만 실행합니다 (README 906-991행).
- 패치 판정: 충돌 예상. 새 `persona.grants`는 문맥 파일, 스킬, 프롬프트, 메모리 권한입니다 (senpi-188:packages/coding-agent/src/core/session-grants.ts:9-19). 도구 호출별 보류와 실행 기록은 없으므로 흡수가 아닙니다.
- 행 수: 모두 12. 그대로 옮김 6, 충돌 예상 6, 흡수 후보 0, 새로 써야 함 0

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `senpi-codemode/src/tool/eval-tool.ts` | 새 `agentAuthorityGoverns`, `enforceAgentIsolation` (모듈 상단) | `senpi-old:packages/senpi-codemode/src/tool/eval-tool.ts:42` | `senpi-188:packages/senpi-codemode/src/tool/eval-tool.ts:43` | 앞뒤 선언 같음 | 그대로 옮김 |
| `senpi-codemode/src/tool/eval-tool.ts` | `createEvalTool`의 `execute` | `senpi-old:packages/senpi-codemode/src/tool/eval-tool.ts:91` | `senpi-188:packages/senpi-codemode/src/tool/eval-tool.ts:95` | `parseEvalRequest`에 `startedLanguages` 인자가 추가됨 | 충돌 예상 |
| `senpi/dist/core/agent-session.js` | import와 항목 이름 상수 (모듈 상단) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:16` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:16` | 고치는 자리 같음 | 그대로 옮김 |
| `senpi/dist/core/agent-session.js` | `preflightToolCall` (훅보다 먼저 권한 확인) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:2564` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:2935` | 훅이 없을 때 `emitToolCallReady`를 부르고 이벤트 객체를 먼저 만듦 | 충돌 예상 |
| `senpi/dist/core/agent-session.js` | 새 메서드 묶음: 권한 등록, 실행, 이어가기 (`preflightToolCall` 끝 바로 뒤) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:2586` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:2958` | 새 코드라 덮어쓰는 줄 없음 | 그대로 옮김 |
| `senpi/dist/core/agent-session.js` | `executeTool` (`agentToolOperationId` 전달, 대상은 `_runSessionTool`) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:5554` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:6609` | `executeTool`이 `_executeSessionTool`과 `_runSessionTool`로 나뉨. 호출자가 있는 중첩 호출 경로도 같은 함수를 지남 | 충돌 예상 |
| `senpi/dist/core/cursor-exec-bridge.js` | `executeTool`의 `beforeToolCall` | `senpi-old:packages/coding-agent/src/core/cursor-exec-bridge.ts:187` | `senpi-188:packages/coding-agent/src/core/cursor-exec-bridge.ts:191` | 고치는 블록 같음. `afterToolCall`만 결과를 돌려주게 바뀜 | 그대로 옮김 |
| `senpi/dist/core/extensions/builtin/permission-system/dispatch.js` | 외부 권한 등록부와 정책 함수 (모듈 상단) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:42` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | 새 코드라 덮어쓰는 줄 없음 | 그대로 옮김 |
| `senpi/dist/core/extensions/builtin/permission-system/dispatch.js` | `authorizeToolDispatch` (첫 확인과 마지막 확인) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:150` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:173` | 정책 판정 앞에 비동기 `prepare`와 중단 재확인이 추가됨. 마지막 확인은 같음 | 충돌 예상 |
| `senpi/dist/modes/rpc/connection-handler.js` | 기능 목록에 `agent_tool_authority` | `senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:1395` | `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:1509` | 목록에 다른 기능 이름이 추가됨. 고치는 줄 같음 | 그대로 옮김 |
| `senpi/dist/modes/rpc/connection-handler.js` | 새 `zgw.agent_tool_*` 명령 (`set_label` 뒤) | `senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:1980` | `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:2140` | 자리는 같음. 새 명령이 부르는 `handleClientInput`의 인자에 `preflights`가 추가됨 (1557행) | 충돌 예상 |
| `senpi/dist/modes/rpc/connection-handler.js` | `bash` 명령 (권한 확인) | `senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:1982` | `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:2142` | 맨 앞에 도구 없는 세션 거절이, 실행 앞에 폴더 확인이 추가됨 | 충돌 예상 |

옮길 때 주의

- 확인됨: `preflightToolCall`의 권한 확인은 2935행 앞에 둡니다. 그래야 훅이 없을 때의 새 `emitToolCallReady`(2944행)보다 먼저 거절합니다. `authorizeToolDispatch`에서도 새 `prepare`(176행)보다 먼저 확인합니다.
- 확인됨: 새 `zgw.agent_tool_resume`은 `handleClientInput`에 `preflights`도 넘겨야 합니다 (senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:1557). 추정: 빠뜨리면 응답 전 prompt를 세는 인계 보호를 받지 못합니다.
- 확인됨: 타입을 더할 곳은 `ExecuteToolOptions`(senpi-188:packages/coding-agent/src/core/extensions/types.ts:4088), `preflightToolCall` 옵션(senpi-188:packages/coding-agent/src/core/agent-session.ts:2897), RPC 명령 목록(senpi-188:packages/coding-agent/src/modes/rpc/rpc-session-command-types.ts:282)입니다.
- 확인됨: 분류되지 않은 명령은 연결 허용 판정에서 빠지는 경로가 있습니다 (senpi-188:packages/coding-agent/src/modes/rpc/session-command-router.ts:86). 명령 분류표(senpi-188:packages/coding-agent/src/modes/rpc/method-classes-schema-session.ts:244)에 `zgw.*`를 넣을지 정해야 합니다.
- 순서와 시험: agent-isolation 패치들이 이 패치의 함수를 쓰므로 먼저 옮깁니다. `types.d.ts` 변경은 senpi-188:packages/coding-agent/src/core/extensions/types.ts:4539 뒤에 씁니다. 직접 호출, 중첩 호출, MCP, Cursor, RPC `bash`의 거절을 모두 시험합니다.

## 요약 표

| 패치 | 설치 파일 수 | 블록 묶음 수 | 그대로 옮김 | 충돌 예상 | 흡수 후보 | 새로 써야 함 | 난이도(하/중/상) | 한 줄 이유 |
|---|---|---|---|---|---|---|---|---|
| settle-order | 1 | 1 | 0 | 1 | 0 | 0 | 하 | 고칠 곳이 한 함수이고 upstream 순서가 그대로 반대입니다. |
| restart-contract | 5 | 7 | 3 | 4 | 0 | 0 | 상 | 재개 경로가 새 파일과 세 호출 경로로 나뉘었고, park 기록을 읽는 곳이 늘었습니다. |
| resume-release-barrier | 2 | 7 | 6 | 1 | 0 | 0 | 중 | 장벽 코드는 같지만 Resume 요청 종류가 늘어 대기 조건을 다시 정해야 합니다. |
| required-question-safe-point | 5 | 15 | 8 | 6 | 1 | 0 | 상 | drain이 비동기로 바뀌었고 인계 전 재확인 조건을 새 요청 목록에 맞춰야 합니다. |
| session-held-reopen | 2 | 4 | 3 | 1 | 0 | 0 | 중 | 조건은 한 줄이지만 바로 앞에 새 보유자 판정과 작업 유무 판정이 들어왔습니다. |
| thinking-scope | 3 | 10 | 9 | 1 | 0 | 0 | 하 | 열 곳 가운데 아홉 곳이 같고, 모델 전환 함수의 인자만 맞추면 됩니다. |
| agent-tool-authority | 6 | 12 | 6 | 6 | 0 | 0 | 중 | 추가 코드가 대부분이지만 권한 확인 순서와 RPC 타입을 함께 맞춰야 합니다. |
| 합계 | 24 | 56 | 35 | 20 | 1 | 0 | | 설치 파일 수는 패치별 합이라 겹친 파일을 여러 번 셉니다. |

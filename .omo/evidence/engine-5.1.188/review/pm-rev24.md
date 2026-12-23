# 엔진 패치 옮길 자리 조사: 리비전 24 묶음

- 대상: senpi v2026.12.23-4 (OMO v5.1.188)
- 맡은 패치: `update-background`, `run-resume-repeat`(senpi 파일만, `omo-task.js`는 제외), `command-keeper`
- 본 자료: `W704/host/omo-check/patches/`의 패치 3개와 README 리비전 24 절, `senpi-old`, `senpi-188`, senpi git 비교, `omo-188`, `SCRATCH/dl/senpi-CHANGELOG-2026.12.23-4.md`, `GW/host/omo-check/patches/`의 앞선 패치
- 방법: 읽기만 했습니다. 빌드와 시험은 하지 않았습니다. 표의 줄 번호와 upstream 변화는 이번에 소스를 열어 확인했습니다(확인됨).
- 기준: 감싸는 함수가 바뀌었으면 고칠 줄이 같아도 `충돌 예상`으로 적고 그 사실을 표시했습니다. 새 함수나 새 항목은 넣을 자리를 적었습니다. `흡수 후보`는 시험으로 증명하기 전까지 후보입니다.
- 설치 파일은 모두 `@code-yeongyu/senpi/dist/` 아래에 있습니다. 표의 `terminal/`은 `core/extensions/builtin/terminal/`입니다. 세 패치에는 타입 선언 파일(.d.ts)이 없습니다.

## update-background

- 목적: 업데이트 때 진행 중인 세션이 턴 전체가 아니라 다음 단계 경계에서 새 엔진으로 옮겨 가게 합니다(README 리비전 24, 버그 704).
- 패치 판정: **충돌 예상**. upstream도 세션을 인계하지만 턴이 끝난 뒤에 넘깁니다. 드레인과 복원 재전송 두 곳은 새로 설계해야 합니다.
- 행 수: 그대로 옮김 12, 충돌 예상 13, 흡수 후보 0, 새로 써야 함 2 (모두 27)

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `core/agent-session-runtime.js` | `teardownCurrent()` | `senpi-old:packages/coding-agent/src/core/agent-session-runtime.ts:459` | `senpi-188:packages/coding-agent/src/core/agent-session-runtime.ts:538` | 고칠 줄은 같음. 뒤쪽의 폐기 세션 기록이 `_retiredSessions`로 바뀜 | 충돌 예상 |
| `core/agent-session-runtime.js` | `dispose()` | `senpi-old:packages/coding-agent/src/core/agent-session-runtime.ts:796` | `senpi-188:packages/coding-agent/src/core/agent-session-runtime.ts:891` | 바로 뒤의 종료 이벤트에 `closed`가 추가됨 | 충돌 예상 |
| `core/agent-session.js` | 대기 상수와 `stepHandoffNotice()` 새 함수 (`AgentSession` 앞) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:1494` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:1666` | 넣을 자리는 같음 | 그대로 옮김 |
| `core/agent-session.js` | 클래스 필드 (`_closing` 등) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:1804` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:2095` | 이웃한 필드가 같음 | 그대로 옮김 |
| `core/agent-session.js` | `agent.beforeToolCall` 콜백 | `senpi-old:packages/coding-agent/src/core/agent-session.ts:2495` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:2866` | 콜백 변화 없음 | 그대로 옮김 |
| `core/agent-session.js` | `_installAgentBoundaryHooks()`의 `finishTurn` | `senpi-old:packages/coding-agent/src/core/agent-session.ts:2800` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:3189` | 변화 없음 | 그대로 옮김 |
| `core/agent-session.js` | `_createToolContext()` | `senpi-old:packages/coding-agent/src/core/agent-session.ts:3314` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:3850` | 변화 없음 | 그대로 옮김 |
| `core/agent-session.js` | `_promptAgent()` (턴 시작 신호, 열기 응답 대기) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:3679` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:4364` | 실행 시작 표시가 `_beginAgentRun()`(4342줄에서 호출)으로 옮겨 가고 모델 전환 표시 기록이 추가됨 | 충돌 예상 |
| `core/agent-session.js` | `beginClose()`, `awaitOpenAnswer()`, `requestStepHandoff()` 등 새 메서드 (`_disconnectFromAgent()` 앞) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:5041` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:5913` | 앞 이웃 `_reconnectToAgent()`가 삭제됨. 호출하는 `abortForHostShutdown()`이 실행을 중단됨으로 기록함(6416줄) | 충돌 예상 |
| `core/agent-session.js` | `sendCustomMessage()` (거절, 턴 시작 막기) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:7687` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:8812` | 고칠 두 자리(8775줄 뒤, 8812줄 뒤)는 같음. 사용자 중단 때 외부 전달을 남기는 조건이 추가됨 | 충돌 예상 |
| `core/agent-session.js` | `_deliverCustomMessage()` | `senpi-old:packages/coding-agent/src/core/agent-session.ts:7976` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:9153` | 풀린 알림의 거절 처리와 `wakeTurnClaim` 상태 관리가 추가됨 | 충돌 예상 |
| `terminal/restore-digest.js` | `isActionable()` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/restore-digest.ts:54` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/restore-digest.ts:54` | 변화 없음. 결과를 쓰는 전달 함수에는 새 안내문이 붙음 | 그대로 옮김 |
| `terminal/restore-digest.js` | `backgroundEntry()` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/restore-digest.ts:74` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/restore-digest.ts:74` | 변화 없음 | 그대로 옮김 |
| `core/lifecycle-session-binding.js` | `recover()`의 보관 메시지 재전송 (대상은 `replayPending()`) | `senpi-old:packages/coding-agent/src/core/lifecycle-session-binding.ts:291` | `senpi-188:packages/coding-agent/src/core/lifecycle-session-binding.ts:395` | 차례대로 보내던 반복문이 새 함수로 분리됨. 병렬 전송, 외부 전달 처리, 실패 뒤 재시도가 들어감 | 새로 써야 함 |
| `modes/rpc/host-capabilities.js` | 기능 목록을 만드는 함수 | `senpi-old:packages/coding-agent/src/modes/rpc/host-capabilities.ts:206` | `senpi-188:packages/coding-agent/src/modes/rpc/host-capabilities.ts:281` | 넣을 자리는 같음. 목록에 새 기능이 여러 개 추가됨 | 충돌 예상 |
| `modes/rpc/method-classes-schema-host.js` | 명령 형식 표 (`unload_session` 앞) | `senpi-old:packages/coding-agent/src/modes/rpc/method-classes-schema-host.ts:122` | `senpi-188:packages/coding-agent/src/modes/rpc/method-classes-schema-host.ts:146` | 표에 한 항목을 넣는 자리는 같음 | 그대로 옮김 |
| `modes/rpc/method-classes.js` | 명령 권한 표 (`unload_session` 뒤) | `senpi-old:packages/coding-agent/src/modes/rpc/method-classes.ts:252` | `senpi-188:packages/coding-agent/src/modes/rpc/method-classes.ts:283` | 표에 한 항목을 넣는 자리는 같음 | 그대로 옮김 |
| `modes/rpc/session-drain.js` | `handoffBusy()` (앞선 패치에서는 `drainActivity()`) | `senpi-old:packages/coding-agent/src/modes/rpc/session-drain.ts:48` | `senpi-188:packages/coding-agent/src/modes/rpc/session-drain.ts:49` | 본문은 같고 외부로 공개됨 | 그대로 옮김 |
| `modes/rpc/session-registry.js` | `sessionHandle()` 새 함수 (클래스 앞) | `senpi-old:packages/coding-agent/src/modes/rpc/session-registry.ts:37` | `senpi-188:packages/coding-agent/src/modes/rpc/session-registry.ts:43` | 넣을 자리는 같음 | 그대로 옮김 |
| `modes/rpc/session-registry.js` | 핸들 발급 (대상은 `reserveHandle()`) | `senpi-old:packages/coding-agent/src/modes/rpc/session-registry.ts:154` | `senpi-188:packages/coding-agent/src/modes/rpc/session-registry.ts:117` | 발급이 한 메서드로 모였고 잠든 세션과 이전 세대 경로도 이 메서드를 씀 | 충돌 예상 |
| `modes/rpc/worker-session-registry.js` | 핸들 발급 (대상은 `reserveHandle()`) | `senpi-old:packages/coding-agent/src/modes/rpc/worker-session-registry.ts:80` | `senpi-188:packages/coding-agent/src/modes/rpc/worker-session-registry.ts:68` | 위와 같이 한 메서드로 모임 | 충돌 예상 |
| `modes/rpc/session-router-occupancy.js` | `sweepDrain()`의 단계 인계 요청 (대상은 `drainOnce()`) | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:46` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:87` | 비동기 함수로 분리됨. 우리가 지운 보류가 모든 세션을 보류하는 `holdDrainedTurns()`로 바뀜 | 새로 써야 함 |
| `modes/rpc/session-router-occupancy.js` | `handOffSession()` 새 함수 (`drainOnce()` 끝 뒤) | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:58` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:102` | 넣을 자리는 같은 구조임 | 그대로 옮김 |
| `modes/rpc/session-router-occupancy.js` | `parkForHandoff()` | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:65` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:137` | 마지막 `sweepDrain()` 호출이 비동기로 바뀜 | 충돌 예상 |
| `modes/rpc/session-router-occupancy.js` | `evictIdleSession()`의 인계 알림 | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:178` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:299` | 고칠 줄은 같음. 인계 기록에 실행 중 표시가 추가되고 끝의 `forgetSession()` 호출이 빠짐 | 충돌 예상 |
| `modes/rpc/session-router-open.js` | `open()` (열기 응답 신호) | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-open.ts:140` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-open.ts:173` | 포크, 은퇴 확인, 이전 세대 경로 재시도가 추가됨. `finally`가 이미 있음(294줄) | 충돌 예상 |
| `modes/rpc/session-router-routing.js` | 호스트 명령 분기 (`move_session` 앞) | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-routing.ts:154` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-routing.ts:194` | 넣을 줄은 같음. 은퇴와 잠든 세션 처리가 함수에 추가됨 | 충돌 예상 |

upstream의 같은 목적 기능(확인됨):

- 단계 인계: 없습니다. 드레인은 자동 턴만 보류하고 실행 중인 턴이 끝나야 세션을 넘깁니다(`senpi-188:packages/coding-agent/src/modes/rpc/session-drain-hold.ts:8`). `finishTurn`에도 인계 조건이 없습니다.
- 한 세션만 먼저 옮기기: 같은 기능은 없습니다. 비슷한 `unload_session { graceful: true }`도 실행 중인 턴이 끝나기를 기다립니다(`senpi-188:packages/coding-agent/src/modes/rpc/session-graceful-close.ts:6`).
- 인계 뒤 이어 가기: 있습니다. 새 호스트가 이어받은 세션이면 재시작 보류를 풀고 계속합니다(`senpi-188:packages/coding-agent/src/core/agent-session.ts:9688`). 이 기능은 우리 알림 방식의 일부를 대신할 수 있습니다(추정).
- 호스트 이름이 든 핸들: 없습니다. 핸들은 여전히 `rpc-<번호>`입니다. 대신 새 호스트가 이전 호스트의 세션에 자기 핸들을 주고 명령을 전달합니다(`senpi-188:packages/coding-agent/src/modes/rpc/predecessor-route-table.ts:42`). 게이트웨이가 두 호스트에 따로 연결하면 번호 충돌은 남습니다(추정).

옮길 때 주의:

- 드레인을 먼저 설계해야 합니다. `holdDrainedTurns()`를 지우면 upstream의 이어 가기 조건도 함께 사라집니다. 그 조건은 이 보류를 계획된 인계의 표시로 씁니다(`senpi-188:packages/coding-agent/src/core/host-restart-continuation.ts:124`). 보류와 단계 인계 중 무엇이 다음 턴을 시작할지 하나로 정해야 합니다.
- 10분 한도로 단계를 끊으면 대상 엔진은 그 실행을 중단됨으로 기록합니다. 다음 엔진에서 `zgw:engine-handoff` 알림이 `requiresHumanContinuation` 검사에 막힐 수 있습니다(추정, `senpi-188:packages/coding-agent/src/core/agent-session.ts:4339`). `update-step-handoff` 시험에 이 경우가 필요합니다.
- 복원 요약에는 이제 명령을 다시 시작하지 말고 사용자를 기다리라는 문구가 붙습니다(`senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/restore-digest.ts:146`). 우리 알림은 일을 계속하라고 합니다. 두 문구가 함께 가지 않게 정해야 합니다.
- 핸들 모양은 `reserveHandle()` 두 곳만 고치면 됩니다. 다만 OMO에는 `rpc-<숫자>`만 인정하는 새 검사가 있습니다(`omo-188:packages/thread-address-core/src/parse.ts:8`). 목록에 없는 우리 핸들은 다른 기기 주소에서 거절될 수 있습니다(추정).
- 앞선 `required-question-safe-point`, `restart-contract`, `rpc-port`, `agent-isolation-t02`를 먼저 옮겨야 합니다. TypeScript에서는 명령과 응답 타입, 효과 표(`senpi-188:packages/coding-agent/src/modes/rpc/method-effects.ts:96`), `senpi-188:packages/coding-agent/src/core/work-obligations.ts:25`의 거절 이유 `session_closing`도 추가해야 합니다.

## run-resume-repeat

- 목적: 부모가 멈춘 자식에게 같은 재개를 다시 요청하면 같은 답을 주고, 답을 10초 안에 보냅니다(README 리비전 24, 버그 448).
- 패치 판정: **충돌 예상**. 재개 답은 upstream에 없어 옮겨야 합니다. 늦은 중단 표시가 다음 실행에 남는 문제만 upstream이 고쳤습니다.
- 행 수: 그대로 옮김 3, 충돌 예상 1, 흡수 후보 1, 새로 써야 함 0 (모두 5)

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `core/agent-abort-provenance.js` | `join()` | `senpi-old:packages/coding-agent/src/core/agent-abort-provenance.ts:38` | `senpi-188:packages/coding-agent/src/core/agent-abort-provenance.ts:41` | 늦은 중단에 표시를 달고 `closeAgentEndBoundary()`가 `senpi-188:packages/coding-agent/src/core/agent-abort-provenance.ts:104`에서 지움(senpi#5870) | 흡수 후보 |
| `core/agent-session.js` | `RUN_RESUME_ANSWER_MS` 상수 (`AgentSession` 앞) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:1494` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:1666` | 넣을 자리는 같음 | 그대로 옮김 |
| `core/agent-session.js` | `resumeForRun()` | `senpi-old:packages/coding-agent/src/core/agent-session.ts:8368` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:9751` | 함수 변화 없음 | 그대로 옮김 |
| `core/run-holds.js` | `releaseInherited()` | `senpi-old:packages/coding-agent/src/core/run-holds.ts:102` | `senpi-188:packages/coding-agent/src/core/run-holds.ts:123` | 거절 판단이 공용 `refusal()`로 분리됨 | 충돌 예상 |
| `core/run-holds.js` | `_repeatedRelease()` 새 메서드 (`releaseInherited()` 뒤) | `senpi-old:packages/coding-agent/src/core/run-holds.ts:109` | `senpi-188:packages/coding-agent/src/core/run-holds.ts:129` | 넣을 자리는 같음 | 그대로 옮김 |

upstream의 같은 목적 기능(확인됨):

- 반복 재개 답: 없습니다. 보류가 이미 풀렸으면 대상도 `not_held`로 거절합니다(`senpi-188:packages/coding-agent/src/core/run-holds.ts:101`).
- 시간 안의 답: 없습니다. 대상도 재개 턴이 시작되기를 기다린 뒤 답합니다(`senpi-188:packages/coding-agent/src/core/agent-session.ts:9753`).
- 중단 표시 정리: 있습니다. 경계가 닫힐 때 늦은 중단의 출처를 지웁니다.

옮길 때 주의:

- 반복 답은 `releaseInherited()` 안에서만 처리해야 합니다. `refusal()`은 새 `cancelInherited()`도 쓰므로 여기에 넣으면 취소가 재개 성공으로 답할 수 있습니다.
- 취소 뒤에 예전 재개 요청이 다시 오면 무엇을 답할지 정해야 합니다. 취소 때 `lastRelease`를 지우는 방법을 권합니다.
- `join()` 패치는 바로 빼지 말아야 합니다. 멈춘 자식이 정상 종료한 뒤 `interrupted`로 기록되지 않는지 `handoff-paused-child` 시험으로 먼저 확인합니다.
- `agent-session.js`의 상수 자리는 `update-background`가 넣은 코드 바로 뒤입니다. 그 패치를 먼저 옮깁니다.
- `omo-task.js`는 이 보고서에서 다루지 않았습니다. 턴 번호 없는 답을 재개로 받는 부모 쪽 변경과 함께 내보내야 합니다.

## command-keeper

- 목적: 엔진이 바뀌어도 실행 중인 셸 명령이 별도 프로세스에서 계속 돌고, 새 엔진이 다시 붙게 합니다(README 리비전 24, 버그 704).
- 패치 판정: **충돌 예상**. upstream에 같은 기능이 없고, 명령 시작과 터미널 관리 함수가 크게 바뀌었습니다.
- 행 수: 그대로 옮김 5, 충돌 예상 11, 흡수 후보 0, 새로 써야 함 0 (모두 16)

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `core/agent-session-runtime.js` | `dispose()`의 종료 이벤트 | `senpi-old:packages/coding-agent/src/core/agent-session-runtime.ts:798` | `senpi-188:packages/coding-agent/src/core/agent-session-runtime.ts:893` | 같은 객체에 `closed`가 추가됨 | 충돌 예상 |
| `terminal/extension.js` | `session_shutdown` 처리 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/extension.ts:307` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/extension.ts:338` | 고칠 줄은 같음. 정상 닫기는 복원 기록을 비움 | 충돌 예상 |
| `terminal/manager.js` | `startKept()` 새 함수와 import | `senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/manager.ts:4` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/manager.ts:5` | 넣을 자리는 같음 | 그대로 옮김 |
| `terminal/manager.js` | `create()` (대상은 `spawn()`) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/manager.ts:76` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/manager.ts:104` | 함수가 둘로 나뉘고 종료 중 시작 거절과 부팅 시각 인자가 추가됨 | 충돌 예상 |
| `terminal/manager.js` | `attach()`, `leave()` 새 메서드 (`spawn()` 뒤) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/manager.ts:94` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/manager.ts:122` | 부르는 생성자의 인자가 바뀌고 진행 중 시작 목록이 생김 | 충돌 예상 |
| `terminal/restore-session.js` | `startPersistence()`의 `own()` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/restore-session.ts:144` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/restore-session.ts:169` | 복원 호출은 같음. 기록 실패 알림과 결정 정리가 추가됨 | 충돌 예상 |
| `terminal/restore.js` | `restoreTerminalState()`의 배경 명령 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/restore.ts:193` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/restore.ts:172` | 변화 없음 | 그대로 옮김 |
| `terminal/runtime-session.js` | `constructor` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/runtime-session.ts:69` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/runtime-session.ts:86` | 셋째 인자가 `bootAtMs`가 되고 `TerminalSession`에 둘째 인자가 생김 | 충돌 예상 |
| `terminal/runtime-session.js` | `identity()` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/runtime-session.ts:130` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/runtime-session.ts:154` | 고칠 줄은 같음. 바로 앞의 부팅 시각이 저장값으로 바뀜 | 충돌 예상 |
| `terminal/session-bundle.js` | `handOver()` 새 메서드 (`teardown()` 앞) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/session-bundle.ts:148` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/session-bundle.ts:166` | 넣을 자리는 같음 | 그대로 옮김 |
| `terminal/terminal-manifest-parse.js` | `runtimeIdentity()` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/terminal-manifest-parse.ts:105` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/terminal-manifest-parse.ts:105` | 파일 변화 없음 | 그대로 옮김 |
| `terminal/tools/spawn.js` | `spawnCommandSession()` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/tools/spawn.ts:42` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/tools/spawn.ts:68` | 명령이 시작 신호 줄을 받은 뒤에만 실행됨 | 충돌 예상 |
| `core/session-spawn-attestation.js` | `attestSessionSpawn()` | `senpi-old:packages/coding-agent/src/core/session-spawn-attestation.ts:95` | `senpi-188:packages/coding-agent/src/core/session-spawn-attestation.ts:97` | 고칠 줄은 같음. 시작과 종료를 알리는 관찰 호출이 추가됨 | 충돌 예상 |
| `core/session-spawn-attestation.js` | `writeRecord()` | `senpi-old:packages/coding-agent/src/core/session-spawn-attestation.ts:115` | `senpi-188:packages/coding-agent/src/core/session-spawn-attestation.ts:124` | 변화 없음 | 그대로 옮김 |
| `modes/rpc/session-router-close.js` | `dispose()` | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-close.ts:250` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-close.ts:291` | 바로 앞에 `closeCause` 기록이 추가되고 끝에서 남은 종료 작업을 기다림 | 충돌 예상 |
| `modes/rpc/session-router-occupancy.js` | `evictIdleSession()`의 종료 권한 획득 뒤 | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:141` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:258` | 고칠 줄은 같음. 앞에 기록 완성 검사가 추가됨 | 충돌 예상 |

upstream의 같은 목적 기능(확인됨):

- 엔진보다 오래 사는 셸 명령: 없습니다. 세션 묶음을 정리하면 터미널 관리자를 닫습니다(`senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/session-bundle.ts:191`). 관리자는 등록된 명령을 모두 끝냅니다(`senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/manager.ts:183`).
- 기기 터미널: 목적이 다릅니다. 세션에 속하지 않는 터미널이 돌면 이전 호스트가 끝나지 않고 기다립니다(`senpi-188:packages/coding-agent/src/modes/rpc/session-router-occupancy.ts:93`). 명령을 새 엔진으로 옮기지는 않습니다.

옮길 때 주의:

- 시작 신호 줄은 보관 프로세스의 터미널에도 전달되어야 합니다. 새 엔진이 다시 붙어 지난 출력을 받을 때 그 줄이 그대로 보일 수 있습니다(추정). 지우는 필터가 시작한 엔진에만 있기 때문입니다(`senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/runtime-session.ts:77`).
- `kept`는 `bootAtMs` 뒤의 넷째 인자로 옮겨야 합니다. 보관 명령에서도 upstream의 `onTreeKillFallback`을 넘겨야 합니다.
- `attach()`는 `spawn()`의 종료 중 거절과 진행 목록을 함께 써야 합니다. 그렇지 않으면 정리 중에 붙은 명령이 남을 수 있습니다(추정).
- 종료 이벤트 타입에 `handoff`를 추가해야 합니다(`senpi-188:packages/coding-agent/src/core/extensions/types.ts:1776`). `closed`는 정상 닫기이고 `handoff`는 인계이므로 섞지 않습니다. `SessionSpawnStoreOptions`에는 `hostPid`가 필요합니다.
- `update-background`, `agent-isolation-t07`, `agent-isolation-t13`, `restart-contract`, `required-question-safe-point`를 먼저 옮깁니다. `update-command-keeper` 시험으로 명령 번호, 이어진 출력, 종료 알림, 세션 증명을 확인해야 합니다.

## 요약 표

| 패치 | 설치 파일 수 | 블록 묶음 수 | 그대로 옮김 | 충돌 예상 | 흡수 후보 | 새로 써야 함 | 난이도(하/중/상) | 한 줄 이유 |
|---|---|---|---|---|---|---|---|---|
| `update-background` | 13 | 27 | 12 | 13 | 0 | 2 | 상 | upstream의 턴 단위 인계와 자동 재개가 우리 단계 인계와 겹쳐 드레인과 재전송을 다시 설계해야 함 |
| `run-resume-repeat` | 3 | 5 | 3 | 1 | 1 | 0 | 중 | 코드는 거의 그대로지만 새 취소 경로와 흡수 후보를 시험으로 확인해야 함 |
| `command-keeper` | 12 | 16 | 5 | 11 | 0 | 0 | 상 | 같은 기능이 없고 명령 시작 방식, 생성자, 종료 순서가 모두 바뀜 |

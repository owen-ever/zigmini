# 에이전트 격리 패치 t14·t17·t18·t19 이식 지도 (pm-iso-c)

작업 2beb4aee의 읽기 전용 검토 결과입니다. 대상은 senpi v2026.12.23-4(OMO v5.1.188)입니다.

- 맡은 패치: agent-isolation-t14, agent-isolation-t17, agent-isolation-t18, agent-isolation-t19. senpi와 senpi-codemode 파일만 봤습니다. omo-ai 파일(omo-task.js)은 범위 밖입니다.
- 쓴 자료: `GW/host/omo-check/patches/omo-5.1.79-agent-isolation-t1{4,7,8,9}.patch`, 같은 폴더 README.md(revision 15·16·18 절), `SCRATCH/maps/filemap.json`·`per-patch.json`, senpi-old·senpi-188 소스, `SCRATCH/src/senpi.git`의 v2026.11.18-3..v2026.12.23-4 diff, `SCRATCH/dl/senpi-CHANGELOG-2026.12.23-4.md`, 설치본 p79.
- 방법: hunk 문맥 줄을 옛 TS와 대상 TS에서 찾고, 감싸는 함수(탭 들여쓰기 기준 블록)를 정했습니다. 그 블록의 upstream diff를 봤습니다. 삽입 줄 앞뒤가 바뀌었으면 `충돌 예상`, 블록의 먼 곳만 바뀌었으면 `그대로 옮김`으로 했습니다.
- 표의 모든 대상 줄은 이 세션에서 직접 열어 이름 붙인 함수 안에 있는지 확인했습니다(확인됨). '우리 층'은 upstream에 없고 앞선 우리 패치가 만드는 코드입니다. 그 행의 대상 줄은 그 층이 붙는 자리(`senpi-188:...dispatch.ts:45`, `authorizers` 선언)이거나 파일 끝입니다.
- 판정 근거 중 표에 없는 설명(시험 결과 예상 등)은 `추정`입니다.

## agent-isolation-t14

- 목적: 등록 에이전트(관리 세션)가 연 task 자식 세션이 살아 있는 부모의 현재 권한·실행기·스킬 매니페스트·모델을 매번 물어 따르게 합니다(README revision 15 절, 패치 안 todo 14 주석).
- 패치 판정: **충돌 예상**. 대부분 우리 권한 층(agent-tool-authority·t02·t05·t07·t09·t13이 만든 코드) 안이라 그대로 옮기지만, preflightToolCall·bootstrapRuntime·createRuntime 세 곳은 upstream이 바꿨습니다.
- 행 수: 그대로 옮김 15 · 충돌 예상 3 · 흡수 후보 0 · 새로 써야 함 0 (모두 18행, 설치 파일 4개)

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| dispatch.js | import 묶음(node:crypto·fs·net·os 추가) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:1` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:1` | upstream import 변화 없음 | 그대로 옮김 |
| dispatch.js | 외부 권한 등록 함수(agent-tool-authority 코드)에 agentAuthorityChanged 호출 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | upstream 원본에 없는 우리 층. authorizers 선언(188:45) 뒤 층은 그대로 | 그대로 옮김 |
| dispatch.js | restrictedExecutor(t07 코드): 부모 실행기 상속 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | 우리 층 안. upstream 무관 | 그대로 옮김 |
| dispatch.js | validLaunch 뒤 새 블록: 자식 상속 권한 층(+586줄) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | 우리 층 안. upstream 무관 | 그대로 옮김 |
| dispatch.js | assertAgentProviderModel(t09 코드) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | 우리 층 안. upstream 무관 | 그대로 옮김 |
| dispatch.js | prepareRequest 감싸기(agentRefresh 추가) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | 감싸는 model-runtime prepareRequest 시그니처 같음(188 model-runtime.ts:1109) | 그대로 옮김 |
| dispatch.js | 관리 정책 객체(AGENT_POLICY_SOURCE 스냅샷) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | 우리 층 안. upstream 무관 | 그대로 옮김 |
| dispatch.js | agentExecOwner(t13 코드): 자식은 부모 소유자 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | 우리 층 안. upstream 무관 | 그대로 옮김 |
| agent-session.js | import(randomUUID) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:16` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:16` | 변화 없음 | 그대로 옮김 |
| agent-session.js | AgentSession.constructor: 부모 권한 상속 | `senpi-old:packages/coding-agent/src/core/agent-session.ts:1936` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:2249` | constructor는 바뀌었으나 삽입 자리 앞뒤는 같음 | 그대로 옮김 |
| agent-session.js | AgentSession.preflightToolCall: 다른 프로세스 부모 확인 | `senpi-old:packages/coding-agent/src/core/agent-session.ts:2565` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:2943` | tool_call 이벤트를 먼저 만들고 emitToolCallReady를 부르게 바뀜 | 충돌 예상 |
| agent-session.js | preflightToolCall 뒤 우리 메서드(_agentSkillBinding·_agentToolCall·_checkAgentToolStart) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:2586` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:2958` | agent-tool-authority가 넣는 메서드 묶음. 붙는 자리 끝줄만 이동 | 그대로 옮김 |
| agent-session.js | AgentSession.dispose: 계보 해제 | `senpi-old:packages/coding-agent/src/core/agent-session.ts:5049` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:5962` | 바로 앞에 3줄 추가(_idleHolds 등). 삽입 줄은 그대로 | 그대로 옮김 |
| agent-session.js | AgentSession._expandSkillTokens: 부모 매니페스트(t05 코드 옆) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:7025` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:8127` | 함수 안 변화 없음 | 그대로 옮김 |
| bootstrap.js | import(agentInheritedFilesystemPolicy) | `senpi-old:packages/coding-agent/src/core/runtime/bootstrap.ts:15` | `senpi-188:packages/coding-agent/src/core/runtime/bootstrap.ts:17` | import 2줄 늘어 이동 | 그대로 옮김 |
| bootstrap.js | bootstrapRuntime: 부모 파일 정책 합성 | `senpi-old:packages/coding-agent/src/core/runtime/bootstrap.ts:59` | `senpi-188:packages/coding-agent/src/core/runtime/bootstrap.ts:63` | 정책 합성 바로 뒤에 filesystemPoliciesComposed 표시 추가(omo#15251) | 충돌 예상 |
| main.js | import(connectAgentChildAuthority) | `senpi-old:packages/coding-agent/src/main.ts:108` | `senpi-188:packages/coding-agent/src/main.ts:114` | import 목록 이동 | 그대로 옮김 |
| main.js | createCliRuntimeFactory의 createRuntime: 자식 권한 채널 연결 | `senpi-old:packages/coding-agent/src/main.ts:1108` | `senpi-188:packages/coding-agent/src/main.ts:1117` | 시작부에 persona 해석이 들어오고 launchProfile이 다시 계산됨. getEntries가 async가 됨 | 충돌 예상 |

옮길 때 주의
- 순서: agent-tool-authority, t02, t05, t07, t09, t13을 먼저 옮겨야 이 패치의 dispatch.ts 행이 붙을 자리가 생깁니다. upstream dispatch.ts에는 이 층이 없습니다(확인됨: senpi-188 dispatch.ts 200줄, externalAuthorities 0건).
- upstream dispatch.ts는 authorizer에 async `prepare`와 `decideDispatchPolicy`를 더했습니다(senpi-188 dispatch.ts:77, 176). 우리 층의 결정 경로가 이 준비 단계를 건너뛰지 않는지 시험으로 봐야 합니다.
- `SessionManager.getEntries()`가 async가 되었습니다(senpi-188 session-manager.ts:3589). createRuntime의 t02 줄 `managedAgentAuthority(..., sessionManager.getEntries())` 바로 뒤에 우리 hunk가 붙으므로 함께 고쳐야 합니다.
- preflightToolCall은 이제 hook이 없을 때도 `emitToolCallReady`를 부릅니다(senpi-188 agent-session.ts:2944). 부모 확인(agentConfirmStart)을 그 앞에 둘지 시험으로 정해야 합니다.
- 시험: 부모가 권한을 거둔 뒤 자식 시작 거절, 부모가 사라진 뒤 자식 명령 거절, 다른 프로세스 자식의 모델 갱신. 설치 파일에 .d.ts 수정은 없습니다.

## agent-isolation-t17

- 목적: 등록 에이전트가 스스로 시작하는 깨우기(목표 계속, 예약 prompt, /loop 틱)를 그 순간의 권한·사용자 정지·턴 한도로 다시 승인합니다(README revision 16·18 절, todo 17 주석).
- 패치 판정: **충돌 예상**. goal·loop·live-delivery·runner가 바뀌었고, 승인 코드가 읽는 getBranch가 async가 되어 동기 승인 흐름을 다시 맞춰야 합니다.
- 행 수: 그대로 옮김 24 · 충돌 예상 10 · 흡수 후보 0 · 새로 써야 함 0 (모두 34행, 설치 파일 10개)

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| dispatch.js | import(deadlineStopPendingSinceLastTurn) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:1` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:1` | import 변화 없음. 대상 함수는 188 turn-deadline.ts:72에 있음 | 그대로 옮김 |
| dispatch.js | agentAuthorityChanged(t14 코드) 옆 onAgentAuthorityChange | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | 우리 층 안. upstream 무관 | 그대로 옮김 |
| dispatch.js | 파일 끝 새 블록: 목표·예약·/loop 깨우기 승인(+128줄) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:174` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:200` | 블록 자체는 우리 코드. 안에서 부르는 getBranch가 async가 됨(188 session-manager.ts:3389) | 충돌 예상 |
| goal/index.js | 상수 RESUME_GOAL_CHOICE 옆 새 항목 종류 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:42` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:53` | 변화 없음 | 그대로 옮김 |
| goal/index.js | goalExtension 상태 변수(goalTurnId) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:59` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:70` | 삽입 자리 변화 없음 | 그대로 옮김 |
| goal/index.js | goalExtension.directInputLifecycle 생성 인자 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:92` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:116` | 변화 없음(이동만) | 그대로 옮김 |
| goal/index.js | goalExtension.registerGoalTools 인자(agentBlockedRefusal) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:118` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:142` | 변화 없음(이동만) | 그대로 옮김 |
| goal/index.js | pi.on(input_disposition) 처리 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:297` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:368` | 변화 없음(이동만) | 그대로 옮김 |
| goal/index.js | pi.on(agent_start) 처리 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:323` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:399` | 삽입 자리 변화 없음 | 그대로 옮김 |
| goal/index.js | pi.on(agent_end) 처리: 사용자 중단 때 깨우기 멈춤 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:355` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:431` | pausedByStop이 await로 바뀌고 liveness 보고가 미뤄질 수 있게 됨 | 충돌 예상 |
| goal/index.js | pi.on(session_abort) 처리 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:407` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:499` | 처리가 onUserAbort 함수로 옮겨지고 system 중단은 건너뜀 | 충돌 예상 |
| goal/index.js | pi.on(session_shutdown) 뒤 새 함수(stopAgentWake·releaseAgentWake 등) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:428` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/goal/index.ts:526` | shutdown이 event를 받고 정상 종료 때 목표를 멈춤. getBranch async | 충돌 예상 |
| goal/tool-registration.js | registerGoalTools의 update_goal execute: blocked 감사 강제 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/goal/tool-registration.ts:85` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/goal/tool-registration.ts:85` | 바로 뒤 getBranch 호출이 await로 바뀜 | 충돌 예상 |
| goal/lifecycle-helpers.js | GoalContinuationDeliveryOptions 뒤 상수 STOPPED_UNFINISHED_GOAL_STATUSES 옆 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/goal/lifecycle-helpers.ts:45` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/goal/lifecycle-helpers.ts:51` | 변화 없음(이동만) | 그대로 옮김 |
| goal/lifecycle-helpers.js | admitAndQueueGoalContinuation: 등록 에이전트 승인 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/goal/lifecycle-helpers.ts:76` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/goal/lifecycle-helpers.ts:82` | 함수 안 변화 없음 | 그대로 옮김 |
| goal/direct-input-lifecycle.js | import | `senpi-old:packages/coding-agent/src/core/extensions/builtin/goal/direct-input-lifecycle.ts:26` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/goal/direct-input-lifecycle.ts:26` | 변화 없음 | 그대로 옮김 |
| goal/direct-input-lifecycle.js | GoalDirectInputLifecycle.onInput: 소유자 입력 판정 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/goal/direct-input-lifecycle.ts:50` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/goal/direct-input-lifecycle.ts:50` | 첫 줄에서 session_control 입력도 건너뛰게 바뀜 | 충돌 예상 |
| schedule/live-delivery.js | 상수 MAX_TIMER_DELAY_MS 옆 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/schedule/live-delivery.ts:25` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/schedule/live-delivery.ts:25` | 변화 없음 | 그대로 옮김 |
| schedule/live-delivery.js | registerLiveDelivery.deliver: schedule_prompt 권한 확인 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/schedule/live-delivery.ts:98` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/schedule/live-delivery.ts:119` | 변화 없음(이동만) | 그대로 옮김 |
| schedule/live-delivery.js | registerLiveDelivery.pass | `senpi-old:packages/coding-agent/src/core/extensions/builtin/schedule/live-delivery.ts:108` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/schedule/live-delivery.ts:131` | 삽입 자리 변화 없음 | 그대로 옮김 |
| schedule/live-delivery.js | registerLiveDelivery.replanFor | `senpi-old:packages/coding-agent/src/core/extensions/builtin/schedule/live-delivery.ts:133` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/schedule/live-delivery.ts:164` | 변화 없음(이동만) | 그대로 옮김 |
| schedule/live-delivery.js | registerLiveDelivery.stop | `senpi-old:packages/coding-agent/src/core/extensions/builtin/schedule/live-delivery.ts:144` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/schedule/live-delivery.ts:175` | 변화 없음(이동만) | 그대로 옮김 |
| schedule/live-delivery.js | pi.on(session_start)의 session 객체·watch | `senpi-old:packages/coding-agent/src/core/extensions/builtin/schedule/live-delivery.ts:166` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/schedule/live-delivery.ts:189` | session에 warned·checkFailed·replanQueued가 생기고 watch가 묶음 처리로 바뀜(senpi#4130) | 충돌 예상 |
| loop/index.js | 상수 블록(틱 항목 종류) 옆 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/loop/index.ts:58` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/loop/index.ts:58` | 변화 없음 | 그대로 옮김 |
| loop/index.js | createLoopExtension 상태(policyHeld) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/loop/index.ts:324` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/loop/index.ts:338` | 삽입 자리 변화 없음 | 그대로 옮김 |
| loop/index.js | createLoopExtension.dispatchTick: 틱 승인 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/loop/index.ts:500` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/loop/index.ts:514` | 함수 안 변화 없음 | 그대로 옮김 |
| loop/index.js | pi.on(session_start): 권한 변경 구독 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/loop/index.ts:750` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/loop/index.ts:768` | 같은 블록 다른 곳(옛 781) 한 줄 변경 | 그대로 옮김 |
| loop/index.js | pi.on(session_shutdown): 구독 해제 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/loop/index.ts:852` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/loop/index.ts:871` | shutdown이 event를 받고 정지·보류 처리가 바뀜 | 충돌 예상 |
| loop/scheduler.js | nextOccurrenceAfter 뒤 wakeupSourceOf | `senpi-old:packages/coding-agent/src/core/extensions/builtin/loop/scheduler.ts:275` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/loop/scheduler.ts:275` | 변화 없음 | 그대로 옮김 |
| loop/scheduler.js | createLoopScheduler.onDue·restore의 tick 객체 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/loop/scheduler.ts:565` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/loop/scheduler.ts:565` | 변화 없음 | 그대로 옮김 |
| agent-session.js | AgentSession._runInputHandlers: originalOrigin 전달 | `senpi-old:packages/coding-agent/src/core/agent-session.ts:6038` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:7115` | 함수 안 변화 없음 | 그대로 옮김 |
| agent-session.js | AgentSession._prompt: 명령 입력 출처·emitInput 인자 | `senpi-old:packages/coding-agent/src/core/agent-session.ts:6584` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:7730` | emitInput 호출 바로 앞에 startHold?.at("input") 추가 | 충돌 예상 |
| agent-session.js | AgentSession._admitQueuedInput: originalOrigin 전달 | `senpi-old:packages/coding-agent/src/core/agent-session.ts:7132` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:8234` | 함수 안 변화 없음 | 그대로 옮김 |
| runner.js | ExtensionRunner.emitInput: originalOrigin 인자와 이벤트 필드 | `senpi-old:packages/coding-agent/src/core/extensions/runner.ts:3005` | `senpi-188:packages/coding-agent/src/core/extensions/runner.ts:3417` | 본문이 walkHandlers 방식으로 다시 쓰임 | 충돌 예상 |

옮길 때 주의
- `SessionManager.getBranch()`가 async가 되었습니다(senpi-188 session-manager.ts:3389). 우리 추가 줄 3곳(dispatch.js 끝 블록, goal/index.js의 agentWakeReleaseNeeded·agentGoalBlockedTurns)이 동기로 부릅니다. 승인 함수를 async로 바꾸면 dispatchTick·deliver 같은 호출부도 기다려야 합니다.
- goal의 session_abort 처리는 senpi-188 goal/index.ts:497 onUserAbort로 옮겨졌고 system 중단은 건너뜁니다(:494). 같은 함수가 목표 대기 끊기(:215)에서도 불립니다. stopAgentWake를 넣을 자리를 이 두 경로 기준으로 정해야 합니다.
- upstream에 새 `session_stop`(senpi-188 goal/index.ts:169)이 생겼습니다. 목표를 지우는 '완전 정지'와 우리 '사용자 정지 보류'가 어떻게 겹치는지 정해야 합니다.
- 순서: t14(agentAuthorityChanged)가 먼저 옮겨져야 onAgentAuthorityChange 행이 붙습니다.
- 시험: 권한 회수 뒤 목표 계속·예약 prompt·/loop 틱 보류, 사용자 정지 뒤 소유자 입력 전 깨우기 없음, 정책 미적용 세션의 지연 승인(bug 580 회귀). 설치 파일에 .d.ts 수정은 없습니다.

## agent-isolation-t18

- 목적: 사용자의 세션 전체 정지(`interrupt { background: "session" }`)가 모든 턴의 백그라운드 작업, 터미널 세션·감시, 분리 eval 셀을 멈추고, 그 정지 동안 소유자가 아닌 입력을 거절합니다(README revision 15 절, todo 18 주석).
- 패치 판정: **충돌 예상**. 같은 일을 upstream이 상당 부분 새로 만들었습니다(background stop의 전체 묶음 정지, session_stop). 흡수 후보 7행을 빼고 남는 부분만 새 구조에 맞춰야 합니다.
- 행 수: 그대로 옮김 1 · 충돌 예상 11 · 흡수 후보 7 · 새로 써야 함 0 (모두 19행, 설치 파일 9개)

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| run-background-jobs.js | named 뒤 새 ownedExecution 등록부 | `senpi-old:packages/coding-agent/src/core/run-background-jobs.ts:33` | `senpi-188:packages/coding-agent/src/core/run-background-jobs.ts:37` | 클래스가 NO_TURN 키와 stopping 상태로 다시 짜임. 전체 묶음 정지는 background-stop.ts:80 stopBackgroundSet이 맡음 | 충돌 예상 |
| run-background-jobs.js | RunBackgroundJobs.stopAll(모든 턴의 작업 정지) | `senpi-old:packages/coding-agent/src/core/run-background-jobs.ts:48` | `senpi-188:packages/coding-agent/src/core/run-background-jobs.ts:75` | 188 run-background-jobs.ts:75 stopAll(tried)가 같은 일을 함 | 흡수 후보 |
| agent-session.js | import(ownedExecution) | `senpi-old:packages/coding-agent/src/core/agent-session.ts:426` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:480` | import 이동 | 그대로 옮김 |
| agent-session.js | stopRunBackgroundJobs 뒤 holdForUserStop·stopOwnedExecution | `senpi-old:packages/coding-agent/src/core/agent-session.ts:5303` | `senpi-188:packages/coding-agent/src/core/agent-session.ts:6260` | 188 agent-session.ts:6260 stopAllRunBackgroundJobs와 connection-handler.ts:1688-1698(Stop은 멈춘 세션도 session.stop으로 보류)이 대부분 함 | 흡수 후보 |
| session-control-actions-data.js | interruptRunningTurn: background session | `senpi-old:packages/coding-agent/src/modes/rpc/session-control-actions-data.ts:59` | `senpi-188:packages/coding-agent/src/modes/rpc/session-control-actions-data.ts:58` | background stop이 턴이 없어도 세션 전체 묶음을 멈추게 다시 쓰임 | 충돌 예상 |
| method-classes-schema-session.js | PROMPTING_SCHEMAS.interrupt background 값 | `senpi-old:packages/coding-agent/src/modes/rpc/method-classes-schema-session.ts:102` | `senpi-188:packages/coding-agent/src/modes/rpc/method-classes-schema-session.ts:130` | 같은 객체에 keepQueued 필드 추가 | 충돌 예상 |
| pause-command-validation.js | validatePauseCommand의 background 검사 | `senpi-old:packages/coding-agent/src/modes/rpc/pause-command-validation.ts:19` | `senpi-188:packages/coding-agent/src/modes/rpc/pause-command-validation.ts:16` | 검사가 interruptBackgroundError로 빠지고 터미널 제어 끝점도 같이 씀 | 충돌 예상 |
| terminal/extension.js | 새 함수 stopOwnedTerminals(spillMonitorOverflow 앞) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/extension.ts:40` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/extension.ts:189` | 188 extension.ts:189 session_stop의 stopAllTerminalWork가 세션과 감시를 모두 멈춤. 소유자 거르기는 없음 | 흡수 후보 |
| terminal/extension.js | pi.on(session_start): 정지 원천 등록 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/extension.ts:200` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/extension.ts:218` | bind 바로 뒤에 stopReplay 구독이 추가됨 | 충돌 예상 |
| terminal/extension.js | pi.on(session_shutdown): 등록 해제 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/extension.ts:273` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/extension.ts:302` | 첫 줄에 stopReplay 해제 추가 | 충돌 예상 |
| senpi-codemode index.ts | import·SessionLifecycleEvent 뒤 stopDetachedCells 도우미 | `senpi-old:packages/senpi-codemode/src/index.ts:49` | `senpi-188:packages/senpi-codemode/src/index.ts:57` | 188 extension/eval-cells-rpc.ts:27-28 eval_cells.stop_all이 모든 분리 셀을 멈춤 | 흡수 후보 |
| senpi-codemode index.ts | senpiCodemode 본문(emitWakeSourceState 뒤 ownedStop 변수) | `senpi-old:packages/senpi-codemode/src/index.ts:157` | `senpi-188:packages/senpi-codemode/src/index.ts:176` | 188 index.ts:145 registerEvalCellsRpc 연결이 등록을 대신함 | 흡수 후보 |
| senpi-codemode index.ts | senpiCodemode.dropRuntime: 등록 해제 | `senpi-old:packages/senpi-codemode/src/index.ts:215` | `senpi-188:packages/senpi-codemode/src/index.ts:235` | 등록이 필요 없어짐(188 index.ts:145 registerEvalCellsRpc). dispose는 try/finally로 바뀜 | 흡수 후보 |
| senpi-codemode index.ts | 기본 도구의 baselineCells와 createEvalTool 인자 | `senpi-old:packages/senpi-codemode/src/index.ts:227` | `senpi-188:packages/senpi-codemode/src/index.ts:254` | startupExecuteTool이 들어오고 createEvalTool 인자가 바뀜 | 충돌 예상 |
| senpi-codemode index.ts | senpiCodemode.startSession: eval 정지 원천 등록 | `senpi-old:packages/senpi-codemode/src/index.ts:266` | `senpi-188:packages/senpi-codemode/src/index.ts:297` | 등록이 필요 없어짐(188 index.ts:145, 셀 정지는 eval-cells-rpc.ts:27-28). 시작부에 bindings?.close 추가 | 흡수 후보 |
| connection-handler.js | import(stoppedAgentInputRefusal) | `senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:83` | `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:101` | 같은 import에 personInput·ORIGIN_NOT_PERMITTED 추가 | 충돌 예상 |
| connection-handler.js | handleCommand의 prompt: 멈춘 에이전트 입력 거절 | `senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:1430` | `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:1550` | origin 사람 판정(personInput) 추가, leaf 거절이 async | 충돌 예상 |
| connection-handler.js | handleCommand의 steer·follow_up: 같은 거절 | `senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:1515` | `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:1635` | holdAutomaticInput이 person 값을 받게 바뀜 | 충돌 예상 |
| automatic-input-gate.js | holdAutomaticInput 뒤 stoppedAgentInputRefusal | `senpi-old:packages/coding-agent/src/modes/rpc/automatic-input-gate.ts:18` | `senpi-188:packages/coding-agent/src/modes/rpc/automatic-input-gate.ts:42` | holdAutomaticInput에 소유 확인 추가, 앞에 personInput 신설 | 충돌 예상 |

옮길 때 주의
- senpi-188에서 `interrupt { background: "stop" }`은 턴이 없어도 세션의 백그라운드 bash와 분리 셀 전체를 멈춥니다(senpi-188 session-control-actions-data.ts:58-73, background-stop.ts:80-86, CHANGELOG 2026.12.1-2 #7867). 'session' 값 대신 이 경로를 쓸 수 있는지 먼저 시험해야 합니다.
- 감시(monitor)와 task 자식은 background stop에 들지 않습니다. upstream은 이를 `session_stop`(senpi-188 runner.ts:2655, terminal/extension.ts:186-193)으로 멈추지만, 이것은 목표를 지우고 복원 목록을 비우는 '완전 정지'이고 RPC 명령이 아니라 `/stop all`·`stop_session` 도구로만 불립니다(senpi-188 stop/index.ts:53-97). 보류형 정지와 의미가 다릅니다.
- `interrupt { intent: "stop" }`은 멈춘 세션에도 `session.stop()`으로 보류를 겁니다(senpi-188 connection-handler.ts:1684-1698). 대기 입력 취소는 기본 동작이고 `keepQueued`로 유지할 수 있습니다(:1649-1667). 우리 holdForUserStop의 취소 입력 id 응답은 upstream에 없습니다(추정).
- 소유자 외 입력 거절(stoppedAgentInputRefusal)은 upstream에 없습니다. upstream은 정지 중 입력을 알림으로 보관합니다(CHANGELOG 2026.11.19 #7014). 새 personInput(senpi-188 automatic-input-gate.ts:22)에 맞춰 interactiveUser 인자를 person 값으로 바꿔야 합니다.
- omo-task.js의 task 자식 정지 부분은 이 보고 범위 밖입니다. 시험: 정지 뒤 bash·감시·분리 셀·자식이 모두 끝나고 영수증이 맞는지, 정지 중 자동 입력 거절, 소유자 입력 뒤 해제. 설치 파일에 .d.ts 수정은 없습니다.

## agent-isolation-t19

- 목적: 관리 세션의 QuickJS 셀이 승인된 SDK 모듈만 정확한 이름으로 `import()` 하게 하고, 동료 요청을 실행하는 task 자식에게 그 요청의 출력 파일 연산과 부모의 제한 실행기를 줍니다(README revision 15 절, todo 19 주석).
- 패치 판정: **그대로 옮김**. pi-codemode vendor와 sandbox-cell은 옛 태그와 대상이 같고(upstream 0줄), 나머지도 삽입 자리가 거의 그대로입니다.
- 행 수: 그대로 옮김 18 · 충돌 예상 2 · 흡수 후보 0 · 새로 써야 함 0 (모두 20행, 설치 파일 10개)

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| vendor/pi-codemode/types.ts | CodemodeSandboxOptions.modules | `senpi-old:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/types.ts:156` | `senpi-188:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/types.ts:156` | 파일 변화 없음 | 그대로 옮김 |
| vendor/pi-codemode/runtime/protocol.ts | WorkerData.modules | `senpi-old:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/protocol.ts:26` | `senpi-188:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/protocol.ts:26` | 파일 변화 없음 | 그대로 옮김 |
| vendor/pi-codemode/runtime/host.ts | ExecutionOptions.modules | `senpi-old:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/host.ts:81` | `senpi-188:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/host.ts:81` | 파일 변화 없음 | 그대로 옮김 |
| vendor/pi-codemode/runtime/host.ts | Execution.start의 workerData | `senpi-old:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/host.ts:187` | `senpi-188:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/host.ts:187` | 파일 변화 없음 | 그대로 옮김 |
| vendor/pi-codemode/runtime/host.ts | CodemodeSandbox 필드 modules | `senpi-old:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/host.ts:425` | `senpi-188:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/host.ts:425` | 파일 변화 없음 | 그대로 옮김 |
| vendor/pi-codemode/runtime/host.ts | CodemodeSandbox.constructor | `senpi-old:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/host.ts:437` | `senpi-188:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/host.ts:437` | 파일 변화 없음 | 그대로 옮김 |
| vendor/pi-codemode/runtime/host.ts | CodemodeSandbox.execute | `senpi-old:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/host.ts:499` | `senpi-188:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/host.ts:499` | 파일 변화 없음 | 그대로 옮김 |
| vendor/pi-codemode/runtime/worker.ts | main 앞 새 approvedModules | `senpi-old:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/worker.ts:110` | `senpi-188:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/worker.ts:110` | 파일 변화 없음 | 그대로 옮김 |
| vendor/pi-codemode/runtime/worker.ts | main의 QuickJS 옵션(moduleLoader) | `senpi-old:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/worker.ts:126` | `senpi-188:packages/senpi-codemode/src/kernels/sandbox/vendor/pi-codemode/runtime/worker.ts:126` | 파일 변화 없음 | 그대로 옮김 |
| sandbox-cell.ts | SandboxCellOptions | `senpi-old:packages/senpi-codemode/src/kernels/sandbox/sandbox-cell.ts:13` | `senpi-188:packages/senpi-codemode/src/kernels/sandbox/sandbox-cell.ts:13` | 파일 변화 없음 | 그대로 옮김 |
| sandbox-cell.ts | sandboxCellExecutor(env·modules 전달) | `senpi-old:packages/senpi-codemode/src/kernels/sandbox/sandbox-cell.ts:86` | `senpi-188:packages/senpi-codemode/src/kernels/sandbox/sandbox-cell.ts:86` | 파일 변화 없음 | 그대로 옮김 |
| eval-tool.ts | import(crypto·fs·path) | `senpi-old:packages/senpi-codemode/src/tool/eval-tool.ts:1` | `senpi-188:packages/senpi-codemode/src/tool/eval-tool.ts:1` | 3번째 import에 resolveJsCells 추가(인접) | 그대로 옮김 |
| eval-tool.ts | createEvalTool 앞 새 SDK 목록 함수 | `senpi-old:packages/senpi-codemode/src/tool/eval-tool.ts:44` | `senpi-188:packages/senpi-codemode/src/tool/eval-tool.ts:45` | createEvalTool 본문은 바뀌었으나 앞 삽입 자리는 같음 | 그대로 옮김 |
| run-eval-cell.ts | import | `senpi-old:packages/senpi-codemode/src/tool/run-eval-cell.ts:15` | `senpi-188:packages/senpi-codemode/src/tool/run-eval-cell.ts:15` | 같은 import 자리에 줄 추가 | 충돌 예상 |
| run-eval-cell.ts | executeCell의 runBound 옵션(agentSdkModules) | `senpi-old:packages/senpi-codemode/src/tool/run-eval-cell.ts:292` | `senpi-188:packages/senpi-codemode/src/tool/run-eval-cell.ts:321` | 삽입 자리 변화 없음. 함수 뒤쪽에 workspace 대기 추가 | 그대로 옮김 |
| dispatch.js | agentLineage 내보내기 객체(t14 코드)의 restrictedLaunch | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | 우리 층 안. upstream 무관 | 그대로 옮김 |
| dispatch.js | 새 agentChildFiles 등록부(agentAllowedModels 앞) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45` | 우리 층 안. upstream 무관 | 그대로 옮김 |
| skill-access.js | t05 바인딩 해석 함수의 sdkRoots | `senpi-old:packages/coding-agent/src/core/skill-access.ts:219` | `senpi-188:packages/coding-agent/src/core/skill-access.ts:251` | t05 코드가 readSkillFileChecked 뒤에 붙음. 그 함수 위치만 이동 | 그대로 옮김 |
| bootstrap.js | import(agentChildFileOperations) | `senpi-old:packages/coding-agent/src/core/runtime/bootstrap.ts:15` | `senpi-188:packages/coding-agent/src/core/runtime/bootstrap.ts:17` | import 이동 | 그대로 옮김 |
| bootstrap.js | bootstrapRuntime: 자식 파일 연산 read·write·edit | `senpi-old:packages/coding-agent/src/core/runtime/bootstrap.ts:59` | `senpi-188:packages/coding-agent/src/core/runtime/bootstrap.ts:63` | 정책 줄 뒤 filesystemPoliciesComposed 추가, baseToolDefinitions 뒤 read 인자 감싸기 추가 | 충돌 예상 |

옮길 때 주의
- 순서: t05(skill-access 바인딩 해석), t07·t14(dispatch 층과 agentLineage 내보내기), t14(bootstrapRuntime의 agentInheritedFilesystemPolicy)를 먼저 옮겨야 합니다.
- senpi-codemode 설치 파일은 TS 소스 그대로입니다. 설치본 8개 파일이 senpi-old와 바이트까지 같습니다(확인됨). hunk를 거의 그대로 붙일 수 있습니다.
- bootstrapRuntime에 filesystemPoliciesComposed 표시(senpi-188 bootstrap.ts:67-68)와 read.prepareArguments 감싸기(:103-111)가 생겼습니다. 자식 파일 연산(operations)과 스킬 읽기 인자 감싸기가 같은 read 도구에서 함께 동작하는지 시험해야 합니다.
- upstream js 커널에는 LocalModuleLoader가 있지만(senpi-188 kernels/js/context-manager.ts:95) QuickJS 샌드박스에는 모듈 로더가 없습니다. 흡수는 없습니다.
- 시험: 승인 목록 밖 import 거절, 다이제스트 불일치 거절, 자식의 출력 파일 쓰기 허용과 그 밖 쓰기 거절. 설치 파일에 .d.ts 수정은 없습니다.

## 요약 표

| 패치 | 설치 파일 수 | 블록 묶음 수 | 그대로 옮김 | 충돌 예상 | 흡수 후보 | 새로 써야 함 | 난이도(하/중/상) | 한 줄 이유 |
|---|---|---|---|---|---|---|---|---|
| agent-isolation-t14 | 4 | 18 | 15 | 3 | 0 | 0 | 중 | 우리 앞 패치 층에 기대고, upstream 변경은 세 곳뿐 |
| agent-isolation-t17 | 10 | 34 | 24 | 10 | 0 | 0 | 상 | 손대는 파일이 많고 getBranch async 전환이 승인 흐름 전체에 걸림 |
| agent-isolation-t18 | 9 | 19 | 1 | 11 | 7 | 0 | 상 | 절반은 흡수 후보지만 정지 의미(보류 대 완전 정지)가 달라 설계 확인이 필요 |
| agent-isolation-t19 | 10 | 20 | 18 | 2 | 0 | 0 | 하 | vendor 파일 변화 0줄, 충돌은 import 1곳과 bootstrapRuntime 1곳 |

설치 파일 수는 senpi·senpi-codemode 파일만 셉니다(omo-task.js 제외).

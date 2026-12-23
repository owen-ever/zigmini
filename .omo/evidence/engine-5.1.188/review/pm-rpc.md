# 엔진 패치 옮길 자리 조사: RPC와 로그인 묶음

- 대상: senpi v2026.12.23-4 (OMO v5.1.188)
- 맡은 패치: `rpc-port`, `runtime-compat`, `rpc-login`, `cli-login-url`, `compile-cache-env`, `git-guard-env`, `review-policy` (`review-policy`는 `parsers.js`만)
- 본 자료: `host/omo-check/patches/`의 패치와 README, `senpi-old`, `senpi-188`, senpi git 비교, `SCRATCH/dl/senpi-CHANGELOG-2026.12.23-4.md`, `SCRATCH/maps/filemap.json`
- 방법: 읽기만 했습니다. 빌드와 시험은 하지 않았습니다. 표의 줄 번호와 upstream 변화는 이번에 소스를 열어 확인했습니다 (확인됨).
- 기준: 감싸는 함수가 바뀌었으면 고칠 줄이 같아도 `충돌 예상`으로 적고 그 사실을 표시했습니다. `흡수 후보`는 시험으로 증명하기 전까지 후보입니다.
- 설치 파일은 따로 적지 않으면 `@code-yeongyu/senpi/dist/` 아래에 있습니다. `ask-user`, `permission-system`, `compaction`, `anthropic-subscription`은 `core/extensions/builtin/` 아래입니다.

## rpc-port

- 목적: RPC 연동을 맡습니다. 입력 식별자, 대기 입력 재개, 질문 카드와 권한 카드의 증거, 재시작 뒤 필수 질문 유지가 들어 있습니다 (README revision 1, 5.1.30 required-question, 5.1.35 revision 3과 4).
- 패치 판정: **충돌 예상**. 입력, 권한, 세션 열기 함수가 대상에서 바뀌었습니다. 재개 세션의 주인 없는 부착만 upstream이 이미 처리합니다.
- 행 수: 그대로 옮김 18, 충돌 예상 16, 흡수 후보 2, 새로 써야 함 0 (모두 36)
- 타입 선언 파일 7개는 별도 행이 없습니다. 고칠 타입의 자리는 `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/events.ts:14`, `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/types.ts:35`, `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/types.ts:55`, `senpi-188:packages/coding-agent/src/modes/rpc/rpc-mutation-response-types.ts:78`, `senpi-188:packages/coding-agent/src/modes/rpc/rpc-question-types.ts:51`, `senpi-188:packages/coding-agent/src/modes/rpc/rpc-question-types.ts:82`, `senpi-188:packages/coding-agent/src/modes/rpc/rpc-session-command-types.ts:41`, `senpi-188:packages/coding-agent/src/modes/rpc/rpc-session-command-types.ts:114`, `senpi-188:packages/coding-agent/src/modes/rpc/rpc-session-state-types.ts:174`입니다. `client-message-identity.d.ts`는 첫 행의 스키마에서 나옵니다.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `core/client-message-identity.js` | `clientMessageIdentitySchema` | `senpi-old:packages/coding-agent/src/core/client-message-identity.ts:6` | `senpi-188:packages/coding-agent/src/core/client-message-identity.ts:7` | 스키마는 같음 | 그대로 옮김 |
| `core/client-message-identity.js` | `clientMessageIdentity()` | `senpi-old:packages/coding-agent/src/core/client-message-identity.ts:24` | `senpi-188:packages/coding-agent/src/core/client-message-identity.ts:26` | 변화 없음 | 그대로 옮김 |
| `ask-user/pending.js` | `createPendingQuestion()` (상한 시간, `arm`) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/ask-user/pending.ts:133` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/ask-user/pending.ts:133` | 함수 변화 없음 (`resolvedBy` 타입만 추가) | 그대로 옮김 |
| `ask-user/resume.js` | `findDanglingQuestions()` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/ask-user/resume.ts:54` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/ask-user/resume.ts:54` | 변화 없음 | 그대로 옮김 |
| `ask-user/resume.js` | `interruptRequiredQuestionsForHostShutdown()` 새 함수 (`settleUnrestorable()` 바로 뒤) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/ask-user/resume.ts:126` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/ask-user/resume.ts:126` | 넣을 자리는 같음. 쓰는 `detach()`도 있음 | 그대로 옮김 |
| `ask-user/resume.js` | `resumeDanglingQuestion()` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/ask-user/resume.ts:161` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/ask-user/resume.ts:169` | 인자가 `pi, ctx, branch`로 바뀌고 시작 조건은 `resumesDanglingQuestions()`로 분리됨 | 충돌 예상 |
| `ask-user/schema.js` | `toCanonical()` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/ask-user/schema.ts:125` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/ask-user/schema.ts:125` | 변화 없음 | 그대로 옮김 |
| `ask-user/tool.js` | `startQuestion()` (`publish`, 상한 시간) | `senpi-old:packages/coding-agent/src/core/extensions/builtin/ask-user/tool.ts:146` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/ask-user/tool.ts:142` | 일반 메시지로 답하기와 재연결 알림이 추가됨. 고칠 줄 자체는 같음 | 충돌 예상 |
| `ask-user/tool.js` | `createAskUserTool()` 설명문 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/ask-user/tool.ts:343` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/ask-user/tool.ts:348` | 설명문이 같음 | 그대로 옮김 |
| `permission-system/events.js` | `createEventEmitter()` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/events.ts:72` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/events.ts:72` | 변화 없음 | 그대로 옮김 |
| `permission-system/events.js` | `createLocalEventEmitter()` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/events.ts:130` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/events.ts:130` | 변화 없음 | 그대로 옮김 |
| `permission-system/index.js` | `authorizeToolCall()` 요청 객체 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/index.ts:366` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/index.ts:402` | 비동기 판정과 답할 사람이 없는 경우의 처리가 추가됨. 요청 객체 줄은 같음 | 충돌 예상 |
| `permission-system/internal-tools.js` | `INTERNAL_PERMISSION_TOOLS` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/internal-tools.ts:5` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/internal-tools.ts:5` | 변화 없음 | 그대로 옮김 |
| `permission-system/pending-requests.js` | `reply()` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/pending-requests.ts:53` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/pending-requests.ts:61` | `RefusedError` 거절 분기가 추가됨 | 충돌 예상 |
| `permission-system/pending-requests.js` | `rejectPendingInSession()` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/pending-requests.ts:98` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/pending-requests.ts:112` | 변화 없음 | 그대로 옮김 |
| `permission-system/pending-requests.js` | `resolveCoveredPendingInSession()` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/pending-requests.ts:120` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/pending-requests.ts:134` | 변화 없음 | 그대로 옮김 |
| `permission-system/prompt.js` | `showPermissionPrompt()` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/prompt.ts:26` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/prompt.ts:33` | `permissionRequest` 구조화 필드와 대기 요청 수 인자가 추가됨 | 충돌 예상 |
| `permission-system/service.js` | `PermissionService.ask()` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/service.ts:322` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/service.ts:371` | 경로 사실을 비동기로 읽는 판정으로 바뀜. 고칠 줄 자체는 같음 | 충돌 예상 |
| `modes/rpc/client-input-handler.js` | `handleClientInput()` 시작부 | `senpi-old:packages/coding-agent/src/modes/rpc/client-input-handler.ts:68` | `senpi-188:packages/coding-agent/src/modes/rpc/client-input-handler.ts:49` | 취소할 수 있는 바깥 함수와 `admitClientInput()`으로 나뉨 | 충돌 예상 |
| `modes/rpc/connection-handler.js` | `createDialogPromise()` | `senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:686` | `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:760` | `raisedBy` 필드가 추가됨. 고칠 줄 자체는 같음 | 충돌 예상 |
| `modes/rpc/connection-handler.js` | `createExtensionUIContext()`의 `question` | `senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:732` | `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:814` | 이 항목은 변화 없음 | 그대로 옮김 |
| `modes/rpc/connection-handler.js` | `createExtensionUIContext()`의 `select` | `senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:739` | `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:822` | `optionIds`가 추가됨 | 충돌 예상 |
| `modes/rpc/connection-handler.js` | `createExtensionUIContext()`의 `input` | `senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:757` | `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:846` | 이 항목은 변화 없음 | 그대로 옮김 |
| `modes/rpc/connection-handler.js` | `handleCommand()` 명령 분기 (`abort` 앞에 `resume_queued_input` 추가) | `senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:1528` | `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:1648` | 이웃 분기가 바뀌고 명령별 효과 표가 새로 생김 | 충돌 예상 |
| `modes/rpc/connection-question-bridge.js` | `ConnectionQuestionBridge`의 질문 타이머 `arm` | `senpi-old:packages/coding-agent/src/modes/rpc/connection-question-bridge.ts:121` | `senpi-188:packages/coding-agent/src/modes/rpc/connection-question-bridge.ts:136` | 감싸는 함수에 `answeredBy`와 메시지 답변 처리가 추가됨. `arm`은 같음 | 충돌 예상 |
| `modes/rpc/multi-session-host.js` | `registerShutdownSignals()` | `senpi-old:packages/coding-agent/src/modes/rpc/multi-session-host.ts:788` | `senpi-188:packages/coding-agent/src/modes/rpc/multi-session-host.ts:1026` | 변화 없음 | 그대로 옮김 |
| `modes/rpc/rpc-input-validation.js` | `rpcCommandPayloadError()` | `senpi-old:packages/coding-agent/src/modes/rpc/rpc-input-validation.ts:98` | `senpi-188:packages/coding-agent/src/modes/rpc/rpc-input-validation.ts:100` | `host:` 접두사 거절이 바로 뒤에 추가됨 | 충돌 예상 |
| `modes/rpc/rpc-session-state.js` | `buildRpcSessionState()` | `senpi-old:packages/coding-agent/src/modes/rpc/rpc-session-state.ts:43` | `senpi-188:packages/coding-agent/src/modes/rpc/rpc-session-state.ts:47` | 결과를 `state` 변수에 담고 `quiescence`를 붙여 돌려줌 | 충돌 예상 |
| `modes/rpc/session-command-router.js` | 모듈 머리 (`markHostStopping` 다시 내보내기) | `senpi-old:packages/coding-agent/src/modes/rpc/session-command-router.ts:10` | `senpi-188:packages/coding-agent/src/modes/rpc/session-command-router.ts:18` | import가 늘었으나 넣을 자리는 같음 | 그대로 옮김 |
| `modes/rpc/session-router-close.js` | 모듈 머리 (`markHostStopping()`, `interruptForHostStop()` 새 함수) | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-close.ts:14` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-close.ts:17` | import가 늘었으나 새 함수라 그대로 넣음 | 그대로 옮김 |
| `modes/rpc/session-router-close.js` | `finalizeClose()` | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-close.ts:134` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-close.ts:165` | 작업자 종료 대기와 `forgetSession` 호출이 안으로 옮겨짐 | 충돌 예상 |
| `modes/rpc/session-router-close.js` | `dispose()` | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-close.ts:250` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-close.ts:291` | `closeCause` 기록과 남은 종료 대기가 추가됨 | 충돌 예상 |
| `modes/rpc/session-router-open.js` | `sessionAdvertises()` 새 함수 | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-open.ts:28` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-open-binding.ts:10` | 쓰는 곳이 새 파일로 옮겨져 `installOpenBinding()` 앞에 둠 | 그대로 옮김 |
| `modes/rpc/session-router-open.js` | `open()`의 연결 정보 (`sessionHasCapability`) | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-open.ts:186` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-open-binding.ts:45` | 블록이 새 파일의 `installOpenBinding()`으로 옮겨지고 `setClientId`가 추가됨 | 충돌 예상 |
| `modes/rpc/session-router-open.js` | `reopenParked()` (`releaseUnowned`) | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-open.ts:77` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-reopen.ts:26` | 새 파일로 옮겨지고 `unattached: true`를 넘김. `senpi-188:packages/coding-agent/src/modes/rpc/session-registry-opening.ts:77`이 부착 수를 0으로 시작함 | 흡수 후보 |
| `modes/rpc/session-router-open.js` | `open()` 끝부분 (주인 없는 부착 해제) | `senpi-old:packages/coding-agent/src/modes/rpc/session-router-open.ts:229` | `senpi-188:packages/coding-agent/src/modes/rpc/session-router-open.ts:155` | 부착을 처음부터 세지 않음. 이미 열린 세션은 `senpi-188:packages/coding-agent/src/modes/rpc/session-registry-attach.ts:129`가 처리함 | 흡수 후보 |

옮길 때 주의:

- 새 명령 `resume_queued_input`은 `senpi-188:packages/coding-agent/src/modes/rpc/method-classes.ts:227`과 `senpi-188:packages/coding-agent/src/modes/rpc/method-effects.ts:51` 근처에도 등록해야 합니다. 두 표는 모든 명령을 요구하는 타입입니다. 효과 표는 새로 생겼고, 이전 호스트에서 넘어온 연결이 보내는 명령은 분류가 없으면 `senpi-188:packages/coding-agent/src/modes/rpc/session-command-router.ts:86`에서 막힙니다 (확인됨). 입력 스키마 파일의 등록 필요 여부는 추정입니다.
- 필수 질문이 열려 있을 때 사용자가 보낸 일반 메시지가 그 질문의 답이 됩니다 (`senpi-188:packages/coding-agent/src/core/extensions/builtin/ask-user/extension.ts:83`, 확인됨). 게이트웨이 입력도 이 처리에 걸리는지 계약 시험으로 정해야 합니다.
- upstream의 `permissionRequest`는 우리 `nativePermission`을 대신하지 못합니다. 요청 번호, 세션 번호, `correlationId`가 없습니다 (`senpi-188:packages/coding-agent/src/core/extensions/types.ts:213`, 확인됨). TypeScript에서는 `senpi-188:packages/coding-agent/src/core/extensions/types.ts:192`의 대화 옵션과 `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:264`의 연결 정보 타입도 넓혀야 합니다.
- `queueEpoch`와 `resumeQueuedInput()`은 `compaction-port`와 `compaction-original`도 다룹니다. 세 패치를 함께 맞춰야 합니다. `clientInputId`가 `host:`로 시작하면 `senpi-188:packages/coding-agent/src/modes/rpc/rpc-input-validation.ts:106`의 새 거절 규칙을 우회하므로 같은 검사를 넣어야 합니다.
- `session-router-open`과 `session-router-close`는 `restart-contract`, `required-question-safe-point`, `update-background`, `command-keeper`와 겹칩니다. `test/contract/required-question-restart.contract.test.ts`, `reopened-rotation.contract.test.ts`, `reopened-question.contract.test.ts`로 증명해야 합니다.

## runtime-compat

- 목적: 압축 요약 요청에 작업 폴더를 넘기고, 엔진 교대 때 소켓을 데이터가 나간 뒤 닫습니다 (README revision 1의 이식 표와 패치 본문).
- 패치 판정: **흡수 후보**. 세 곳 모두 대상 코드가 같은 일을 합니다.
- 행 수: 그대로 옮김 0, 충돌 예상 0, 흡수 후보 3, 새로 써야 함 0 (모두 3)
- 타입 선언 파일은 없습니다.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `compaction/speculative-summary.js` | 요약 요청의 `cwd` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/compaction/speculative-summary.ts:184` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/compaction/speculative-summary.ts:214` | `summarizationStream()`이 모든 요청에 `cwd`를 넣음. 옛 소스도 같음 | 흡수 후보 |
| `modes/rpc/multi-session-host.js` | `onHandoffParked` | `senpi-old:packages/coding-agent/src/modes/rpc/multi-session-host.ts:415` | `senpi-188:packages/coding-agent/src/modes/rpc/multi-session-host.ts:531` | 같은 호출이 이제 소켓을 부드럽게 닫음 (다음 행) | 흡수 후보 |
| `modes/rpc/multi-session-host.js` | 연결 등록부의 `close` / `finish` | `senpi-old:packages/coding-agent/src/modes/rpc/multi-session-host.ts:556` | `senpi-188:packages/coding-agent/src/modes/rpc/multi-session-host.ts:732` | `host_handoff`이면 `sink.close()`로 절반만 닫음 | 흡수 후보 |

옮길 때 주의:

- 닫는 방식은 조금 다릅니다. 우리 `finish`는 `socket.end()`의 완료를 기다립니다. upstream은 `senpi-188:packages/coding-agent/src/modes/rpc/socket-sink.ts:36`에서 절반만 닫고 5초 뒤에 끊습니다 (확인됨).
- 교대 중에 마지막 기록이 빠지지 않는지 실제 호스트 두 개로 시험한 뒤에 패치를 빼야 합니다.
- `compaction-recovery` 패치의 문맥 줄에 이 패치의 `cwd` 줄이 있습니다. 이 줄을 빼면 그 패치도 함께 다시 맞춰야 합니다.

## rpc-login

- 목적: RPC 로그인에서 Claude CLI 계정을 다시 로그인하고, ChatGPT 로그인에 기기 ID를 넘깁니다 (README revision 19, 버그 617과 618).
- 패치 판정: **충돌 예상**. 기기 ID 전달은 흡수 후보입니다. Claude CLI 재로그인과 취소 문구는 여전히 옮겨야 합니다.
- 행 수: 그대로 옮김 3, 충돌 예상 1, 흡수 후보 2, 새로 써야 함 0 (모두 6)
- 타입 선언 파일은 패치에 없습니다.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `modes/rpc/connection-handler.js` | `startLogin()`의 기기 ID 전달 | `senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:1311` | `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:1417` | 두 로그인 경로 모두 `getDeviceId`를 넘김 | 흡수 후보 |
| `modes/rpc/connection-handler.js` | `startLogin()`의 재로그인 계정 조회 | `senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:1274` | `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:1380` | 주변에 `getDeviceId`가 추가됨. Claude CLI 계정 예외는 없음 | 충돌 예상 |
| `modes/rpc/connection-handler.js` | `startLogin()`의 `catch` (취소 문구) | `senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:1321` | `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:1427` | `catch` 블록은 같음 | 그대로 옮김 |
| `core/auth-storage.js` | `AuthStorage.login()` | `senpi-old:packages/coding-agent/src/core/auth-storage.ts:1181` | `senpi-188:packages/coding-agent/src/core/auth-storage.ts:1480` | `options`를 받아 제공자 로그인에 그대로 넘김 | 흡수 후보 |
| `core/credential-accounts.js` | `isClaudeCliAccount()` 새 함수 (`selectedOAuthAccount()` 바로 뒤) | `senpi-old:packages/coding-agent/src/core/credential-accounts.ts:187` | `senpi-188:packages/coding-agent/src/core/credential-accounts.ts:194` | 앞 함수 변화 없음 | 그대로 옮김 |
| `modes/rpc/login-prompts.js` | `loginEndError()` 새 함수 (`createRpcLoginPromptCallbacks()` 바로 뒤) | `senpi-old:packages/coding-agent/src/modes/rpc/login-prompts.ts:57` | `senpi-188:packages/coding-agent/src/modes/rpc/login-prompts.ts:68` | 앞 함수에 `optionIds`가 추가됨. 새 함수와 겹치지 않음 | 그대로 옮김 |

옮길 때 주의:

- 버그 617(Claude CLI 계정 재로그인 실패)의 원인 코드는 대상에도 남아 있습니다. `projectSlot()`은 토큰이 없는 계정에 `undefined`를 돌려줍니다 (`senpi-188:packages/ai/src/auth/pool/slots.ts:382`, 확인됨). 그 결과 `senpi-188:packages/coding-agent/src/core/credential-accounts.ts:192`에서 오류가 납니다.
- 기기 ID 부분은 빼되 `senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:1413`의 `getDeviceId`와 1417행의 `appName`을 지우지 않아야 합니다.
- `loginEndError()`는 게이트웨이가 취소를 `Login cancelled`로만 알아보기 때문에 필요합니다 (README revision 19).
- `provider-port`가 먼저 `auth-storage`와 `credential-accounts`를 고칩니다. 그 뒤에 옮깁니다.
- `test/contract/accounts-relogin.contract.test.ts`로 재로그인, 기기 ID, 취소 세 경우를 증명해야 합니다.

## cli-login-url

- 목적: Claude CLI 로그인에서 `visit:` 다음 줄에 나오는 주소도 읽습니다 (README revision 23, 버그 677).
- 패치 판정: **흡수 후보**. 대상의 정규식이 우리 패치와 같습니다. `SCRATCH/dl/senpi-CHANGELOG-2026.12.23-4.md:2087`에도 기록이 있습니다.
- 행 수: 그대로 옮김 0, 충돌 예상 0, 흡수 후보 1, 새로 써야 함 0 (모두 1)
- 타입 선언 파일은 없습니다.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `anthropic-subscription/claude-cli-auth.js` | `MANUAL_URL_LINE` | `senpi-old:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/claude-cli-auth.ts:42` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/claude-cli-auth.ts:44` | 우리 패치와 같은 정규식으로 바뀜 | 흡수 후보 |

옮길 때 주의:

- 옮길 코드는 없습니다. 대상 빌드에서 같은 시험이 통과하면 패치를 제거합니다.
- `test/unit/engine-5179-cli-login-url.guards.ts`의 세 가지 CLI 출력 형식을 대상 빌드에서 확인해야 합니다.

## compile-cache-env

- 목적: 엔진 데몬이 게이트웨이의 컴파일 캐시 폴더를 물려받게 합니다 (README revision 5, 버그 452).
- 패치 판정: **그대로 옮김**. 허용 목록이 그대로이고 `NODE_COMPILE_CACHE`는 아직 없습니다.
- 행 수: 그대로 옮김 1, 충돌 예상 0, 흡수 후보 0, 새로 써야 함 0 (모두 1)
- 타입 선언 파일은 없습니다.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `modes/rpc/host-daemon-env.js` | `ALLOWED_ENV_NAMES` | `senpi-old:packages/coding-agent/src/modes/rpc/host-daemon-env.ts:28` | `senpi-188:packages/coding-agent/src/modes/rpc/host-daemon-env.ts:35` | 목록 변화 없음. `NODE_COMPILE_CACHE`는 아직 없음 | 그대로 옮김 |

옮길 때 주의:

- 대상에는 준비용 자식 프로세스가 새로 있습니다. 이 프로세스는 `NODE_COMPILE_CACHE`를 일부러 다른 이름으로 옮깁니다 (`senpi-188:packages/coding-agent/src/runtime-snapshot/prepare-child.ts:231`, 확인됨). 이 동작은 바꾸지 않습니다.
- `test/contract/daemon-compile-cache.contract.test.ts`로 데몬이 기본 임시 폴더에 캐시를 쓰지 않는지 확인해야 합니다.
- `git-guard-env`와 같은 파일을 고칩니다. 원래 순서대로 이 패치를 먼저 옮깁니다.

## git-guard-env

- 목적: 작업용 호스트의 git에도 게이트웨이의 Git 보안 검사를 적용합니다 (README revision 9, 버그 499).
- 패치 판정: **그대로 옮김**. 고치는 두 함수가 같고, 대상에는 이 값을 데몬에 넘기는 코드가 없습니다.
- 행 수: 그대로 옮김 3, 충돌 예상 0, 흡수 후보 0, 새로 써야 함 0 (모두 3)
- 타입 선언 파일은 없습니다.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `modes/rpc/host-daemon-env.js` | `gitGuardEnvironment()` 새 함수 (`isTransientDaemonEnvName()` 앞) | `senpi-old:packages/coding-agent/src/modes/rpc/host-daemon-env.ts:108` | `senpi-188:packages/coding-agent/src/modes/rpc/host-daemon-env.ts:108` | 넣을 자리는 같음 | 그대로 옮김 |
| `modes/rpc/host-daemon-env.js` | `daemonEnvironment()` | `senpi-old:packages/coding-agent/src/modes/rpc/host-daemon-env.ts:161` | `senpi-188:packages/coding-agent/src/modes/rpc/host-daemon-env.ts:162` | 변화 없음 | 그대로 옮김 |
| `modes/rpc/host-daemon-env.js` | `daemonEnvKeys()` | `senpi-old:packages/coding-agent/src/modes/rpc/host-daemon-env.ts:181` | `senpi-188:packages/coding-agent/src/modes/rpc/host-daemon-env.ts:182` | 변화 없음 | 그대로 옮김 |

옮길 때 주의:

- 호스트 전달용 이름을 막는 규칙이 `senpi-188:packages/coding-agent/src/modes/rpc/host-daemon-env.ts:114`에 추가됐습니다. `ZGW_GIT_GUARD_*`는 허용 목록 밖에서 따로 넣으므로 순서를 지켜 허용 목록 처리 뒤에 넣습니다.
- `test/contract/git-guard-subagent.contract.test.ts`로 작업용 호스트의 실제 git 훅을 확인해야 합니다.

## review-policy

- 목적: 검토용 도구가 `gh`와 `curl`을 인자 배열로 부를 때 셸 명령과 같은 권한 규칙으로 검사합니다 (패치 본문의 주석. README는 revision 9 절에서 revision 8의 검토 정책 패치로만 언급합니다).
- 패치 판정: **그대로 옮김**. `bash` 등록 줄이 같습니다. 이 판정은 `parsers.js`에만 해당합니다.
- 행 수: 그대로 옮김 1, 충돌 예상 0, 흡수 후보 0, 새로 써야 함 0 (모두 1)
- 타입 선언 파일은 없습니다. `omo-task.js`는 다른 노드가 맡습니다.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| `permission-system/parsers.js` | `createBuiltinParserRegistry()`의 `bash` 등록 | `senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/parsers.ts:329` | `senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/parsers.ts:336` | 함수 안에서 `monitor` 분기만 바뀜. `bash` 등록 줄은 같음 | 그대로 옮김 |

옮길 때 주의:

- 파서는 이제 경로 사실을 담은 문맥 안에서 실행됩니다 (`senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/parsers.ts:266`, 확인됨). 새 코드는 파일을 읽지 않으므로 영향이 없습니다.
- `omo-task.js` 부분과 함께 있어야 뜻이 있습니다. 두 부분을 같은 빌드에 넣어야 합니다.
- `gh`, `curl`의 거부 규칙과 `always`가 비어 있는지를 시험해야 합니다.

## 요약 표

| 패치 | 설치 파일 수 | 블록 묶음 수 | 그대로 옮김 | 충돌 예상 | 흡수 후보 | 새로 써야 함 | 난이도(하/중/상) | 한 줄 이유 |
|---|---|---|---|---|---|---|---|---|
| rpc-port | 27 | 36 | 18 | 16 | 2 | 0 | 상 | 고칠 함수가 많고 새 명령 표, 새 질문 답변 방식과 함께 맞춰야 합니다. |
| runtime-compat | 2 | 3 | 0 | 0 | 3 | 0 | 하 | 세 곳 모두 흡수 후보이고 교대 시험만 남습니다. |
| rpc-login | 4 | 6 | 3 | 1 | 2 | 0 | 중 | 절반은 그대로이나 재로그인 예외를 직접 맞춰야 합니다. |
| cli-login-url | 1 | 1 | 0 | 0 | 1 | 0 | 하 | 대상 정규식이 같아 제거 후보입니다. |
| compile-cache-env | 1 | 1 | 1 | 0 | 0 | 0 | 하 | 한 줄 추가입니다. |
| git-guard-env | 1 | 3 | 3 | 0 | 0 | 0 | 하 | 새 함수 하나와 두 줄 변경입니다. |
| review-policy | 1 | 1 | 1 | 0 | 0 | 0 | 하 | 등록 한 곳만 바꿉니다. |

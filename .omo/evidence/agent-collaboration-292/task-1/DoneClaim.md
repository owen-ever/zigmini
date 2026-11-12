# T1 완료 주장

## 결과

CONFIRMED: T1의 기준선 비교와 격리 fixture를 구현했습니다. 소스는 커밋하지 않았습니다. 작업 브랜치는 `feat/collaboration292-wave1-5b22e7fc`이고 기준 구현은 `1bffaf35f943a911d27ce7fc2e18887b58bd4f55`입니다. `baseline.json`과 `commands.json`에 실제 HEAD·dev·원격 dev 비교, 입력, 명령, 종료 코드를 기록했습니다.

검증된 UX 기준 커밋이 현재 HEAD의 조상인지 확인합니다. 이후 협업 커밋이 생겨도 그 커밋을 새 UX 검증본이라고 가장하지 않습니다. manifest의 정확한 SHA와 필수 capability를 별도로 확인하며, 미검증 capability 소비와 필수 capability 누락은 `dependency_not_ready`로 거절합니다. 버그 295만 존재한다는 이유로 거절하지 않습니다. 근거는 `test/fixtures/agent-collaboration-fixture-baseline.ts:26-35`와 `test/unit/agent-collaboration-fixture.guards.ts`입니다.

## 작성 파일

- `test/fixtures/agent-collaboration-rig.ts`: 기존 `startSessionRpc`, `startQuestionGateway`, `connectSocket`을 조합합니다. 실제 trusted/LAN listener, 실제 WS, cursor 이후 event 대기, 에이전트 생성, registered execute, 모든 정리 단계를 제공합니다.
- `test/fixtures/agent-collaboration-fixture-baseline.ts`: 기계 판독 manifest의 SHA·capability·필드 형식을 검증합니다.
- `test/fixtures/agent-collaboration-fixture-tool.ts`: 생산 `task-control.ts`가 등록한 실제 execute 함수를 별도 프로세스에서 실행합니다. actor·args·operation key를 전달하고 실제 인증 HTTP를 사용합니다.
- `test/contract/agent-collaboration-fixture.contract.test.ts`: happy, 명시 open 거절, 정리 오류 전파의 3개 시험입니다.
- `test/unit/agent-collaboration-fixture.guards.ts`: 기준선 경계의 5개 결정적 guard입니다.
- `test/unit/agent-collaboration-fixture.test.ts`: 동일 guard를 일반 단위 시험으로 실행합니다.
- `test/mutation/agent-collaboration-fixture.test.ts`: 동일 guard로 새 fixture 기준선 코드만 변이 검사합니다.

작성 증거는 이 폴더의 `baseline.json`, `commands.json`, `fixture.log`, `mutation.log`, `cleanup.json`, 실패 보존 로그와 이 문서입니다. `node_modules`는 기존 저장소 의존성에 대한 미추적 로컬 연결입니다. 연결 대상은 수정하거나 stage하지 않았습니다.

## 실제 채널과 시험

CONFIRMED: 최종 `fixture.log:1-35`의 outer 명령은 clean `env -i` 환경에서 `ZIGMINI_HOME`·`ZGW_HOME`을 지운 뒤 heavy test 슬롯과 300초 process bound를 사용했습니다. contract의 각 case 상한은 30초입니다. contract 3개, unit 5개, `bun run typecheck`가 모두 종료 코드 0입니다.

- `fixture.log:7`: 실제 WS hello 뒤 `omo.status ready`를 받았습니다. 실제 `POST /api/agents`가 201을 반환했고 agent ID는 `4e3e51b5`, conv ID는 `cmw3nr68r4`입니다.
- 같은 로그의 `open_session`은 `provider=fake`, `modelId=fake-1`, `kind=interactive`와 해당 agent/conv context를 가집니다. 실제 gateway가 `agent.applied`를 발행했고 적용 SHA는 `24b387091f148b67a3dfe64c342d6737cda2b36129a0db96db4f4ea1643f6ed4`입니다.
- 같은 로그의 registered execute는 생산 `zgw_agent_list`의 실제 callback입니다. 생성한 에이전트의 이름·설명·대화 링크를 실제 `/internal/agent-list` HTTP에서 반환받았습니다. 반환값을 fixture가 합성하지 않았습니다.
- `fixture.log:11`: `rejectOpen()`을 설정하고 실제 WS `conversation.rotate`의 `open:true`를 전송했습니다. gateway가 `session.rotated`와 `error {message:"agent_open_failed"}`를 발행했습니다.
- 정리 오류 case는 실제 WS를 먼저 닫은 뒤 오류를 던집니다. 나머지 gateway/RPC/포트/Trash 정리가 진행되고 `AggregateError`가 전파되는 것을 시험했습니다.

엔진 경계는 기존 wire-level `startSessionRpc` double입니다. 이번 T1은 native OMO나 모델을 실행하지 않았으며 provider 요청은 0입니다. 네이티브 엔진과 로컬 scripted provider를 사용하는 후속 native 시나리오의 성공을 주장하지 않습니다. 생산 Store/router/API나 아직 없는 협업 도구를 구현하거나 성공 응답으로 흉내 내지 않았습니다. 추후 생산 등록 경로가 추가되면 같은 actor/tool/args/key 실행 접점으로 연결할 수 있습니다.

세션 실제 모델 경로는 `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6.1-sol`입니다. 이 값은 현재 프로세스 환경에서 읽었습니다.

## Red와 변이

`red.log`는 구현 전 두 fixture 모듈이 없어 실패한 실행입니다. 첫 구현 후 8개 시험이 통과했습니다. 이후 owned-process 정리, manifest 사용, 기준 조상 검사, actor/key 전달을 추가한 각 소스 변경 때문에 관련 시험만 다시 실행했습니다. 전체 저장소 gate는 다시 실행하지 않았습니다.

`typecheck-red.log`의 새 어댑터 overload 오류는 불필요한 lifecycle callback 호출을 제거하여 고쳤습니다. `mutation-red.log`의 범위 초과는 고정 줄 수 대신 기존 balanced-function region 선택으로 고쳤습니다.

`mutation-red-survivors.log`에는 seed `1824535008`의 실제 생존 변이 3개를 보존했습니다. 필수 capability 검사를 소비 목록으로 우회하는 경우와 두 잘못된 SHA 문자열이 같은 경우를 기존 guard에 보강했습니다. 변이를 동등 변이로 제외하거나 단언을 약화하지 않았습니다.

CONFIRMED: 최종 `mutation.log:9-11`은 fresh seed `944819237`, 후보 16개 중 sample 12개, 12개 사멸, 생존 0개, 제외 0개입니다. 기존 mutation runner가 실제 복사한 fixture 코드를 변경하고 동일 guard를 자식 프로세스에서 실행했습니다. 파일 상한 120초, outer process 상한 180초이며 실제 run은 정상 종료했습니다. `ZGW_MUTATION_SEED=944819237`로 동일 선택을 재현할 수 있습니다.

새 일반 guard 5개가 전부 mutation watcher입니다. 신규 contract 3개와 mutation driver 1개까지 분모에 넣어도 **5/9 = 55.56%**로 20% 기준을 넘습니다. CI 설정은 변경하지 않았습니다.

## 정리와 자원

CONFIRMED: `cleanup.json`과 `fixture.log:9,13,17`에 최종 case별 영수증이 있습니다.

- gateway PID `68220`, `68230`, `68239`와 tool PID `68221`의 exit를 기다렸습니다.
- WS가 CLOSED이고 trusted/LAN/RPC 포트 `59036/59037/59038`, `59050/59051/59052`, `59063/59064/59065`의 TCP 연결이 거절되는 것을 확인했습니다.
- 기존 `owned-processes.py --stop`의 각 결과는 `remaining:[]`입니다. 소유 root의 detached descendant도 검사하는 기존 정리기를 재사용했습니다.
- 각 fixture root를 Finder로 휴지통에 옮겼습니다. 정확한 경로를 확인한 outer cache root 9개도 Finder로 옮겼고 명령 결과는 `TRASHED_OWNED_CACHE_ROOTS=9`, exit 0입니다. 실패 증거와 작업트리는 보존했습니다.
- 모든 T1 실행 감시는 종료 이벤트를 받았습니다. 시험 증거를 제공하지 않은 실수의 SUBSCRIBED-only 감시도 이미 종료됐으며 성공 근거에 포함하지 않았습니다.

`commands.json`의 실행 전 압력은 level 1, memory free 69%, swap used 7530.75 MiB, disk free 108 GiB입니다. `resource-after.log`는 level 1, free 70%, swap used 7522.75 MiB, disk free 108 GiB와 fseventsd PID `56958`을 기록합니다. heavy 작업은 순차 실행했습니다.

운영 DB/data를 열거나 운영 서비스를 바꾸지 않았습니다. 시험의 gateway home·cache·port는 모두 자체 격리 값입니다. 운영 디렉터리 전체의 사전·사후 파일 동일성 검사를 수행했다는 주장은 하지 않습니다.

## 접점과 남은 의존성

접점표는 `baseline.json`의 `comparison`입니다. 참조 계획 SHA256은 `d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8`이고 각 행은 같은 검증 구현 `1bffaf35f943a911d27ce7fc2e18887b58bd4f55`를 사용합니다. 원래 UX 접점표의 구현 `d2c143631a0d3ec6a7e632320d535606ce01b727`과 해당 경로의 diff는 없습니다.

command 6 영수증의 상대 계획은 293 `0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f`, 294 `9c9f264c45f6337d98af19a852164b9a2d15bd1ab847133064d6dbaba66b06aa`입니다. T1에서 이 상대 기능의 미검증 인터페이스를 소비하지 않았습니다.

T1 제품 계약 충돌은 없습니다. 292 X1의 협업 outputs-only 정책, artifact/grant/identity, 새 Store/router/API와 native provider 시나리오는 후속 작업의 명시된 의존성입니다. 버그 295/T18은 미해결이며 이 작업에서 고치지 않았습니다. 기존 UX의 per-turn 목록, source/outputs 다운로드와 applied/stale 의미를 보존했습니다.

기존 전체 gate는 `baseline.json`의 upstream receipt 및 committed blob 참조를 재사용합니다. T1에서 `test:all`, 전체 mutation, Android, 브라우저는 실행하지 않았습니다. 제품·사용자 문서·CHANGELOG·patch-notes는 수정하지 않았고 commit/merge/push/tag/release도 하지 않았습니다.

## 작성 후 자기 검토

1. 단일 책임: rig는 격리 생애주기, baseline은 의존성 admission, tool adapter는 등록 callback 실행입니다.
2. 경계: manifest·HTTP 응답·CLI 입력은 경계에서 형식을 검사합니다. 원문 정리 영수증의 unknown은 진단용 보존 값이며 권한 판정에 쓰지 않습니다.
3. variant: 새 제품 상태 분기나 새 tagged-state 전이는 도입하지 않았습니다.
4. escape hatch: 새 코드에 `any` annotation, type assertion, non-null assertion, suppression은 없습니다.
5. 방어 계층: 프로세스·소켓·외부 receipt 실패는 실제 테스트 경계입니다. 제품 내부에 fallback/retry를 추가하지 않았습니다.
6. helper: 타입 predicate는 manifest 경계의 TypeScript narrowing을 담당합니다. 새 범용 framework는 없습니다.
7. 시험: 구현 전 red, 최종 contract 3개/unit 5개, 실제 코드 mutant 사멸 증거가 있습니다.
8. 인수: 새 함수는 3개 이하의 인수를 받습니다. `ToolInvocation`은 actor/tool/args/key를 함께 전달하는 실행 메시지입니다.
9. 중복 확인: 정리 뒤 PID/포트 증거는 과제의 명시적 수락 조건입니다. Finder 이동 후 같은 삭제를 반복하지 않았습니다.
10. 이름: 새 boolean은 `gatewayExited`, `socketsClosed`, `listenersClosed`, `rootTrashed` 등 결과의 존재를 표현합니다.
11. 로그: 새 출력은 테스트 증거용 안정 marker와 구조화 payload입니다. 제품 logger는 변경하지 않았습니다.

모든 새 소스 파일은 200 pure LOC 미만입니다. 최대는 rig의 157 pure LOC입니다. LSP는 기존 TypeScript 7 설치에 `tsserver.js`가 없어 초기화되지 않았습니다. 이를 숨기거나 의존성을 추가하지 않았으며 실제 `bun run typecheck`의 종료 코드 0을 별도로 확보했습니다.

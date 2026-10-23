# 보안 확인함 세 구현 경로 통합 검사

## 판정: FAIL

2026-10-23. 지정 체크아웃 `~/Developer/zigmini-security-9cecda8d`,
브랜치 `feat/security-inbox-allowlist-9cecda8d`에서 검사했습니다.
HEAD는 `55fd077a29e5084f84123f5c6cd498918d93a984`입니다.
구현은 커밋 전 공유 작업 트리에 있습니다.

**TypeScript 컴파일과 공백 검사는 PASS입니다. 고정 계약 준수는 FAIL입니다.**
세 경로는 상당 부분 같은 실제 API에 맞춰져 있지만, 그 API와 저장 구조가
`contract.md`와 다릅니다. 클라이언트 보고서는 lead의 수정 지시를 언급합니다.
그러나 이번 검증 지시는 `contract.md`를 고정 wire 계약으로 지정했습니다.
보고서의 설명만으로 고정 계약을 대체하지 않았습니다.

이 검증자가 작성한 파일은 이 보고서 하나입니다. 코드 수리, 계약 수정,
테스트 추가, 커밋, push, 다른 체크아웃 변경은 하지 않았습니다.
전체 검사, mutation, Android 빌드, 브라우저 및 emulator 실행도 하지 않았습니다.
아래 정적 발견은 실제 실행한 회귀 시험의 실패로 표시하지 않습니다.

## 입력과 실행 증거

먼저 `AGENTS.md`, `plan.md`, `contract.md`를 끝까지 읽었습니다.
세 `backend-implementation.md`, `web-implementation.md`,
`android-implementation.md`가 모두 존재하며 내용을 읽었습니다.
Bun 실행 skill을 읽었고, 실제 서버 handler, Store, 메시지/답변 연결,
웹 controller/renderer, Android transport/reducer/AppModel/설정 UI,
관련 시험과 mutation 연결 파일을 대조했습니다.

다음 검사를 실행했습니다. 작업 디렉터리는 위 지정 체크아웃입니다.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run typecheck
git --no-pager diff --check
```

캡처한 검사 출력은 다음과 같습니다. `TYPECHECK_EXIT`와 `DIFF_CHECK_EXIT`는
각 명령 직후 shell의 `$?`를 출력한 값입니다.

```text
$ bun host/heavy-slot.ts run test -- bun run typecheck
$ tsc --noEmit
TYPECHECK_EXIT=0
DIFF_CHECK_EXIT=0
CHECKS_DONE
```

`git --no-pager diff --check` 자체 출력은 없었습니다.
전체 monitor도 **exit 0**으로 종료했습니다. monitor 제한은 180초였습니다.
heavy test 슬롯 하나만 사용했고 Android/mutation 슬롯은 사용하지 않았습니다.
총 2개, Android 1개, mutation 1개 제한을 변경하지 않았습니다.
`env -i`를 사용하지 않았고 USER/LOGNAME을 변경하지 않았습니다.

전후 자원 관찰은 `df -h .`, `ps -axo comm=,rss=`로 했습니다.
디스크는 전후 모두 여유 42 GiB, 사용률 90%였습니다.
관찰한 최대 프로세스 RSS는 전 4,753,264 KiB, 후 4,748,800 KiB였습니다.
이는 호스트 snapshot이며 이 검사의 peak 또는 소유 프로세스 측정값은 아닙니다.
초기 `comm` 기반 fseventsd 검색은 값을 얻지 못했습니다.
이후 `pgrep -x fseventsd`로 PID를 구해 RSS 7,152 KiB를 확인했습니다.
fseventsd의 전후 증가량은 주장하지 않습니다.

공유 트리는 다른 담당자가 작업하는 중입니다. 이 exit 0은 실행 당시 입력의
결과이지 이후 모든 변경의 최종 통합 증거가 아닙니다.
특히 backend 보고서의 guard 수와 뒤에 읽은 실제 guard 수가 달랐습니다.
리드의 고정된 최종 트리 검사를 대체하지 않습니다.

보고서를 작성하는 동안 다른 담당자가 backend 사례를
`security-check.backend.test.ts`에서 `security-check.backend-cases.ts`로
분리했습니다. 분리 후 24개 사례를 확인했습니다.
이 실제 입력 변경 때문에 typecheck만 같은 heavy 명령으로 재실행했습니다.
두 번째 180초 monitor 결과도 **exit 0**입니다.

```text
$ bun host/heavy-slot.ts run test -- bun run typecheck
$ tsc --noEmit
TYPECHECK_RECHECK_EXIT=0
```

두 번째 실행 전후 디스크 여유는 42 GiB, 사용률은 91%였습니다.
최대 호스트 RSS는 전 5,133,120 KiB / 후 4,739,824 KiB,
fseventsd RSS는 전 6,128 KiB / 후 5,904 KiB였습니다.
전체 suite나 focused test는 재실행하지 않았습니다.

보고서 작성 후 `git --no-pager diff --check`도 exit 0이었습니다.
추적 전 보고서를 포함하기 위한 별도 명령
`git --no-pager diff --no-index --check /dev/null .omo/evidence/security-inbox-9cecda8d/integration-check.md`
은 출력 없이 exit 1이었습니다. 이는 새 파일과 빈 파일의 차이가 있는
no-index 결과이며 공백 진단은 없었습니다. 이 exit 1을 exit 0으로 표기하지 않습니다.

## 고정 계약과 구현의 불일치

### F01. 저장 구조와 generic inbox 경계가 다릅니다

- 계약: `contract.md:8,13,86-91`은 허용 값만
  `runtimePaths().data/security-allowed-values.json`에 원자 저장합니다.
  held/receipt는 메모리 전용이며 Store 스키마와 generic DecisionInfo를
  확장하지 않습니다. native counters와 일반 decision 이벤트도 그대로입니다.
- 실제: `src/store.ts:644-655`는 허용 값, revision, held 테이블을 만듭니다.
  `src/store.ts:684-706`은 generic decision 생성/상태 변경까지 수행합니다.
  `src/protocol.ts:88`, `src/decisions.ts:166-169`는
  `DecisionInfo.security`를 추가합니다.
  `src/main.ts:163,332`는 보안 상태 변경을 native decision refresh에 연결합니다.
- 두 클라이언트도 이 다른 구조를 사용합니다:
  `web/app.js:2684-2704,2902-2904,3236`,
  `android/core/src/main/kotlin/dev/zigmini/core/Decisions.kt:66-76`,
  `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:229-235`.
  따라서 한 경로만 계약대로 고치면 나머지 경로와도 맞지 않습니다.
  현재 구조에서 generic 원문이 발견됐다는 주장은 아닙니다.

### F02. 기억 지원 capability가 없습니다

- 계약: `contract.md:46,57`은 설정 GET의 `rememberSupported:true`와
  완전한 canonical detail을 승인 전제로 지정합니다.
- 실제: `src/security-check.ts:476`은 `{enabled}`만 반환합니다.
  웹은 `web/app.js:2579-2582`, Android는
  `android/core/src/main/kotlin/dev/zigmini/core/Gateway.kt:233-234`에서
  allowed-values GET 성공을 지원 증거로 대신 사용합니다.
- 양쪽이 같은 대체 탐지를 사용하지만 고정 capability 계약 검사는 FAIL입니다.

### F03. 목록 receipts가 없고 금지된 전용 detail GET에 의존합니다

- 계약: `contract.md:47,91,103,113`은 `{held,receipts}`를 반환하고
  별도 detail GET을 만들지 않습니다. legacy resolved도 목록 재조회 신호입니다.
- 실제: `src/security-check.ts:494-506`은 목록에 `{held}`만 반환하고,
  `/held/:id` GET을 추가합니다. `MessageGuard.list()`는 live 항목만 반환합니다
  (`src/security-check.ts:279-284`).
- 웹은 `web/security-inbox.js:61-79,97-109`,
  `web/app.js:1346-1347`에서 전용 GET으로 복구합니다.
  Android의 page에는 receipts 필드가 없고
  `android/core/src/main/kotlin/dev/zigmini/core/Gateway.kt:236-245`,
  `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:1255-1262`도
  전용 GET에 의존합니다. 계약 서버의 목록 receipt를 직접 적용할 수 없습니다.

### F04. 승인 요청 식별자와 멱등성 단위가 다릅니다

- 계약: `contract.md:48,59-60`은 `{send:true,remember:true}` 또는
  `{send:false}`만 사용하며 추가 요청 식별자를 만들지 않습니다.
  held ID와 정규화한 `(send,remember)`가 반복 요청의 기준입니다.
- 실제: `src/security-check.ts:513-528`은 expectedRevision/submissionId 쌍을
  처리하고 `src/store.ts:709-719`는 그 필드까지 intent 비교에 넣습니다.
  같은 send/remember라도 다른 submissionId 또는 revision이면 409가 됩니다.
- 웹 `web/security-inbox.js:120-123`과 Android
  `AppModel.kt:1281-1285` 모두 추가 필드를 보냅니다.
  legacy 요청을 허용하는 것은 맞지만, 고정된 신규 요청/동일 intent 계약과 다릅니다.

### F05. DELETE가 body와 revision CAS를 요구합니다

- 계약: `contract.md:52-54`는 body 없는 DELETE이고, 이미 없는 ID도 성공입니다.
  clear는 실행 시점의 모든 값을 지웁니다.
- 실제: `src/security-check.ts:546-554`는 body/expectedRevision이 없으면 400,
  `src/store.ts:762-765`는 stale revision이면 `allowlist_conflict` 409입니다.
  따라서 계약 그대로의 DELETE는 실패합니다.
- 웹 `web/security-inbox.js:218-223`과 Android
  `Gateway.kt:274-278`도 CAS body를 보냅니다. 양쪽 모두 계약과 다른 API에 맞춰졌습니다.

### F06. 재시작 및 오류 DTO가 다릅니다

- 계약: `contract.md:39,91`의 오류 코드 집합에는
  `state_persist_failed`, `payload_lost`가 없습니다.
  재시작 후 예전 held ID는 404여야 합니다.
- 실제: `src/security-allow.ts:3-18`은 두 코드와 추가
  `decisionId`, `submissionId`를 공개 상태에 넣습니다.
  `src/security-check.ts:191-197`은 DB held를 읽어 failed/payload_lost 또는
  unconfirmed로 바꿉니다. 전용 detail은 재시작한 opaque record도 반환합니다.
  `src/security-check.ts:496,504,532-539`도 추가 오류를 반환합니다.
- 클라이언트의 미확인 처리와 별개로, 고정된 메모리 수명과 오류 wire가 아닙니다.

### F07. 메시지 sent의 의미와 최초 POST 대기 동작이 다릅니다

- 계약: `contract.md:60,92,95`는 기존 gateway 전송 경로 접수를 message sent로
  유지하고 새 ACK 의존성을 만들지 않습니다. 최초 POST는 source callback을 기다립니다.
- 실제: `src/store.ts:781-785`는 `main.input.ack`까지 있어야 sent로 판정합니다.
  `src/hub.ts:849-865`에서 이미 acceptMainUser를 통과해 정상 반환한
  close-recovery 경로도 이 ACK가 없으면 processing/이후 unconfirmed가 됩니다.
  `src/security-check.ts:399-409`는 expectedRevision이 있는 신규 요청을
  callback 완료와 무관하게 먼저 반환합니다.
- 웹과 Android는 이 상태를 표시할 수 있지만 계약이 정한 메시지 접수 의미를
  검증한 구현은 아닙니다.

### F08. 답변 receipt에 원래 submission 식별자 검사가 없습니다

- 계약: `contract.md:93-94`는 같은 originalDecisionId와 원래 submissionId의
  결과만 해당 held의 전송 결과로 사용할 수 있다고 명시합니다.
- 실제: `src/security-allow.ts:37-39`의 answer receipt는 decisionId뿐입니다.
  `src/store.ts:776-779`는 decision status/reason만 확인합니다.
  `src/decisions.ts:214-217`은 원래 답변 claim 전에 receipt를 연결합니다.
- 정적 코드 경로상, 같은 질문이 다른 submission으로 이미 delivered인 경우도
  해당 receipt의 sent 조건에 들어갑니다. held dispatch catch는 이미 sent이면
  conflict를 무시합니다 (`src/security-check.ts:444`).
  다른 답변을 해당 held의 성공으로 오인할 수 있는 경로입니다.
  이 시나리오를 이번 검증에서 실행하지는 않았습니다.

### F09. 닫히지 않은 인용의 canonical fallback이 본문 전체입니다

- 계약: `contract.md:82`는 해당 값 시작부터 입력 끝까지만 허용하며
  일반 본문 전체를 기억하는 fallback을 금지합니다.
- 실제: `src/security-allow.ts:91`은 `enclosing?.end === null`이면
  입력 `text` 전체를 반환합니다. 탐지 값 앞의 일반 설명까지 허용 값이 됩니다.
  backend 시험도 이 동작을 기대합니다
  (`test/unit/security-check.backend-cases.ts:273-276`).
- 두 클라이언트는 받은 canonicalValue를 그대로 설명/기억 대상으로 표시하므로
  클라이언트 표시 일치만으로 이 계약 위반이 해소되지 않습니다.

### F10. 허용 목록 읽기 실패 시 기존 detector 보류를 유지하지 않습니다

- 계약: `contract.md:88`은 목록 손상/읽기 실패 때 자동 허용 없이
  원래 detector로 보류하고 legacy send-only를 유지할 수 있도록 합니다.
- 실제: `src/security-check.ts:214-220`은 탐지 뒤 Store 목록 읽기에 실패하면
  `allowlist_persist_failed`를 throw합니다. `hold()`까지 도달하지 않습니다.
  새 민감 입력은 보류 항목이 아니라 오류가 되며, 승인 화면도 생성되지 않습니다.
  읽기 실패를 빈 성공으로 숨기지는 않지만 고정된 보류 동작과 다릅니다.

## 실제 경로 사이에서 맞는 부분

다음은 소스 대조 결과입니다. 이 검증자가 동작 시험 통과를 주장하는 항목은 아닙니다.

| 항목 | 확인한 파일과 결과 |
| --- | --- |
| Command 2 | `src/security-check.ts:509-528`, `src/store.ts:728-748`: remember는 send와 명시적 true가 함께 있어야 켜집니다. legacy와 false는 허용값 INSERT/목록 revision 변경 분기를 통과하지 않습니다. cancel은 remember 타입 검사 전에 구분합니다. |
| 새 클라이언트 동의 | `web/security-inbox.js:120-123`, `AppModel.kt:1281`: 새 승인만 remember=true를 명시하며 취소에는 넣지 않습니다. 사전 설명은 `web/app.js:2602-2603`, Android `ui/SecurityHolds.kt:70-76`에 있습니다. |
| 실제 DTO 대응 | id/revision/conv/source/createdAt/originalDecisionId/status/remembered/allowlistRevision/errorCode와 canonical occurrence, AllowedValue metadata는 실제 backend와 양쪽 클라이언트에서 대응합니다. Android는 일부 추가 backend 필드를 소비하지 않습니다. 이는 고정 계약 준수와 별개입니다. |
| 중복 선택 잠금 | 웹 `security-inbox.js:124-126`, Android `AppModel.kt:1275-1282`는 await/launch 전에 상태를 잠급니다. 양쪽 표면은 같은 controller/model을 사용합니다. |
| 전역 상태 및 422 | `src/main.ts:153-162`는 wildcard state/resolved를 발행합니다. Android `AppModel.kt:717-725`는 대화 필터 전에 보안 이벤트를 처리하고, `Decisions.kt:287`은 422 held를 Blocked로 읽습니다. |
| 설정 위치 및 metadata | `web/index.html`의 기존 security section, Android `ui/Screens.kt:292-294,476-478`의 Manual 화면에 연결합니다. `ui/SecurityHolds.kt:121-125`는 값/종류/시각/client를 표시합니다. |
| 인증과 민감 응답 | `src/main.ts:634-647,665-675`에서 기존 appPortGate 뒤에 handler를 둡니다. approvedBy는 인증 문맥입니다. held/allowed/422는 no-store입니다. on/off PUT은 여전히 web-only입니다. |
| 초안 정책 | `web/app.js:2675-2680`은 빈 동일 대화 입력만 복구합니다. Android는 자동 복구하지 않는 설명을 표시하고 보안 선택 함수가 composer를 덮어쓰지 않습니다. |
| 검사기 격리 | 읽은 변경 파일 목록에 repository/release scanner, 규칙, repository allow JSON 변경은 없었습니다. runtime Store가 scanner에 연결됐다는 증거는 발견하지 못했습니다. runtime 승인 뒤 scanner 탐지 시험의 실행 결과는 리드 소유입니다. |

## 구현 보고서와 새 시험/guard 수

보고서 누락은 없습니다. 다만 **backend 수치가 현재 소스와 다르고 Android
최종 결과가 아직 없습니다.** 이를 최종 통합 PASS로 승격할 수 없습니다.

| 범위 | 보고서의 새 사례 / guard | 읽은 소스의 현재 사례 / guard | 정적 비율 판정 |
| --- | ---: | ---: | --- |
| Backend | 35 / 8 | 45 / 18 | 현재 최소 ceil(45/5)=9, 선언 수 기준 충족 |
| Web | 32 / 21 | 32 / 21 | 최소 7, 충족 |
| Android | 45 / 9 | 45 / 9 | 최소 9, 충족 |
| 합계 | 112 / 38 | 122 / 48 | 현재 최소 25, 선언 수 기준 충족 |

Backend 현재 수는 `security-check.backend.guards.ts`의 GUARDS 18개,
`security-check.backend-cases.ts`의 사례 24개와 이를 등록하는
`security-check.backend.test.ts:10-11`,
backend 보고서가 지정한 Hub 신규 3개로 계산했습니다.
backend 보고서 `backend-implementation.md:103-109`에는 여전히 8개 guard로 적혀
있습니다. 새로 보인 10개 guard의 실행 성공을 과거 226 pass로 추정하지 않습니다.
이 추가 변경을 원래 lane의 검증 완료로 소급하지 않습니다.

Web은 guard 21개 + 직접 UI 사례 9개 + decisions-web 신규 2개입니다.
Android는 core 12+6, app model 9, screen 7, guard 10, mutation runner 1입니다.
Android 일반 사례만 세면 44개이며 guard 9개는 그대로입니다.
이때 전체 일반 사례는 121개이고 필요한 최소도 25개입니다.
runner 1개와 후보 존재 검사 1개를 mutation guard로 세지 않았습니다.
같은 guard를 일반 실행과 mutation 실행에서 중복 계상하지 않았습니다.
리드 소유의 추가 shared contract 시험은 위 producer 수치에 섞지 않았습니다.
이 검증자가 추가한 시험/guard는 각각 0개입니다.

감시 영역과 실제 연결 파일:

- Backend: `canonicalSecurityValue`, `MessageGuard`,
  Store `claimSecurityHold`, `reserveSecurityDispatch`, `deleteSecurityAllowedValues`.
  `test/unit/security-check.backend.guards.ts:304-310`에 선언되어 있습니다.
  `security-check.mutation.guards.ts`가 기존 guard와 backend guard를 합치고
  `test/mutation/security-check.test.ts`가 이를 읽습니다.
  기존 16개/60초 기본 예산입니다.
- Web: `completeDetail`, `canRestoreHeld`, `heldView`,
  `createSecurityInbox`, `createAllowedValues`.
  `test/unit/security-web.guards.ts:376-382` 및
  `test/mutation/security-web.test.ts`에 연결되어 있습니다.
  웹 suite 자체의 현재 기본 예산은 24개/120초입니다.
  계약의 TS 16개/60초 제한을 웹에도 적용하는지는 리드가 최종 wiring에서
  정합성을 확인해야 합니다. 이 검증은 어느 예산도 변경하지 않았습니다.
- Android: `SecurityHoldsKt`의 securityCanChoose, securityCanApprove,
  securityAcceptRevision, securityResponseCurrent, securityIntent, securityBadge,
  securityCanonicalComplete, securityCanHide, securityHoldResult입니다.
  `SecurityHoldGuardTest.kt:10-18,66-79`와
  `SecurityHoldsMutationTest.kt`가 기존 CodeMutator를 사용합니다.
  보고서의 예산은 20개/각 2초입니다.

seed, killed/survived 수, mutation PASS는 이번 검증에서 생성하거나 주장하지
않습니다. 선언 수와 wiring 존재는 변이가 실제로 검출된 증거가 아닙니다.
일반 비동기 시험에는 사전 Promise/Deferred 관찰을 사용합니다.
`security-check.backend.guards.ts:205-214`에는 timer 취소 자체를 검사하는
0ms timer 대기가 있으므로, 모든 새 시험이 timer를 전혀 쓰지 않는다는
포괄적인 주장은 하지 않습니다.

보고서별 실행 증거 상태:

- Backend 보고서: focused 226 pass / 0 fail, exit 0을 기록했습니다.
  현재 추가 guard 10개까지 포함한 동일 입력 증거인지는 확인되지 않았습니다.
- Web 보고서: syntax/typecheck 및 focused 70 pass / 0 fail, exit 0입니다.
  이 검증에서는 재실행하지 않았습니다.
- Android 보고서 `android-implementation.md:142,149-161,193`:
  첫 실패와 입력 변경 이력을 남겼지만 최종 exit/JUnit 집계와 정리 결과는
  아직 기록하지 않았습니다. **최종 증거 미완료입니다.**

## 리드에게 남은 사항과 정리

고정 계약 불일치 F01-F10을 해결하거나, 정당한 변경 계약을 명시적으로 확정한
뒤 세 경로와 문서를 같은 기준으로 검증해야 합니다.
특히 F08 답변 receipt 식별과 F09 canonical 본문 fallback은 단순 문서 차이로
처리할 수 없는 동작 문제입니다. 보고서 수치와 Android 최종 증거도 갱신해야 합니다.

버그 203 / 개선 204 번호를 기준으로 읽었습니다.
이 검증은 기존 200-202나 패치 예정 노트를 수정하지 않았습니다.
전체 통합 gate, 실제 브라우저/emulator QA, fresh-seed mutation, 문서 마감,
단일 gate reviewer 검토, dev 통합/원격 확인은 지정대로 리드 담당입니다.
이번 작업에서는 그 검사들을 중복 실행하지 않았습니다.

소유 heavy monitor와 읽기 전용 shell 명령은 종료했습니다.
초기 Git pager도 닫았습니다.
gateway, provider, bridge, browser, emulator, fixture 디렉터리는 만들지 않았습니다.
운영 DB, 실제 폰, live provider, 버전, release 및 production을 건드리지 않았습니다.
다른 담당자의 변경을 보존했습니다. 후속 수정 전 기준으로 이 보고서는
리드 최종 gate에 넘길 **FAIL 증거와 미완료 항목 목록**입니다.

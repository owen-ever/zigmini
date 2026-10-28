# 보안 확인함 웹 구현 결과

2026-10-23. 버그 203 / 개선 204의 웹 구현을 완료했습니다.
작업 트리는 `~/Developer/zigmini-security-9cecda8d`이고 브랜치는
`feat/security-inbox-allowlist-9cecda8d`입니다. 커밋·push는 하지 않았습니다.
기존 200-202 항목은 변경하지 않았습니다.

## 결과와 편집 파일

집중 검사 최종 결과는 **70 pass / 0 fail, exit 0**입니다.
문법 검사와 프로젝트 TypeScript 컴파일도 같은 명령에서 통과했습니다.
실제 브라우저 QA, 전체 통합 검사, 변이 실행, 독립 게이트 검토의 통과를
의미하지는 않습니다. 이 작업들은 지정대로 리드에게 남겼습니다.

이 담당자가 편집한 파일은 다음 12개입니다.

- `web/app.js`
- `web/index.html`
- `web/style.css`
- `web/decisions.js`
- `web/decisions.d.ts`
- `web/security-inbox.js`
- `web/security-inbox.d.ts`
- `web/DESIGN.md`
- `test/unit/decisions-web.test.ts`
- `test/unit/security-web.test.ts`
- `test/unit/security-web.guards.ts`
- `.omo/evidence/security-inbox-9cecda8d/web-implementation.md`

공유 작업 트리의 backend·Android·문서·QA fixture 변경은 보존했습니다.
이 담당자는 `src/`, `android/`, `docs/`, CHANGELOG, 버전 파일,
공유 변이 실행기, QA fixture, 저장소 검사 규칙·허용목록을 편집하지 않았습니다.
새 의존성을 추가하지 않았습니다.

## 구현과 wire 기준

최신 작업 지시와 `backend-implementation.md`, 실제
`src/protocol.ts`, `src/security-allow.ts`, `src/security-check.ts`,
`src/store.ts`를 기준으로 연결했습니다. 같은 held ID와 opaque 보안 상태를
사용하는 계약에 맞춰 `DecisionInfo.security`를 사용합니다.
backend는 전용 detail GET과 허용값 삭제의 revision CAS를 제공합니다.
설정 GET은 `{enabled}`만 반환합니다.
보류 목록은 pending/processing만 반환하며 terminal은 전용 detail로 확인합니다.
웹은 이 실제 API를 사용합니다.
계약 문서 자체는 이 담당자가 수정하지 않았습니다.

- 기존 확인함의 보안 행은 `DecisionInfo.security`로 식별합니다.
  채팅과 확인함은 같은 held ID와 하나의 메모리 controller를 사용합니다.
  배지는 기존 서버 counters를 재사용하므로 보안 항목을 이중 합산하지 않습니다.
- 원문과 canonical 값은 `GET /api/security-check/held/:id`에서 받습니다.
  generic 질문 payload를 답변 폼으로 처리하지 않습니다.
  보안 항목에는 native answer request나 native dismiss를 만들지 않습니다.
- 승인 요청은 `POST /api/security-check/held/:id`의
  `{send:true,remember:true,expectedRevision,submissionId}`입니다.
  취소는 `{send:false,expectedRevision,submissionId}`입니다.
  첫 요청의 revision과 UUID submissionId를 유지합니다.
  응답 불명 뒤 명시적 GET에서 pending을 확인하고 다시 시도할 때도
  같은 요청 필드와 같은 intent를 재사용합니다.
  선택 전에 원본 전송과 정확 값 기억을 함께 설명합니다.
  legacy send-only 요청을 기억 승인으로 추정하거나 바꾸지 않습니다.
  `rememberSupported`라는 응답 필드에는 의존하지 않습니다.
  새 허용값 endpoint의 성공 응답으로 지원 여부를 확인하고,
  해당 보류의 전체 canonical detail까지 있어야 승인을 활성화합니다.
  구 서버에서 새 endpoint가 없으면 기억 승인을 보내지 않습니다.
- handler가 첫 await 전에 잠깁니다. 채팅과 확인함의 경합은 같은 잠금을
  사용합니다. 202는 processing이고 성공으로 표시하지 않습니다.
- HTTP, 전역 state 이벤트, dedicated detail과 reconnect snapshot을 revision으로
  병합합니다. 낮은 revision과 이전 연결의 HTTP 응답은 적용하지 않습니다.
  같은 revision에서는 없는 detail만 보충합니다.
  늦은 HTTP 실패가 이미 관찰한 terminal 상태를 뒤집지 않습니다.
- legacy resolved 이벤트는 dedicated GET을 실행하는 신호입니다.
  reconnect에서 live 목록에 없는 기존 미해결 ID도 dedicated detail로 확인합니다.
  404·목록 누락·전송 오류는 취소나 미전송 증거로 사용하지 않습니다.
  불확실하면 승인과 취소를 잠그고 상태 확인만 제공합니다.
  서버가 pending임을 명시적으로 확인한 뒤에만 다시 선택할 수 있습니다.
- remembered 결과와 전송 상태를 따로 표시합니다.
  failed/unconfirmed/processing은 초록 성공 상태가 되지 않습니다.
  terminal 숨김은 로컬 표시만 바꾸며 reconnect에도 유지됩니다.
- 메시지 취소·확정 실패의 초안은 같은 대화의 빈 입력창에만 한 번 복구합니다.
  새 텍스트·첨부·참조가 있으면 복구하지 않습니다.
  unconfirmed에서는 복구하지 않습니다.
  보류 답변의 원래 질문과 더 최신 답변 폼은 유지합니다.
- 설정의 기존 보안검사 section 안에 허용값 목록을 추가했습니다.
  전체 canonical 값, 종류, ISO 승인 시각, 승인 client를 표시합니다.
  개별 제거와 전체 삭제는 설명이 있는 inline 확인을 사용합니다.
  DELETE body는 `{expectedRevision:<현재 목록 revision>}`입니다.
  성공 뒤 GET으로 실제 목록을 확인합니다.
  불명확한 삭제를 자동 반복하거나 빈 목록 성공으로 바꾸지 않습니다.
  loading/empty/error/retry/offline/busy를 구분합니다.
- 기존 text-btn, inbox, inline 삭제 확인과 토큰을 재사용했습니다.
  canonical 값은 공백·개행을 유지하고 좁은 화면에서 줄바꿈합니다.
  민감한 legacy held 이벤트는 개발 로그로 복사하지 않습니다.

## 실행한 검사와 결과

모든 heavy 명령은 지정 작업 트리에서 실행했습니다.
`env -i`를 사용하지 않았으므로 실제 USER/LOGNAME을 유지했습니다.
총 2개, Android 1개, mutation 1개라는 공유 슬롯 제한을 바꾸지 않았습니다.
이 담당자는 한 번에 test 슬롯 하나만 사용했습니다.
각 실행은 180초 상한의 background monitor로 시작했습니다.

최종 소스에서 실행한 명령입니다.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- sh -c \
  'node --check web/app.js && bun run typecheck && bun test test/unit/decisions-web.test.ts test/unit/security-web.test.ts'
```

결과:

- `node --check web/app.js`: 성공.
- `bun run typecheck` (`tsc --noEmit`): 성공.
- 지정한 두 웹 테스트: **70 pass, 0 fail, 47 ms**, 전체 명령 **exit 0**.
- `git --no-pager diff --check`: **exit 0**.

첫 집중 실행은 57 pass / 2 fail, exit 1이었습니다.
새 revision 병합이 entry 객체를 교체해서 HTTP finally가 오래된 객체의
busy만 해제하는 결함을 발견했습니다. 같은 entry 객체를 유지하도록 수정했습니다.
후속 변경은 이전 연결 응답 차단, terminal 행 즉시 숨김,
같은 revision detail의 복구 초안 보충을 포함하며 각각 집중 회귀로 확인했습니다.
이후 Android 담당자의 실제 API 대조에서 설정 GET에 지원 필드가 없다는
오류를 확인했습니다. 지원 탐지를 새 허용값 endpoint로 옮기고,
보류 목록의 receipts 가정을 제거했으며 승인/취소에 revision·submissionId를
추가했습니다. 최종 70개 통과는 이 수정들을 모두 포함한 결과입니다.
전체 test:all은 중복 실행하지 않았습니다.

LSP 진단은 실행 환경에서 실패했습니다. TypeScript 7.0.2 설치에
`tsserver.js`가 없고 HTML/CSS용 Biome 서버도 설치되어 있지 않습니다.
의존성 추가나 진단 억제로 우회하지 않았습니다.
실제 TypeScript 컴파일의 성공은 위 명령으로 별도 확인했습니다.

## 새 테스트와 mutation handoff

새 사례는 **32개**입니다.

- `security-web.guards.ts`: **21개**의 지정 mutation guard.
- `security-web.test.ts`: 위 guard 21개 실행과 실제 app 함수 동작 사례 **9개**.
- `decisions-web.test.ts`: 보안 항목 native 동작 차단과 ID 병합 사례 **2개**.

guard를 일반 실행과 변이 실행으로 중복 계산하지 않습니다.
비율은 **21 / 32 = 65.63%**이고 필요한 최소는
`ceil(32 / 5) = 7`개입니다.
문구 snapshot은 추가하지 않았습니다. 실제 요청 필드, 잠금,
병합, 상태, canonical bytes, 폼 보존, 숨김, 삭제 결과를 검사합니다.
비동기 검사는 동작 전에 등록한 Promise 신호를 사용합니다.
새 테스트에는 sleep이나 polling delay가 없습니다.

기존 `Guard` / `MutationRegion` 인터페이스와
`load(_src, root)`를 재사용합니다.
리드의 변이 suite가 복사할 소스는 `web/security-inbox.js`입니다.
guard 모듈은 `test/unit/security-web.guards.ts`입니다.
`MUTATION_REGIONS`는 다음 anchor를 export합니다.

| 파일 | anchor |
| --- | --- |
| `web/security-inbox.js` | `export function completeDetail` |
| `web/security-inbox.js` | `export function canRestoreHeld` |
| `web/security-inbox.js` | `export function heldView` |
| `web/security-inbox.js` | `export function createSecurityInbox` |
| `web/security-inbox.js` | `export function createAllowedValues` |

21개 guard는 명시적 동의, 이중 선택, cancel, 역순 HTTP/event,
transport loss, 404, capability/detail, revision, reconnect, 로컬 숨김,
새 초안 보호, 설정 CAS·삭제 불명·live 변경·offline·오류,
terminal 뒤 transport 실패, dedicated receipt 복구, 409, 202,
기억 성공 뒤 dispatch 실패, 실제 endpoint를 통한 지원 탐지,
구 서버의 기억 승인 차단을 관찰합니다.
요청 검사는 UUID·expectedRevision과 명시적 remember를 확인하고,
pending 확인 후 재시도의 동일 submissionId·intent 유지도 확인합니다.
실제 소스 변이 실행은 리드 소유이므로 seed·kill 수·survivor 통과를
이 보고서에서 주장하지 않습니다. 공유 runner는 편집하지 않았습니다.

## 리드 실제 QA 표면과 선택자

실제 브라우저/에뮬레이터 QA는 수행하지 않았습니다.
리드는 기존 실제 gateway + fake provider fixture를 사용해야 합니다.
일반 mock 함수 기반 집중 테스트는 실제 UI QA를 대체하지 않습니다.

| 표면 | 선택자 / 행동 |
| --- | --- |
| 확인함 열기 | `#toggle-inbox`, `#inbox`, `#inbox-list`, `#inbox-badge` |
| 같은 held ID의 두 사본 | `.security-inbox-item[data-held-id]`, `.security-card[data-held-id]` |
| 정확 값·상태·사전 설명 | `.security-value`, `.security-status`, `.security-question` |
| 결합 승인 | `.security-approve` |
| 이번 전송 취소 | `.security-cancel` |
| 미확인 복구 | `.security-refresh` |
| inline 삭제 | 보안 행의 `.inbox-dismiss-open`, `.security-dismiss-confirm`, `.inbox-dismiss-keep` |
| 작성 중 입력 | `#input`, 원래 질문의 기존 답변 폼 |
| 보안 설정 | `#settings #security-check` |
| 허용값 상태와 목록 | `#security-allowed-status`, `#security-allowed-list`, `[data-allowed-id]` |
| 목록 재확인 | `#security-allowed-refresh` |
| 전체 삭제 | `#security-allowed-clear` |
| 삭제 inline 확인 | `#security-allowed-confirm`, `#security-allowed-remove`, `#security-allowed-keep` |

desktop/mobile × light/dark에서 다음을 확인해 주세요.

1. 하나의 보류가 같은 ID의 행·채팅 사본으로 나타나는지 확인합니다.
   다른 대화의 보류도 확인함에 남는지 확인합니다.
2. 양쪽 승인/취소를 경합시켜 즉시 잠금과 한 번의 POST를 확인합니다.
   전송과 기억 설명, 전체 canonical 개행·긴 값 줄바꿈도 확인합니다.
3. 다른 client 해결, 늦은 HTTP, disconnect/reconnect, 202,
   실패, 404와 미확인 상태를 확인합니다.
   미확인을 성공으로 표시하거나 자동 재전송하지 않아야 합니다.
4. 메시지 취소 때 빈 입력만 복구하는지 확인합니다.
   새 텍스트·첨부·참조와 원래 질문의 더 최신 답변 폼을 보존해야 합니다.
5. 허용값의 정확 값·종류·시각·client를 확인합니다.
   개별/전체 삭제, inline 설명·keep 초점, loading/empty/error/offline/busy,
   결과 불명 뒤 GET 재확인을 확인합니다.
6. 설정 GET이 `{enabled}`만 반환해도 새 허용값 endpoint와 canonical detail이
   있으면 승인이 활성화되는지 확인합니다. 새 endpoint가 없는 구 서버에서는
   기억 승인이 비활성화되어야 합니다.
7. failed/unconfirmed 항목의 로컬 숨김이 즉시 양쪽 표면에 적용되고
   reconnect에서 되살아나지 않는지 확인합니다.

## 자원과 남은 통합 작업

시작/종료 관찰에서 사용 가능한 디스크는 모두 42 GiB, 사용률은 90%였습니다.
관찰한 최대 프로세스 RSS는 시작 2,757,056 KiB, 종료 2,641,984 KiB입니다.
이는 호스트 snapshot이며 이 담당자의 프로세스나 테스트 peak라고 주장하지 않습니다.
초기 구현 후 fseventsd RSS는 12,080 KiB였습니다.
첫 자원 명령의 fseventsd 필터는 값을 찾지 못해 exit 1이었고,
마지막에는 PID를 찾아 실제 RSS를 확인했습니다.
실제 API 수정 후에도 디스크는 42 GiB, 사용률은 90%였습니다.
이 수정 실행 전/후 최대 호스트 프로세스 RSS는
5,293,728 / 5,562,128 KiB였고, 종료 시 fseventsd RSS는 7,456 KiB였습니다.
이 수치도 호스트 snapshot이며 이 담당자의 테스트 메모리라고 주장하지 않습니다.

모든 시작한 test monitor와 읽기 전용 terminal 명령은 종료했습니다.
한 번 열린 Git pager도 닫았습니다.
실제 gateway·bridge·provider·브라우저 탭·에뮬레이터·운영 DB를 열지 않았습니다.
새 테스트는 메모리 fake transport만 사용하므로 남은 fixture 프로세스나
임시 runtime 디렉터리가 없습니다.

웹 담당 범위에서 확인된 미해결 집중 테스트 실패는 없습니다.
남은 작업은 리드의 최종 통합 보안검사·전체 검사·새 seed 변이 실행,
실제 브라우저/에뮬레이터 QA, 요청된 단일 gate reviewer 검토입니다.
dev 통합·원격 반영·운영 배포의 완료는 이 보고서가 주장하지 않습니다.

## 최종 보고 정정

`DecisionInfo.security` 사용을 계약과 다른 구현이라고 설명한 문장을
삭제했습니다. 같은 ID의 opaque 보안 상태와 전용 detail을 사용하는 구현입니다.
현재 코드는 설정 응답의 가상 지원 필드나 보류 목록의 receipts 배열을
읽지 않습니다. 새 허용값 endpoint의 성공 응답과 전체 canonical detail이
승인을 활성화하며, 승인에는 expectedRevision·submissionId·remember=true가
포함됩니다.

이 정정에서는 보고서만 바꿨습니다. 소스·테스트는 직전 70 pass / 0 fail,
exit 0 결과의 입력과 같습니다. 따라서 같은 문법·타입·집중 검사 결과를
재사용했으며 중복 실행하지 않았습니다.

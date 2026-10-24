# 백엔드 보안 확인함 조사와 최소 계약 제안

## 범위와 결과
- 조사일: 2026-10-23. 작업 위치: `~/Developer/zigmini-security-9cecda8d`.
- 브랜치 `feat/security-inbox-allowlist-9cecda8d`를 확인했습니다. `AGENTS.md`와 같은 증거 폴더의 `plan.md`를 읽었습니다.
- 이 문서만 작성했습니다. 아래 계약은 구현 제안이며 현재 API와 구분합니다. 테스트, 커밋, 운영 명령은 실행하지 않았습니다.
- 실제 origin/dev의 새 clone을 기준으로 조사했습니다. 과거 PR1-19의 보존 발견은 별도 보류 과제이며 새 소스 유출로 분류하지 않습니다. 검사 범위나 실패 기준을 줄이지 않습니다.

## 현재 흐름과 확인한 근거
| 대상 | 현재 동작과 근거 |
| --- | --- |
| 탐지 | `SecurityChecker.occurrences`는 정규식의 `match[group]` 원문을 반환합니다. 화면 조각이나 redacted 값을 반환하지 않습니다. 엔트로피와 배포 허용 규칙을 먼저 적용합니다. `src/security-check.ts:93-113`. |
| 값의 한계 | `SecurityOccurrence`에는 kind/value/text/line/column만 있고 rule id, 끝 위치, canonical 값은 없습니다. `src/security-check.ts:16-23`. 키 규칙은 PEM 시작 표식만, 홈 규칙은 계정 루트까지만, internal-url은 호스트 그룹만 잡습니다. `scripts/secret-scan.rules.json:3`, `:16`, `:20`. 따라서 탐지 값 전체가 실제 비밀 값 전체라는 가정은 틀립니다. |
| 저장소 조각 | 저장소 CLI의 `redact`는 앞 4글자와 길이만 남깁니다. 이 결과를 runtime 허용 값으로 쓰면 안 됩니다. `scripts/secret-scan.ts:35-36`. |
| 일반 메시지 | `Hub.sendText`는 참조를 포함해 만든 `prompt.text`를 검사하고 `acceptMainUser` 전에 멈춥니다. closure가 text/src/trust/images/referenceIds를 보유합니다. draft는 trim된 본문입니다. `src/hub.ts:818-858`. |
| 답변 입력 | `answerTexts`는 response.value/comment/각 answers.text를 검사합니다. selected는 사용자가 새로 쓴 자유문이 아닙니다. 파서는 selected를 문자열 배열로 제한합니다. `src/decisions.ts:43-48`, `:111-127`. |
| 답변 보류 | `DecisionService.answer`는 저장소 claim보다 먼저 검사합니다. 재개 closure는 원래 id/input으로 `answer(..., true)`를 호출합니다. `src/decisions.ts:202-223`. 따라서 보류 취소는 원래 질문의 취소와 달라야 합니다. |
| 민감 본문 소유권 | `MessageGuard.held`의 info와 send closure가 메모리에서 원문을 보유합니다. `holdOrPass`는 답변을 예외에 넣으며 HTTP는 422 held로 반환합니다. `src/security-check.ts:145-185`, `src/decisions.ts:649-650`. |
| send/drop | `decide`는 await 전에 Map에서 삭제합니다. 중복 callback 실행은 막지만 실패/진행/재조회 결과가 사라집니다. drop callback은 없습니다. drop은 삭제만 합니다. `src/security-check.ts:193-200`. |
| 현재 held API | GET `/api/security-check/held`; POST `/api/security-check/held/:id`의 `{send:boolean}`. 성공 `{id,outcome:"sent"|"dropped"}`, 미상 404, callback 예외 502입니다. 예외 message가 응답에 포함되므로 새 계약은 안전한 오류 코드만 반환해야 합니다. `src/security-check.ts:224-241`. |
| 현재 이벤트 | 보류 info 전체를 `security-check.held`로 publish하고 resolved는 id/outcome만 publish합니다. `src/main.ts:153-155`, `:654-658`. 이것은 Store 이력이 아닙니다. |
| 재연결 | WS open은 topic을 구독합니다. held snapshot 자동 재전송은 없습니다. publish는 양쪽 서버의 live topic으로 보냅니다. `src/main.ts:847-860`, `:880-889`. 새 클라이언트는 GET snapshot과 이벤트를 합쳐야 합니다. |
| 기존 확인함 | DTO는 revision/submissionId/payload/status/allowedActions를 제공합니다. `src/protocol.ts:87-115`. GET/list/answer/dismiss가 있습니다. `src/decisions.ts:608-648`. |
| 기존 중복 보호 | Store claim은 transaction 안에서 submission 비교, revision 비교, fresh 판정을 합니다. `src/store.ts:1620-1668`. 하지만 보안 검사는 이 claim보다 앞이므로 동일한 민감 답변 재요청으로 held가 여러 개 생길 수 있습니다. `src/decisions.ts:202-223`. |
| native dispatch 의미 | 답변 callback은 실제 수신을 await하지 않습니다. sendLive 실패는 receipt_unknown이며 dispatchMain/Work는 비동기입니다. 단순 callback 반환을 실제 모델 수신으로 부르면 안 됩니다. `src/decisions.ts:226-244`, `:278-284`. |
| 설정 | GET은 양쪽 포트, PUT on/off는 trusted web만 허용합니다. 파일 저장 후 메모리를 바꾸고 이벤트를 보냅니다. `src/security-check.ts:155-159`, `:205-222`. 임시 파일 rename 방식은 `src/voice-setting.ts:21-33`입니다. |
| 인증 | 보안 API는 appPortGate 뒤에 있습니다. 승인 기기 credential과 app-only 헤더 검사를 유지해야 합니다. `src/main.ts:611-636`, `:654-664`, `src/enroll.ts:168-174`. |
| 설치 격리 | runtimeHome은 ZIGMINI_HOME → ZGW_HOME → 기본 홈입니다. data는 layout과 ZGW_DATA_DIR로 결정합니다. securityCheckFile은 그 data 아래입니다. `src/runtime/paths.ts:88-112`. |

## 최소 변경 경계
- 탐지 규칙과 `scripts/secret-rules.ts`를 변경하지 않습니다. runtime 전용 canonical 추출/필터/저장 계층을 `MessageGuard`에 둡니다. 저장소 검사 모듈은 이 계층을 import하거나 runtime 파일을 읽지 않습니다.
- 일반 확인함에는 `method:"confirm"`, `payload:{kind:"security-check",heldId}`만 저장합니다. 실제 원문, occurrences, draft, 답변 input은 저장하지 않습니다. heldId와 확인함 id는 같은 UUID를 사용합니다.
- 기존 method/status의 SQL 제한을 확장할 필요가 없습니다. `src/store.ts:616-630`이 현재 제한입니다. 보안 확인함 생성/전이용 Store 메서드는 필요합니다.
- `DecisionService`는 payload.kind를 검사해 보안 항목을 전용 resolver로 보냅니다. native observe/reconcile/deadline/dispatch 경로에서 제외합니다. 일반 claim은 follow-up prompt를 만들 수 있으므로 보안 항목에 사용하지 않습니다 (`src/store.ts:1684-1693`).
- 일반 `/api/decisions` 페이지/카운터와 `decision.updated`에는 opaque 항목만 사용합니다. 기존 native 질문의 payload/answer는 보안 승인 질문을 만들기 위해 수정하거나 모델에 보내지 않습니다.
- 보안 항목에 대한 `/answer`는 `mode:"answer",response:{confirmed:boolean}`과 선택적 최상위 `remember:boolean`을 전용 분기에서 받습니다. 신규 승인은 `remember:true`를 명시합니다. 일반 native 파서는 확장하지 않습니다. `/dismiss`는 보안 전송 취소이며 resume/recheck/request_permission은 400입니다. 원래 native 질문에 dismiss를 전달하지 않습니다.

## 제안 API 계약
아래 새 필드는 추가형입니다. 기존 경로와 `{send}`를 유지하되 모든 경로가 같은 단일 resolver를 호출합니다.

| 경로 | 요청과 응답 |
| --- | --- |
| GET `/api/security-check/held` | 기존 `{held:[...]}` 유지. pending/processing 항목을 반환합니다. 새 클라이언트의 전체 상태 복구는 확인함 목록과 detail을 함께 사용합니다. |
| GET `/api/security-check/held/:id` | 신규. `{id,decisionId,revision,conv,source,createdAt,status,findings,occurrences,draft?,originalDecisionId?,allowlistRevision,remembered,errorCode?}`. pending/processing에만 원문 필드를 제공합니다. terminal은 원문을 제거합니다. |
| POST `/api/security-check/held/:id` | 기존 `{send:boolean}` 허용. 신규 승인은 `{send:true,remember:true,expectedRevision,submissionId}`입니다. revision/submissionId 중 하나만 추가하면 400입니다. 서버는 기존 요청에도 내부 submission을 배정합니다. |
| POST 성공/진행 | `{id,decisionId,revision,status,outcome?,allowlistRevision,remembered,errorCode?}`. terminal은 200, processing은 202입니다. 기존 outcome은 sent 또는 dropped만 유지합니다. failed/unconfirmed에는 outcome을 넣지 않습니다. |
| POST 충돌 | 같은 submissionId+같은 요청은 저장된 최신 결과를 반환합니다. 같은 submissionId의 다른 요청 또는 stale revision은 409 `{error:"held_conflict",held:<원문 없는 상태>}`입니다. 없는 id는 404입니다. |
| POST 저장 실패 | 503 `{error:"allowlist_persist_failed",held:<상태>}`. 원문/exception message는 반환하지 않습니다. callback은 0회이며 remembered=false입니다. |
| GET `/api/settings/security-check/allowed-values` | 신규. `{revision,values:[{id,value,kind,ruleIds,approvedAt,approvedBy:{client:"web"|"android",deviceId:null|string},heldId}]}`. value는 승인한 완전 원문입니다. |
| DELETE `/api/settings/security-check/allowed-values/:id` | 신규. `{expectedRevision}` 필요. 성공 `{revision,removed:1}`. 없는 id도 같은 revision에서는 removed=0입니다. |
| DELETE `/api/settings/security-check/allowed-values` | 신규. `{expectedRevision}` 필요. 성공 `{revision,removed:number}`. 설정 UI가 전체 삭제 결과를 설명하고 호출합니다. |
| 삭제 오류 | stale revision 409 `{error:"allowlist_conflict",revision}`; 쓰기 실패 503 `{error:"allowlist_persist_failed"}`. 실패 시 디스크/메모리 목록은 그대로입니다. |

- 새 목록/삭제/상세/결정 API는 trusted web과 승인된 Android에 허용합니다. 기존 on/off PUT의 web-only 제한은 유지합니다. appPortGate를 우회하는 새 공개 경로는 만들지 않습니다.
- 상세/목록 응답은 `Cache-Control:no-store`입니다. 로그와 일반 이벤트에는 원문을 넣지 않습니다. 현재 legacy `security-check.held` DTO는 호환 기간에 인증된 chat 화면으로만 유지하며 Store에 기록하지 않습니다.
- dispatch/persistence 예외의 message/stack/cause는 일반 로그, 확인함 payload/reason, HTTP, 이벤트에 그대로 복사하지 않습니다. 경계에서 고정 errorCode와 opaque id만 남깁니다. 예외에 합성 민감 sentinel을 넣고 모든 출력에서 sentinel이 없는지 확인하는 회귀 사례가 필요합니다. 현재 502의 raw message 반환은 `src/security-check.ts:235-236`입니다.
- 신규 `security-check.state` 이벤트 data는 `{id,decisionId,revision,status,allowlistRevision,remembered,errorCode?}`입니다. `security-check.allowed-values.updated`는 `{revision}`만 보냅니다. 기존 resolved 이벤트는 sent/cancelled에서만 기존 outcome으로 발행합니다.
- 일반 확인함 status 매핑은 pending→pending, processing→submitted, sent→delivered, cancelled→closed, failed/unconfirmed→needs_review입니다. 보안 detail의 status가 최종 의미를 결정합니다. sent는 게이트웨이의 기존 전송 경로가 접수한 결과이며 모델 답변 완료를 뜻하지 않습니다.
- 승인 전에 화면은 “원본 값을 전송하고 이 정확한 값을 기억함”을 설명합니다. 취소는 이번 전송만 멈춥니다. answer 취소 후 원래 질문은 답변되지 않은 상태로 남습니다.
- **Command 2 동의 경계:** `send:true`에서 `remember` 누락 또는 false는 기존 일회 전송입니다. 목록 파일 생성/쓰기와 metadata 추가는 0회, 목록 revision은 불변, remembered=false입니다. Android 버전이나 접속 경로로 기억 동의를 추정하지 않습니다.
- 신규 web/app은 설명이 붙은 한 번의 승인 행동으로 `remember:true`를 보냅니다. 추가 질문은 없습니다. send=true에서 remember가 존재하면서 boolean이 아니면 400이며 전송/등록 모두 0회입니다.
- send=false, 보안 confirmed=false, dismiss는 remember의 누락/true/false/잘못된 타입과 무관하게 등록하지 않습니다. 취소 분기는 remember 검증/저장보다 먼저 실행합니다. 다른 id/revision/submission 검증은 유지합니다.
- idempotency 비교에는 정규화한 동의 intent를 포함합니다. 일회 전송이 claim된 뒤 remember=true로 바꾼 요청은 409이며 사후 등록하지 않습니다. 취소의 remember는 무시합니다. legacy와 신규 승인 경쟁에서도 먼저 claim한 요청의 동의만 적용합니다.

## canonical 값과 원문 소유권
- `SecurityOccurrence`에 내부용 `ruleId,start,end,canonicalValue`를 추가합니다. 기존 value/좌표는 화면 호환용으로 유지합니다. canonicalValue는 모델이 아니라 서버의 원본 입력에서 추출합니다.
- 토큰/이메일/IP/기기번호/credential 캡처 그룹은 잘리지 않은 그룹 원문 전체를 사용합니다. 대소문자 변환, trim, CIDR, 도메인, substring 비교를 하지 않습니다.
- 부분 탐지 규칙에는 runtime 전용 완전 범위를 사용합니다. home은 해당 루트부터 공백/따옴표까지의 전체 경로, internal-url은 동일 URL 토큰 전체, SSH는 해당 키 레코드 전체입니다.
- PEM은 같은 BEGIN/END 종류의 전체 블록을 사용합니다. 종료 표식이 없는 입력은 시작 표식부터 그 입력 끝까지를 canonical로 사용합니다. 뒤에 본문이 붙은 다른 입력은 다른 canonical입니다. BEGIN 표식 승인으로 모든 키를 통과시키지 않습니다.
- runtime 필터는 매 occurrence의 canonical 전체가 목록에 정확히 있으면 그 occurrence만 제거합니다. 겹친 규칙은 각각 판정합니다. 한 값을 승인했다고 다른 토큰/하위 경로/다른 URL을 허용하지 않습니다.
- 목록은 value 문자열로 정확히 중복 제거하고 kind/ruleIds는 그 값의 관찰 메타데이터로 병합합니다. 종류 전체를 허용하는 entry는 없습니다. 명시적 remember=true 승인에서만 held snapshot의 탐지 canonical 전체를 등록합니다.
- 과거 held를 목록 변경으로 자동 전송하지 않습니다. 삭제/전체 삭제도 이미 승인해 시작한 dispatch를 되돌리지 않습니다. 다음 검사부터 삭제된 값이 다시 보류됩니다.
- closure는 승인 당시 검사한 prompt/첨부/참조의 불변 snapshot을 사용해야 합니다. 현재처럼 referenceIds를 다시 해석한 뒤 checked=true로 건너뛰면 검사한 내용과 전송 내용이 달라질 수 있습니다 (`src/hub.ts:823-844`).
- message draft는 기존 본문만 복구하며 첨부/참조 복구는 별도 클라이언트 snapshot의 책임입니다. answer에는 현재 draft 필드가 없습니다 (`src/security-check.ts:30-33`, `:183-185`). 서버는 다른 클라이언트의 최신 draft를 덮어쓰라고 지시하지 않습니다.

## 저장 순서와 실패 의미
- runtime 목록은 `runtimePaths().data` 아래 전용 파일 `security-allowed-values.json`에 둡니다. `{version:1,revision,values}` 형식과 owner-only 디렉터리/파일 권한을 사용합니다. 저장소/패키지/원격 동기화에 넣지 않습니다.
- 파일 생성 0600, 디렉터리 0700, 같은 디렉터리의 임시 파일+rename을 사용합니다. 현재 설정 writer는 권한을 명시하지 않으므로 민감 목록에 그대로 재사용하지 않습니다 (`src/voice-setting.ts:23-28`).
- 한 gateway 안에서 기억 승인/삭제/전체 삭제를 하나의 직렬 쓰기 큐로 처리합니다. 디스크 commit 후에만 메모리 revision/목록을 교체합니다. 손상 파일은 빈 목록으로 덮어쓰지 말고 목록 변경과 remember=true 승인을 503으로 막습니다. 기존 held의 일회 전송은 목록 쓰기를 요구하지 않습니다.
- **기억 승인 순서:** held를 동기적으로 processing으로 claim → 목록을 먼저 원자 저장 → remembered=true 기록 → callback을 최대 1회 시작 → 결과 저장/발행. 처리 중 다른 요청은 callback을 실행하지 않습니다.
- **일회 전송 순서:** processing claim → 목록 저장 없이 callback을 최대 1회 시작 → 결과 저장/발행. remembered=false를 유지하며 현재의 일회 보안 우회만 적용합니다. 다음 동일 값 전송은 다시 검사합니다.
- **목록 저장 실패:** callback 미실행, 새 값 미등록, failed/remembered=false. 같은 요청 재전송은 실패 결과만 반환합니다. 재시도는 명시적인 새 submissionId와 최신 revision으로, callback 미시작인 이 경우에만 허용합니다.
- **목록 저장 성공 후 전송 전 실패:** remembered=true를 유지하고 failed로 표시합니다. 사용자는 목록을 삭제할 수 있습니다. 자동 재전송은 없습니다.
- **전송 결과 불명:** 원격 전달 시도가 시작됐거나 native receipt가 불명하면 unconfirmed입니다. remembered는 명시적 기억 승인 저장 성공일 때만 true이며 일회 전송에서는 false입니다. 같은 held를 다시 전송하지 않습니다. 단순 HTTP 실패를 전송 실패 확정으로 바꾸지 않습니다.
- **답변 경로:** `answer()` 반환만으로 sent를 확정하지 않습니다. 원래 decision의 delivered/needs_review와 연계해 processing→sent/unconfirmed를 결정합니다. 원래 질문 revision 충돌은 callback 접수 전 failed입니다.
- **재시작:** 허용 목록은 유지합니다. held 원문과 closure는 복원하지 않습니다. opaque pending은 failed/errorCode=payload_lost, dispatch 시작 여부가 불명인 processing은 unconfirmed로 복구합니다. 원문 재생이나 모델 재질문은 없습니다.
- opaque claim/result는 원래 Store에 보존하고 원문을 넣지 않습니다. 파일 commit과 Store commit 사이 중단은 기억 여부를 목록의 heldId 메타데이터로 확인합니다. 결과 저장에 실패해도 자동 dispatch하지 않습니다.
- 같은 답변의 held key는 originalDecisionId+원래 submissionId이며 내용이 다르면 409입니다. 메시지는 선택적 `input.text.data.submissionId` UUID를 추가해 재전송을 식별합니다. id 없는 기존 메시지는 새 전송으로 취급합니다.
- 이벤트는 id+revision으로 병합하고 낮은 revision은 무시합니다. HTTP보다 이벤트가 먼저 와도 terminal을 processing으로 되돌리지 않습니다. reconnect는 GET snapshot/detail로 복구하며 404는 “재시작 등으로 원문 없음”이지 sent가 아닙니다.

## 기존 시험을 바탕으로 한 최소 결정적 행렬
| 시험 | 최소 assertion과 기존 위치 |
| --- | --- |
| 탐지/정확 값 | 토큰 중복, 혼합 신규 값, 경로 형제, 같은 BEGIN의 다른 PEM, URL 포트/경로 차이, case 차이를 시험합니다. 기존 값/좌표 guard는 `test/unit/security-check.guards.ts:43-97`입니다. canonical guard를 여기에 추가합니다. |
| 보류/취소 | 승인 전 prompt/Store 원문 0건, cancel 후 callback/목록 쓰기 0회, 원래 질문 pending을 확인합니다. 기존 Hub 사례 `test/unit/hub.test.ts:2067-2106`, 답변 422 사례 `test/unit/security-check.test.ts:34-56`. |
| 자유문 | value/comment/answers.text 각각 보류, selected/boolean은 기존 파서 계약 유지. 현재 추출 근거 `src/decisions.ts:43-48`; 기존 답변 fixture `test/unit/security-check.test.ts:41-55`. |
| 경쟁/중복 | 제어 가능한 Promise로 callback을 멈추고 두 HTTP 승인과 legacy 승인을 동시에 제출합니다. callback=1, claim revision 단조 증가, 같은 submission 재시도 결과 동일, 다른 내용 409를 확인합니다. 기존 API guard `test/unit/security-check.guards.ts:123-146`. |
| legacy/신규 동의 | 기존 `{send:true}`, remember=false, 신규 remember=true를 각각 호출해 callback=1과 목록 쓰기 0/0/1을 확인합니다. legacy 전송 뒤 같은 값은 다시 보류되며 신규 기억 뒤에만 허용됩니다. 기존 held API guard `test/unit/security-check.guards.ts:123-146`를 확장합니다. |
| 취소/잘못된 동의 | send=false와 confirmed=false에서 remember=true/string/object/null 모두 callback=0·등록=0을 확인합니다. send=true의 잘못된 remember는 400·callback=0·등록=0입니다. legacy claim 뒤 기억 intent 변경과 반대 경쟁은 409이며 사후 등록이 없습니다. |
| 저장 실패/순서 | writer hook과 dispatch barrier로 디스크 실패 시 callback=0, 성공 후 callback 예외 시 remembered=true, 삭제 경합의 직렬 순서를 확인합니다. 실제 격리 파일을 사용하고 포괄 mock은 피합니다. 기존 파일 guard `test/unit/security-check.guards.ts:72-87`. |
| 재시작/격리 | A/B 별도 임시 홈에서 승인→A 새 guard 로드→A만 허용, B는 보류. pending/processing opaque 복구도 확인합니다. 기존 경로 시험 `test/unit/security-check.test.ts:15-18`; runtime 해석 `src/runtime/paths.ts:88-112`. |
| 인증/목록 | web와 승인 Android의 list/delete/clear, 미등록/철회 기기 401, browser app-port 403, on/off Android PUT 403. 기존 포트 gate `src/enroll.ts:168-174`, 설정 guard `test/unit/security-check.guards.ts:147-160`. |
| 확인함/이벤트 | generic payload/event/history에 원문 0건, 상세에서만 값 확인, HTTP/event 역순과 reconnect detail 일치, native 질문 중복 생성 0건. 기존 2기기 race/retry `test/contract/decision-routing.contract.test.ts:89-110`를 확장합니다. |
| 실제 접수 의미 | decision callback 반환 후 receipt_unknown을 강제해 sent가 아닌 unconfirmed 확인. 기존 `fixtureTurn`은 native 응답과 gateway 완료를 별도로 기다립니다 (`test/contract/decision-routing.contract.test.ts:33-52`). |
| 저장소 분리 | runtime 승인 후 같은 합성 값이 repository scanner에서 계속 발견되는지 guard로 확인합니다. 기존 저장소 gate `test/unit/private-strings.test.ts:19-45`. |

- 테스트는 기존 `InboxSocket.wait`의 이벤트 구독을 trigger 전에 설치합니다. bounded timeout만 사용하며 sleep/poll은 추가하지 않습니다 (`test/fixtures/inbox-server.ts:21-56`).
- 새 backend 사례 중 20% 이상을 `security-check.guards.ts`의 mutation guard로 둡니다. 현재 mutation region은 checker/guard/setting/count/held handler입니다 (`test/unit/security-check.guards.ts:164-170`).
- 현재 security mutation은 기본 16개, 60초 budget, seed/evidence와 survivor 실패를 제공합니다 (`test/mutation/security-check.test.ts:14-39`). 저장 계층을 별도 파일로 만들면 copy/region도 확장해야 합니다.
- 관련 기존 suites는 `test/mutation/decision-reconcile.test.ts:25`, `test/mutation/inbox-chat-question.test.ts:13`입니다. native reconcile을 수정하지 않으면 전자는 영향 확인용이고 새 보안 계약의 주 guard는 security-check입니다.

## 후속 담당자의 literal 명령과 고정 보안 범위
아래 명령은 이 조사에서 실행하지 않았습니다. 지정 작업 트리에서 실행하며 fixture는 합성 값과 임시 홈을 사용합니다.

```sh
cd ~/Developer/zigmini-security-9cecda8d
env -u ZIGMINI_HOME -u ZGW_HOME bun test test/unit/security-check.test.ts test/unit/hub.test.ts
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/contract/decision-routing.contract.test.ts
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation security-check decision-reconcile inbox-chat-question
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation private-strings private-dex secret-scan
bun test test/unit/private-strings.test.ts -t "every file git tracks|every commit, tag|files npm would pack"
bun scripts/secret-scan.ts --history --apk-sources
```

- 마지막 CLI는 `--history`의 secret 실패/personal 보고 정책을 가진 보조 검사입니다. `test:all`의 모든 ref personal 포함 실패 gate를 대체하지 않습니다 (`docs/security-check.md:7-14`, `scripts/secret-scan.ts:229-239`).
- package 입력을 따로 확인할 때 기존 CLI는 `bun scripts/secret-scan.ts --pack <tarball>`입니다. 실제 산출물 경로를 넣습니다. npm pack 목록과 APK 소스 검사는 기존 unit gate에도 있습니다 (`test/unit/private-strings.test.ts:41-45`).
- 고정 입력은 추적 파일 전체(증거 포함), 모든 ref의 파일/커밋·태그 메시지/ref 이름, npm 입력과 APK 소스입니다. author/committer/tagger 헤더 예외만 유지합니다 (`docs/security-check.md:7-13`).
- 위 고정 private-strings 명령은 기존 세 시험을 선택합니다 (`test/unit/private-strings.test.ts:19-45`). 기본 fresh clone에서 도달 가능한 모든 ref를 검사하며 stale PR refs를 새로 가져오지 않습니다. runtime 목록을 이유로 detector scripts나 검사 입력 범위를 변경하지 않습니다.
- mutation 인자는 파일명 substring 필터입니다 (`scripts/mutation-run.ts:131-135`). 새 무작위 seed, 기존 예산, survivor=0을 요구하며 기본 test:all이나 CI에 mutation을 추가하지 않습니다.
- 보고서 인용은 소스와 기존 시험에서 확인했습니다. 테스트 통과, backend 구현 완료, dev 통합 완료를 이 문서의 결과로 주장하지 않습니다.

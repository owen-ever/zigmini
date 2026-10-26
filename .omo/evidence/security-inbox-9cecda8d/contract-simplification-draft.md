# Superseded simplification draft

This draft changed after implementation had started. It is preserved as the
input used by `integration-check.md`, not as the final implementation contract.
The parent reconciled the two designs in `contract.md`. The failed integration
report remains unchanged.

## 1. 기준과 결정
- 2026-10-23 조사입니다. 작업 트리는 `~/Developer/zigmini-security-9cecda8d`, 브랜치는 `feat/security-inbox-allowlist-9cecda8d`입니다. 로컬 HEAD와 origin/dev는 모두 `55fd077a29e5084f84123f5c6cd498918d93a984`입니다.
- `AGENTS.md`, `plan.md:21-46`, 세 discovery 보고서와 아래 소스·기존 테스트를 대조했습니다. 보고서 누락은 FAIL이며 현재 누락은 없습니다. 후속 lead 지침을 반영한 이 계약이 이전 Store 마이그레이션안과 세 보고서의 제안보다 우선합니다.
- Command 3의 번호는 **버그 203 / 개선 204**입니다 (`plan.md:9-10`). 200-202는 다른 작업입니다. 기존 보고서 번호를 소급 변경하지 않습니다.
- **기존 확인함에 메모리 보안 목록을 합치는 최소안**을 선택합니다. selectable은 행 안에서 승인/취소를 고르는 뜻입니다. 배치 preference·추가 질문·별도 확인함·의존성·리디자인은 만들지 않습니다.
- 영속 대상은 설치별 허용 값 목록뿐입니다. generic DecisionInfo/Store 스키마·native 질문 수명주기·일반 answer/dismiss API를 변경하지 않습니다. 보류와 terminal receipt는 프로세스 메모리에만 남깁니다.
- 이 작업은 contract.md만 수정합니다. 구현·테스트 실행·커밋·운영 변경은 하지 않았습니다. 구현 검증과 최종 dev 통합은 `plan.md:54-84`의 후속 담당자가 수행합니다.

## 2. 식별자·원문·확인함 경계
- `held.id` UUID 하나로 채팅과 확인함의 선택을 묶습니다. 별도 decisionId는 만들지 않습니다. 원래 답변 질문만 `originalDecisionId`로 참조합니다. 보안 질문은 정적 UI로 만들며 미승인 본문을 모델에 보내지 않습니다.
- 기존 inbox renderer의 합성 행은 `{kind:"security-check",heldId}`만 가집니다. 별도 메모리 security map에서 상태/전용 detail을 읽습니다. generic DecisionInfo payload·Store·일반 decision 이벤트·native 업무 대기 조건에는 보안 항목을 넣지 않습니다.
- 기존 panel에 native 질문과 보안 행을 함께 표시합니다. 보안 행은 createdAt/id로 정렬하고 pending/processing/failed/unconfirmed를 표시합니다. 기존 native 배지 수에 security의 pending/failed/unconfirmed 수를 더하며 채팅 사본은 중복 집계하지 않습니다.
- 보안 승인·취소는 기존 held POST만 호출합니다. 원래 질문의 `/answer`·`/dismiss`로 보내지 않습니다. terminal 행의 삭제는 클라이언트 표시만 숨기는 동작이며 서버 receipt나 원래 질문을 바꾸지 않습니다. processing에는 삭제/선택을 허용하지 않습니다.
- 원문·답변 input·draft·검사한 prompt·첨부/참조 snapshot·send closure는 메모리에만 둡니다. 일반 inbox payload/이벤트/이력에는 넣지 않습니다. 명시적으로 기억한 canonical 값만 설치별 목록에 저장합니다. terminal 전환에서 서버 원문을 폐기하고 불투명 receipt만 남깁니다.
- 보류 재개는 검사한 불변 snapshot을 사용합니다. 승인 후 referenceIds를 다시 해석하고 검사를 건너뛰는 현재 재귀 호출을 제거합니다. 첨부 파일이 사라졌으면 임의 대체하지 않고 실패합니다 (`src/hub.ts:818-858`).
- 메시지는 기존 입력 프레임 1회당 held 1개이며 새 전송 프로토콜을 추가하지 않습니다. 클라이언트는 reconnect 때 원본 프레임을 자동 재전송하지 않습니다. 답변은 기존 `(originalDecisionId,원래 submissionId)`로 runtime 필터 전에 메모리 dedupe합니다. 같은 live input은 같은 held, 다른 input은 기존 409이며 terminal 뒤 같은 key로 다시 보내지 않습니다.
- 최초 답변의 보안 검사 위치는 Store claim 전으로 유지합니다. value/comment/answers의 text만 기존처럼 검사합니다. 답변 보류를 취소해도 원래 질문에는 답변·취소·revision 변경을 쓰지 않습니다 (`src/decisions.ts:43-48`, `202-223`; `test/unit/security-check.test.ts:34-56`).

## 3. 두 클라이언트가 공유할 wire schema
```ts
type HeldStatus = "pending" | "processing" | "sent" | "cancelled" | "failed" | "unconfirmed";
type HeldState = {
  id: string; revision: number; conv: string; source: "message" | "answer";
  createdAt: string; originalDecisionId: string | null; status: HeldStatus;
  remembered: boolean; allowlistRevision: number; errorCode: string | null;
};
type HeldDetail = HeldState & {
  findings?: {kind: string; label: string; count: number}[];
  occurrences?: {kind: string; label: string; value: string; canonicalValue: string; text: number; line: number; column: number}[];
  draft?: string;
};
type AllowedValue = {
  id: string; value: string; kind: string; label: string; approvedAt: string;
  approvedBy: {client: "web" | "android"; deviceId: string | null}; heldId: string;
};
```
- 시각은 ISO 8601입니다. held revision은 1부터, 목록 revision은 0부터 시작하는 응답/이벤트 정렬용 정수입니다. 승인 요청 revision/claim/submission API는 추가하지 않습니다. errorCode는 null 또는 `allowlist_persist_failed`, `dispatch_failed`, `dispatch_unknown`, `original_decision_conflict`입니다.
- held의 status/remembered/errorCode가 바뀔 때 revision을 +1한 동일 snapshot을 HTTP와 이벤트에 사용합니다. 목록 revision은 실제 파일 내용이 바뀔 때만 +1합니다. 클라이언트의 불확실성 표시는 이 서버 번호를 변경하지 않습니다.
- `remembered`는 이 처리에서 정확 값 기억이 성공했음을 뜻합니다. 나중에 값을 삭제해도 receipt에서는 true를 유지합니다. allowlistRevision은 당시 확인한 revision이며 현재 목록은 별도 GET으로 확인합니다. terminal receipt에는 findings/occurrences/draft가 없습니다.
- occurrence의 기존 value·좌표는 호환용입니다. 새 UI는 기억 대상인 `canonicalValue` 전체를 표시합니다. 미승인 hit가 하나라도 있으면 보류하며 이때 원본 snapshot의 모든 탐지 값을 표시하고 그 집합만 기억합니다.

| 경로 | 고정 요청 / 응답 |
| --- | --- |
| GET `/api/settings/security-check` | 기존 enabled에 `rememberSupported:true`를 추가합니다. 새 클라이언트는 이 capability와 완전한 canonical detail을 확인한 뒤 결합 승인 버튼을 활성화합니다. |
| GET `/api/security-check/held` | 기존 `{held}` 응답에 receipts를 추가해 `{held:HeldDetail[],receipts:HeldState[]}`로 반환합니다. held는 pending/processing, receipts는 이 프로세스의 모든 terminal 결과입니다. 별도 detail GET은 만들지 않습니다. |
| POST `/api/security-check/held/:id` | 신규 승인 `{send:true,remember:true}`; 취소 `{send:false}`. 기존 `{send:true}`도 허용합니다. 추가 요청 식별자는 없습니다. |
| POST 결과 | 200 HeldState + 선택적 `outcome`; 아직 processing이면 202 같은 구조. outcome은 sent일 때 `"sent"`, cancelled일 때 `"dropped"`만 제공합니다. |
| POST 충돌/실패 | 409 `{error:"held_conflict",held:HeldState}`; 400 `{error:"invalid_held_request"}`; 404 `{error:"held_not_found"}`; 502 `{error,held:HeldState}`의 error는 dispatch_failed 또는 dispatch_unknown; 503 `{error:"allowlist_persist_failed",held:HeldState}`. raw 예외 문구는 없습니다. |
| GET `/api/settings/security-check/allowed-values` | `{revision:number,values:AllowedValue[]}`; approvedAt/id 순으로 안정 정렬합니다. |
| DELETE `/api/settings/security-check/allowed-values/:id` | body 없음; 200 `{revision,removed:number}`이며 removed는 0 또는 1입니다. 이미 없는 id는 성공입니다. |
| DELETE `/api/settings/security-check/allowed-values` | body 없음; 200 `{revision,removed:number}`. 직렬 쓰기 큐에서 이 요청이 실행될 때 있는 값 전부를 지웁니다. |
| 목록 오류 | 읽기/저장 오류는 503 `{error:"allowlist_persist_failed"}`입니다. 실패 시 목록은 바뀌지 않으며 빈 목록으로 성공을 꾸미지 않습니다. |

- Legacy `{send:true}`와 `remember:false`는 전송만 합니다. 허용 값/승인 metadata의 추가·수정, 파일 쓰기, 목록 revision 변경은 **0회**입니다. 누락된 동의를 앱 버전·포트·기기 종류로 추정하지 않습니다. 새 화면은 설명이 있는 승인 한 번에 remember=true를 보냅니다.
- 새 Android가 구 gateway에 연결해 capability가 없으면 “게이트웨이 업데이트 필요”로 결합 승인을 비활성화합니다. 기억되지 않을 승인을 기억된다고 설명하거나 자동 send-only로 바꾸지 않습니다. 구 Android→새 gateway는 기존 send-only 동작을 유지합니다.
- send=true의 remember가 존재하며 boolean이 아니면 400입니다. send=false는 remember의 값/타입과 무관하게 기억하지 않습니다. 취소 분기를 remember 검증/저장보다 먼저 처리합니다.
- heldId 자체가 멱등 key입니다. 첫 처리에서 정규화 intent `(send,send && remember===true)`를 고정합니다. 같은 intent의 반복은 최신 receipt/processing을 반환하고 다른 intent는 409입니다. legacy와 신규 경합도 동일하며 늦은 remember=true로 사후 등록하지 않습니다.
- 첫 POST는 기존 callback을 기다리되 callback의 접수/미확인 의미를 §5대로 보존합니다. 처리 중 중복 POST는 202이며 callback을 새로 부르지 않습니다. 답변 callback이 아직 접수 결과를 확정하지 못하면 첫 POST도 202입니다. 별도 dispatch·결정 API는 추가하지 않습니다.
- 새 클라이언트의 inbox와 채팅은 모두 위 held POST만 호출합니다. 일반 답변 422는 기존 `{error:"security_check_blocked",message,held:HeldDetail}`를 유지합니다. Android도 이를 blocked로 해석합니다 (`web/decisions.js:469-479`; `android/core/src/main/kotlin/dev/zigmini/core/Decisions.kt:274-282`).
- 이벤트 `security-check.state`의 data는 HeldState, `security-check.allowed-values.updated`는 `{revision}`입니다. 둘 다 conv `"*"`이며 원문이 없습니다. 기존 `security-check.held`는 live 인증 화면 호환용 HeldDetail, resolved는 `{id,outcome}`를 유지합니다. terminal failed/unconfirmed에 legacy sent/dropped를 발행하지 않습니다.
- 일반 `decision.updated`와 서버 counters는 기존 native 질문 전용으로 유지합니다. held/목록/422 응답에는 `Cache-Control:no-store`를 적용합니다. 민감값을 로그·알림·오류 message/stack/cause·일반 이력으로 복사하지 않습니다. 전용 legacy held 이벤트도 저장하거나 알림 경로로 보내지 않습니다.
- 모든 신규 경로는 기존 web 신뢰 경계 및 승인 Android의 appPortGate 뒤에 둡니다. Android 목록 삭제도 허용하되 기존 on/off PUT의 web-only 제한은 유지합니다. approvedBy는 요청 JSON이 아니라 인증된 서버 문맥에서 정합니다 (`src/main.ts:613-664`; `src/enroll.ts:168-173`).

## 4. canonical 추출과 정확 일치
- 탐지 규칙/허용 규칙/entropy/탐지 유무는 그대로 둡니다. `SecurityChecker`의 원시 occurrence와 runtime 추출·필터를 분리합니다. repository CLI와 release 검사는 runtime 저장소를 읽거나 import하지 않습니다 (`src/security-check.ts:67-113`; `scripts/secret-scan.rules.json:3-30`).
- 내부 occurrence에는 ruleId와 원본 시작/끝 offset을 보존합니다. canonical은 원문에서 자른 완전한 값입니다. trim, 대소문자/Unicode 정규화, URL decode, 숫자 재표현, 경로 정규화, substring/prefix/regex/CIDR 비교를 금지합니다. 동일 문자열을 binary equality로 중복 제거합니다.
- 추출의 공통 우선순위는 완전 PEM 블록 → SSH 레코드 → 탐지 위치를 포함한 URL/경로/인용된 대입값 → 독립 값입니다. 더 큰 민감 단위 안의 겹친 hit는 그 전체 단위를 canonical로 사용합니다. URL 승인으로 그 안의 호스트만 별도 등록하지 않습니다.

| 규칙/입력 | runtime 완전 범위 |
| --- | --- |
| private-key | 같은 종류의 BEGIN부터 대응 END 끝까지, 내부 개행을 그대로 보존합니다. 종료가 없으면 BEGIN부터 해당 입력 끝까지입니다. BEGIN만 기억해 다른 키를 허용하지 않습니다. |
| ssh-public-key | 해당 물리적 행의 키 레코드 전체(옵션·호스트·주석 포함, 행 종료 제외)입니다. 키 blob 캡처만 저장하지 않습니다. |
| user-home-path | 루트부터 전체 경로 끝까지입니다. 인용된 경로는 escape를 고려한 대응 quote 앞까지(공백 포함), 비인용 경로는 공백/quote/backtick/angle delimiter 앞까지입니다. 형제·하위 경로를 일반화하지 않습니다. |
| internal-url, slack-webhook, URL 안의 주소/토큰 | scheme부터 URL 토큰 끝까지이며 userinfo/포트/path/query/fragment를 포함합니다. 인용 경계 또는 공백/quote/backtick/angle delimiter로 끝냅니다. URL parser로 재직렬화하지 않습니다. |
| high-entropy-assignment, credential-assignment, device-serial | 인용값은 대응 quote 내부 전체(escape 원문 포함), 비인용값은 공백/쉼표/세미콜론/닫는 brace 또는 입력 끝까지입니다. 문법상 완전한 캡처만 그대로 사용할 수 있습니다. |
| authorization, cookie-header | 인증 방식 뒤 credential 전체 또는 cookie header 값 전체입니다. 인용값은 quote 내부, 비인용 header는 물리적 행 끝까지입니다. 쿠키 속성이나 공백 뒤 값을 잘라 등록하지 않습니다. |
| github/npm/anthropic/openai/notion/slack/aws/gcp/tailscale 토큰, JWT | 원본 캡처 시작부터 연속된 `[A-Za-z0-9_+/.=-]` 전체입니다. 고정 길이 regex match 뒤의 같은 문자 집합도 포함합니다. 인용/대입/URL 안이면 위의 더 큰 단위가 우선합니다. |
| email, ipv4, ipv6-internal, internal-host, adb-device, phone-number | 더 큰 위 단위에 속하지 않으면 완전한 캡처를 사용합니다. IPv6 zone, 전화번호 공백/구분자와 대소문자도 그대로입니다. |

- 닫히지 않은 인용/PEM의 값은 그 값의 시작부터 입력 끝까지 원문 그대로 사용합니다. 일반 본문까지 통째로 저장하는 fallback은 금지합니다. 현재 탐지 규칙 전부에 위 범위 계산을 적용하고 승인 전에 완전 값을 표시합니다. 원본 메시지를 별도 허용 값으로 등록하거나 잘린 prefix를 등록하지 않습니다.
- snapshot의 각 occurrence를 정확 일치로 필터합니다. 하나라도 새 값이면 계속 보류합니다. 같은 canonical의 여러 occurrence는 목록 한 행입니다. kind/label/최초 승인 metadata는 최초 삽입 값을 유지합니다. 목록 변경은 이미 보류한 항목을 자동 승인하거나 수정하지 않습니다.

## 5. 영속성·단일 전송 불변 조건
- 설치별 파일은 `runtimePaths().data/security-allowed-values.json`, 형식은 `{version:1,revision,values:AllowedValue[]}`입니다 (`src/runtime/paths.ts:88-112`). 보류 원문·전체 메시지·send closure·terminal receipt는 이 파일이나 DB에 넣지 않습니다. 실제 값 seed와 저장소/패키지/원격 동기화를 금지합니다.
- owner-only 디렉터리 0700/파일 0600, 같은 디렉터리의 임시 파일+rename으로 원자 교체합니다. 기억 승인·개별 삭제·전체 삭제는 하나의 쓰기 큐로 직렬화합니다. 디스크 성공 후에만 메모리/목록 revision을 바꾸고 이벤트를 보냅니다. 중복 추가·빈 삭제는 revision을 올리지 않습니다.
- 파일이 없으면 빈 목록입니다. 손상/읽기 실패는 보존하고 목록 조회/변경과 remember=true 승인을 503으로 막습니다. 이때 자동 허용 없이 원래 detector로 보류하며 legacy send-only는 목록 쓰기 없이 처리할 수 있습니다. 원래 on/off 설정은 그대로 유지합니다.
- **첫 await 전에** 해당 held를 pending→processing으로 바꾸고 intent를 고정합니다. 동시 approve/cancel/legacy 중 하나만 이깁니다. 취소는 cancelled receipt를 만들고 callback/목록 쓰기=0입니다. 같은 intent 반복은 callback을 다시 부르지 않습니다.
- 기억 승인은 snapshot의 canonical 집합 저장 성공 후 remembered=true를 기록한 다음 callback을 최대 한 번 호출합니다. 이미 전부 등록돼 있어도 true이며 파일/revision 불필요 변경은 없습니다. legacy는 remembered=false와 목록 불변을 보장합니다.
- callback을 한 번 시작한 뒤 pending으로 되돌리지 않습니다. terminal receipt는 원문 없이 프로세스 수명 동안 유지하고 `/held`의 receipts로 복구합니다. 표시 숨김은 receipt를 지우지 않습니다. 프로세스 재시작 시 메모리와 closure가 사라지므로 같은 heldId 재전송은 404이며 실행되지 않습니다.
- **source callback 의미를 보존합니다.** 메시지 sent는 frozen 입력이 기존 gateway 전송 경로에 접수됐다는 뜻이지 엔진 수신/모델 완료 증명이 아닙니다. `acceptMainUser` 뒤 close recovery에서 정상 반환할 수도 있습니다 (`src/hub.ts:847-862`). 이 경우 UI는 “전송 요청 접수”로 표시합니다. 새로운 ACK 의존성이나 성공 주장은 만들지 않습니다.
- 답변 callback의 void 반환을 sent로 간주하지 않습니다. 기존 `answer()`가 반환한 DecisionInfo를 연결합니다. 같은 originalDecisionId/원래 submissionId가 delivered면 sent, receipt_unknown이면 unconfirmed, submitted면 processing을 유지하고 기존 `decision.updated`/receipt timeout을 관찰합니다. 다른 답변 결과는 사용하지 않습니다 (`src/decisions.ts:202-244`, `540-549`).
- 필요한 답변 이벤트 구독은 callback 전에 설치합니다. 늦은 확정 receipt만 unconfirmed→sent로 바꿀 수 있습니다. 원래 native receipt 판단/dispatch/reconcile을 새로 설계하지 않습니다. 기존 이벤트만으로 판정할 수 없으면 unconfirmed로 남깁니다.
- 이 연결에 필요한 내부 callback 결과만 `sent|processing|unconfirmed`로 명시합니다. Hub는 실제 접수 지점을 지난 정상 반환만 sent로 반환하고 DecisionService wrapper는 반환된 원래 질문 상태를 보존합니다. 기존 질문의 일반 API DTO·Store 스키마를 확장할 필요는 없습니다.

| 실패/중단 위치 | 목록 / 전송 / 표시 계약 |
| --- | --- |
| 목록 저장 실패 | 새 값 commit=0, callback=0, failed/remembered=false. 503과 메모리 receipt를 반환합니다. 같은 held 재요청은 실패 결과만 돌려줍니다. |
| 목록 저장 성공 뒤 callback 시작 전 확정 실패 | remembered=true 유지, failed. 허용 값을 rollback하지 않습니다. “값은 기억했지만 전송하지 못함”으로 구분합니다. |
| callback 시작 뒤 예외·receipt 불명 | unconfirmed; remembered는 commit된 값 그대로입니다. 원격에서 받지 않았다고 단정하거나 같은 held를 재전송하지 않습니다. |
| 원래 질문이 이미 변경/해결됨 | 원래 claim이 전달 전에 충돌했음을 확인하면 failed/original_decision_conflict입니다. 먼저 기억했으면 true를 유지합니다. 원래 질문을 되돌리거나 새 질문을 만들지 않습니다. |
| HTTP 응답/이벤트 유실, 같은 프로세스 | 클라이언트는 로컬 unconfirmed로 잠그고 `/held`의 원문 없는 receipts를 읽어 실제 결과와 기억 여부를 복구합니다. |
| 프로세스 재시작, 원래 항목/receipt 없음 | 원본도 receipt도 복원하지 않습니다. 알려진 terminal을 뒤집지 않으며 미해결 클라이언트는 unconfirmed로 둡니다. 404/목록 누락만으로 미전송·취소·기억 실패를 단정하지 않습니다. |
| 기억 파일 rename 뒤 프로세스 중단 | 값은 유지될 수 있지만 dispatch 여부는 모릅니다. 기억 결과를 이미 관찰하지 못한 클라이언트는 로컬 remembered=null로 표시하고 현재 목록만 다시 읽습니다. 값 존재만으로 해당 승인/전송 성공을 추론하지 않습니다. |

- 파일 저장과 외부 전달은 원자적이지 않습니다. **값만 기억되고 미전송/전송 미확인**은 가능합니다. remember=true에서 저장 성공 없이 dispatch하는 상태는 금지합니다. legacy는 기억 없이 보낼 수 있습니다. 삭제는 시작한 전송을 취소하지 않으며 다음 검사부터 적용합니다.
- 처리된 held는 동일 intent 조회만 허용합니다. 다른 intent는 409이며 취소할 수 있는 것은 pending뿐입니다. 실패 후 새 시도는 사용자가 원본을 새로 보내는 별도 전송입니다. 현재 pending held는 목록 변경으로 자동 전송하지 않습니다.

## 6. 클라이언트 상태·설명·설정
- 상태 저장소는 `(gateway identity,heldId)` 하나입니다. 채팅/확인함 클릭 모두 handler 입구에서 잠그며 첫 await 또는 Android coroutine launch 전에 processing으로 표시합니다. 버튼 disabled만으로 중복을 막지 않습니다.
- held HTTP/이벤트/receipts는 같은 보안 reducer에 넣습니다. 낮은 revision은 무시하고 같은 revision은 멱등 처리하되 아직 없는 detail만 보충합니다. opaque 이벤트로 기존 detail을 지우지 않습니다. 높은 revision만 서버 상태를 교체합니다. timeout/transport 오류는 별도 로컬 unconfirmed이며 server revision을 만들지 않습니다. 표시만 숨긴 terminal id는 reconnect snapshot으로 다시 표시하지 않습니다.
- revision 없는 legacy resolved는 `/held` 재조회 신호로 사용합니다. reconnect는 기존 native inbox page와 `/held`를 각각 읽고 메모리 행을 합칩니다. snapshot을 추월한 최신 이벤트와 이미 확인한 terminal을 보존합니다. 409는 최신 held를 적용합니다. receipt 누락/404는 미전송 증거가 아닙니다.
- 무응답 후 승인 버튼을 다시 열지 않고 명시적 “상태 확인” GET을 제공합니다. 서버가 pending임을 확인한 경우에만 같은 intent를 다시 선택할 수 있습니다. 원본/승인 자동 재전송은 없습니다. 오래된 연결/gateway 세대의 HTTP 결과를 버립니다.
- **버그 203 회귀:** `Chat.apply`의 `e.conv != conv` 필터가 `conv:"*"`인 resolved를 버립니다 (`android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:117-120`, `178-203`; `src/main.ts:654-658`). AppModel 보안 reducer가 전역 보안 이벤트를 대화 필터 전에 처리하고 현재 카드에 반영합니다. 다른 종류의 모든 `"*"` 이벤트를 무조건 Chat에 통과시키지는 않습니다.
- 보안 map과 확인함은 현재 대화와 무관하게 모든 held를 받습니다. 채팅은 현재 conv 또는 source=answer의 사본만 표시합니다. 다른 대화의 답변 보류도 확인함에서 사라지지 않아야 합니다.
- 선택 전 두 화면 모두 원본 전송+표시한 정확 값 기억, 취소는 이번 전송만 중단, 답변 취소는 원래 질문 미답변을 설명합니다. 신규 승인 버튼은 한 개이며 remember=true를 보냅니다. 상태 문구는 기억 여부와 전송 결과를 따로 표시합니다.
- 웹 메시지 취소/확정 미전송은 같은 대화의 **빈 입력창**에만 보존한 본문을 복구합니다. 새 초안·첨부·참조를 덮어쓰지 않습니다. unconfirmed에는 자동 복구하지 않습니다 (`web/app.js:2551-2555`, `2592-2599`). 원래 답변 form은 유지하며 결과를 받을 때도 더 최신 편집을 지우지 않습니다 (`web/app.js:3330-3334`).
- Android 메시지는 전송 프레임 접수 시 입력창을 비우는 기존 동작을 유지하고 취소 때 자동 복구하지 않는다고 설명합니다. 새 입력을 건드리지 않습니다 (`android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:2076-2081`). 답변 422에서는 form과 response draft를 보존하고 held만 추가합니다.
- 웹 설정 위치는 `web/index.html:180-184`입니다. Android는 `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:459-469`의 Manual이 있는 화면에 버튼과 전용 패널을 둡니다. 작업 상태 패널에는 넣지 않습니다.
- 양쪽 목록은 전체 value/type/approvedAt/승인 client를 표시합니다. 개별 제거와 전체 삭제 전에 “실행 시점의 값을 지우며 다음 검사부터 다시 보류되고 이미 시작한 전송은 취소되지 않음”을 알립니다. loading/empty/error/retry/offline/busy를 구분합니다. 응답 불명은 GET으로 확인하며 clear를 자동 재시도해 나중에 승인한 값을 지우지 않습니다.
- `web/DESIGN.md:3-5`, `18-40`을 따릅니다. 기존 panel/배지/스크롤/포커스/phone 전체 폭과 text-btn·토큰을 재사용합니다. 보안 행 안에 설명과 두 선택을 표시합니다. 기존 inline 삭제 UI도 유지하되 보안 pending 삭제는 이번 전송 취소라고 설명하고 원래 질문을 취소한다고 쓰지 않습니다. 새 dependency·배치 preference·장식은 추가하지 않습니다.

## 7. 편집 소유권과 고정 검증
| 담당 | 독점 편집 범위 |
| --- | --- |
| backend | `src/security-check.ts`, 새 `src/security-allow.ts`, `src/runtime/paths.ts`, 보류 연결에 필요한 `src/decisions.ts`, `src/hub.ts`, `src/main.ts`, `src/protocol.ts`; `test/unit/security-check*`, `test/unit/hub.test.ts`, `test/unit/decisions.test.ts`, `test/contract/decision-routing.contract.test.ts`. Store 마이그레이션/native lifecycle 재설계는 제외합니다. |
| web | `web/app.js`, `web/index.html`, `web/style.css`, `web/decisions.js`, 대응 `.d.ts`, 새 `web/security-*.js`/`.d.ts`; `test/unit/decisions-web.test.ts`, 새 `test/unit/security-web.test.ts`/`.guards.ts`. backend security-check 테스트를 편집하지 않습니다. |
| Android | `android/core/src/main`, `android/app/src/main`의 관련 Kotlin; core/app 테스트. 새 테스트는 `SecurityHold*` 접두사, 변이 suite는 `SecurityHoldsMutationTest`입니다. 문서·버전·빌드 스크립트는 건드리지 않습니다. |
| 통합 담당 | producer 종료 뒤 `test/mutation/**`, `test/fixtures/mutation.ts`, `scripts/mutation-run.ts`, QA fixture와 공유 harness, 필요 빌드 wiring, `docs/security-check.md`, manual 영/한 쌍, Android README 영/한 쌍, `CHANGELOG.md`, `docs/patch-notes-next.md`, 증거와 최종 통합입니다. 번호는 203/204이며 producer가 shared 파일을 동시에 고치지 않습니다. |

- 테스트 선례를 직접 읽었습니다: 보안 guards `test/unit/security-check.guards.ts:40-170`, Hub `test/unit/hub.test.ts:2067-2105`, race `test/contract/decision-routing.contract.test.ts:89-109`, 웹 caller harness `test/unit/decisions-web.test.ts:43-75`, 제어된 fetch `test/unit/notification-web.guards.ts:17-40`, Android `HeldCardTest.kt:16-32`와 `ManualScreenTest.kt:38-65`입니다.
- 위 Kotlin 짧은 파일명은 각각 `android/core/src/test/kotlin/dev/zigmini/core/`, `android/app/src/test/kotlin/dev/zigmini/app/` 아래입니다. `ManualMutationTest.kt`도 후자입니다. 이 문서의 `Chat.kt`는 `android/core/src/main/kotlin/dev/zigmini/core/Chat.kt`입니다.
- 기존 checker 값/좌표·legacy send-only assertion을 보존합니다. API 확장으로 달라진 404/결과 DTO assertion만 새 계약에 맞춥니다. 문구 자체를 pin하는 새 테스트는 만들지 않습니다. 실제 동작·요청 필드·배치/잠금/초안 보존을 검사합니다.
- 각 lane의 새 테스트 수 N과 mutation guard 수 G를 보고하고 `G >= ceil(N/5)`를 충족합니다. 전체에서도 같은 비율을 확인합니다. guard를 일반 실행과 변이 실행에서 두 번 세지 않습니다. 무작위 입력만 바꾸는 검사는 guard에 포함하지 않습니다.
- TS security 변이는 기존 16개/60초 예산을 유지합니다 (`test/mutation/security-check.test.ts:14-39`). web은 `test/mutation/notification-web.test.ts:10-40`의 web copy 선례로 `security-web` suite를 추가합니다. Android는 기존 bytecode 방식의 새 suite로 20개/각 2초 상한을 둡니다 (`ManualMutationTest.kt:17-56`). 매 실행 새 seed, seed 재현, 변이 내역, 근거 있는 동등 제외, 미설명 survivor=0을 증거로 남깁니다.
- 아래는 **후속 실행 명령**이며 모두 지정 작업 트리에서 실행합니다. new 이름의 테스트는 producer가 만듭니다. 증거는 같은 폴더의 lane 보고서와 `verification.md`, `qa.md`, mutation 산출물로 연결합니다. sleep/poll 대신 trigger 전에 이벤트/Promise를 구독합니다.
```sh
cd ~/Developer/zigmini-security-9cecda8d
env -u ZIGMINI_HOME -u ZGW_HOME bun test test/unit/security-check.test.ts test/unit/hub.test.ts
env -u ZIGMINI_HOME -u ZGW_HOME bun test test/unit/decisions-web.test.ts test/unit/security-web.test.ts
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh app-test 'dev.zigmini.app.SecurityHold*'
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/contract/decision-routing.contract.test.ts
bun run typecheck
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test
env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_MUTATION_SEED ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/security-inbox-9cecda8d/mutation bun run heavy mutation -- bun run test:mutation security-check security-web
env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_MUTATION_SEED ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/security-inbox-9cecda8d/mutation bun run heavy mutation -- ./android/build.sh mutation '' 'dev.zigmini.app.SecurityHoldsMutationTest'
```
- 최종 test:all은 typecheck/unit/contract를 포함합니다 (`package.json:57-62`). Android test는 core/app unit 및 debug assembly입니다 (`android/build.sh:155-157`). 동일 최종 트리의 선행 성공은 재사용하며 불필요하게 재실행하지 않습니다. 새 Kotlin core 사례는 전체 Android 명령으로 확인합니다.
- 보안 gate는 test:all의 tracked 전체(새 증거를 stage한 뒤 포함), 모든 현재 ref의 내용/메시지/이름, npm 입력과 APK 소스입니다 (`test/unit/private-strings.test.ts:19-44`; `docs/security-check.md:7-14`). 보조 명령 `bun scripts/secret-scan.ts --history --apk-sources`는 personal 발견을 실패시키는 기존 gate의 대체물이 아닙니다.
- 실제 origin/dev에서 새 clone한 것은 의도한 기준입니다. 보존된 legacy PR1-19는 별도 보류 문제입니다. 새 소스 유출로 재분류하거나 과거 refs를 다시 가져오지 않습니다. runtime 허용 목록을 이유로 검사 범위·규칙·기준·기존 allow JSON을 바꾸지 않습니다.

## 8. 요구사항별 필수 증거와 완료 판정
| plan 요구 | 계약 절 | 자동 시험과 실제 QA의 필수 assertion |
| --- | --- | --- |
| 1 (`plan.md:21-23`) | 2, 3 | 보류 1회=UUID/행/배지 1개, generic payload/history에 원문 0개, 승인 전 모델 요청 0개. 웹·앱 기존 inbox와 채팅에서 같은 항목과 선택을 확인합니다. |
| 2 (`plan.md:24-26`) | 3, 5, 6 | barrier로 이중 클릭/두 기기/legacy 경합 callback<=1; 역순 HTTP/event·낮은 revision·terminal receipt 재연결·응답 유실·재시작 unknown. message close recovery의 접수와 엔진 수신을 구분하고 answer receipt_unknown을 sent로 만들지 않습니다. Android 실제 `conv:"*"` resolved 회귀와 웹↔앱 해결을 검사합니다. |
| 3 (`plan.md:27-30`) | 2, 6 | 취소 시 원래 질문 pending/revision 보존, form 및 최신 초안 보존. 웹 빈 초안 복구와 Android 미복구 설명, 처리 중 최신 초안 입력을 실제 확인합니다. |
| 4 (`plan.md:31-35`) | 3-5 | 모든 규칙 canonical, 다른 PEM/URL/path/token suffix, 혼합 신규 hit, 정확 중복 제거, cancel 0등록, 기존 held 자동 전송 0회, 저장 실패·저장 뒤 dispatch 실패·프로세스 중단·삭제 경합을 검사합니다. |
| 5 (`plan.md:36-38`) | 3, 5, 6 | 같은 설치 재시작 후 목록만 유지, held 원문/closure 미복원, A/B 임시 홈 격리, 목록 metadata·삭제·clear. 두 설정 화면과 Android Manual 위치를 캡처합니다. |
| 6 (`plan.md:39-41`) | 2-5, 7 | 미승인/철회 기기401, browser app-port403, Android on/off403 유지. 예외 sentinel이 HTTP/로그/이벤트에 없음. runtime 승인 뒤 동일 합성 값을 repository scanner가 여전히 탐지합니다. |
| 7 (`plan.md:42-46`) | 3, 5, 6 | `{send:true}`, remember=false는 목록/metadata 쓰기0·다음 같은 값 다시 보류; remember=true만 기억. 잘못된 타입·취소의 remember·동의 변경409·신/구 경합과 capability 없는 서버를 시험합니다. 추가 질문 없이 설명 있는 승인 한 번을 확인합니다. |

- QA는 단순 표시 서버가 아니라 `startInboxServer`의 실제 gateway+fake provider를 사용합니다 (`test/fixtures/inbox-server.ts:130-152`, `313-344`; `test/contract/harness.ts:280-300`). 조사 중 다른 작업자가 만든 `test/fixtures/security-inbox-qa.ts:5-49`, `53-74`를 읽었습니다. 통합 담당 소유로 보존하며 `env -u ZIGMINI_HOME -u ZGW_HOME bun test/fixtures/security-inbox-qa.ts`로 시작합니다. `SECURITY_QA_READY`/`SECURITY_QA_CLEANED` 신호, restart/counts와 SIGINT 정리 경로가 있습니다. 실계정 credential은 복사하지 않습니다.
- 웹은 `aside guide repl` 후 Aside의 작업 소유 탭에서 desktop/mobile × light/dark를 확인합니다. Android는 조사 보고서 121-128행의 작업 소유 emulator·별도 adb 절차를 사용합니다. 실제 폰·운영 gateway·live provider는 사용하지 않습니다. fixture에 enrollment와 양쪽 포트 접근이 있어야 합니다.
- QA는 위 행의 성공/취소/실패/미확인/다른 기기/재시작/초안/설정 시나리오를 캡처와 결과 표로 남깁니다. 통합 담당은 heavy 총2개, Android·mutation 각1개 상한, 시작/끝 자원 관찰, 소유 프로세스·탭·emulator·watcher·임시 fixture 정리를 증명합니다 (`plan.md:86-97`).
- 실제 검증 전제: 이 조사에서는 SDK/emulator 가용성과 OMO 후보 실행을 확인하지 않았습니다. 새 QA fixture는 읽기만 했으며 계약의 신규 시험/실제 QA는 미실행입니다. TypeScript LSP는 현재 TypeScript 설치에 tsserver.js가 없어 초기화 실패했습니다. 소스 읽기로 대조했으며 컴파일 통과를 주장하지 않습니다. 이들은 후속 실행 전제이지 미정 API 결정은 아닙니다.
- 완료 gate는 위 모든 행의 같은 최종 트리 증거, 독립 reviewer **1명**의 APPROVE, 소유 자원 정리, 검증한 최신-dev 통합 1회와 정상 push 후 `git ls-remote origin refs/heads/dev` 일치입니다. release/main/version/운영 변경은 제외합니다. 세 구현 lane은 이 계약의 동일 경로·필드·상태와 서로 겹치지 않는 편집 범위로 시작할 수 있습니다.

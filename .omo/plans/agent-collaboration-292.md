# agent-collaboration-292 - Work Plan

## TL;DR (For humans)
<!-- Fill this LAST, after the detailed plan below is written, so it summarizes the REAL plan. -->
<!-- Plain English for a non-engineer: NO file paths, NO todo numbers, NO wave/agent/tool names. -->

**Who this is for and what changes for them:** 운영자가 비서에게 일을 맡기면 이름 있는 에이전트가 선택한 자료로 작업하고 결과를 돌려줍니다. 에이전트끼리도 허용된 상대에게 질문하고 자기 대화에서 답을 받습니다.

**What you'll get:** 작성자가 표시된 협업 기록, 선택 파일 전달, 결과 내려받기, 중복·순환 차단, 요청 상태 조회와 취소를 제공합니다. 재시작이나 전달 실패 때 확인되지 않은 결과를 완료로 표시하지 않습니다.

**Why this approach:** 기존 대화와 파일 기능을 사용하되 요청별 접수·실행·결과 증거를 따로 기록합니다. 각 에이전트의 정체성과 지식은 독립적으로 유지합니다.

**What it will NOT do:** 에이전트의 모든 파일이나 기억을 공유하지 않습니다. 협업 내용을 사용자 허가로 바꾸지 않습니다. 새 앱 채팅 화면이나 자동 배포를 추가하지 않습니다.

**Effort:** XL
<!-- Effort is exactly ONE band, never hours/days. Quick = single edit, minutes of agent work; Short = one focused change, a few files; Medium = multi-file feature in one session; Large = several waves, one long session; XL = multi-session or architectural work. A written duration is rewritten to a band. -->
**Risk:** High — 대화의 실행 순서, 사용자 확인 질문, 재시작 복구와 파일 권한이 만납니다.
**Decisions to sanity-check:** 횟수·깊이의 고정 상한은 없습니다. 매 호출의 중복·순환·권한을 검사하지만 의미상 같은 질문이나 총 사용 비용을 완전히 제한하지는 못합니다. 사용자 답을 기다리는 동안에도 그 답과 무관한 협업은 진행할 수 있습니다.

Your next move: 현재 작업은 승인된 292 실행 단계다. command6 기준과 아래 보충 계약으로 구현·검증하고, 기능 전체 검증 후 dev에 한 번 통합한다. 이 채택 lane은 허용된 네 .omo 문서만 고치며 구현·시험·Git 변경을 하지 않는다. 릴리스는 허가 범위 밖이다.

---

> TL;DR (machine): effort=XL; risk=High; implementation_todos=14; final_verifiers=4; flows=main-agent-task-files-results,agent-agent-question-reply; implementation_authorized=true; feature_dev_integrations=1; release_authorized=false.

## 채택된 규범 계약과 현재 실행 기준

필수 보충서: [agent-collaboration-292-contract.md](agent-collaboration-292-contract.md). 주 계획과 보충서는 하나의 실행 계약이며 **원 C 조항·작업·QA 해석과 충돌하면 보충서가 우선**한다. 구현자는 불변 승인 원문 `.omo/evidence/agent-collaboration-292/interfaces/proposal-command3.approved.md` (SHA-256 `1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de`) 전체, 특히 3~8절의 정확한 DTO·상태·오류·QA 변형을 반드시 읽는다. 원문의 PROPOSAL과 당시 미승인 설명은 역사적 상태이며 현재 구현 선택지나 새 승인 대기가 아니다. 292 소유 계약은 채택됐고 상대 소유 최소 hook의 실제 제공·exact signature 정렬만 담당 소비 접점에서 확인한다.

원 계획 `d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8`은 `interfaces/plan-before-adoption.md`, 변경 대응·해시는 `interfaces/plan-adoption.md`에 보존한다(둘 다 위 evidence root 기준). 독립 판정 attempt2 B1/B2 confirmed, attempt3 B3-R1 confirmed와 source supplement confirmed를 재사용한다. 정책·작업 수·기존 Q 의무를 바꾸지 않는다.

현재 실행 기반은 command6이 수용한 `1bffaf35f943a911d27ce7fc2e18887b58bd4f55`이며 `.omo/evidence/agent-collaboration-292/task-1/upstream-receipt.json`이 기준 영수증이다. 소비 UX 접점은 수용됐지만 **UX 전체 완료는 아니다**. UX T18/bug295의 신규 agent draft 저장 거절·재열기 시 미저장 내용 교체 문제는 현재 실행 기반 `1bffaf35f943a911d27ce7fc2e18887b58bd4f55`에서는 알려진 미수정 범위이며 이번 소비 경로 밖이다. command9 영수증(`.omo/evidence/agent-collaboration-292/interfaces/upstream-bug295-command9.json`)에 따르면 상류에서는 수정 커밋 `f3b47db2569880481eba870dec58f624a838f736`, 보고된 dev `81416c5b95443ec17cdfd0f981e6b9312c04757b`로 해결됐지만 협업 트리에는 아직 통합되지 않았다(`resolved_upstream_not_yet_integrated_into_collaboration`). 이 영수증은 UX 전체 완료나 dev 통합을 주장하지 않으며 기반 SHA를 바꾸지 않는다. 292에서 고치거나 전면 UX 재검토를 요구하지 않는다. T1은 별도 작업트리에서 원 fixture 범위로 계속하며 이번 채택으로 새 선행조건·시험 재실행을 추가하지 않는다.

## Scope
### Affected user and ideal state
<!-- From the draft ledger: who this touches and how they use the result, then one IS row per property with its reason, then one GAP row per difference with its reason. Every todo below closes a GAP row; ## Success criteria proves every IS row. -->
**Affected user:** 설치 운영자, 비서 main, 사용자가 만든 이름 있는 상시 에이전트, 기존 웹·Android 이벤트 소비자. 현재 main은 목록·링크만 제공한다. 구현 뒤 main은 일을 맡기고 파일·결과를 회수하며, 에이전트는 허용된 상대에게 질문하고 자기 대화에서 답을 받는다.

| Row | Statement | Reason |
| --- | --- | --- |
| IS-1 | main의 요청·선택 파일이 대상 에이전트에게 도달하고 결과 본문·파일을 회수한다 | 사용자가 자료를 대화 사이에서 수동 복사하지 않는다 |
| IS-2 | A가 허용된 B에게 묻고 B의 답이 원래 A 요청에 돌아온다 | 정체성과 대화·지식 범위를 유지한다 |
| IS-3 | 접수·전달·소비·결과 확정·회신 전달을 구분하고 재시작·중복·역순에도 거짓 완료가 없다 | 불확실한 실행을 반복하지 않는다 |
| IS-4 | 필수 질문이 열려 있어도 답·허가와 무관한 우선 협업이 진행된다 | 질문을 지우거나 임의로 답하지 않고 다른 일을 처리한다 |
| IS-5 | 선택 파일·확정 결과만 공유하고 협업 중 지식 자동 저장을 막는다 | 다른 에이전트의 MEMORY·notes·대화를 노출하지 않는다 |
| IS-6 | 고정 횟수·깊이 상한 없이 매 호출의 중복·순환·권한을 검사한다 | 정상 협업을 임의 숫자로 끊지 않는다 |
| IS-7 | 취소·삭제·회전·정의 변경·파일 경합이 기존 사용자 대화나 다른 요청을 해치지 않는다 | 요청별 책임과 중단 범위를 지킨다 |
| IS-8 | 웹에 출처·상태·파일이 보이고 main/work·Android 필터는 회귀하지 않는다 | 기존 기능과 진행 중 UX를 보존한다 |
| GAP-1 | 실제 협업 도구·내부 인증·파일 전달 계약이 없다 | IS-1/2 |
| GAP-2 | 입력 출처는 user/work_update뿐이고 대화 턴 완료는 요청 결과가 아니다 | IS-3 |
| GAP-3 | 현재 prompt는 steer를 사용하며 협업 우선순위·질문 의존성이 없다 | IS-4 |
| GAP-4 | UX outputs는 가변 파일이며 봉인된 결과·수신 권한이 없다 | IS-5/7 |
| GAP-5 | 루트·부모·중복 키·순환 검사와 협업 권한 설정이 없다 | IS-6 |
| GAP-6 | 협업 취소·복구·정의/생애주기 세대 규칙이 없다 | IS-7 |
| GAP-7 | 협업 출처 표시·요청 상태·회귀 시험이 없다 | IS-8 |

### Must have

- 승인 원장: `.omo/drafts/agent-collaboration-292.md`의 두 정책 질문과 `plan_approval` 응답. 마지막 승인 내용이 초기 제안을 대체한다. 초기 4회/2단계 상한은 폐기했다.
- 범위는 **main→상시 에이전트 작업·파일·결과**와 **A→B 질문·회신** 전체다. 엔진의 task 하위 작업, `zgw_work` 실행 세션과 구분한다.
- 입력은 기존 Hub 대화 입력·보안 검사·엔진 prompt 경로를 확장한다. 별도 채팅 전송이나 별도 에이전트 세션을 만들지 않는다.
- 한 에이전트에 한 대화, 한 대화에 한 활성 실행. 협업 대기 요청은 실행 슬롯을 잡지 않는다.
- 아래 C-1~C-10 계약과 Q-01~Q-20 시나리오는 모두 구현한다. 테스트가 통과해도 실제 채널 증거 없이는 완료하지 않는다.
- command6의 소비 UX 접점 수용과 upstream-receipt를 구현 기준으로 사용한다. 진행 중 소스를 가져오지 않으며 UX 전체 완료·T18/bug295 해결을 선행조건으로 요구하지 않는다. bug295는 위 command9 구분(현재 기반 1bffaf35의 미수정 상태와 상류 81416c5b의 수정 상태, 통합 전)을 따른다.

### 기준 소스와 정확도

아래 B/U/P/R1~R12는 계획 작성 당시의 역사적 source rows다. 15cabaaa에 묶인 행 번호를 현재 기반으로 바꾸지 않는다. 현재 소비 기준과 근거는 위 command6의 upstream-receipt를 별도 참조한다.

| 이름 | 기준과 읽은 위치 |
| --- | --- |
| B | dev 및 조사 시 원격 dev: `15cabaaaaa9754bae229ecb9e4e1991eeb5755a3` |
| U | 조사 시 UX HEAD: `2eead9ef7558108da8918647755664e201e3b5b9`, `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`; CHANGELOG/예정 노트 dirty, 미출하 |
| P | `~/Developer/zigmini-gateway-wt/docs-agent-collaboration-ad44b31b/docs/patch-notes-next.md:1067-1085`; B 위 미커밋 19행, CHANGELOG 1행. 이 원문을 보존한다 |
| R1 | B `src/hub.ts:1025-1086` sendText; `1931-2006` prompt; `989-999` pending recovery |
| R2 | B `src/store.ts:36-48` MainInputSource; `1128-1206` mainTurn/소비/ACK; `1294-1334` acceptance/dispatched |
| R3 | B `src/hub.ts:2190-2255` 입력 소비·어시스턴트 메시지; `1227-1342` settle/reconcile; `2730-2738` completeTurn |
| R4 | B `src/work.ts:213-233` owner; `425-469` durable transmit; `host/omo-bridge/task-control.ts:135-139,185-218` 역할·목록·요청 키 |
| R5 | B `host/omo-bridge/agent-control.ts:96-119,131-204,230-273` 역사·경로·잠금·도구; U 같은 파일 `85-117,288-296` 파일 목록·출력 범위 |
| R6 | B `src/maintenance.ts:59-67`; `src/main.ts:646-685` internal auth; `src/protocol.ts:14-21` src/trust |
| R7 | U `src/agent/api.ts:175-240,397-458` 경로·다운로드·trash·source; U `src/agent/files.ts:120-129` 초기 디렉터리 |
| R8 | B `src/decisions.ts:11-39,332-400` owner/ports/질문 유지; B `src/hub.ts:2445-2485` native wait release |
| R9 | B `src/hub.ts:2894-2944,2981-3009` 세션 적용; B `test/unit/agent-session.guards.ts:178-217` 재부착·회전 |
| R10 | B `test/contract/agent-session.contract.test.ts:16-155`, `test/contract/agent-list-tool.contract.test.ts:1-67`, `test/contract/agent-compaction.harness.ts:45-110` |
| R11 | B `test/unit/agent-control.guards.ts:9-89`, `test/mutation/agent-control.test.ts:1-27`, `test/fixtures/agent-web-qa.ts:1-85`, `package.json:54-64` |
| R12 | U `web/agents.js:697-733`; U `android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:129-136`; U `docs/agent-sessions-design.md:311-325` |

행 번호는 위 SHA의 고정 참조다. 구현 때 task 1의 대조표에 현재 함수와 행을 기록한다.

#### C-1. 구현 경계

**채택 규칙:** N1/N6/N7: 공통 managed-call 두 모듈의 최초 구현은 292 인증 단계(T4)가 소유한다(command10 소유권 override, 아래). export·reader 제공자는293, authority 제공자는294, Store/lifecycle/협업 dispatcher는292다. 실제 최소 소비 의존성만 둔다.

**command10 소유권 override (소유권만 변경):** 역사적 S 8.3과 command4가 293으로 지정한 `src/agent/managed-call.ts`, `host/omo-bridge/managed-call.ts`의 최초 구현은 이제 292 인증 단계(T4)가 소유하고 이후 293/294가 재사용한다. 이는 소유권만의 override이며 새 기술 명세가 아니다. S 8.3의 함수·DTO·proof·nonce·digest·binding·보안 의미와 파일 경로는 그대로다. HMAC 설계를 복제하거나 성공 stub을 만들지 않는다. export/파일 선택/representation reader는 293, authority 관리는 294가 계속 소유한다. T3 독립 봉인은 T4의 공통 helper 생산과 병렬이다. T2 confirmed가 여전히 진입 게이트이며 이 변경으로 T3/T4 구현이 시작되지 않는다.

신규 `src/agent/collaboration.ts`는 검증·접수·상태 전이·스케줄 선택·결과/취소를 소유한다. 신규 `src/agent/collaboration-types.ts`는 DTO/상태/검증을, 신규 `src/agent/artifacts.ts`는 선택 파일과 결과의 봉인·권한·복사를 소유한다. `Store`가 트랜잭션을 소유하고 `Hub`만 기존 interactive 세션의 입출력·소비·생애주기를 소유한다. 새 router가 open_session을 직접 호출하지 않는다.

`host/omo-bridge/agent-collaboration.ts` 신규 확장 모듈은 main/agent에서만 도구와 실행 컨텍스트를 등록한다. 기존 task-control/agent-control에서 호출하며 work/task/CLI/speech 세션에서는 무효다. 독립 라우터를 이유로 WorkerRouter를 일반화하거나 새 범용 작업 프레임워크를 만들지 않는다.

#### C-2. 식별·권한·도구 계약

**채택 규칙:** N1/N3/N4/N5가 공개 stage/read와 정확한 owner answer/revoke/held review/resume 경로·DTO·인증·오류를 규정한다. 기존 HTTP/파일 정책은 이 명시적 추가형과 함께 적용한다.

식별자는 UUID 문자열, 에이전트 ID는 기존 안정 ID다. 이름은 표시만 한다. `zgw_agent_list` 결과에 `id`, `convId`를 추가하되 기존 name/description/link는 유지하고 해당 계약 시험을 갱신한다.

새 도구:

| 도구 | 모델이 주는 인수 | 결과와 권한 |
| --- | --- | --- |
| `zgw_agent_request` | `{agentId, kind:"task"|"question", text, files?:stagedArtifactId[], retryOf?:requestId}` | 즉시 `{requestId,state:"queued"|"held",revision}`. main은 task/question, agent는 question만. retryOf는 main/operator의 terminal 원 요청만 허용. parent/root/sender/trust는 확장이 현재 실행 컨텍스트에서 결정 |
| `zgw_agent_result` | `{requestId, status:"completed"|"failed", text, outputs?:relativeOutputPath[]}` | 정확한 수신 실행만 제출. 출력 봉인 뒤 `{requestId,resultId,state,revision}`. failed도 회신하며 파일은 명시된 것만 |
| `zgw_agent_requests` | `{requestId?}` | 현재 main/agent가 당사자인 요청의 상태·결과·명시 파일만 반환. 목록은 최신 50개와 cursor; 임의 다른 대화 selector 금지 |
| `zgw_agent_cancel` | `{requestId,expectedRevision,reason}` | 루트 요청자와 관련 대화의 operator만 취소. agent는 자신이 생성한 요청 subtree만 취소 |
| `zgw_agent_files` | `stage: {agentId,path}` 또는 `{agentId,attachmentId}` 또는 `{agentId,scopedArtifact:{requestId,artifactId}}`; `list:{requestId}`; `read:{requestId,artifactId,view?:"text"|"pages",cursor?,limit?}` | N1/N3/N5의 strict DTO·대기·owner ingress를 적용한다. source selector는 정확히 하나, 모델 grant/authority 필드는400. scopedArtifact는292 추가형이다. view 생략은 기존 bytes/텍스트 preview이며 stage는 request/grant 생성이 아니다 |

도구 어댑터가 매 호출 `{sourceSessionPath,toolCallId,operation,payload}`를 작성한다. 이 값은 모델 인수가 아니다. `POST /internal/agent-collaboration`은 기존 trusted listener+no-Origin+bearer 검사 뒤 live session list와 `zgw.agent_collaboration_identity` 확장 응답을 대조한다. 응답은 `{role,agentId|null,convId,sessionPath,durableSessionId,activationId|null}`이며 현재 conversation.threadId/agentId 및 Hub generation과 일치해야 한다. `work`/폐기된 세션/불일치는 403. 인증 조회 뒤 commit 직전에도 generation과 binding을 재확인한다. bearer만으로 출처를 믿지 않는다.

파일 업로드는 `POST /internal/agent-collaboration/files` multipart이며 같은 managed identity와 operation key를 받는다. 브리지에서 기존 파일 정책을 통과해 읽은 bytes를 업로드한다. 게이트웨이에 arbitrary host path를 보내 읽게 하지 않는다. agent stage는 자신의 source/outputs만, MEMORY/notes/history는 거절한다. main stage는 자신의 기존 파일 읽기 권한을 적용한다. 세션의 정상 `read` 정책과 다른 우회 reader를 만들지 않는다.

내부 다운로드는 `GET /internal/agent-collaboration/artifacts/<id>?requestId=<id>`이며 같은 session 인증과 request grant가 필요하다. 웹은 기존 trusted agent 파일 route에 `artifactId` query를 추가하고 request 참여 권한을 검사한다. 원래 `path=` 다운로드도 보존한다. 경로/토큰은 도구 결과·이벤트에 노출하지 않는다.

HTTP: 새 접수 202, 동일 idempotent 재조회 200, 잘못된 payload 400, auth 401/403, 없는 대상 404, key/policy/revision 충돌 409, body/file 상한 413, lifecycle 준비 안 됨 503. 도구 timeout은 15초의 전송 대기일 뿐 요청 취소가 아니다. timeout 뒤 같은 키를 조회한다. 재실행은 하지 않는다.

#### C-3. 저장·중복·순환

**채택 규칙:** N2의 stage operation/provenance/grant revision·epoch/hold·settle·continuation 필드를 기존 Store에 추가한다. 아래 원 schema 목록은 이 추가 필드와 함께 읽으며 별도 권한 원장을 만들지 않는다.

Store 기존 migration 트랜잭션에 아래 테이블을 추가한다. 과거 rows/events는 재작성하지 않는다.

- `agent_requests`: id PK, root_id, parent_id nullable FK, requester_conv, requester_agent nullable, target_conv, target_agent, kind, payload_json, payload_sha, submission_key UNIQUE, fingerprint, state, revision, created_at, result_id nullable, cancel_reason nullable. `(target_conv,state,created_at)`, `(root_id,parent_id)` 인덱스.
- `agent_activations`: id PK, request_id, direction request|reply|owner_answer, ordinal, input_id UNIQUE, input_seq nullable, target_conv, session_path nullable, durable_session_id nullable, gateway_generation, definition_sha nullable, state queued|attempted|acknowledged|consumed|rejected|unknown, consumed_entry nullable, quiesced boolean. UNIQUE(request_id,direction,ordinal).
- `agent_results`: id PK, request_id UNIQUE, activation_id, submission_key UNIQUE, payload_sha, text, outcome completed|failed, manifest_json, committed_at.
- `agent_artifacts`: id PK, producer_conv, request_id nullable, sha256, bytes, media_type, original_name, sealed_name, state staged|committed|trashed, lifecycle_epoch. `agent_artifact_grants`: artifact_id, grantee_conv, request_id, permission read|transfer, revoked; composite PK.
- `agent_question_links`: decision_id, request_id nullable, activation_id nullable; 질문 의존성과 답 routing용. 기존 decisions가 상태의 단일 근거다.
- `agent_lifecycle`: agent_id PK, epoch; clone은 새로운 ID/epoch, restore는 epoch 증가.

`submission_key=JSON.stringify([durableSessionId,toolCallId,operation])`는 transport retry 중 불변이다. 같은 key+canonical payload SHA는 원 결과를 반환, 다른 payload는 409. canonical payload에는 target/kind/text(앞뒤 공백 제거 외 의미 정규화 없음), 정렬된 artifact ID+digest, 확장이 계산한 parent/root를 포함한다.

별도 동일내용 fingerprint는 `(root,target,kind,normalizedText,artifactDigests)`다. text는 NFC, CRLF→LF, 앞뒤 공백 제거만 한다. 같은 root의 활성/완료 동일 fingerprint는 기존 request receipt를 반환한다. 실패/취소된 요청의 새 의미 재시도는 operator/main의 명시 retry operation(`retryOf`, fresh submission key)만 가능하고 기존 결과를 보존한다. 비동일 동의어·유사 질문은 이 검사로 완전 검출한다고 주장하지 않는다. 유형만 같다고 정상 질문을 차단하지 않는다.

접수는 request/recipient message intent/sender receipt/grant를 하나의 DB 트랜잭션에서 commit한다. UNIQUE와 revision CAS로 병렬 확인-생성 race를 막는다. 파일은 먼저 완전히 봉인하고 DB가 완성된 artifact만 참조한다. 미참조 봉인 파일은 housekeeping 선택 대상으로만 표시한다.

agent 실행 컨텍스트에서 모든 child의 parent/root를 강제한다. 모델이 새 root로 위장할 수 없다. 사용자 입력이 시작한 agent 턴과 main 사용자 턴에서만 새 root 생성. ancestry에 target agent가 있으면 `cycle_detected` 409. 자기 호출도 거절한다. 다른 root의 A→B와 B→A는 각각 대기 슬롯을 해제하므로 허용한다.

요청별 미완료 child는 최대 하나. 고정 전체 질문 횟수·깊이 상한은 없다. UUID root를 바꾸거나 재시작해서 권한을 넓힐 수 없다. 설정된 실행 모델은 그대로이며 금액 상한을 약속하지 않는다.

#### C-4. 입력 전송과 출처

**채택 규칙:** N5/N6의 collaboration_artifact_read 및 agent_tool_permission을 같은 typed admitted-input 경로에 추가한다. owner 입력·message.user로 변환하지 않는다.

`Source.channel`에 `gateway`, `Trust`에 `delegated`를 추가한다. `Source.adapter="agent-collaboration"`; 구조화 provenance에는 actor kind/id/name-at-send, requestId/rootId, direction request|reply가 들어간다. trust는 모델이 설정하지 않는다. 이 값은 신뢰 승격이 아니라 저자 구분이다.

`sendText`의 기존 검증·security guard·미디어·visible agent 처리에서 공통 admitted-input 함수를 추출한다. 공개 sendText는 종전 user 모드, router는 collaboration 모드로 호출한다. 협업도 같은 conversation/Hub.prompt/native clientInputId를 사용한다. 협업 text의 `/compact`, `/skill:`, `ZGW_*` 모양은 literal data다. native command 판별·프로필 제목 지시문·owner 승인 경로에 넣지 않는다. JSON 필드로 직렬화하고 trusted wrapper와 untrusted text를 분리한다.

MainInputSource에 `{origin:"agent_collaboration",input_ref:{request_id,activation_id,direction,message_seq}}`를 추가한다. `mainTurn`, `mainConsumedSource`, `mainUserInput`, `ledgerInputEntry`, `settleMainTurn`, pending/recovery/auto-continuation/rotation의 분기를 N6의 user/work_update/agent_collaboration/agent_tool_permission/collaboration_artifact_read typed variant 전체에 대해 exhaustive 처리한다. 이름만 바꾸는 대규모 rename은 금지한다.

양쪽 대화에 같은 request ID의 `message.collaboration` 이벤트를 저장한다. 요청자는 outgoing receipt/card와 reply를, 수신자는 incoming request와 submitted result를 본다. 협업의 공통 입력 message_seq는 이 이벤트를 가리키며 `message.user`로 저장하지 않는다. 별도 `agent.collaboration.status` 이벤트는 revision/status만 갱신한다. 새 이벤트를 모르는 앱에는 `notice {kind:"collaboration",requestId,direction,message}`를 보내되 웹은 같은 request/direction notice를 카드와 중복 렌더하지 않는다. 같은 conv의 fallback만 보이며 다른 agent conv는 기존 필터가 버린다. native consumed input은 exact inputId/session evidence로만 인정한다.

출처 회귀 필수 지점은 `Store.mainTurn:1128`, `mainUserInput:1171`, `mainConsumedSource:1180`, `ackMainInput:1198`, `Hub.settleMainTurn:1232`, `reconcileWorkInput:1212`, recovery `2623-2682`, `completeTurn:2730`, `ledgerInputEntry:2839-2855`, `WorkRouter.request`의 terminate 계산 `src/work.ts:322-335`다. 협업 단독 입력이 user로 fall-through하지 않고 work-publish가 협업 턴을 terminate하지 않는 guard를 각 관련 branch에 둔다.

전송 선택 근거: `send_custom_message`의 기존 work wake는 `rt.wake` 하나와 work 전용 ledger를 사용한다. 이 계획은 그 슬롯을 공유하지 않고 **같은 sendText 공통 admission→Hub.prompt 경로**를 확장한다. safe boundary와 per-conversation admission claim으로 협업을 보내므로 busy-session steer로 끼워 넣지 않는다. clientInputId가 없는 구 엔진에서는 exact wire envelope 대조를 유지한다. control wrapper는 gateway에서만 생성하고 native command 처리는 collaboration 모드에서 건너뛴다.

#### C-5. 스케줄과 필수 질문

**채택 규칙:** N3/N5/N6의 purpose별 owner 답·stage 재개·settle 후 명시 resume·permission outcome은 기존292 dispatcher만 소비한다. ordinary release는 authority가 아니다.

활성 사용자 턴은 끝날 때까지 협업이 steer하지 않는다. 협업 큐는 먼저 접수하고 safe boundary(`agent_settled`와 입력/도구 정합 완료)에서 실행한다. requester가 응답을 기다리면 도구는 receipt를 반환하고 현재 활성 실행은 끝낸다. child reply가 먼저 오면 durable inbox에 보존하고 settle 시 다시 읽어 lost wakeup을 막는다.

대기 우선순위: 직접 owner 입력/답 → 실행 가능한 협업 FIFO. 질문의 답을 기다리는 요청은 runnable 목록에서 빼므로 이미 허용된 독립 협업은 먼저 실행할 수 있다. main/agent가 그 협업이 필요하다고 판단해 요청하는 행위가 실행 제안이며 별도 priority 승인 객체나 reason 필드는 만들지 않는다. 한 번 dispatch된 입력은 다시 보내지 않는다. reply는 해당 요청을 깨우는 입력이며 unrelated user 턴에 섞지 않는다.

필수 질문 예외:

1. **확인된 기존 동작:** agent 대화도 workId가 null이므로 `blockedMainQuestion`과 `releaseMainWait`가 no-deadline 일반 필수 질문의 native wait를 이미 해제한다(`store.ts:359-379`, `decisions.ts:381-389`, `hub.ts:2463-2466`). 질문 카드는 pending으로 남는다. 이 동작을 재사용하며 새 release protocol을 만들지 않는다.
2. 질문 관찰 때 현재 collaboration request/activation을 `agent_question_links`에 연결한다. 그 요청과 의존 descendants는 `waiting_owner`로 남기고 실행/terminal commit을 막는다. 이미 권한을 가진 독립 요청은 슬롯이 비면 실행한다.
3. 일반 질문과 native permission/deadline 있는 native dialog는 구분한다. 실제 native wait가 남아 있으면 강제 답변/취소/해제로 우회하지 않는다. 해당 세션은 quiescence가 증명될 때까지 queued이며 다른 agent 대화는 실행할 수 있다.
4. 기존 `MAIN_QUESTION_RELEASED` 제어 결과는 owner 답이 아니다. extension은 blocked request checkpoint를 보존하며 결과 commit은 unresolved decision link를 검사한다.
5. 실제 owner 답은 기존 decision submission/revision 검증 후 원 request의 continuation activation에 연결한다. 기존 사용자 provenance와 answer security check를 유지한다. peer text에 `ZGW_DECISION_COMMAND`가 있어도 decision row는 바뀌지 않는다. 답·협업 결과·취소 race는 CAS 한 번만 적용한다.

질문이 사용자 허가인지 일반 정보인지 의미를 자동 판별한다고 주장하지 않는다. 구조적으로 연결된 의존 요청과 실제 권한/보안 hold는 보존한다. 우선 협업의 필요 판단과 독립된 권한 검사를 혼동하지 않는다. "2번만 재정리"와 "동시에 협업 하나" 두 해석 모두 한 대화의 활성 실행 하나 원칙에 부합한다.

#### C-6. 실행·결과·회신

**채택 규칙:** N4/N5의 scoped result manifest와 read-only 단일 fresh binding을 적용한다. 기존 원 턴에만 binding을 고정하는 규칙의 유일한 예외는 저장된 artifact-read continuation CAS이며 owner steer 승계가 아니다.

request state: queued → running → waiting_peer|waiting_owner → running; running → result_preparing → completed|failed. 별도 경로 interrupted, cancel_requested → cancelled, unresolved_delivery, version_conflict. 상태의 revision은 증가만 한다. 시간만으로 terminal state로 이동하지 않는다.

activation은 native session incarnation+inputId와 확장의 current request 컨텍스트에 묶인다. 새 input을 소비하기 전에 컨텍스트를 설치하고 `before_agent_start`/도구 호출 시 조회한다. 실행 도중 owner steer는 활성 협업 activation을 interrupted로 바꾸고 그 capability를 폐기한 뒤 user-mode로 전환한다. 이전 tool 결과가 뒤늦게 와도 현재 user 차례를 완료/취소하지 못한다.

`zgw_agent_result`가 명시 terminal text와 outputs manifest를 제출해야 한다. 단순 `message.final`, 턴 idle, tool ACK는 결과가 아니다. result_preparing에서 file writes를 drain하고 snapshot을 봉인한다. result와 reply activation/outbox를 한 트랜잭션에서 commit한다. 완료는 계약상 응답 제출 완료이지 품질 승인이나 외부 효과 성공 보장이 아니다.

제출 뒤 extension은 이 activation의 추가 write/child 요청을 차단한다. native settle와 owned in-flight 파일 operation 0을 확인한 뒤 completed/failed 및 reply eligibility를 확정한다. 제출하지 않고 정상 settle하면 `interrupted`+`result_missing`으로 남기고 자동 재실행하지 않는다. permission question/child wait가 있으면 그 waiting state를 유지한다.

회신은 원 requester conv에 같은 shared input 경로로 전달한다. main은 요약·파일 링크를 사용자에게 답하고, A는 원 요청의 continuation activation에서 B의 답을 처리한다. main의 단순 결과 알림은 새로운 peer 호출 root를 자동 생성하지 않는다. parent request가 있는 A continuation만 parent/root를 승계한다. 이미 취소된 requester에는 history만 남기고 모델을 깨우지 않는다.

#### C-7. 파일 일관성·보관

**채택 규칙:** N4의 scoped_document는 아래 일반 source-copy 규칙의 명시 예외다. N5의 raw/text/page/cache 최종 release와 reader/helper 참조 정산을 적용한다.

개별 파일 상한은 기존 `MEDIA_MAX_BYTES=10 MiB`; 요청 첨부는 최대 10개, text는 UTF-8 64 KiB, 결과 본문도 64 KiB. 이는 전송 크기 제한이지 협업 횟수/비용 정책이 아니다. 초과는 자르지 말고 413; 큰 결과는 outputs 파일로 반환한다.

봉인 경로는 runtime agents 루트의 `.collaboration/artifacts/<uuid>`로 하며 agent knowledge 바깥이다. 업로드/결과 publication은 임시 파일을 완전히 쓰고 fsync/닫기 후 atomic rename한다. DB commit 전 크기·digest를 고정한다. 봉인본은 다시 덮어쓰지 않는다.

일반 agent_path 수신본만 기존 source upload 이름 정제/exclusive create core를 재사용해 `source/<request-short>--<name>`에 쓴다. 충돌 시 기존 번호 suffix 규칙을 적용하고 실제 이름을 manifest에 기록한다. 원본 파일을 이동하거나 overwrite하지 않는다. file list의 `origin`은 user-upload와 collaboration-copy를 구분한다.

snapshot과 agent native write/edit는 같은 session-local per-path gate를 사용한다. 브리지의 write/edit wrapper가 실제 SDK 파일 작업 전후를 감싸고 gateway publication이 `zgw.agent_snapshot` extension_request로 동일 gate 안에서 읽도록 한다. tool_call 사전검사만으로 잠금 보장을 주장하지 않는다. snapshot 동안 새로운 writes를 거절하거나 gate에 순서대로 대기시키며 snapshot read 이후 mutex를 즉시 해제한다. model/peer/HTTP 대기를 mutex 안에서 하지 않는다.

등록된 writer가 없는 cold output read는 해당 agent 실행이 quiescent이고 lifecycle lease를 잡은 경우만 한다. 실제 외부 프로세스가 파일을 쓰는 것까지 sandbox 보장하지 않는다. open descriptor의 no-follow, regular-file/nlink=1, 크기 제한, 읽기 전후 fstat 변화 검사를 적용해 감지된 외부 변경은 `file_changed`로 거절한다. 살아 있는 다른 세션의 knowledge lock을 강제 빼앗지 않는다.

협업 activation 동안 write allowlist는 outputs/**뿐이다. MEMORY/notes/다른 agent source는 쓰기 거절한다. 사용자 전용 턴은 기존 UX allowlist를 유지한다. 명시 파일 전달만 받으며 상대의 전체 history/MEMORY를 가져오는 도구는 없다.

artifacts/request 기록은 자동 시간 삭제하지 않는다. 기존 housekeeping 목록에 선택 정리 항목을 추가한다. nonterminal request, unresolved delivery 또는 살아 있는 grant가 참조하는 snapshot은 삭제 불가. 모든 관련 owner가 접근할 수 없게 된 명시 삭제 이후에만 bytes를 Trash로 이동하고 tombstone(key/digest/terminal ID)은 보존해 옛 재시도가 새 실행이 되지 않게 한다. 삭제된 artifact의 read는 410이며 기록에는 unavailable로 표시한다. 이미 다른 source로 전달한 사본은 원본 삭제로 소급 회수되지 않음을 UI에 설명한다.

#### C-8. 재시작·생애주기·정의

**채택 규칙:** N2/N5/N6의 source/recipient lifecycle·authority epoch·현재 binding·late release를 검사한다. 미dispatch queued만 재개하며 unknown은 replay하지 않는다.

delivery: queued(미시도), attempted(RPC 경계 진입), acknowledged(정확한 ACK), consumed(정확한 native input 증거), rejected(미수락 증거), unknown(경계 이후 불확실). 늦은 ACK가 consumed를 되돌릴 수 없다. source text 동일성만으로 consume하지 않는다.

startup/attach/settle/rotation lifecycle event에서 reconciliation한다. definitely queued만 dispatch한다. exact queued native identity가 있으면 기존 atomic queued-resume capability를 사용한다. unknown은 재-prompt하거나 새 session으로 옮기지 않는다. 기록 조회로도 해결 못 하면 unresolved_delivery와 재확인 action을 표시한다. 재확인은 증거 조회만 하며 replay가 아니다.

activation 시작 때 runtime extension이 실제 적용한 merged definition SHA·model·thinking과 snapshot fingerprint를 응답한다. gateway 예정 SHA와 다르면 `version_conflict`로 입력 dispatch 전 중단한다. 이미 열린 세션의 적용본이 옛 버전인 경우 그 실제 적용본을 기록해 현재 UX stale/applied 의미를 유지한다. 실행 중인 작업을 새 정의로 자동 재해석하지 않는다. cold resume이 원 snapshot을 증명하지 못하면 owner에게 conflict를 표시하고 명시 새 semantic retry만 허용한다. memory/rules 전체 버전 관리 제품을 새로 만들지 않고 현재 activation의 진단 fingerprint만 보존한다.

rename은 ID/부모/회신 경로 불변, 과거 표시명은 snapshot으로 보존. clone은 새 agent ID이며 open request/capability를 복사하지 않는다. delete는 nonterminal obligations/unknown execution/undelivered result가 있으면 409 `agent_collaboration_busy`; cancel/drain 후 재시도한다. restore는 lifecycle epoch를 증가하고 과거 취소 요청을 되살리지 않는다. 회전은 admission과 serialize하며 unknown activation을 새 session에 replay하지 않는다. 과거에 commit된 결과는 유효한 이력으로 남는다.

#### C-9. 취소·재시도

**채택 규칙:** N4의 grant revoke는 request cancel과 별도이며 completed에도 허용한다. N5의 read/helper quiescence와 late-release fence를 포함한다.

queued cancel은 dispatch claim보다 먼저 CAS를 잡으면 실행하지 않고 cancelled가 된다. active cancel은 cancel_requested를 먼저 저장한 뒤 그 activation/session/run이 여전히 current일 때만 cooperative interrupt를 보낸다. 취소 범위는 그 요청과 전용 descendants이며 다른 root와 새 사용자 턴은 제외한다.

completed/result commit과 cancel의 CAS는 하나만 이긴다. completed 이후 cancel은 409 terminal; cancel 승리 뒤 late result는 audit에만 남고 requester wake는 없다. cancelled는 native quiescence와 모든 owned child의 terminal/권한 반납 근거가 있어야 한다. 불확실하면 cancel_requested+unknown으로 남기고 남은 activity를 표시한다. 취소는 과거 파일·네트워크 효과 rollback이 아니다.

전송 재시도는 같은 operation key의 조회/재제출뿐이다. 의미 재시도는 원 실패/취소가 terminal임을 확인한 operator/main의 새 request(`retryOf`)만 허용한다. unknown 실행에 대해 새 retry를 자동으로 만들지 않는다.

#### C-10. 설정·화면·알림

**채택 규칙:** N4/N5의 scoped 카드·coverage·held/unavailable·원본과 사본 철회 차이를 표시한다. directed targets 기본값·기존 일반 source UI·알림 정책은 보존한다.

등록표에 `collaboration.targets: string[]`를 추가한다. 기본 빈 배열, 정확한 agent ID 방향별 allowlist, 자기 ID/없는 ID 거절. 대상이 삭제되면 신규 호출 거절하며 이력은 보존한다. main→active agent 권한은 유지한다. 설정 변경은 신규 admission과 새 continuation/file grant 재검사 때 즉시 적용한다. 이미 소비된 데이터는 회수했다고 주장하지 않는다.

웹 에이전트 편집기에 대상 선택을 넣고 요청 카드에 작성자, 상대, 상태, 질문 대기/불확실 이유, 결과, 파일, 원 대화 링크, 취소·재확인을 제공한다. boolean이 추가되면 switch를 사용한다. 설정 저장은 기존 registry/agent.updated/stale UX 계약을 따른다.

reply.notification은 기존 agent notify 설정과 main 사용자 답 정책을 따른다. peer 내부 결과마다 별도 알림을 추가하지 않는다. web history/reconnect와 generic Android conv filtering을 유지한다. Android main에서 agent conv 이벤트를 표시하지 않는다. 새로운 앱 에이전트 채팅 화면은 없다.

### Must NOT have (guardrails, anti-slop, scope boundaries)

- 임의 worker spawn, `zgw_work` 가장, owner trust 부여, 사용자 대신 확인함 답변, arbitrary other-agent 파일 탐색.
- 상한 없는 **권한**과 고정 횟수 상한 없음은 다르다. 후자만 승인되었다. 일괄 발송·예약 실행·외부 서비스·금액 제한 엔진은 추가하지 않는다.
- exactly-once 모델 실행/외부 효과 보장, 불확실한 전달의 자동 replay, 시간 초과만으로 완료·취소 표시.
- active UX worktree 수정, 진행 중 소스 merge, main 직접 수정, 배포·버전 변경. dev는 승인된 기능 전체 검증 후 한 번의 통합만 허용하고 wave/task별 통합은 하지 않는다. 이 문서 채택 lane은 Git 변경을 하지 않는다.
- 운영 DB 조회, 운영 서비스 테스트/재시작, 유료 모델 호출, 기존 테스트 무력화, 프로덕션 기준 합성, prose-string pinning.
- 이 문서 채택 lane은 허용된 네 `.omo` 파일만 수정한다. 아래 product/docs 작업은 현재 승인된 별도 실행 작업의 범위이며 이 채택 결과가 구현 완료를 뜻하지 않는다.

## Verification strategy
> Zero human intervention - all verification is agent-executed.
- Test decision: **TDD**, Bun unit guards + real gateway contract + real OMO with existing local scripted fake provider. 수정 전 실패와 수정 후 성공을 남긴다. 현재 계획 자체는 QA-by-read/구조 검사/native review만 한다.
- Evidence root: `.omo/evidence/agent-collaboration-292/`. task별 `task-N/`에 commands, input, exit code, machine assertions, raw frames, screenshots, cleanup receipt. fixture tokens는 합성 값만 사용하고 HOME은 `~`로 정규화한다.
- 모든 테스트는 event/barrier를 trigger 전에 등록한다. 고정 sleep, 시도 횟수로 pass할 때까지 재실행, 단순 mock-call count만으로 통합 성공 주장은 금지다.
- 아래 새 시험 파일/fixture/selector는 **구현 산출물**이며 현재 존재한다고 주장하지 않는다. task가 파일을 만들고 동작하는 invocation을 제공해야 한다.

### 공통 실행 환경과 명령

각 실행자는 별도 `RUN_TMP=$(mktemp -d /tmp/zgw-collab.XXXXXX)`를 만들고 TMPDIR/NODE_COMPILE_CACHE/BUN_RUNTIME_TRANSPILER_CACHE_PATH를 그 안에 둔다. `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$RUN_TMP" LANG=en_US.UTF-8 NODE_COMPILE_CACHE="$RUN_TMP/node" BUN_RUNTIME_TRANSPILER_CACHE_PATH="$RUN_TMP/bun"`를 모든 시험 명령의 접두부로 쓴다. 이하 `CLEAN`은 바로 이 접두부의 문서 약칭이며 shell command가 아니다.

- unit `U(name)`: `CLEAN bun test test/unit/agent-collaboration-<name>.test.ts` (각 case 10초, 파일 120초).
- contract `C(name)`: `CLEAN bun run heavy test -- bun test test/contract/agent-collaboration-<name>.contract.test.ts` (각 case 60초, 파일 300초).
- native `N`: `CLEAN bun run heavy test -- bun test test/contract/agent-collaboration-native.contract.test.ts` (case 90초, 전체 600초). 기존 `test/contract/harness.ts`의 실제 OMO+가짜 provider를 사용한다.
- browser `W`: `CLEAN bun run heavy test -- bun test/fixtures/agent-collaboration-web-qa.ts .omo/evidence/agent-collaboration-292/web` (전체 600초).
- final `G`: `CLEAN bun run heavy test -- bun run test:all` (최대 1800초). CLEAN에는 ZGW_HOME/ZIGMINI_HOME이 없고 production security baseline 기본 조회를 유지한다. fixture는 각자 temp home/port를 명시한다.
- mutation `M`: `CLEAN bun run heavy mutation -- bun run test:mutation agent-collaboration agent-control agent-session` (기존 전체 1800초/파일 상한 유지). 새 테스트의 20% 이상을 기존 guards+mutation pair로 지정, fresh seed/실제 코드 변이/생존 수=0 출력. CI 추가 금지.
- Android 기존 필터 회귀: 변경이 Kotlin에 닿으면 `CLEAN bun run heavy android -- ./android/build.sh test`; 안 닿으면 기존 `AgentConversationTest`/`AgentConversationAppTest`의 계약과 generic HTTP/WS test 증거를 사용하고 APK를 만들지 않는다.

장시간 실행은 background+completion monitor로 시작하고 tool의 kill deadline과 별개로 `perl -e 'alarm shift; exec @ARGV' <seconds> <command...>`를 쓴다. heavy 총 2개, 종류별 test 2/android 1/mutation 1 준수. 실행 전후 df와 큰 프로세스·fseventsd 상태를 확인한다. 프로덕션 홈의 쓰기는 heavy-slots만 허용한다. 테스트는 runtime home을 격리하며 실제 baseline을 변경하지 않는다.

### 실제 채널 시나리오 계약

새 `test/fixtures/agent-collaboration-rig.ts`는 R10을 재사용하여 trusted/LAN HTTP, 실제 WS, 제어 가능한 RPC, 가짜 provider의 script barriers를 제공한다. `rig.call(actor,tool,args,key)`는 생산 확장의 실제 registered tool execute를 호출해 실제 authenticated HTTP로 보낸다. `rig.waitEvent`는 과거 cursor 뒤의 정확한 request/activation을 기다린다. 임의 DB state 강제 삽입으로 정상 경로를 대신하지 않는다. crash boundary fault injection만 fixture 포트를 통해 허용한다.

fixture의 고정 데이터: main, agent A/B/C/D/E/F; 허용 방향 A→B→C→D→E→F; `brief.txt` UTF-8 `INPUT_292`, `answer.txt` UTF-8 `OUTPUT_292`. 시험명 Q-nn을 `bun test <file> -t Q-nn`으로 단독 재현한다. 각 task의 U/C/N/W 약칭은 위 exact command로 펼쳐 실행 기록에 남긴다.

| QA | 실제 입력/동작 | 이진 PASS 관찰 |
| --- | --- | --- |
| Q-01 | main `files(stage,{agentId:A,path:brief})`, request(task,A,"summarize",[artifact]); A writes outputs/answer.txt then result(completed,"DONE",[path]) | A source bytes=INPUT_292, main request result= DONE와 output bytes=OUTPUT_292, inputId 하나, owner trust 아님 |
| Q-02 | A user-turn request(question,B,"Question"); B result; A receives reply then completes own root | 두 독립 conv에서 provenance/같은 request ID, A continuation 정확히 1회 |
| Q-03 | 동일 key·동일 payload 두 호출을 barrier로 동시 전송; 같은 key로 text 변경 | request row/dispatch 1개, 양쪽 같은 receipt; 변경 409 |
| Q-04 | ACK 보류 상태에서 consumed/result를 먼저 emit, 이후 old ACK/settle 두 번 | consumed/terminal이 회귀하지 않고 result/wake 1개 |
| Q-05 | B user-turn을 barrier로 유지한 채 A request; 이어 user-turn 해제 | B에는 접수만 있고 prompt 없음; 해제 뒤 request prompt 1개 |
| Q-06 | B required ordinary question 열기; 별도 root의 실행 가능한 request; 이후 진짜 owner 답 | 질문 pending 유지, 독립 요청 완료, 원 요청은 답 전 완료 불가; 답은 원 request로 전달 |
| Q-07 | 같은 질문에 의존하는 child/permission/security-held artifact로 independent 요청 | 우선순위로 우회 불가, blocked 원 상태와 새 owner-turn 권한 보존 |
| Q-08 | A가 child 요청한 직후 settle 전 B reply; A settle; 동시에 독립 B→A root | lost wakeup 없음; 각각 자기 요청에 회신, 슬롯 deadlock 없음 |
| Q-09 | A→B→C→D→E→F 5 peer calls; F→A ancestry 호출; 다른 유형 정상 질문 | 5회/깊이>2 정상; ancestry 호출만 409, 유형만 같은 별개 질문은 허용 |
| Q-10 | admission commit 전/후, RPC write 직후, result commit 직후 프로세스 중단·재시작 | 미접수 없음/미전송 재개/unknown replay 없음/결과 재전달 1개 |
| Q-11 | queued cancel vs claim, active cancel vs result commit, late cancel after owner steer | CAS terminal winner 1개; 후속 user run에 abort 없음; child 상태 보고 |
| Q-12 | rename/clone/delete/restore/rotate와 늦은 frame 주입 | ID 유지/새 ID clone/active delete409/epoch mismatch 거절/old frame 무효 |
| Q-13 | 적용 SHA handshake barrier 사이 정의 변경, cold restore에 다른 SHA | mismatch dispatch 0, version_conflict; 정상 existing applied SHA는 기록 후 유지 |
| Q-14 | output write barrier 중 snapshot; snapshot 뒤 원 파일 변경; input 이름 충돌 | coherent old/new 한 버전만, digest/bytes 일치, published bytes 불변, 기존 source 무손상 |
| Q-15 | forged source/role/request result, 타 요청 artifact, symlink/hardlink/traversal, `/compact` 본문 | 403/400, 외부 read/write/command 실행 0, 질문·권한 승격 0 |
| Q-16 | collaboration 중 MEMORY/notes write; user-turn 후 정상 write; peer allowlist 취소 | collaboration write 거절/outputs 성공; user write 유지; 새 peer admission/grant 거절 |
| Q-17 | web 양쪽 대화 전환·새로고침·reconnect, 동일 event 재생, 파일 download | 출처/상태/링크 한 번 표시, byte digest 일치, 다른 conv 메시지 섞임 없음 |
| Q-18 | 기존 main/work 질문·작업·알림·Android 현재 conv 필터 시험 | 기존 계약 불변; peer 중간 결과 추가 진동 없음 |
| Q-19 | result 없음/실패/unknown/취소 요청을 목록과 웹으로 조회, 장시간 경과 clock advance | 거짓 completed/cancelled 없음; 자동 semantic retry 없음 |
| Q-20 | grant 있는 snapshot 정리 시도; 참조 해제 후 명시 Trash; 옛 submission 재전송 | 첫 정리409, 이후 read410와 tombstone, 새 실행 없음; 이미 받은 source copy는 보존 |

브라우저는 Aside CLI(`aside guide repl`, `aside repl`) 우선, 불가 근거 후 BrowserSkill attached, 마지막 owned headless Chrome(--mute-audio와 fake media)이다. owned background tab만 사용한다. desktop 1440×900/mobile 390×844, light/dark에서 실제 카드·파일 다운로드·권한 선택을 본다. override는 닫기 전 해제하고 같은 창 기준 width/height를 정확히 확인한다. Bun.WebView/WebKit 금지.

cleanup은 각 fixture finally에서 WS/gateway/RPC/OMO/provider와 감시를 닫고 PID/port exit를 확인한다. 임시 runtime root는 정확한 경로 확인 후 macOS Trash로 옮긴다. 기존 helper가 직접 rm하면 이 과제의 새 wrapper cleanup은 Trash 방식으로 구성하되 무관한 공용 cleanup refactor는 하지 않는다. raw failure evidence/worktree/plan은 보존한다.

## Execution strategy
### Parallel execution waves
> Target 5-8 todos per wave. Fewer than 3 (except the final) means you under-split.

단일 feature branch 안에서 3개 wave(4/5/5 작업)로 구현한다. wave는 계획 순서이며 동일 파일 writer는 직렬이다. task 1과 2 이후 task 3/4는 disjoint paths에서 병렬이다. task 5~10의 Hub/Store/extension 수정은 명시 의존 순서로 진행한다. task 11 웹은 backend DTO 확정 뒤 task 7~10과 disjoint web files에서 병렬 가능하다. 기능 전체와 최종 게이트를 검증한 뒤 한 번의 feature dev integration으로 마친다. task/wave별 dev 통합이나 릴리스는 하지 않는다. 이 문서 채택 lane은 commit/merge/push하지 않는다.

### Dependency matrix
| Todo | Depends on | Blocks | Can parallelize with |
| --- | --- | --- | --- |
| 1 | none | 2-14 | none |
| 2 | 1 | 3-10 | none |
| 3 | 2 | 5,8,10,11 | 4 |
| 4 | 2 | 5-10 | 3 |
| 5 | 2,3,4 | 6-13 | none shared route/type writes |
| 6 | 5 | 7-10,12 | 11 UI scaffolding after DTO freeze |
| 7 | 6 | 8-10,12 | 11 |
| 8 | 7,3 | 9,10,12 | 11 |
| 9 | 8 | 10,12 | 11 |
| 10 | 9 | 12-14 | 11 |
| 11 | 5,6,3 | 12-14 | 7-10 in separate web files |
| 12 | 10,11 | 13,14 | none |
| 13 | 12 | 14 | none |
| 14 | 13 | F1-F4 | none heavy gates serialized as needed |

## Todos
> Implementation + Test = ONE todo. Never separate.
<!-- APPEND TASK BATCHES BELOW THIS LINE WITH edit/apply_patch - never rewrite the headers above. -->
- [x] 1. 완료된 UX 기준을 대조하고 재현 fixture의 입출력을 고정한다
  - Recommended task executor category: deep-low — 기존 소스와 승인된 UX 결과로 기준을 판정한다.
  - Closes: GAP-1, GAP-4, GAP-7.
  - Parallelization: Wave 1 | Depends on: none | Blocks: 2-14.
  - Files/functions: `.omo/evidence/agent-collaboration-292/baseline.md`, 신규 `test/fixtures/agent-collaboration-rig.ts`; R10의 startSessionRpc/startQuestionGateway/startHarness를 그대로 조합한다. 원격/dev/기능 브랜치의 status·diff·SHA를 확인한다.
  - Action: command6의 upstream-receipt와 수용된 소비 접점/기반 SHA를 사용한다. UX 전체 완료를 주장하거나 T18/bug295 해결을 기다리지 않는다. 이미 수용된 증거를 재사용하며 이번 채택 때문에 T1 fixture 범위·선행조건·시험 재실행을 늘리지 않는다. 진행 중 UX는 가져오지 않는다. source/outputs list/download, per-turn listing, applied/stale, task24의 문서 확장점과 본 계획 C-1~10의 차이를 표로 남긴다. 기능상 동일하면 새 line anchors만 기록, 다르면 해당 계약과 시험을 먼저 수정·재검토한다. owner 정책은 임의 변경하지 않는다.
  - References: R7/R9/R10/R12; U `.omo/plans/agent-ux-ae654616.md:81-84,430-457`; P 개선292.
  - Acceptance: 모든 baseline 필드가 실제 SHA와 일치하고 active UX diff는 untouched; fixture가 자기 home/ports/token/fake provider만 쓰며 teardown 결과가 nonempty.
  - QA happy: `GIT_MASTER=1 git rev-parse HEAD origin/dev`와 `GIT_MASTER=1 git diff --name-status <verified-UX-SHA> -- src/agent host/omo-bridge/agent-control.ts web/agents.js`; fixture smoke를 `CLEAN bun test test/contract/agent-collaboration-fixture.contract.test.ts`로 실행(case 30초). 실제 WS hello→ready, agent create201, shutdown→모든 PID exit.
  - QA failure: 같은 fixture에서 engine open을 명시 reject한 뒤 gateway error 관찰, teardown 실패 시 exit nonzero; 미완료 UX evidence를 입력하면 기준 검증이 `dependency_not_ready`로 멈춘다. 이 판정은 문서 문자열 테스트가 아니라 fixture baseline manifest의 SHA/required capability 검증이다.
  - Evidence/cleanup: `task-1/baseline.json`, `task-1/fixture.log`, `task-1/cleanup.json`; 자체 runtime root Trash, 제품 기준/다른 worktree 보존.
  - Commit: Y, 별도 실행에서 허가된 경우만 `test(agent): establish collaboration contract fixture`; source baseline 기록과 같은 커밋의 CHANGELOG Unreleased.

- [x] 2. 협업 저장 계약과 원자적 중복·순환 접수를 구현한다
  - Adoption: N2/N3/N4/N5/N6; S 4.1/4.4/5.1/6.1/8.1-8.2. J03-b/c/d, J04-a/b/c, J05-a/b/c, J06; Q-03/04/06/07/09/10/11/12/15/16/17/19/20의 해당 Store CAS와 필드.
  - Recommended task executor category: deep-high — DB 원자성과 ancestry 불변식이 public execution 계약을 결정한다.
  - Closes: GAP-2, GAP-5.
  - Parallelization: Wave 1 | Depends on: 1 | Blocks: 5-10.
  - Files/functions: 신규 `src/agent/collaboration-types.ts`; `src/store.ts` migration, `acceptAgentRequest`, `claimAgentActivation`, `commitAgentResult`, `cancelAgentRequest`, `listAgentRequests` 신규; 신규 `test/unit/agent-collaboration-store.test.ts`, `.guards.ts`, `test/mutation/agent-collaboration-store.test.ts`.
  - Action: C-2/3/6/9 타입·상태와 인덱스/UNIQUE/FK를 구현한다. 기존 events/decisions를 중복 저장하지 않고 연결 ID를 보존한다. acceptance transaction은 request+input intent+양쪽 receipt+grants를 함께 commit한다. active child 한 개와 fingerprint를 같은 transaction에서 검사한다.
  - References: R2; B `src/store.ts:630-680` 기존 atomic schema upgrade, C-3 schema.
  - Acceptance: 재시작한 DB에서도 같은 key 같은 request, 다른 payload409, ancestry reject, 역순 증거 monotonic, unknown nonterminal, 기존 DB migration 중단 후 원상 보존.
  - QA happy: U(store), Q-03/Q-04/Q-09; `bun test test/unit/agent-collaboration-store.test.ts -t Q-03`에서 두 동시 admission이 request 하나와 input intent 하나만 만든다.
  - QA failure/concurrency: migration transaction fault, changed payload, parent spoof, late revision, cycle, 결과/cancel barrier를 제어한다. source operator/condition mutation을 guards가 죽여야 한다. 총 count/depth 제한을 도입하는 변이도 Q-09가 잡는다.
  - Evidence/cleanup: `task-2/unit.log`, `task-2/state.json`; in-memory/temp DB만 사용하고 닫은 뒤 Trash. test helper가 production DB를 열면 실패.
  - Commit: Y if authorized, `feat(agent): persist correlated collaboration requests`.

- [x] 3. 기존 파일 경로에 선택 사본과 불변 결과 게시를 붙인다
  - Progress: 로컬 파일·mutable core 구성요소는 검증된 커밋으로 제공됐다. 실제293/294 연결, cold lifecycle 및 T8 정산·공동 파일 수락은 남아 있다. 전체 T3 완료가 아니다.
  - Adoption: N1/N2/N4/N5; S 3/5/5.1/6/6.1. J03, J04-a/b/c, J05-a/b/c; Q-01/03/07/11/14/15/16/17/20의 봉인·scoped 예외·read/release.
  - Recommended task executor category: deep-high — 파일 원자성·읽기 권한·write/snapshot 경합 계약이 필요하다.
  - Closes: GAP-1, GAP-4.
  - Parallelization: Wave 1 | Depends on: 2 | Blocks: 5,8,10,11. 독립 파일 봉인은 task 4의 공통 helper 생산과 병렬이며 이를 기다리지 않는다.
  - Files/functions: 신규 `src/agent/artifacts.ts`의 stage/seal/importSource/readGranted/trash; `src/agent/api.ts` path/freePath/fileAction/source upload의 좁은 shared core; `src/agent/files.ts` layout; 신규 `test/unit/agent-collaboration-artifacts.test.ts`, `.guards.ts`, mutation pair.
  - Action: C-7. 기존 UX names/trash/download behavior를 보존한다. staging은 완전 bytes만 봉인, DB grant commit 후 일반 agent_path만 source copy publish하며 scoped_document는 N4대로 제외한다. path 검사는 열 때 다시 수행한다. race 잠금 연결은 task4 인터페이스 `snapshot(requestId,paths)`에 맞춘다.
  - References: R7, R5; B `src/media.ts:18,28,52`; U agent-api tests `124-224`, guards `191-214,266-278`.
  - Acceptance: 새 결과를 수정 가능한 outputs path로 대표하지 않는다. wrong grant/linked/special/oversize 파일 거절, 충돌 기존 파일 무손상, interrupted copy가 accepted manifest에 포함되지 않는다.
  - QA happy: U(artifacts), Q-14/Q-20; 실제 temp fs에서 10 MiB boundary·한글 이름·충돌 suffix·sha256 readback.
  - QA failure/concurrency: writer barrier 전후 publish, 임시 파일 mid-write fault, symlink/hardlink/renamed ancestor, revoked grant, stale lifecycle epoch. 예상 결과는 coherent sealed bytes 또는 명시 file_changed, 결코 혼합 bytes/unauthorized read가 아님.
  - Evidence/cleanup: `task-3/file-manifests.json`, `task-3/unit.log`, `task-3/cleanup.json`; fixtures·자체 Trash 대상만 정리.
  - Commit: Y if authorized, `feat(agent): seal scoped collaboration artifacts`.

- [x] 4. 에이전트 확장에 실행 귀속과 파일 작업 경계를 추가한다
  - Adoption: N1/N6/N7; S 3/8.2-8.3; command10 소유권 override. J03-a, J06/J07; Q-01/03/04/06/07/08/10/12/14/15/16/19의 registered DTO·binding·공통 proof 최초 구현과 소비.
  - Recommended task executor category: deep-high — 실제 native tool operation과 실행 세대 fencing을 연결한다.
  - Closes: GAP-2, GAP-4, GAP-6.
  - Parallelization: Wave 1 | Depends on: 2 | Blocks: 5-10. T3 독립 봉인과 병렬이다. 확장 소비부는 검증된 공통 두 모듈에만 의존한다.
  - Files/functions: 신규 `src/agent/managed-call.ts`, `host/omo-bridge/managed-call.ts`(공통 helper 최초 구현, S 8.3의 `buildManagedCallProof`/`verifyManagedCall`/`VerifiedManagedCall` 계약 그대로, 이후 293/294 재사용); 신규 `host/omo-bridge/agent-collaboration.ts`; `agent-control.ts` registerFilesystemPolicy/tool wrappers/before_agent_start/input/session_shutdown; `task-control.ts` main registration seam; `src/agent/fields.ts` collaboration.targets validation. 신규 `test/unit/agent-collaboration-extension.test.ts`, guards/mutation pair.
  - Action: 먼저 공통 두 모듈을 S 8.3 계약 그대로 생산해 독립 확인하고 확장 소비부를 그 위에 연결한다. HMAC/nonce 설계를 복제하지 않으며 성공 stub이나 별도 인증을 두지 않는다. C-2 identity+tools의 shared registration, C-6 request execution context와 C-7 actual SDK write/edit gate를 구현한다. owner turn 전환/interrupt 시 capability 폐기; collab write는 outputs만, 사용자 turn은 기존 범위. 실제 적용 config fingerprint와 snapshot RPC를 등록한다.
  - References: R4/R5/R9; B `test/unit/agent-control.test.ts:10-54`, guards allowlist/source/lock/memory cases.
  - Acceptance: work/CLI role에 도구 0, agent의 sender/parent spoof 불가; result 이후 writes 차단; user turn memory 정상; source readonly; snapshot과 write는 실제 operation barrier로 serialize.
  - QA happy: U(extension), Q-14/Q-16; production registered execute를 fixture가 호출하며 actual sdk read/write bytes를 확인한다.
  - QA failure: forged activation, post-cancel write, nested eval/task/bash, sentinel-looking input, runtime SHA mismatch, live foreign lock을 시도한다. active tools allowlist guard를 새 허용 도구만큼 갱신하되 기존 금지 목록은 유지.
  - Evidence/cleanup: `task-4/extension-frames.json`, `task-4/operations.log`; owned filesystem gate/listeners release 검사.
  - Commit: Y if authorized, `feat(agent): bind collaboration tools to active sessions`.

- [x] 5. 인증된 협업 API와 main·agent 도구를 연결한다
  - Progress: native 접수·파일 전송·목록 구성요소를 `136036896203db74f661c2dd6adb8894b61dceb8`로 고정하고 기능 브랜치에 fast-forward했다. 독립 검토·타입·native·mutation·정식 보안검사 종료0의 증거가 있다. B3 실제 owner 다운로드와 공동293/294 수락은 남으며 전체 T5 완료·dev 통합은 아니다.
  - Adoption: N1/N3/N4/N5; S 3/4.4/5.1/6.1. J03-a/b/c/d, J04-a/b/c, J05-a/b/c, J07; Q-01/03/06/07/10/11/12/15/16/17/20의 실제 owner/API ingress.
  - Recommended task executor category: deep-high — 세션 인증과 파일 grant가 HTTP 경계를 넘는다.
  - Closes: GAP-1, GAP-5.
  - Parallelization: Wave 2 | Depends on: 2,3,4 | Blocks: 6-13.
  - Files/functions: 신규 `src/agent/collaboration.ts` handle/owner/admit; `src/main.ts` internal routes; `host/omo-bridge/agent-collaboration.ts` execute; `src/agent/list.ts` stable IDs. 신규 U(api)/C(api) 시험 파일과 API guards/mutation pair.
  - Action: C-2 전체 tool/HTTP schema를 strict validation한다. main→agent와 directed peer permissions, current session/generation check, source stage/read 권한과 idempotency를 연결한다. 모델이 주는 from/trust/parent/absolute-other-agent path는 거절한다.
  - References: R4/R6, C-2; B `test/contract/agent-list-tool.contract.test.ts:1-67` exact list shape를 의도적으로 새 DTO로 갱신한다.
  - Acceptance: accepted202/duplicate200/conflict409/auth401·403이 계약대로다. API handler가 model 실행 완료를 기다리지 않는다. source/control 문자열이 실행 경로가 되지 않는다.
  - QA happy: C(api), Q-01 접수 단계/Q-02 접수/Q-03; 실제 registered main tool→HTTP→durable request→target queued 이벤트.
  - QA failure: Q-15/Q-16, untrusted LAN404/403, Origin403, wrong bearer401, forged role403, revoked target409, wrong artifact403, slash text는 literal. mock으로 인증을 bypass하지 않는다.
  - Evidence/cleanup: `task-5/http.jsonl`, `task-5/ws.jsonl`, `task-5/cleanup.json`; gateway/RPC/socket 종료.
  - Commit: Y if authorized, `feat(agent): expose authenticated collaboration requests`.

- [x] 6. 공통 대화 입력에 협업 출처와 직렬 실행을 통합한다
  - Progress: 공통 admission·실제 소비·owner/FIFO 및 R1 수정 구성요소를 `f2eaea269c9181a5c33f0086aea5bb997dc3f66c`로 고정했고 독립 검증·검토·정식 보안검사 종료0 뒤 기능 브랜치에 fast-forward했다. 최초 실행 지시에서 빠진 원계획 Q-09의 실제5단계 native chain·ancestry 거절·별개 질문 허용 증거를 같은 작성자가 보완한다. 동일 입력의 통과 검사는 반복하지 않는다. Q-04의 전체 result/wake 및 실제 외부 공동 수락은 T8·최종 통합에서 유지하며 현재 전체 T6 완료로 처리하지 않는다.
  - Adoption: N5/N6; S 6.1/8.2. J06/J07 및 J04-a/c의 typed admission; Q-04/06/07/08/10/12/15/17/19. user/work 분기는 보존한다.
  - Recommended task executor category: deep-high — Hub의 기존 사용자/work 장부와 새로운 출처를 보존한다.
  - Closes: GAP-2, GAP-3.
  - Parallelization: Wave 2 | Depends on: 5 | Blocks: 7-12.
  - Files/functions: `src/hub.ts` sendText/prompt/startMainTurn/settleMainTurn/reconcileMainUsers/ledgerInputEntry/completeTurn; `src/store.ts` MainInputSource/mainTurn/mainConsumedSource/mainUserInput; `src/protocol.ts`; 신규 U(admission)/C(admission).
  - Action: C-4/5 입력 공동화. native command 해석은 owner input만. independent session opening을 router에서 하지 않는다. active owner turn에 peer steer 금지, FIFO eligibility+CAS claim, exact inputId receipts.
  - References: R1/R2/R3/R6; B `test/unit/pending-main-users.test.ts` 및 현재 대조된 동명 guard/contract.
  - Acceptance: consumed-before-ACK나 prior-settle에서 거짓 실행 없음; owner 입력·work notification 종전 behavior 유지; 같은 conversation 모델 동시 실행 0.
  - QA happy: U(admission), C(admission), Q-04/Q-05/Q-09. owner barrier 동안 peer queued, release 뒤 한 prompt.
  - QA failure/regression: Q-15 slash/envelope injection, queued ACK/prior settle, equal text different IDs, store claim after generation change; 기존 pending-main-users/work-routing 시험 실행.
  - Evidence/cleanup: `task-6/frames.jsonl`, `task-6/unit.log`, `task-6/cleanup.json`; no owned queue callbacks/listeners after stop.
  - Commit: Y if authorized, `feat(agent): schedule authored collaboration inputs`.

- [x] 7. 필수 질문을 보존하며 독립 우선 협업을 실행한다
  - Adoption: N3/N5/N6; S 4.4/6.1/8.2. J03-b/c, J04-a/b/c, J06; Q-03/06/07/08/10/11/12/15/17/19/20의 purpose·의존 질문·진짜 owner 답.
  - Recommended task executor category: deep-high — 사용자 허가와 session wait의 의미를 분리한다.
  - Closes: GAP-3.
  - Parallelization: Wave 2 | Depends on: 6 | Blocks: 8-12.
  - Files/functions: `src/decisions.ts` observe/dispatchMain; `src/store.ts` decision link queries; `src/hub.ts` onQuestion/currentScopedUiOwner; extension checkpoint; 신규 U(questions)/C(questions).
  - Action: C-5. 기존 agent 일반질문 wait-release는 보존한다. 별도 질문 해제 정책을 만들지 않고 owner context와 request link를 구분한다. pending 카드·revision·진짜 답 routing을 보존하며 의존 request만 논리적으로 대기시킨다. native permission은 거짓 answer/cancel로 해제하지 않는다.
  - References: R8; B `src/decisions.ts:381-400`, `src/hub.ts:2445-2485`; 기존 `test/contract/main-question-nonblocking.contract.test.ts`, `test/contract/decision-routing.contract.test.ts:1-65`의 실제 gateway/native answer 라우팅, `test/unit/decisions.test.ts:14-40`의 DecisionService fixture.
  - Acceptance: owner 답 전 원 request terminal 불가, 독립 협업은 완료 가능, 늦은 owner 답은 원 request로 1회, main/work 종전 질문 정책 보존.
  - QA happy: C(questions), Q-06/Q-08. 실제 required question frame→inbox pending→independent request→completed→owner action answer.
  - QA failure: Q-07, same dependency root/permission-held/security-held 요청을 독립 요청으로 위장; cancellation vs owner answer concurrent barrier. expected denied/held, 질문 pending 또는 실제 owner answer만 resolved.
  - Evidence/cleanup: `task-7/decision-transitions.json`, `task-7/native-frames.jsonl`, `task-7/cleanup.json`; 어떤 owner 질문도 fixture 종료 외 임의 dismiss하지 않는다.
  - Commit: Y if authorized, `feat(agent): preserve owner questions during independent collaboration`.

- [x] 8. 명시 결과 게시와 요청자 회신 재개를 완성한다
  - Adoption: N4/N5/N6; S 5/6.1/8.1-8.2. J04-a/b/c, J05-c, J06; Q-01/02/07/08/12/14/15/16/17/20의 결과 귀속·한 번 release·fresh binding.
  - Recommended task executor category: deep-high — 결과와 outbox를 원자적으로 확정하고 early reply race를 닫는다.
  - Closes: GAP-1, GAP-2, GAP-4.
  - Parallelization: Wave 2 | Depends on: 7,3 | Blocks: 9,10,12.
  - Files/functions: collaboration result/settled/wake; Store commitAgentResult/reply activation; Hub shared input; extension result freeze/snapshot; 신규 U(results)/C(results).
  - Action: C-6. explicit result submission+sealed output+quiescence 후 terminal. 결과↔reply outbox atomic; request/result stale revisions reject; 기다린 A는 slot을 release하며 B 결과는 원 parent continuation만 깨운다.
  - References: R2/R3/R7, C-6/7; B `src/hub.ts:1138-1186` 기존 work wake는 패턴 참고만, 별도 transport로 복제하지 않는다.
  - Acceptance: target request당 authoritative result 1개; early/duplicate reply에서 wake1; unrelated user final은 결과 아님; result missing은 interrupted.
  - QA happy: C(results), Q-01/Q-02/Q-08/Q-14. source/download exact digest까지 검증한다.
  - QA failure: result 두 번 제출 동일/다른 payload, wrong target activation, output 변조, result와 outbox commit 사이 fault, prior turn final; expected original receipt/conflict/unknown, no false completion.
  - Evidence/cleanup: `task-8/result-manifest.json`, `task-8/reply-frames.jsonl`, cleanup; artifact 원본/사본 fixture 전체를 마지막에 Trash.
  - Commit: Y if authorized, `feat(agent): publish correlated results and durable replies`.

- [x] 9. 재시작·회전·정의 변경에서 전달 증거를 복구한다
  - Adoption: N2/N3/N5/N6; S 4.4/6.1/8.1-8.2. J03-c, J04-c/J05-c, J06; Q-04/06/07/08/10/12/13/15/16/17/19/20의 queued/unknown·epoch·settle/dispatch CAS.
  - Recommended task executor category: deep-high — native 증거와 durable 상태의 세대 불변식이 필요하다.
  - Closes: GAP-2, GAP-6.
  - Parallelization: Wave 2 | Depends on: 8 | Blocks: 10,12.
  - Files/functions: collaboration reconcile/onLifecycle; Hub onOmoStatus/ensureSession/openSession/rotation/close recovery; Store activation evidence; agent API rename/clone/delete/restore fences; 신규 U(recovery)/C(recovery).
  - Action: C-8. queued 재개, attempted unknown evidence-only reconcile, stale ACK ignore, restore epoch. 실제 applied snapshot handshake를 비교한다. 확장 config fetch race에 runtime actual SHA를 근거로 사용한다.
  - References: R1/R2/R3/R9; `src/agent/definition.ts:152-176`; current agent-session guards.
  - Acceptance: crash boundary별 정확한 상태, unknown 자동 재실행 0, old handle0, applied SHA 거짓 표시0, delete409 preserves files.
  - QA happy: C(recovery), Q-10/Q-12/Q-13. 각 crash 지점은 fixture signal로 정확히 trigger하며 고정 시간 kill은 금지.
  - QA failure: delayed old session/result, changed definition at handshake, clone outstanding operation, empty queue/no consumed evidence; expected unknown/version_conflict or fence reject, not done.
  - Evidence/cleanup: `task-9/restart-matrix.json`, `task-9/raw-frames.jsonl`, all process exit receipt; retired fixture PID까지 확인.
  - Commit: Y if authorized, `feat(agent): reconcile collaboration across lifecycle changes`.

- [x] 10. 요청 트리 취소와 명시 정리의 경계를 구현한다
  - Adoption: N4/N5; S 5/5.1/6.1. J05-a/b/c, J03-c/d; Q-03/07/10/11/12/14/15/16/17/20의 revoke와 cancel 분리·helper 정산·Trash.
  - Recommended task executor category: deep-high — 취소·결과·삭제의 경쟁과 권한 반납을 함께 검증한다.
  - Closes: GAP-4, GAP-6.
  - Parallelization: Wave 3 | Depends on: 9 | Blocks: 12-14.
  - Files/functions: collaboration cancel/retry/garbage selection; agent API deletion check; 신규 `src/housekeeping/collectors/agent-collaboration.ts`, `src/housekeeping/registry.ts`, `src/housekeeping/collectors/shared.ts`의 kind 등록과 reference 검사; 신규 U(cancel)/C(cancel), artifact cleanup guards.
  - Action: C-7/9 CAS terminal winner, tree-owned propagation, late result audit only, cancel unknown reporting, grant-aware Trash cleanup/tombstone. 기존 개인/운영 경로 cleanup과 섞지 않는다.
  - References: R7/R9; C-3/7/9; U `src/housekeeping/collectors/agent-file-trash.ts:1-37`, `registry.ts:1-3`, `shared.ts:13`. 기존 collector는 양식 참고이며 자동 시간 삭제를 복제하지 않는다.
  - Acceptance: queued cancellation before dispatch produces0 prompt; active cancelled only quiescence+children accounted; unrelated user turn abort0; retained referenced artifact cannot delete.
  - QA happy: C(cancel), Q-11/Q-20. queued→cancelled, active→cancel_requested→cancelled, selected orphan→Trash.
  - QA failure: timeout/disconnect cannot prove cancelled, result-vs-cancel barrier, foreign requester cancel403, grant cleanup409, replay old key no new row.
  - Evidence/cleanup: `task-10/cancel-tree.json`, `task-10/trash-receipt.json`; fixture cleanup lists exact own paths, no production cleanup.
  - Commit: Y if authorized, `feat(agent): fence cancellation and retained artifacts`.

- [~] 11. 웹 협업 출처·상태·파일과 대상 권한을 표시한다
  - Adoption: N4/N5; S 5/6/7의 C-10 delta. J04/J05의 Q-17 카드·coverage·held/revoke·download 표시. 별도 owner 승인 권한 UI 체계를 만들지 않는다.
  - Recommended task executor category: visual-engineering — 사용자에게 보이는 카드·권한 편집·파일 확인을 실제 화면으로 검증한다.
  - Closes: GAP-5, GAP-7.
  - Parallelization: Wave 3 | Depends on: 5,6,3 | Blocks: 12-14. backend 7-10과 disjoint web paths만 병렬.
  - Files/functions: `web/agents.js` registry/files helpers; `web/app.js` message/history/agent.updated/card actions; `web/style.css`, `web/i18n/agents.js`의 영어·한국어 dictionary; 신규 unit web state tests/guards와 `test/fixtures/agent-collaboration-web-qa.ts`.
  - Action: C-10. targets directional editor, 양쪽 history card, origin labels, unique messageSeq link, immutable result download, unknown/recheck/cancel state, deletion-copy consequence. 기존 outputs/source UI 사용. 새 Android screens 없음.
  - References: R7/R12, B `test/fixtures/agent-web-qa.ts:1-85`, U `web/app.js:5086-5113,5294-5307`은 task1 baseline에서 대조.
  - Acceptance: desktop/mobile light/dark에서 잘림·중복·blank 없음; result download sha 정확; own background tabs만 사용; privilege revocation UI refresh.
  - QA happy: W, Q-17. 새 fixture가 `.collaboration-card[data-request-id]`, `[data-action=collaboration-cancel]`, `[data-artifact-id]` selector를 제공하고 실제 click→HTTP→history→download를 확인한다.
  - QA failure: offline/reconnect 중 duplicate events, 403 revoked read, 409 cancel conflict, unknown state; card에서 완료로 오표시0. same-window viewport reset width/height exact receipt.
  - Evidence/cleanup: `web/desktop-light.png`, `desktop-dark.png`, `mobile-light.png`, `mobile-dark.png`, `checks.json`, `cleanup.json`; own tabs와 overrides 해제. Aside 불가면 이유 기록 후 다음 engine.
  - Commit: Y if authorized, `feat(web): show authored agent collaboration`.

- [x] 12. 실제 확장·엔진·게이트웨이의 전체 흐름을 연결해 검증한다
  - Adoption: N1-N7; S 7의 모든 공동 수락과 API-driven variants. J02/J03-a/b/c/d/J04-a/b/c/J05-a/b/c/J06/J07을 담당 Q에 연결하고 원 Q-01~Q-20을 대체하지 않는다. 실제 원 턴 settle 후 resume PDF 성공과 차단 경합을 증명한다.
  - Recommended task executor category: deep-low — 확정 계약을 실제 transport fixture로 실행하고 통합 누락만 고친다.
  - Closes: GAP-1 through GAP-7.
  - Parallelization: Wave 3 | Depends on: 10,11 | Blocks: 13,14.
  - Files/functions: 신규 `test/contract/agent-collaboration-native.contract.test.ts`, `test/fixtures/agent-collaboration-model.ts`; 기존 native harness 확장 포트, 생산 integration 파일에서 발견된 in-scope wiring 누락. 앞 task의 단위 검증을 다시 만드는 작업이 아니다.
  - Action: startHarness로 실제 설치 호환 OMO를 띄우고 deterministic local provider가 실제 registerTool/request/result/file-write/question을 호출하게 한다. 모델 응답 텍스트를 바꿔 테스트만 통과시키지 않는다. HTTP gateway/Hub/extension/native input/actual file로 끝까지 진행한다.
  - References: R10 agent-compaction.harness `45-110`, R1/R5/R8. provider/model API는 기존 fixture 구현을 따라 외부 model call0.
  - Acceptance: Q-01/02/06/08/10/11/15/16 실제 engine trace 통과; consumed/result/receiver continuation IDs 정확; 모든 resource 정리.
  - QA happy: N, `bun test test/contract/agent-collaboration-native.contract.test.ts -t Q-01`와 Q-02. stdout에는 case count, real engine path version(홈은 ~), no external model calls, exit0.
  - QA failure/concurrency: strongest counterexample Q-08+Q-10+Q-11: early B result, unrelated A owner turn, gateway crash, result retry, A rotation, stale ACK 순서. 하나의 result/immutable snapshot, A 원 요청에만 회신, B replay0.
  - Evidence/cleanup: `task-12/native.jsonl`, `task-12/counterexample.json`, `task-12/cleanup.json`; actual engine/provider/gateway subprocess tree 종료 검증. 실패 artifact 보존.
  - Commit: Y if authorized, `test(agent): verify collaboration on real engine channels`.

- [x] 13. 사용자 문서와 기존 대화·앱 회귀 계약을 맞춘다
  - Adoption: N4/N5/N7; S 7의 C-10/T13/J07. Q-17/18과 연결해 scoped 보관·철회·재개 및 한계를 실제 라벨로 문서화한다. prose unit test는 없다.
  - Recommended task executor category: deep-low — 승인 범위와 실제 라벨·기존 event 계약을 대조한다.
  - Closes: GAP-7.
  - Parallelization: Wave 3 | Depends on: 12 | Blocks: 14.
  - Files/functions: `docs/manual.md`, `.ko.md`, `docs/agent-sessions-design.md`, 필요 시 `docs/operator.md`와 `.ko.md`, CHANGELOG Unreleased, docs/patch-notes-next improvement292; generic event tests at R12 및 agent session/list contracts.
  - Action: 미래 예시 도구를 실제 계약으로 바꾸고 사용법·권한·자동 저장 금지·비용/의미중복 한계·취소/unknown·사본 보관을 설명한다. 다른 개선 번호/사용자 글쓰기 에이전트 요구는 섞지 않는다. 협업이 기존 main/work/Android 필터를 바꿨으면 최소 수정과 회귀 시험을 포함한다.
  - References: P, R10/R12; `docs/manual.md:104-139` zigmini-diagram 형식.
  - Acceptance: 영어/한국어 문서 실제 dictionary 라벨 일치, existing main/work contracts pass, agent conv가 Android main에 추가되지 않음. 새 앱 화면0.
  - QA happy: `CLEAN bun run heavy test -- bun test test/contract/agent-session.contract.test.ts test/contract/agent-list-tool.contract.test.ts test/contract/main-question-nonblocking.contract.test.ts test/contract/work-routing.contract.test.ts` (전체600초), Q-18.
  - QA failure: 기존 phone fixture에 다른 conv message/fake collaborator actor frame을 전송; main chat mutation0, notify 설정대로만 event. 문서 QA는 계약/링크/예시 read-through이며 prose pinning 시험 없음.
  - Evidence/cleanup: `task-13/regression.log`, `task-13/docs-review.md`, 필요 시 Android gate log; fixture process 정리.
  - Commit: Y if authorized, `docs(agent): document collaboration boundaries and recovery`; docs만 변경이면 tests 새로 추가하지 않는다.

- [x] 14. 통합 트리의 전체·보안·뮤테이션 게이트를 확정한다
  - Adoption: N7; S 7의 T14/J07. 기존 전체/보안/변이 게이트에 동일 최종 tree의 공동 J 증거와 cleanup을 연결한다. 같은 입력 증거를 재사용하고 T1 재실행을 추가하지 않는다.
  - Recommended task executor category: deep-low — 기존 검사 명령과 이미 얻은 실제 증거를 묶는다.
  - Closes: GAP-1 through GAP-7.
  - Parallelization: Wave 3 | Depends on: 13 | Blocks: F1-F4.
  - Files/functions: test/mutation의 task별 guards, `.omo/evidence/agent-collaboration-292/final/`; 제품 수정은 실패가 이 변경 때문에 생긴 경우만.
  - Action: 최신 dev를 read-only 확인하고 작업 기준에서 이동했다면 delta 영향과 승인된 통합 트리를 기록한다. 승인된 기능 전체 검증과 F1~F4 뒤 한 번의 dev 통합만 수행한다. repository security checks가 모든 제안 파일·증거를 검사하도록 stage 범위를 명시한다. 실제 baseline 기본 조회, 값 출력 금지.
  - References: R11, 프로젝트 AGENTS.md의 heavy/security/mutation 규칙, test/timing-sensitive.json과 scripts/test-split.ts.
  - Acceptance: G exit0, M survivors0(새 seed와 변이 기록), 새 test case 중 watch 비율≥20%; 모든 Q case의 nonempty evidence+cleanup 존재. 기존 failure는 숨기지 않고 base 재현 근거와 영향 보고.
  - QA happy: G와 M을 각각 기존 heavy slot 및 별도 bounded background monitor로 1회 실행; Kotlin 변경 시 위 Android gate도 1회. 이미 같은 tree/input에서 완료된 W/N 증거는 재사용한다.
  - QA failure: security finding, mutation survivor, failed case, missing cleanup/receipt는 gate FAIL. 제외 목록·timeout/허용목록을 완화해 pass하지 않는다. deterministic reproduction→수정→영향 범위 재검증만 허용.
  - Evidence/cleanup: `final/gate.log`, `final/mutation-seed.json`, `final/coverage-ledger.json`, `final/resources.json`; 기록에는 민감한 값/홈 절대경로 없음.
  - Commit: Y if authorized, 증거가 같은 검증 increment에 포함될 때 `test(agent): record verified collaboration gates`; 무효/WIP commit 금지.

## Final verification wave
> Runs in parallel after ALL todos. ALL must APPROVE. Surface results and wait for the user's explicit okay before declaring complete.
- [x] F1. Plan compliance audit
  - Adoption: N0-N7과 S 7의 J02-J07/변형 대응을 원 C/IS/Q 의무와 함께 감사한다. 계약 채택을 구현 증거로 세지 않는다.
  - Recommended task executor category: unspecified-high.
  - All tasks 1-14 must be complete. Compare actual SHA, diff, C-1~C-10 and decision ledger. Verify every Q-01~20 has direct nonempty evidence, not a worker summary. Read `final/coverage-ledger.json`; output `.omo/evidence/agent-collaboration-292/final/F1.md` PASS or exact missing contract. No rerun without changed input.
- [x] F2. Code quality review
  - Adoption: N1-N6의 실제 구현 diff에서 owner/purpose/epoch/단일 dispatcher·release fence를 검토한다. 별도 전체 peer 재검토를 요구하지 않는다.
  - Recommended task executor category: deep-high.
  - Review actual implementation diff for actor spoofing, unknown replay, shared-writer races, unsafe paths, unchanged user/work compatibility and extraneous framework abstractions. Cite file:line and failing contract. One gate reviewer, not a panel. Output `final/F2.md`.
- [x] F3. Real manual QA
  - Adoption: N5/N7과 J04-a/b/c/J05-c/J07 실제 채널 증거를 확인한다. held→정확한 settle→owner allow→resume→PDF read의 nonempty raw receipt가 필요하다.
  - Recommended task executor category: visual-engineering.
  - Inspect W screenshots and actual N/Q-01/Q-02/Q-06/Q-10/Q-11 raw frames at the final input SHA. If no evidence drift, reuse; otherwise execute only affected W/N scenarios under heavy slot. Verify byte download and lifecycle race evidence, not screenshots alone. Output `final/F3.md`, engine/owned tab/cleanup receipts mandatory.
- [x] F4. Ideal-state fidelity
  - Adoption: N4/N5/N7의 scoped 공유·권한·PDF 읽기를 IS-1/IS-5 및 기존 8개 IS에 매핑한다. capability 부재를 PDF 성공으로 바꾸지 않는다.
  - Recommended task executor category: unspecified-high.
  - Map each IS row below to implemented behavior and Q evidence. No parent-summary substitution. Operator does not have to manually test to satisfy this check. Publish `final/F4.md` with PASS for all 8 rows or exact unfulfilled behavior. Unfulfilled behavior reopens the responsible implementation task, not a scope-reducing note.

## Commit strategy

이 채택 lane은 commit/merge/push를 하지 않는다. 현재292 실행은 구현·검증 및 검증된 기능 묶음의 dev 통합 한 번을 허가받은 범위이며 이 문서가 별도 권한을 만들지 않는다. 실행 작업의 commit은 해당 허가 범위와 프로젝트 규칙을 따른다.

제품 실행은 dev에서 만든 task-owned branch에서 검증된 increment별 커밋이다. 커밋 작성자는 프로젝트 지정 identity, co-author trailer 없음, 최신 log의 convention 사용. 각 기능 commit에는 CHANGELOG Unreleased가 포함된다. 영어 사용자 문서와 .ko를 함께 반영한다. improvement292는 기존 항목 업데이트이며 새 번호를 임의 예약하지 않는다.

기능 묶음 전체와 F1~F4가 통과한 뒤 현재 실행 허가에 따라 dev integration을 정확히 한 번 한다. 이 계획은 PR·릴리스·dev-kit·운영 게이트웨이 업데이트·OMO 교체·APK 설치를 실행하지 않는다. 예외 승인이나 기록 없는 baseline substitution 금지.

## Success criteria
> One row per IS row. The plan is complete only when every IS row has a delivering todo and a proving QA scenario; F4 checks the delivered behavior against these rows 1:1, and a shortfall becomes new `- [ ] N.` rows, never a note.
| IS | Delivering todo(s) | Proving QA scenario | Evidence |
| --- | --- | --- | --- |
| IS-1 | 1,2,3,4,5,6,8,11,12 | Q-01 | task-12/native.jsonl, task-8/result-manifest.json |
| IS-2 | 2,4,5,6,8,12 | Q-02,Q-08 | task-12/native.jsonl, task-8/reply-frames.jsonl |
| IS-3 | 2,6,8,9,12 | Q-03,Q-04,Q-10,Q-19 | task-9/restart-matrix.json, task-12/counterexample.json |
| IS-4 | 6,7,8,12 | Q-05,Q-06,Q-07,Q-08 | task-7/decision-transitions.json, task-12/native.jsonl |
| IS-5 | 3,4,5,10,11 | Q-14,Q-15,Q-16,Q-20 | task-3/file-manifests.json, task-10/trash-receipt.json |
| IS-6 | 2,4,5,6 | Q-03,Q-09 | task-2/state.json, task-6/frames.jsonl |
| IS-7 | 7,8,9,10,12 | Q-10,Q-11,Q-12,Q-13,Q-14 | task-9/restart-matrix.json, task-10/cancel-tree.json |
| IS-8 | 1,11,12,13,14 | Q-17,Q-18 | web/checks.json, task-13/regression.log, final/gate.log |

실행 완료 조건: 모든 요청 동작이 실제 채널에서 관찰되고, 전체/보안/로컬 변이 검사가 통과하거나 pre-existing failure의 영향이 명시되며, F1~F4 승인과 cleanup 증거가 있다. 현재 실행은 승인됐지만 이 문서 채택은 구현·QA·dev 통합 완료를 주장하지 않는다.


## Completion record (work 56c69b17, 2026-11-12)

- 14: gate 4 on 16d24b34 (final/gate4.log, final/mutation4.log, final/mutation-seed.json); failures only decided dev-existing items 321-324, 327, 328 and three 294 survivors decided record-only (user answer 2026-11-12); branch-caused hub-collaboration-closed anchor drift fixed 77d1dec6 and re-run; delta e4ad4730 tests 42/0; watcher ratio 31.2% (final/watcher-ratio.json); zigmini scan 0.
- F1: v4 (final/F1-v4.md) FAIL only on pending gate and evidence names; both closed by the gate 4 records and final/evidence-map.md.
- F3: re-QA PASS on e4ad4730 (final/F3-reqa/F3-reqa.md).
- F4: v2 (final/F4-v2.md) FAIL only on the missing deviation table; closed by final/evidence-map.md (plan deviation) and final/user-decisions.md.

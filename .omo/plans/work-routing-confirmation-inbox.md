# work-routing-confirmation-inbox - Work Plan

## TL;DR (For humans)

**Who this is for and what changes for them:** redacted가 지그 한 명에게 여러 일을 맡기면서 대화를 계속하고, 놓친 선택은 웹·앱 확인함에서 찾아 답할 수 있게 한다.

**What you'll get:** 작업별 OMO 세션 연결, 전달·진행·결과 기록, 메인 대화 결과 보고, 웹·Android 확인함, 만료된 질문의 명시적 재개, 재시작·동시 제출 검증과 설치 가능한 앱 산출물.

**Why this approach:** 실행은 OMO에 남긴다. 게이트웨이는 전달과 기록만 맡고, OMO의 일시적인 질문 대기와 사용자의 미결정 사항을 별도로 보관한다.

**What it will NOT do:** 새 작업 스케줄러·DAG·AI 관리자·지식 DB를 만들거나 OMO 내부를 패치하지 않는다. 기한 만료를 동의로 간주하거나 기존 작업을 몰래 재실행하지 않는다.

**Effort:** XL
**Risk:** High - 기존 메인 입력·질문 복구와 새 작업 세션의 수명 분리, 만료 답변과 동시 제출의 경쟁 처리.
**Decisions to sanity-check:** 현재 UI와 read-only 권한 정책 유지. 확인함은 미결정 목록 하나로 두고 전달 중인 항목도 그 안에서 표시한다. 지난 답변은 기존 대화 이력을 사용한다. 만료된 일반 답변은 현재 작업 확인 후 새 지시, 권한 요청은 새 승인으로 재확인한다. 필수 미답변이면 전체 작업 완료 불가.

Your next move: 계획 검토가 끝난 뒤 별도로 구현 실행을 요청한다. 이 파일 작성은 기능 구현·운영 배포·휴대폰 설치를 시작하지 않는다.

---

> TL;DR (machine): XL / high risk / 11 implementation tasks + 3 final verification checks / ordinary independent review / implementation not started.

## Scope

### Affected user and ideal state

**Affected user:** redacted는 현재 메인 대화의 개별 질문 카드로만 선택한다. 구현 후에는 메인 대화가 여러 작업의 단일 창구가 되고, 웹·Android 확인함이 동일한 서버 기록을 보여준다. 작업자는 OMO 세션이며 게이트웨이의 실행 스케줄러가 아니다.

| Row | Statement | Reason |
| --- | --- | --- |
| IS-1 | 10개 독립 작업을 접수해도 메인이 새 질문에 응답 | 메인 대화를 긴 실행에 묶지 않음 |
| GAP-1 | 현재는 대화 runtime만 관리 | 작업/세션/명령의 독립 연결 필요 |
| IS-2 | 접수·실행·완료·보고가 구분되고 추가 지시가 올바른 작업에 적용 | ACK나 턴 종료를 완료로 오인하지 않음 |
| GAP-2 | 영속 작업·명령·결과 및 구조화된 완료 규약 없음 | 중복 실행과 잘못된 완료 표시 방지 |
| IS-3 | 메인 교체·게이트웨이 재시작 후 작업과 미보고 결과 유지 | 장기 작업을 메인 수명과 분리 |
| GAP-3 | 질문과 복구가 conversation에 묶여 있음 | worker 질문 취소·옛 사용자 prompt 재전송 방지 |
| IS-4 | 대화 페이지를 열지 않아도 모든 미결정 질문이 확인함에 보임 | 지나친 질문과 만료된 질문을 잃지 않음 |
| GAP-4 | 현재 pending은 메모리/로드된 채팅 카드에서 계산 | 영속 decision 조회가 필요 |
| IS-5 | 필수 미답변은 만료돼도 완료를 차단하며, 늦은 답변으로 승인·작업을 몰래 부활시키지 않음 | OMO 요청 종료와 사용자 결정 수명을 분리 |
| GAP-5 | 만료된 카드는 비활성으로 끝나고 이후 선택 경로 없음 | correlated 후속 명령과 재확인 경로 필요 |
| IS-6 | 웹·앱의 동시 답변이 한 번만 채택되고 제출·전달 상태가 보임 | 실제 반영 결과는 기존 작업 보고로 확인 |
| GAP-6 | 결정 revision/CAS와 확인함 동기화 계약 없음 | 중복 제출과 stale 옵션 적용 방지 |
| IS-7 | 기존 채팅·음성·승인·인증·운영 데이터와 앱 업데이트 경로 보존 | 새 기능 때문에 기존 비서를 깨뜨리지 않음 |
| GAP-7 | worker 이벤트·busy·음성 선택을 구분하지 않음 | 이벤트 소유권과 운영 가드 수정 필요 |

### Must have

- 선행 설계: `docs/task-routing-design.md` 전체. 이 계획의 확인함 계약이 그 문서의 "별도 작업 화면은 범위 밖"보다 우선한다. 일반 작업 대시보드는 여전히 만들지 않는다.
- 저장소: `redacted/Developer/zigmini-gateway`, 기준 커밋 `6681efa`, 제품 버전 `0.2.2-beta`. 실행할 때 최신 버전/HEAD를 다시 확인한다.
- 작업별 고정 `session_path`, 메모리의 임시 routing ID, OMO `kind:worker`와 역할 context. 명령별 ID·순번·전달 상태와 결과 report ID.
- 메인 지그는 긴 작업을 비동기로 위임하고 목록/추가 지시/중단/보고만 맡는 세션 지침. 작은 즉답은 그대로 직접 처리.
- 확인함은 일반 질문, 선택, 입력, 권한 요청 모두 지원. 현재 질문뿐 아니라 만료되어도 미결정인 항목을 보존.
- 상태 전이·API·DB 변경과 해당 테스트를 같은 작업에 포함. 직접 파일 수정은 apply_patch, 운영 DB 조회는 컨테이너 내부에서만.
- single-user 환경, 기존 Bun/SQLite/Kotlin/Compose, OMO pin 유지. 10개 동시 접수는 수용 부하이며 10개 무제한 동시 추론을 보장하지 않는다.

### Must NOT have (guardrails, anti-slop, scope boundaries)

- OMO의 DAG, 모델 retry chain, 자식 작업 registry, 스케줄러, 자동 worktree 병합을 복제하지 않는다.
- 제목 유사도나 오래된 assistant 문장으로 작업 대상·완료 여부를 추측하지 않는다.
- ACK 유실을 실패/미실행으로 단정하거나 `unknown` 명령을 자동 재전송하지 않는다.
- 만료된 permission action에 기존 승인을 보내지 않는다. 필수 미답변을 동의/거절로 바꾸지 않는다.
- React 전환, 새 UI 라이브러리, 전면 스타일 변경, 외부 큐·DB·푸시 서비스를 추가하지 않는다.
- 기본 모델·추론 수준·권한 프리셋을 임의 변경하지 않는다.
- 기존 `.omo/senpi-task/tasks/st_01a0ea2d.json`, `st_01a0ea35.json` 변경은 사용자/타 세션 소유다. stage/revert하지 않는다.
- `./stop.sh` 실행 금지. 게이트웨이 운영 배포는 `./deploy.sh`만 사용하며 별도 배포 요청 전에는 로컬 검증과 산출물 제작에서 멈춘다.

### Locked data and interface contracts

#### Work tracking

`work_items`, `work_commands`, `work_updates`의 필드와 transaction 경계는 선행 설계 4절을 따른다. RPC ID와 ephemeral session ID는 DB에 저장하지 않는다.

- `work.status`: submitted, running, waiting, waiting_input, completed, failed, cancelled, unknown.
- `command.delivery`: pending, sending, accepted, rejected, unknown, superseded.
- 최신 지시를 가리키지 않는 결과는 이력에만 저장한다. 완료 report보다 늦게 도착한 progress로 terminal을 되돌리지 않는다.
- worker report가 해당 명령 봉투를 수신했음을 증명하면 ACK 유실 상태도 accepted로 대조할 수 있다. 이력/큐의 단순 부재는 미실행 증거가 아니다.
- 같은 작업의 전송은 ACK/timeout까지만 직렬화. 도구 요청은 DB 접수 직후 반환하고 OMO 실행을 기다리지 않는다.
- 명령별 ACK timeout은 30초; 만료는 unknown. 지연 ACK는 원래 명령에만 반영한다.
- 도구 이름은 선행 설계 6절을 유지한다. pending 재시도는 `zgw_work_send(work_id, retry_command_id)`로 기존 미전송 명령을 지정한다. 새 instructions와 retry_command_id는 상호 배타적이며 accepted/unknown 명령의 retry는 거부한다.
- `zgw_work_send(..., supersedes_command_id)`는 명시적 대체만 허용. 앞선 봉투가 live 큐에 있으면 먼저 소비/취소를 확인한다.
- worker가 없거나 parked면 기존 경로로 열되 살아 있는 실행을 복구했다고 주장하지 않는다. main 먼저 복구하고 worker 기록 대조는 그 응답을 막지 않는다.

#### Durable decisions

`decisions` 테이블 하나를 추가한다. 네트워크 입력 큐와 구분되는 사용자 결정의 조회 모델이다.

| 필드 | 계약 |
| --- | --- |
| id, revision | 영속 decision UUID와 단조 증가 수정 버전. 제출에는 expectedRevision 필수 |
| owner_conv, scope, work_id | 표시 대화와 실행 소유 scope(`conv:<id>` 또는 `work:<id>`). 일반 main 질문은 work_id NULL |
| source_session_path, source_request_id | OMO의 일시적 요청 binding. runtime session ID를 저장하지 않음 |
| source_command_seq | 질문 당시 작업 지시 순번. 질문·선택지 변경은 위 revision 하나로 관리 |
| method, permission, required, payload | 기존 질문·옵션·직접 입력 구조. permission은 required=true; 일반 질문은 명시적 optional 정보가 없으면 required=true |
| binding_state, deadline_at | live, expired, closed, unknown. deadline은 엔진 대기 기한이지 decision 삭제 시각이 아님 |
| status | pending, submitted, delivered, needs_review, closed |
| submission_id, answer, command_id | 제출 중복 방지 UUID, 선택 내용, 만료 답변을 전달한 후속 명령 |
| answer_route | 제출 transaction에서 정한 live_response 또는 follow_up_command. 외부 전달 전에 영속화 |
| superseded_by, reason, created_at, updated_at | 변경된 질문 연결 및 처리 근거 |

- UNIQUE(scope, source_session_path, source_request_id)로 replay 중복을 막는다. report에서 만든 질문에는 report ID를 source key로 사용한다.
- timeout은 binding만 expired로 만들고 decision은 pending으로 남긴다. 정상 답변/timeout/cancelled/세션 단절의 이유를 각각 기록한다.
- 제출은 질문·선택지를 포함한 decision revision을 DB transaction에서 검사한다. 같은 submission ID·같은 payload는 기존 접수 결과, 다른 payload는 409. 다른 기기의 두 번째 답은 409와 최신 decision을 반환한다.
- 제출 접수와 answer_route 선택은 같은 transaction이다. live 여부를 확정할 수 없으면 외부 전달 없이 확인 필요로 남긴다. 전달 시도 이후에는 timeout이나 재시작을 이유로 live_response를 follow_up_command로 바꾸지 않는다. 수신 증거가 불명확하면 상태를 대조하며 자동 이중 전달을 금지한다.
- pending/needs_review는 확인 필요, submitted는 전달 중으로 같은 목록에 표시한다. delivered는 답변을 OMO가 수신했다는 뜻이며 실행 반영을 보증하지 않는다. delivered/closed는 목록에서 빼고 원래 대화 카드에 처리 기록을 남긴다. 별도 질문별 실행 반영 완료 프로토콜은 만들지 않는다.
- 창 닫기/나중에는 서버 상태를 변경하지 않는다. 별도 보관·폐기 API는 없다. closed는 작업 취소나 새 질문으로의 교체처럼 명확한 근거가 있는 시스템 전이이며 사유를 기록한다. 미답변 required 질문을 숨겨 완료 조건을 우회하지 않는다.
- 필수 질문이 미답변인 동안 전체 작업은 완료될 수 없다. timeout도 이 조건을 해제하지 않는다. 현재 작업에 필수 pending/submitted/needs_review 질문이 남아 있으면 completed report를 거부하고 waiting_input을 유지하며 worker에 이유를 반환한다. 어떤 독립 단계를 계속할지는 OMO가 판단한다. 이 경계의 일관성 검사는 실행 관리 엔진이 아니며 제거 대상이 아니다.
- 미결정 required 조회와 작업 완료 상태 갱신은 같은 DB transaction에서 검사한다. 새 승인 질문이 생성되기 전에도, 생성 후 미답변인 동안에도 완료는 거부되며, 모든 필수 답변 수신이 확인된 뒤에만 정상 완료 report를 받아들인다. 그 결과의 실제 구현 품질은 기존 작업 결과·검증 보고로 판단한다.
- 기존 action 이력을 한 번 backfill하되 시간 만료를 사용자 거절로 바꾸지 않는다. legacy 항목의 원래 세션/맥락이 불명확하면 binding=unknown, status=needs_review. 과거 action을 자동 실행하지 않는다.

#### Answer routing

1. live 요청: 실제 owner 세션의 현재 pending 여부를 확인하고 기존 `extension_ui_response`로 전달한다. write 성공만으로 delivered로 표시하지 않는다. question_resolved(user) 또는 실제 tool 수신 증거로 delivered를 반영한다.
2. expired 일반 질문: 사용자가 `resume`으로 제출하면 같은 작업의 최신 command 순번과 terminal 여부를 확인한다. 유효하면 원문 질문·선택·decision ID/revision/submission ID를 담은 새 work command를 생성한다. UI는 submitted, OMO 접수 ACK 후 delivered다. 의미상 현재 상황에 맞는지는 OMO가 판단하며, 실제 반영 결과는 기존 작업 결과 보고로 받는다.
3. source work가 없는 main 질문: 현재 main에 원문 질문·선택·decision ID를 새 후속 입력으로 전달한다. 오래된 작업을 찾아 자동 재개하지 않는다. 기존 질문의 맥락을 확정할 수 없으면 needs_review로 새 확인을 요구한다.
4. 만료된 permission: `request_permission`만 허용한다. 이전 Allow once/Allow always 값을 재사용하지 않고 OMO에 현재 실행 내용의 새 승인 요청을 요구한다. 새 action을 받은 뒤 새 required decision 생성과 옛 decision의 closed/superseded_by 변경을 한 transaction으로 처리한다. 새 승인 요청을 요구한 명령의 ACK만으로 옛 질문을 delivered로 만들지 않는다. 새 요청이 아직 없으면 옛 질문의 완료 차단을 유지한다. 새 요청이 생성돼도 그것이 미답변이면 계속 완료를 차단한다.
5. 최신 command 순번이 달라졌으면 needs_review로 현재 질문을 다시 확인한다. 이미 끝난 작업에 늦은 답변을 실행 명령으로 보내지 않는다. 작업 취소에 따른 질문 종료는 closed와 사유를 기록한다. 변경 작업 시작은 main에 명시적 새 지시로 요청한다.
6. 제출과 timeout 경쟁: 최초 durable 제출은 보존한다. 구 action 수신 여부가 불명확하면 submitted/needs_review로 남기며 live와 후속 명령 양쪽에 동시에 보내지 않는다. 자동 fallback replay 금지.
7. 상태 대조는 get/ready/settled/질문 종료 이벤트에서 한다. 새 polling 실행 엔진은 없다.

#### Public and internal surfaces

- 로컬 bearer 전용 `POST /internal/work`는 선행 설계대로 role/scope 검사를 한다. LAN에서는 항상 미노출. 기존 browser/app 인증은 변경하지 않는다.
- `GET /api/decisions?limit=50&cursor=...`: pending/submitted/needs_review 목록과 전체 counters. 최대 limit 200, `(created_at,id)` 내림차순 keyset cursor. 종료 이력 전용 조회 화면은 만들지 않는다.
- `GET /api/decisions/:id`: 최신 질문, revision, binding 상태, 작업 요약과 허용 action.
- `POST /api/decisions/:id/answer`: 공통 `{expectedRevision, submissionId}`에 discriminated mode를 더한다. `answer|resume`는 `response` 필수이며 기존 method에 맞는 `{value}`, `{confirmed}` 또는 `{answers,comment?}` 중 하나다. `request_permission`에는 response/answers/value/confirmed를 허용하지 않는다. 잘못된 mode/payload는 400 `invalid_decision_answer`다. 필수 질문이 묶인 request는 필수 question ID마다 답변이 있어야 접수하며, comment만으로 필수 선택을 해결했다고 표시하지 않는다.
- 제출 응답은 최신 decision. 충돌은 409, 연결 부재는 실패 대신 DB 접수 여부를 명확히 응답.
- 이벤트 `decision.updated`: `{decision, counters}`. 기존 history에는 설명용 action event도 유지하지만 확인함 목록은 채팅 history에서 계산하지 않는다.
- 앱/웹은 접속·재접속·409 시 API로 재동기화한다. `decision.updated`는 더 높은 revision만 반영한다. 오프라인 선택은 전송하지 않고 화면에 연결 필요를 표시한다.
- 기존 `input.action`도 같은 결정 제출 서비스로 연결한다. 새 클라이언트는 submission ID와 expectedRevision을 함께 보내고, 구 클라이언트의 live action 답변은 서버가 현재 binding으로 검증한다. expired legacy 답변은 거부한다.
- `turn.completed.report_event_seq`는 보고 전용 턴에서 발행된 메시지를 음성 재생 대상으로 지정한다. 일반 사용자 턴은 기존 선택 유지.

#### UI contract

기존 테마와 ActionCard/QuestionForm을 재사용하고 아래 구조를 이 계획에서 직접 따른다. 별도 UI 설계 문서나 디자인 시스템을 새로 만들지 않는다.

- 두 클라이언트 상단에 `확인함` 버튼과 pending+needs_review 개수 badge.
- 웹 desktop: 우측 패널, 화면 폭 560px 이하: 화면을 덮는 패널. Android: 상단 뒤로가기가 있는 전체 화면 패널. 자동으로 열려 대화를 가로막지 않는다.
- 미결정 목록 하나에 작업명, 질문, 선택지, 전달 상태, 생성·만료 시각, 현재 작업 대기 이유, 원문 이동을 표시한다. 별도 탭·보관·폐기 기능은 없다. 과거 답변은 원래 대화 이력에서 확인한다.
- live는 답변, expired ordinary는 답변하고 이어가기, expired permission은 새 승인 요청, stale/unknown은 현재 상황 확인. terminal 작업은 실행 버튼 없이 원문과 이력만 표시.
- 전송 중 중복 클릭 차단. 409면 작성 내용을 참고용으로 남기되 최신 옵션을 다시 확인해야 제출 가능.
- 키보드 focus trap/닫기 후 focus 복귀, Escape/Android back, 스크린리더 상태명, 작은 화면의 독립 scroll, 키보드 올라와도 제출 버튼 접근 가능.

## Verification strategy

> 모든 수용 검증은 에이전트가 수행한다. 사용자 기기 조작을 통과 조건으로 두지 않는다.

- 상태/DB/경쟁은 TDD. 기존 테스트를 읽고 변경된 계약만 갱신한다. 문구 자체를 고정하는 테스트를 만들지 않는다.
- 이벤트 수신기를 먼저 등록하고 행동을 트리거한다. bounded timeout은 실패 한계로만 사용하며 fixed sleep/polling으로 성공을 기다리지 않는다.
- 임시 DB, 격리 HOME/OMO 세션, fake model, 테스트용 인증을 사용한다. 실제 모델 요청은 기존 승인된 smoke 확인 외에 필수로 만들지 않는다.
- 테스트별 evidence: `.omo/evidence/work-routing-confirmation-inbox/task-N/`. 로그는 명령, exit code, 테스트 수를 포함하고 screenshot은 직접 열어 본다. 비밀값은 저장하지 않는다.
- 서버: 변경 TS LSP diagnostics 후 `bun run typecheck`, `bun run test`, `bun run test:contract`.
- Android: `./android/build.sh test`, `./android/build.sh screens`, `./android/build.sh test-live`, `./android/build.sh apk`. macOS 호스트에 JDK/SDK를 설치하지 않는다.
- 신규 `bun test test/e2e/work-inbox.test.ts`는 OMO가 없는 현재 test-live와 별도로 실제 pinned RPC+gateway를 실행한다. 현재 e2e smoke 파일과 동일 명령이라고 가정하지 않는다.
- 웹 수동 QA: browser skill의 실제 브라우저로 임시 gateway를 열고 1440x900과 390x844에서 조작 및 screenshot. Android는 실제 Compose UI를 Robolectric에서 조작하고 Canvas capture 이미지를 직접 확인한다.
- 현재 LSP 실행 파일 검색은 환경에서 실패한 적이 있다. 실행 시 먼저 다시 확인하고 미설치면 타입 검사 결과와 한계를 명시한다. 오류를 성공으로 처리하지 않는다.

## Execution strategy

### Parallel execution waves

- Foundation: 1과 2를 병렬 진행 가능. 3은 2 뒤, 4는 3 뒤. 동일 Store/Hub 파일은 두 작업자가 동시에 편집하지 않는다.
- Integration: 5는 1·2 뒤, 6은 4·5 뒤, 7은 3·4·5·6 뒤. 서버 integration 파일은 순서대로 한 담당자가 통합한다.
- Clients: 계약 7이 통과하면 8과 9를 병렬 진행한다. 각자 자기 web 또는 Android 파일만 수정한다.
- Acceptance: 10, 이어서 11. 마지막 F1-F3는 아래 정해진 검증 책임으로 수행한다.
- parent만 package version/공용 문서/커밋을 변경한다. isolated worker는 변경 patch와 실제 검증 증거를 반환한다. 파일 충돌을 자동 덮어쓰지 않는다.

### Dependency matrix

| Todo | Depends on | Blocks | Can parallelize with |
| --- | --- | --- | --- |
| 1 | none | 5 | 2 |
| 2 | none | 3,5 | 1 |
| 3 | 2 | 4,7 | 5 (공용 파일 통합은 순차) |
| 4 | 3 | 6,7 | none |
| 5 | 1,2 | 6,7 | 3 (위 조건) |
| 6 | 4,5 | 7 | none |
| 7 | 3,4,5,6 | 8,9 | none |
| 8 | 7 | 10 | 9 |
| 9 | 7 | 10 | 8 |
| 10 | 8,9 | 11 | none |
| 11 | 10 | F1-F3 | none |

## Todos

- [ ] 1. 고정 OMO의 세션·질문·확장 계약을 증명한다
  - Recommended task executor category: deep-low - 현재 설치본과 기존 harness로 관측 가능한 계약 작업.
  - What to do / Must NOT do: `test/contract/work-routing.contract.test.ts`를 추가하고 `test/fixtures/fake-model.ts`, `test/contract/harness.ts`를 확장한다. worker context 역할, cold reopen, idle steer, busy followUp+triggerTurn, custom entry 저장/회수, 입력 큐 관측, timeout 질문 resolution, abort/clear_queue, 메모리 부족 refusal 형식을 증명한다. OMO 내부나 compat 버전을 바꾸지 않는다.
  - Closes: GAP-1, GAP-3, GAP-5. Blocked by: none. Blocks: 5.
  - References: `test/contract/senpi-rpc.contract.test.ts`; `test/contract/omo-plugin.contract.test.ts`; `test/contract/harness.ts`; `host/omo-bridge/model-control.ts`; 설치본 `senpi/dist/modes/rpc/rpc-types.d.ts`, `core/extensions/types.d.ts`; 선행 설계 2·12절.
  - Acceptance: `bun test test/contract/work-routing.contract.test.ts`와 `bun run test:contract`가 단일 실행에서 통과. 기존 worker가 돌아가는 동안 interactive 응답을 먼저 받는다. 확인되지 않은 API는 제품 코드의 가정으로 넘기지 않는다.
  - QA happy: harness에서 worker A/B와 main을 열고 결과 주입, 동일 경로 재attach, role 도구 분리를 실제 RPC로 확인. QA failure: 연결을 ACK 경계에서 끊고 queue/entry 관측, 질문 만료, abort 후 잔존 작업의 정확한 범위 확인. native 자식까지 kill된다는 미확인 주장 금지.
  - Evidence: `task-1/contracts.log`, `task-1/rpc-capabilities.json`. Commit: Y, `test(omo): cover work routing and question lifecycle contracts`.

- [ ] 2. 작업·명령·결과를 원자적으로 저장한다
  - Recommended task executor category: deep-low - 기존 Store 패턴을 따르는 단일 persistence 영역.
  - What to do / Must NOT do: `src/store.ts`, `test/unit/work-store.test.ts`. 세 작업 테이블과 명령 seq, requestKey uniqueness, 보고 커서, publish transaction을 구현한다. 작업용 타입은 기존 Store의 export 패턴을 따른다. 자동 재실행 엔진이나 RPC 핸들 영속화 금지.
  - Closes: GAP-1, GAP-2. Blocked by: none. Blocks: 3,5.
  - References: `src/store.ts`; `test/unit/store.test.ts`; `test/unit/history.test.ts`; 선행 설계 4·5·7절; 본 계획 Work tracking.
  - Acceptance: `bun test test/unit/work-store.test.ts`; 기존 DB fixture에 migration 2회 적용해 데이터 보존. 같은 requestKey는 명령 1개, key 재사용+내용 변경은 거부. 오래된 report는 최신 작업 완료를 덮어쓰지 않음.
  - QA happy: 임시 DB 생성→작업/지시/완료/발행→재open 후 동일 상태. QA failure: 결과 저장/커서/publish 경계에 transaction 오류를 주입해 부분 완료가 남지 않음; 지연 progress와 unknown ACK를 대조.
  - Evidence: `task-2/store.log`. Commit: Y, `feat(gateway): persist work commands and reports`.

- [ ] 3. 영속 결정 기록과 확인함 계약을 추가한다
  - Recommended task executor category: deep-low - SQLite 상태 전이와 machine-consumed API 계약.
  - What to do / Must NOT do: `src/store.ts`, `src/protocol.ts`, `test/unit/decision-store.test.ts`. decisions schema/index, revision CAS, submission dedupe, counters, keyset paging, action 이력 backfill을 구현한다. 저장 타입은 Store, 외부 계약은 기존 protocol 파일에 둔다. 타입만 담는 새 모듈을 필수로 만들지 않는다. UI나 OMO 실행은 이 단계에 넣지 않는다.
  - Closes: GAP-4, GAP-5, GAP-6. Blocked by: 2. Blocks: 4,7.
  - References: `src/store.ts`; `src/protocol.ts`; `src/approvals.ts`; `web/app.js:271-390`; `android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:26-76`; 본 계획 Durable decisions/Public surfaces.
  - Acceptance: `bun test test/unit/decision-store.test.ts`; timeout 후 pending 보존, expiry와 사용자 거절 분리, 두 submission 동시 적용 시 한 건만 CAS 성공. 모든 과거 질문은 새 side effect 없이 이관.
  - QA happy: 미결정/만료/전달 중 250건을 생성해 50건 페이지와 전체 counters 검증, delivered/closed는 목록에서 제외하되 DB와 대화 기록에는 보존. QA failure: 같은 submission 다른 답변, stale revision, unknown legacy binding, backfill 중단 후 재실행, 원문이 일부 없을 때 needs_review 유지.
  - Evidence: `task-3/decisions.log`. Commit: Y, `feat(gateway): persist decisions independently of request expiry`.

- [ ] 4. 질문 표시 위치와 실행 소유 scope를 분리한다
  - Recommended task executor category: deep-low - 기존 승인 처리와 caller를 함께 수정하는 범위.
  - What to do / Must NOT do: `src/approvals.ts`, `src/hub.ts`, `test/unit/approvals.test.ts`, `test/unit/hub.test.ts`. display conv와 owner scope/target session을 분리한다. action ID는 scope+source로 충돌 방지. timeout·cancel·rotation·disconnect·syncQuestions·답변을 소유 scope에 맞춰 처리한다. 아직 입력 중인 worker 질문을 main 종료로 취소하지 않는다.
  - Closes: GAP-3, GAP-4. Blocked by: 3. Blocks: 6,7.
  - References: `src/approvals.ts:30-65`; `src/hub.ts:280-294,345-369,532-628,639-736`; 기존 `test/unit/approvals.test.ts`, `test/unit/hub.test.ts`.
  - Acceptance: `bun test test/unit/approvals.test.ts test/unit/hub.test.ts`. main settled/interrupt/rotate/reopen 후 worker 질문은 남고 답변이 worker에 도착. 기존 main-only 승인 테스트 유지.
  - QA happy: 동일 conv의 main/worker 카드 두 개에 각각 답변. QA failure: 동일 source action ID인 서로 다른 두 scope, stale worker handle, main reopen이 worker 카드에 cancelled를 만들지 않는지 확인.
  - Evidence: `task-4/scopes.log`. Commit: Y, `fix(gateway): isolate dialog ownership from display conversations`.

- [ ] 5. 작업 라우터와 OMO 확장 도구를 연결한다
  - Recommended task executor category: deep-high - 호스트 확장/HTTP/RPC 사이의 새로운 전달 계약.
  - What to do / Must NOT do: 새 `src/work.ts`, `host/omo-bridge/task-control.ts`, `host/omo-bridge/bridge.ts`, `src/config.ts`, `src/main.ts`, `test/unit/work.test.ts`, `test/contract/work-routing.contract.test.ts`. 선행 설계의 start/send/list/get/cancel/report/publish 도구, role context, 내부 bearer API, 30초 ACK timeout, pending/unknown 분리를 구현한다. 함수 인터페이스가 없는 stub endpoint를 남기지 않는다.
  - Closes: GAP-1, GAP-2. Blocked by: 1,2. Blocks: 6,7.
  - References: `src/omo/client.ts`; `host/omo-bridge/bridge.ts`; `model-control.ts`; `src/main.ts:57-82,254-286`; `src/config.ts`; 선행 설계 6·7·9절; 본 계획 Work tracking.
  - Acceptance: `bun test test/unit/work.test.ts`; `bun test test/contract/work-routing.contract.test.ts`. 10 start 접수 도구가 실제 실행 완료 전에 반환. 동일 work는 동일 sessionPath, 추가 지시 순서 보존, CLI 일반 세션/음성 worker에는 전용 도구 미등록.
  - QA happy: HTTP→DB→actual OMO→custom report→DB를 fake model과 실서버로 통과. QA failure: wrong role/token/Origin/LAN, open refusal pending, 중복 start key, ACK 유실 unknown, pending retry, 명시적 supersede, interrupt가 cancelled로 허위 표시되지 않음.
  - Evidence: `task-5/routing.log`, `task-5/requests.json`. Commit: Y, `feat(gateway): route work through independent OMO sessions`.

- [ ] 6. 메인 대화의 알림·보고·복구를 작업과 연결한다
  - Recommended task executor category: deep-high - 입력 경쟁과 턴 출처를 보존해야 하는 cross-session 계약.
  - What to do / Must NOT do: `src/hub.ts`, `src/main.ts`, `src/speech-summary.ts`, `src/store.ts`, `test/unit/hub.test.ts`, `test/unit/work.test.ts`, `test/unit/speech-summary.test.ts`. user/work_update 시작 원인·입력 참조 저장, Hub single-writer injection, 항상 steer user prompt, wake coalescing, atomic publish, main-first recovery와 handoff에 작업 요약을 넣는다. worker 이벤트를 음성 provider 선택에 흘리지 않는다.
  - Closes: GAP-2, GAP-3, GAP-7. Blocked by: 4,5. Blocks: 7.
  - References: `src/hub.ts:435-480,532-628,744-839,883-946`; `src/speech-summary.ts:50-85`; `test/unit/hub.test.ts`; 선행 설계 8·9절.
  - Acceptance: `bun test test/unit/hub.test.ts test/unit/work.test.ts test/unit/speech-summary.test.ts`. 알림 주입 직후 user 입력 유실 없음, main 교체에도 worker 유지, 작업 결과가 한 번만 영속 발행, 알림 턴 중단 시 이전 사용자 위임 prompt 재전송 없음.
  - QA happy: 여러 worker 결과를 하나의 알림으로 수집하고 publish/후속 질문 처리. QA failure: 주입 ACK 유실, report DB commit 전/후 disconnect, user+notification 경합, partial publish overlap, stale event, parked/cold resume.
  - Evidence: `task-6/recovery.log`. Commit: Y, `feat(gateway): reconcile work results through the main conversation`.

- [ ] 7. 확인함 API와 만료 답변 중계를 완성한다
  - Recommended task executor category: deep-high - live request/영속 결정/후속 명령의 경합을 다룸.
  - What to do / Must NOT do: 새 `src/decisions.ts`, `src/main.ts`, `src/hub.ts`, `src/work.ts`, `src/protocol.ts`, `test/unit/decisions.test.ts`, `test/contract/decision-routing.contract.test.ts`. GET/answer와 decision.updated, 기존 input.action 연결, live/expired/permission/terminal 분기, 필수 미결정 완료 거부를 구현한다. 별도 질문별 적용 완료 보고나 보관 API는 추가하지 않는다.
  - Closes: GAP-4, GAP-5, GAP-6. Blocked by: 3,4,5,6. Blocks: 8,9.
  - References: 본 계획 Durable decisions/Answer routing/Public surfaces 전체; `src/main.ts:118-177,254-286`; `src/hub.ts:639-736`; `test/contract/harness.ts`; `test/unit/devices.test.ts`.
  - Acceptance: `bun test test/unit/decisions.test.ts`; `bun test test/contract/decision-routing.contract.test.ts`. 두 실제 HTTP clients 중 하나만 답변 채택, 수신 근거 없이 delivered로 표시하지 않음, expired permission은 새 요청만 생성. API가 현재 채팅 페이지와 독립. 미답변 required가 있으면 timeout 후에도 completed 거부.
  - QA happy: 질문 생성→timeout→DB 재open→resume 제출→새 work command→수신 ACK→두 client 갱신, 결과는 기존 work report에서 확인. QA failure: route CAS 전/후 crash와 submit-vs-timeout 양 순서, stale options, task completed/cancelled, app revoked, same submission replay, 필수 질문을 창 닫기로 해결 처리하지 않음, live 전달 확인이 불명확할 때 후속 명령 자동 생성 금지. permission 재요청 전·새 질문 생성 후·새 답변 후 각각 완료 차단을 검증하며, request_permission+이전 승인값과 부분 필수 답변은 400으로 거부한다.
  - Evidence: `task-7/api.log`, `task-7/races.json`. Commit: Y, `feat(gateway): expose durable confirmation inbox and late answers`.

- [ ] 8. 웹 확인함과 결과 음성 선택을 구현한다
  - Recommended task executor category: visual-engineering - 기존 웹의 상태·접근성·반응형 화면.
  - What to do / Must NOT do: `web/index.html`, `web/style.css`, 새 `web/decisions.js`, `web/app.js`, `test/unit/decisions-web.test.ts`. UI contract를 기존 스타일로 구현하고 API adapter/state reducer는 작은 순수 함수로 테스트한다. badge, 미결정 목록·더 보기, 원문 링크, 답변/재개/재확인, reconnect/409, report_event_seq 음성을 연결한다. 프레임워크 도입과 별도 UI 설계 문서 추가 금지.
  - Closes: GAP-4, GAP-6, GAP-7. Blocked by: 7. Blocks: 10. Can parallelize with: 9.
  - References: `web/app.js:271-390,600-655`; `web/index.html`; `web/style.css`; `test/unit/history.test.ts`; 본 계획 UI contract/Public surfaces.
  - Acceptance: `bun test test/unit/decisions-web.test.ts`; browser에서 1440x900·390x844 실제 HTTP/WS 흐름 통과. 확인함 닫기/열기로 항목이 사라지지 않음. 채팅과 확인함 두 표현의 중복 제출 불가.
  - QA happy: browser로 live 질문 답변, expired resume, 더 보기와 전달 후 목록 갱신, 키보드-only 조작, 원문 이동, report 음성 대상 확인. QA failure: offline, 서버 409/500, 긴 질문·많은 옵션, badge와 서버 counters 일치, focus/scroll/좁은 폭 overlap 확인.
  - Evidence: `task-8/web.log`, `task-8/desktop.png`, `task-8/mobile.png`, `task-8/browser-trace`. Commit: Y, `feat(web): add confirmation inbox`.

- [ ] 9. Android 확인함과 동일한 상태 계약을 구현한다
  - Recommended task executor category: visual-engineering - Compose 화면과 Kotlin 클라이언트 동기화.
  - What to do / Must NOT do: `android/core/src/main/kotlin/dev/zigmini/core/Protocol.kt`, 같은 디렉터리의 `Gateway.kt`, 새 `Decisions.kt`; `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt`, 같은 디렉터리의 `MainActivity.kt` 및 `ui/Screens.kt`; `android/app/src/test/kotlin/dev/zigmini/app/ScreensTest.kt`, `android/core/src/test/kotlin/dev/zigmini/core/DecisionStateTest.kt`, 같은 디렉터리의 `ProtocolTest.kt`. MainActivity의 AppActions 연결에 확인함 조회/제출/닫기 동작을 추가한다. Android 버전 변경은 parent commit 단계에 맡긴다.
  - Closes: GAP-4, GAP-6, GAP-7. Blocked by: 7. Blocks: 10. Can parallelize with: 8.
  - References: `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:42-105`; `android/app/src/main/kotlin/dev/zigmini/app/MainActivity.kt:52-83`; `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:417-508`; `android/core/src/main/kotlin/dev/zigmini/core/Chat.kt`; 같은 디렉터리의 `Protocol.kt:147-211`, `Gateway.kt`; `android/app/src/test/kotlin/dev/zigmini/app/ScreensTest.kt:45-108`; `android/build.sh`.
  - Acceptance: `./android/build.sh test`와 `./android/build.sh screens` 통과. 실제 Compose click이 해당 revision/submission ID를 전송. reconnect 시 server snapshot으로 갱신. report_event_seq를 음성 재생에서 사용.
  - QA happy: Robolectric에서 확인함 열기→선택→submit→전달 중→delivered/목록 갱신→back, Canvas screenshots 직접 확인. QA failure: 390dp 폭, 긴 옵션, 시스템 back, 연결 끊김, stale conflict, 두 update 순서 역전, 만료 permission에 승인 재사용 버튼 없음.
  - Evidence: `task-9/android-tests.log`, `task-9/inbox-pending.png`, `task-9/inbox-expired.png`, `task-9/inbox-conflict.png`. Commit: Y, `feat(android): add confirmation inbox`.

- [ ] 10. 실제 경로로 동시 작업·만료·재시작을 검증한다
  - Recommended task executor category: deep-high - 여러 프로세스와 두 클라이언트 사이의 실패 경계 검증.
  - What to do / Must NOT do: 새 `test/e2e/work-inbox.test.ts`, `test/contract/harness.ts`, `test/fixtures/fake-model.ts`, `android/core/src/test/kotlin/dev/zigmini/core/GatewayLiveTest.kt`, `android/build.sh`의 test-live 준비 경로를 확장한다. production 전용 seed API를 추가하지 않는다. test fixture는 별도 임시 DB/서버와 실제 인증 경로를 쓴다.
  - Closes: GAP-1..GAP-7. Blocked by: 8,9. Blocks: 11.
  - References: `test/e2e/smoke.ts`; `test/contract/harness.ts`; `test/fixtures/fake-model.ts`; `GatewayLiveTest.kt`; `android/build.sh:40-51`; 선행 설계 11절.
  - Acceptance: `bun test test/e2e/work-inbox.test.ts`, `./android/build.sh test-live`. 10 worker 응답을 fake model의 명시적 latch로 보류한 채 main 응답을 수신한 후 latch 해제. 테스트 로그에 실제 실행한 scenario 수를 확인하고 skip만 통과한 결과를 거부한다.
  - QA happy: 웹 API client와 실제 Android GatewayApi/GatewaySocket이 같은 decision을 관측하고 첫 제출만 실행. QA failure: ACK/DB commit/main wake/worker report/host restart 경계의 제어된 단절, 질문 만료와 제출 양 순서, engine question 종료, main rotation, native child가 남은 interrupt, 앱 권한 회수.
  - Evidence: `task-10/e2e.log`, `task-10/android-live.log`, `task-10/event-order.json`. Commit: Y, `test(gateway): cover concurrent work and inbox recovery`.

- [ ] 11. 운영 가드와 배포 가능한 산출물을 준비한다
  - Recommended task executor category: deep-low - 기존 배포·버전 규칙에 따른 문서와 산출물 검증.
  - What to do / Must NOT do: `src/hub.ts`/`src/work.ts` busy 집계, `src/main.ts` health 연결, `test/unit/work.test.ts`, `host/omo-check/check.ts`의 필요한 계약 테스트, `README.md`, `android/README.md`, `docs/task-routing-design.md`. worker 실행·미확인 중단·unknown은 idle로 보지 않는다. 단순 미답변 decision 자체가 CPU 실행 중인 것처럼 영원히 maintenance를 막지는 않되 native child 생존 여부를 모르면 idle 확정 금지.
  - Closes: GAP-7. Blocked by: 10. Blocks: F1-F3.
  - References: `host/omo-check/check.ts:34-64`; `src/hub.ts:198-201`; `README.md` 버전/배포 절; `AGENTS.md`; `android/build.sh`; `android/app/build.gradle.kts`.
  - Acceptance: 전체 서버·Android 검사, `docker build -t zigmini-gateway:work-inbox-qa .`, `./android/build.sh apk` 통과. APK versionName/code와 SHA256 확인. health busy fixture에서 main idle+worker running은 true.
  - QA happy: 임시 컨테이너에 새 image와 임시 DB를 사용해 inbox GET/answer smoke 후 종료. QA failure: worker 상태 unknown에서 maintenance 차단, 기존 DB backfill 실패 시 원본 보존, 앱 재연결 및 old client live card 경로 유지.
  - Evidence: `task-11/build.log`, `task-11/apk-metadata.txt`, `task-11/health.log`, `task-11/release-notes.md`. Commit: Y, `feat(gateway): finalize work inbox integration and release artifacts`.
  - 운영 배포·실기기 설치는 이 계획의 구현 완료 판정과 분리한다. 별도 요청을 받으면 idle 확인→컨테이너 내부 백업→`./deploy.sh`→필요한 브리지 확장 로드→health/작업/확인함 확인 순서다. `./stop.sh`나 직접 compose 재빌드는 사용하지 않는다.

## Final verification wave

- [ ] F1. Plan and acceptance audit
  - 실행 parent가 각 작업의 실제 diff/명령 exit/산출물과 아래 IS-1..7 수용 기준을 한 번에 대조한다. worker의 완료 문장만으로 통과시키지 않는다. 빠진 시나리오는 해당 구현을 고친 뒤 관련 검증으로 증명한다. Evidence: `final/compliance.md`.
- [ ] F2. Code quality review
  - 실제 수동 QA 이후 독립 gate reviewer 한 명이 상태·명령 중복·권한 scope·회귀를 검토한다. 구현자가 자기 변경을 승인하지 않는다. Evidence: `final/review.md`.
- [ ] F3. Real manual QA
  - parent가 임시 gateway+브라우저와 실제 Compose 렌더를 직접 조작하고 screenshots를 읽는다. F2 호출 전 evidence를 완성한다. Evidence: `final/manual.md`, `final/screenshots/`.

## Commit strategy

- 사용자 standing 지시와 README 규칙: 검증한 increment마다 버전 확인→bump를 같은 commit에 포함→`v<version>` tag→push→해당 CI를 monitor로 추적한다. 기능은 MINOR, 문서/테스트/수정은 PATCH, 항상 `-beta`.
- task별 commit은 독립적으로 green이어야 한다. feature dependency 때문에 단독 동작할 수 없는 변경은 연결된 task와 한 검증 increment로 묶되 placeholder/no-op을 커밋하지 않는다.
- parent만 version manifest를 변경한다. Android APK를 내는 increment에는 앱 versionName을 당시 repo 버전과 맞추고 versionCode를 1 증가시킨 뒤 빌드한다. 이전 APK를 새 버전이라고 보고하지 않는다.
- 이 계획 문서 자체의 변경은 PATCH. 구현 작업의 첫 버전은 실행 당시 README/package/tag 상태로 계산하고 미리 다수 버전을 예약하지 않는다.
- CI는 기존 typecheck/unit/contract를 유지하고 새 핵심 테스트를 포함한다. Android Docker 검증은 실행 evidence로 첨부한다. 실제 운영 데이터와 무관한 기존 작업 기록은 stage하지 않는다.

## Success criteria

| IS | Delivering todo(s) | Proving QA scenario | Evidence |
| --- | --- | --- | --- |
| IS-1 | 1,5,6,10 | 10 worker latch 보류 중 main 응답 도착 | task-10/e2e.log |
| IS-2 | 2,5,6 | ACK 유실, stale result, 추가 지시와 atomic publish | task-2/store.log; task-6/recovery.log |
| IS-3 | 4,6,10 | main 교체·host/gateway restart·미보고 결과 회수 | task-10/event-order.json |
| IS-4 | 3,7,8,9 | 채팅 페이지 밖 expired 질문 조회와 양쪽 화면 표시 | task-3/decisions.log; task-8/desktop.png; task-9/inbox-expired.png |
| IS-5 | 1,7,10 | 필수 미답변 완료 거부, timeout 경합, permission 재요청, terminal 작업 비재개 | task-7/races.json; task-10/e2e.log |
| IS-6 | 3,7,8,9,10 | 두 기기의 제출 CAS와 revision 재동기화 | task-10/android-live.log; task-9/inbox-conflict.png |
| IS-7 | 4,6,8,9,11 | 기존 회귀 검사·인증·음성·busy·APK metadata | task-11/build.log; task-11/apk-metadata.txt; final/manual.md |

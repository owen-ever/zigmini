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

> TL;DR (machine): XL / high risk / 11 implementation tasks + 3 final verification checks / review_required: true / native plan-reviewer pending / implementation not started.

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

- 선행 설계: `docs/task-routing-design.md` 전체. 충돌 시 이 계획의 확정 계약이 우선하며, 특히 질문 만료·해결과 작업 완료는 같은 사실이 아니다. 일반 작업 대시보드는 여전히 만들지 않는다.
- 저장소: `redacted/Developer/zigmini-gateway`, 현재 기준 커밋 `d411950`, 버전 `0.2.3-beta` (직전 두 커밋은 설계·계획 문서 변경). 실행할 때 최신 버전/HEAD를 다시 확인한다.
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
- 결정 답변·재확인도 기존 `kind: instruct` 명령을 쓰되 payload에 `decision_id`, `decision_operation: answer|recheck|request_permission`을 붙인다. 질문의 맥락 변경은 `source_command_seq`보다 큰 일반 instruct(이 metadata가 없는 지시)만 비교한다. 질문 A의 답변 전달 때문에 형제 질문 B를 낡은 질문으로 만들지 않는다.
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
- 전달 근거가 30초 이내에 오지 않거나 재연결 대조로 확인되지 않으면 submitted를 needs_review(`receipt_unknown`)로 바꿔 badge와 현재 상황 확인 버튼에 나타낸다. 연관 명령의 접수 근거로 delivered를 갱신하는 작업은 완료 차단 검사보다 먼저 같은 transaction에서 수행한다.
- 창 닫기/나중에는 서버 상태를 변경하지 않는다. 별도 보관·폐기 API는 없다. closed는 작업 취소나 새 질문으로의 교체처럼 명확한 근거가 있는 시스템 전이이며 사유를 기록한다. 미답변 required 질문을 숨겨 완료 조건을 우회하지 않는다.
- 필수 질문이 미답변인 동안 전체 작업은 완료될 수 없다. timeout도 이 조건을 해제하지 않는다. 현재 작업에 필수 pending/submitted/needs_review 질문이 남아 있으면 completed report를 거부하고 waiting_input을 유지하며 worker에 이유를 반환한다. 어떤 독립 단계를 계속할지는 OMO가 판단한다. 이 경계의 일관성 검사는 실행 관리 엔진이 아니며 제거 대상이 아니다.
- 미결정 required 조회와 작업 완료 상태 갱신은 같은 DB transaction에서 검사한다. 새 승인 질문이 생성되기 전에도, 생성 후 미답변인 동안에도 완료는 거부되며, 모든 필수 답변 수신이 확인된 뒤에만 정상 완료 report를 받아들인다. 그 결과의 실제 구현 품질은 기존 작업 결과·검증 보고로 판단한다.
- 완료 차단은 work의 `completed` 전이에만 적용한다. main의 대화 턴 종료를 막지 않는다. 거부 응답은 `required_decisions_pending`와 decision ID 목록이다. known failed/cancelled 전이에서는 해당 work의 미처리 질문을 closed(`work_failed`/`work_cancelled`)로 기록한다. completed 전이에서는 필수 차단 검사를 통과한 뒤 남은 optional 질문만 closed로 기록한다. unknown/연결 단절만으로는 질문을 닫지 않는다.
- 기존 action 이력을 한 번 backfill한다. 원본 OMO ID를 알 수 없으면 source key는 `legacy:<conv>:<actionId>`이며 실제 RPC ID로 사용하지 않는다. 질문 원문은 보존하고 아래 표대로 분류한다. 기존 카드의 actionId도 legacy alias로 보관하여 첫 재접속 시 허위 취소되지 않게 한다.

| 기존 기록의 마지막 근거 | 초기 binding/status | 이후 처리 |
| --- | --- | --- |
| 완전한 사용자 답변 | closed/delivered | 과거 전달 기록으로 보존, 재전송 없음 |
| timeout | expired/pending | 현재 owner 확인 후 resume 또는 recheck |
| 시스템 cancel 또는 사용자 취소·부분 답변 | unknown/needs_review | 취소 사유 보존, recheck; 동의·거절로 추정하지 않음 |
| unresolved 또는 원문 일부 누락 | unknown/needs_review | 원문과 누락 사유 표시, current main에서 recheck |

legacy 질문은 source work의 종료가 확실하지 않은 이상 오래됐다는 이유만으로 닫지 않는다. recheck가 새 질문을 발급해야 기존 질문을 교체한다.

#### Answer routing

1. live 요청: 실제 owner 세션의 현재 pending 여부를 확인하고 기존 `extension_ui_response`로 전달한다. write 성공만으로 delivered로 표시하지 않는다. 아래 수신 근거표를 사용하고, 근거가 없으면 needs_review로 남긴다.
2. expired 일반 질문: 사용자가 `resume`으로 제출하면 같은 작업의 최신 command 순번과 terminal 여부를 확인한다. 유효하면 원문 질문·선택·decision ID/revision/submission ID를 담은 새 work command를 생성한다. UI는 submitted, OMO 접수 ACK 후 delivered다. 의미상 현재 상황에 맞는지는 OMO가 판단하며, 실제 반영 결과는 기존 작업 결과 보고로 받는다.
3. source work가 없는 main 질문: 현재 main에 원문 질문·선택·decision ID를 새 후속 입력으로 전달한다. 오래된 작업을 찾아 자동 재개하지 않는다. 기존 질문의 맥락을 확정할 수 없으면 needs_review로 새 확인을 요구한다.
4. 만료된 permission: `request_permission`만 허용한다. 이전 Allow once/Allow always 값을 재사용하지 않고 OMO에 현재 실행 내용의 새 승인 요청을 요구한다. 새 action을 받은 뒤 새 required decision 생성과 옛 decision의 closed/superseded_by 변경을 한 transaction으로 처리한다. 새 승인 요청을 요구한 명령의 ACK만으로 옛 질문을 delivered로 만들지 않는다. 새 요청이 아직 없으면 옛 질문의 완료 차단을 유지한다. 새 요청이 생성돼도 그것이 미답변이면 계속 완료를 차단한다.
5. 질문 이후 일반 instruct가 추가됐으면 needs_review로 현재 질문을 다시 확인한다. 이미 끝난 작업에 늦은 답변을 실행 명령으로 보내지 않는다. 변경 작업 시작은 main에 명시적 새 지시로 요청한다.
6. 제출과 timeout 경쟁: 최초 durable 제출은 보존한다. 구 action 수신 여부가 불명확하면 submitted/needs_review로 남기며 live와 후속 명령 양쪽에 동시에 보내지 않는다. 자동 fallback replay 금지.
7. 상태 대조는 get/ready/settled/질문 종료 이벤트에서 한다. 새 polling 실행 엔진은 없다.
8. `recheck`는 기존 답변을 보내지 않고 현재 owner에 질문 재확인을 요청하는 명령이다. source work가 없거나 legacy owner가 불명확하면 current main에 보낸다. 원문·decision ID·submission ID만 전달하고, 기존 제출 답변/answer_route는 덮어쓰지 않는다. 중복 recheck는 기존 command의 request key로 하나만 접수한다.
9. 재확인 결과는 기존 `zgw_work_report(kind:question)`의 details에 `replaces_decision_id`를 명시한다. 일반 질문은 `replacement:{method,payload,required}`로 새 decision 생성과 옛 decision의 closed/superseded_by 전이를 한 transaction에서 처리한다. main에도 자기 conv의 question report만 허용하며 타 work report 권한은 주지 않는다. report-born 일반 질문은 source key=report ID, binding=closed(`report_only`), deadline=NULL, status=pending으로 두고 답변은 resume로 같은 owner에 전달한다. UI에는 만료가 아닌 답변 대기로 표시한다.
10. 권한 질문은 report로 승인을 발급할 수 없다. 실제 OMO가 만든 새 permission decision의 ID를 `replacement_decision_id`로 참조하여 같은 scope/permission/재요청 명령 이후의 항목인지 검증한 뒤 링크한다. 새 native 요청은 먼저 저장되어도 되지만 옛 질문을 닫는 것은 검증된 링크 transaction에서만 한다. 단순히 다음에 도착한 같은 종류의 질문을 연결하지 않는다.
11. owner가 재확인 중 턴만 끝내고 새 질문을 발급하지 않으면 기존 decision을 needs_review(`recheck_incomplete`)로 유지하고 완료를 차단한다. 동일 작업이 확인된 failed/cancelled이면 위 terminal 규칙을 따른다. 새 질문은 새 revision/submission 경로로 답할 수 있어야 하며, recheck ACK만으로 기존 질문을 해결 처리하지 않는다.

| 요청 종류 | delivered 근거 | 근거가 없을 때 |
| --- | --- | --- |
| question | source session/request가 일치하는 `question_resolved`의 answered 또는 유효한 완전 답변 결과 | timeout/cancel/요청 부재는 수신 근거 아님; needs_review |
| 일반 select/confirm/input/editor | 실제 OMO의 owning tool 결과에서 source toolCallId와 선택 결과를 유일하게 대조할 수 있는 typed evidence; 정확한 event/result 형태를 Todo 1에서 증명 | title/문장 유사도, gateway 자체 action.resolved, socket write로 대체하지 않음; needs_review 후 report-born 일반 질문으로 recheck |
| native permission | 현재 요청에 묶인 실제 사용자 선택 기록 + 같은 source session/request의 native receipt. 명시적 Allow와 once/always, 명시적 Deny와 reject를 대조 | 선택 기록 없는 reject, 취소·만료 또는 불명확한 상관관계는 미결정 유지. 승인 선택에 reject가 오면 delivered 아님 |
| 늦은 일반 답변/report-born 질문 | 해당 decision 명령의 OMO prompt ACK 또는 이력의 명령 봉투 | ACK 유실이면 needs_review; 새 명령 자동 재전송 없음 |

Todo 1은 실제 worker의 Allow/Deny/취소 각각에서 이 표를 검증한다. native permission의 상관관계 있는 수신 증명은 기록만 남기는 조사 항목이 아니라 필수 통과 조건이다. 이 계약이 성립하기 전에는 Todo 5 이후 제품 연동을 진행하지 않는다. 실패하면 설치본에서 관측한 event/result를 근거로 계획을 재검토하며, OMO 내부 패치·권한 완화·확인되지 않은 완료·무한 재승인 루프로 우회하지 않는다. 일반 비권한 질문만 report-born 일반 질문으로 재확인할 수 있다. 승인된 계획이 있다고 이 runtime 계약까지 검증됐다고 주장하지 않는다.


#### Execution amendment: user-approved permission receipt contract

The user explicitly selected "선택 기록과 함께 확인 (Recommended)" during execution. This replaces the earlier requirement that the engine itself distinguish Deny from cancellation; it does NOT remove the required-unanswered completion guard.

- Persist the actual user selection before dispatch and bind it to the current decision revision, source session and request. The engine receipt must match that same request; an unrelated, stale or uncorrelated reject cannot resolve a decision.
- Explicit Allow once/always + matching native once/always receipt: delivered. Explicit Deny + matching native reject receipt: delivered as a negative answer.
- Cancel, timeout, absent intent record, partial answer or uncertain correlation: remain unresolved/needs_review. Allow + reject does not become Deny or delivered.
- Runtime tests capture the real outgoing UI response independently from the native receipt. They must verify the pair through actual RPC and negative/race cases; do not merely compare hard-coded tuples or use a mock echo as engine evidence.
- Do not alter OMO internals, upgrade the pin or broaden gateway permission policy. The producer updates the stale strict-Deny/cancel test to this explicitly revised contract, then an independent verifier reruns it.

#### Execution amendment: isolated runtime verification approved 2026-09-30

The user explicitly authorized: "별도 복사본 위에서 검증하는 방향으로 진행해".
The no-runtime-patch constraint is superseded only for a separate OMO 5.0.1
copy at `.omo/runtime/omo-5.0.1-task7`, its reproducible patch artifacts and
isolated gateway QA. Exact input/permission ID correlation and an atomic,
idempotent retained-queue resume may be implemented there. Preserve permission
decisions, global authentication and the operational installation/current pin.
OMO 5.1.4 operational acceptance remains deferred to the user's chosen timing.
No deployment is authorized by this amendment. All original Task7 acceptance,
no-payload-replay, source ownership and required-decision gates still apply.
Preserve code and evidence; remove only owned disposable test infrastructure.
For any new approval blocker, immediately state the decision needed and actively
notify/request confirmation rather than reporting stopped work as "in progress".
Details: `.omo/evidence/work-routing-confirmation-inbox/task-7/isolated-runtime-authorization.md`.

#### Public and internal surfaces

- 로컬 bearer 전용 `POST /internal/work`는 선행 설계대로 role/scope 검사를 한다. LAN에서는 항상 미노출. 기존 browser/app 인증은 변경하지 않는다.
- `GET /api/decisions?limit=50&cursor=...`: pending/submitted/needs_review 목록과 전체 counters. 최대 limit 200, `(created_at,id)` 내림차순 keyset cursor. 종료 이력 전용 조회 화면은 만들지 않는다.
- `GET /api/decisions/:id`: 최신 질문, revision, binding 상태, 작업 요약과 허용 action.
- `POST /api/decisions/:id/answer`: 공통 `{expectedRevision, submissionId}`에 discriminated mode를 더한다. `answer|resume`는 `response` 필수이며 기존 method에 맞는 `{value}`, `{confirmed}`, `{answers,comment?}` 중 하나다. 기존 카드 호환을 위한 `{cancelled:true}`는 live `answer`에서만 허용하며, OMO의 대기를 취소하되 decision은 needs_review(`user_deferred`)로 남긴다. 필수 질문에 답한 것으로 간주하지 않는다. `request_permission|recheck`에는 response/answers/value/confirmed를 허용하지 않는다. 잘못된 mode/payload는 400 `invalid_decision_answer`다. 필수 질문이 묶인 request는 필수 question ID마다 답변이 있어야 접수하며, comment만으로 필수 선택을 해결했다고 표시하지 않는다.
- 제출 응답은 최신 decision. 충돌은 409, 연결 부재는 실패 대신 DB 접수 여부를 명확히 응답.
- 이벤트 `decision.updated`: `{decision, counters}`. 기존 history에는 설명용 action event도 유지하지만 확인함 목록은 채팅 history에서 계산하지 않는다.
- 앱/웹은 접속·재접속·409 시 API로 재동기화한다. `decision.updated`는 더 높은 revision만 반영한다. 오프라인 선택은 전송하지 않고 화면에 연결 필요를 표시한다.
- 기존 `input.action`도 같은 결정 제출 서비스와 완전성 검사를 사용한다. `cancel:true`는 위 user_deferred로 처리한다. comment-only/필수 일부 누락은 `error.message=invalid_decision_answer`이며 required를 해제하지 않는다. 새 클라이언트는 submission ID와 expectedRevision을 함께 보내고, 구 클라이언트의 live action 답변은 서버가 현재 binding으로 검증한다. expired legacy 답변은 거부한다.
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
- 공통 QA 서버는 Todo 7의 `bun test/fixtures/inbox-server.ts`로 시작한다. 실제 pinned OMO와 임시 gateway/DB를 띄우고 READY 및 두 URL을 출력하며 종료 시 자기 프로세스만 정리한다. OMO 없는 container/test-live fixture는 `bun test/fixtures/seed-inbox.ts <새 임시 데이터 경로>`로 시작 전에 Store를 통해 3개 미결정 항목을 넣고 DB를 닫는다. 운영 경로나 실행 중인 DB를 seed하지 않는다. OMO 없는 답변 smoke는 DB 접수/미확정 상태까지만 검증하며 전달 성공으로 주장하지 않는다.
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

- [x] 1. 고정 OMO의 세션·질문·확장 계약을 증명한다
  - Recommended task executor category: deep-low - 현재 설치본과 기존 harness로 관측 가능한 계약 작업.
  - What to do / Must NOT do: `test/contract/work-routing.contract.test.ts`, 테스트 전용 `test/fixtures/rpc-probe.ts`를 추가하고 `test/fixtures/fake-model.ts`, `test/contract/harness.ts`를 확장한다. harness의 격리 agentDir/settings.json `extensions`에 probe 절대경로를 넣어 로드하고 제공 도구 목록으로 확인한다. 운영 브리지에 테스트용 환경변수/로드 경로를 추가하지 않는다. worker context 역할, cold reopen, idle steer, busy followUp+triggerTurn, custom entry 저장/회수, 입력 큐 관측, 질문 resolution, abort/clear_queue를 증명한다. OMO 내부나 compat 버전을 바꾸지 않는다.
  - Closes: GAP-1, GAP-3, GAP-5. Blocked by: none. Blocks: 5.
  - References: `test/contract/senpi-rpc.contract.test.ts`; `test/contract/omo-plugin.contract.test.ts`; `test/contract/harness.ts`; `host/omo-bridge/model-control.ts`; 설치본 `senpi/dist/modes/rpc/rpc-types.d.ts`, `core/extensions/types.d.ts`; 선행 설계 2·12절.
  - Acceptance: `bun test test/contract/work-routing.contract.test.ts`와 `bun run test:contract`가 단일 실행에서 통과. 실제 kind:worker에서 질문과 read-only 권한 카드가 opener에 도착하고 main은 계속 응답한다. native permission의 Allow/Deny 각각에 대해 실제 사용자 선택 기록과 source session/request에 결합된 엔진 수신 근거의 쌍을 assertion으로 증명해야 통과다. 선택 기록 없는 reject, request 소멸 또는 gateway 기록만으로는 통과 불가. worker UI/권한 수신 계약이 지원되지 않으면 계약 실패로 기록하고 Todo 5 이후 착수를 중단하여 계획을 재검토한다. 도구 노출·custom entry의 probe는 테스트 확장으로, 실제 task-control 도구는 Todo 5에서 검증한다.
  - QA happy: harness에서 worker A/B와 main을 열고 결과 주입, 동일 경로 재attach, role 도구 분리, Allow/Deny/취소의 실제 수신 근거와 source session/request/toolCallId 상관관계를 기록한다. QA failure: ACK 경계 단절, 큐 관측, 원본 요청이 사라진 것만으로 delivered가 되지 않음을 검증. timeout은 probe의 `ctx.ui.question({timeoutMs:25,...})`와 `ctx.ui.select(...,{timeout:25})`를 사용해 정확한 종료 이벤트에 구독한다. native 자식까지 kill된다는 미확인 주장 금지.
  - Evidence: `task-1/contracts.log`, `task-1/rpc-capabilities.json`에 실행한 OMO/senpi/compat 버전과 요청 종류별 수신 근거표를 포함. host_memory_pressure 강제 유발은 하지 않으며 처리 로직은 Todo 5 FakeOmo 테스트로 한정한다. Commit: Y, `test(omo): cover work routing and question lifecycle contracts`.

  - Execution evidence (st_01a0ed88): confirmed on OMO 5.0.1 / senpi 2026.9.27. Ordinary-dialog approval is bounded to unique typed source session/request/tool correlation. Same-session parallel support is unverified; ambiguous or uncorrelated requests use the existing needs_review/recheck fallback, never title/value guesses.

- [x] 2. 작업·명령·결과를 원자적으로 저장한다
  - Recommended task executor category: deep-low - 기존 Store 패턴을 따르는 단일 persistence 영역.
  - What to do / Must NOT do: `src/store.ts`, `test/unit/work-store.test.ts`. 세 작업 테이블과 명령 seq, requestKey uniqueness, 보고 커서, publish transaction을 구현한다. 작업용 타입은 기존 Store의 export 패턴을 따른다. 자동 재실행 엔진이나 RPC 핸들 영속화 금지.
  - Closes: GAP-1, GAP-2. Blocked by: none. Blocks: 3,5.
  - References: `src/store.ts`; `test/unit/store.test.ts`; `test/unit/history.test.ts`; 선행 설계 4·5·7절; 본 계획 Work tracking.
  - Acceptance: `bun test test/unit/work-store.test.ts`; 기존 DB fixture에 migration 2회 적용해 데이터 보존. 같은 requestKey는 명령 1개, key 재사용+내용 변경은 거부. 오래된 report는 최신 작업 완료를 덮어쓰지 않음.
  - QA happy: 현재 Store의 이전 schema를 임시 경로에 직접 만드는 fixture를 추가하여 DB 생성→migration→작업/지시/완료/발행→재open을 확인한다. QA failure: 결과 저장/커서/publish 경계에 transaction 오류를 주입해 부분 완료가 남지 않음; 지연 progress와 unknown ACK를 대조.
  - Evidence: `task-2/store.log`. Commit: Y, `feat(gateway): persist work commands and reports`.

- [x] 3. 영속 결정 기록과 확인함 계약을 추가한다
  - Recommended task executor category: deep-low - SQLite 상태 전이와 machine-consumed API 계약.
  - What to do / Must NOT do: `src/store.ts`, `src/protocol.ts`, `test/unit/decision-store.test.ts`. decisions schema/index, revision CAS, submission dedupe, counters, keyset paging, action 이력 backfill을 구현한다. 저장 타입은 Store, 외부 계약은 기존 protocol 파일에 둔다. 타입만 담는 새 모듈을 필수로 만들지 않는다. UI나 OMO 실행은 이 단계에 넣지 않는다.
  - Closes: GAP-4, GAP-5, GAP-6. Blocked by: 2. Blocks: 4,7.
  - References: `src/store.ts`; `src/protocol.ts`; `src/approvals.ts`; `web/app.js:271-390`; `android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:26-76`; 본 계획 Durable decisions/Public surfaces.
  - Acceptance: `bun test test/unit/decision-store.test.ts`; timeout 후 pending 보존, expiry와 사용자 거절 분리, 두 submission 동시 적용 시 한 건만 CAS 성공. 모든 과거 질문은 새 side effect 없이 이관.
  - QA happy: 미결정/만료/전달 중 250건을 생성해 50건 페이지와 전체 counters 검증, delivered/closed는 목록에서 제외하되 DB와 대화 기록에는 보존. QA failure: 같은 submission 다른 답변, stale revision, unknown legacy binding, backfill 중단 후 재실행, 원문이 일부 없을 때 needs_review 유지.
  - Evidence: `task-3/decisions.log`. Commit: Y, `feat(gateway): persist decisions independently of request expiry`.

- [x] 4. 질문 표시 위치와 실행 소유 scope를 분리한다
  - Recommended task executor category: deep-low - 기존 승인 처리와 caller를 함께 수정하는 범위.
  - What to do / Must NOT do: `src/approvals.ts`, `src/hub.ts`, `test/unit/approvals.test.ts`, `test/unit/hub.test.ts`. display conv와 owner scope/target session을 분리한다. Hub에 `handleScopedUiRequest(owner,event)` 진입점을 두고 main/WorkRouter가 같은 중계 경로를 사용한다. action ID는 scope+source로 충돌 방지하되 기존 card ID는 legacy alias로 매핑한다. timeout·cancel·rotation·disconnect·syncQuestions·답변을 소유 scope에 맞춰 처리한다. 아직 입력 중인 worker 질문을 main 종료로 취소하지 않는다.
  - Closes: GAP-3, GAP-4. Blocked by: 3. Blocks: 6,7.
  - References: `src/approvals.ts:30-65`; `src/hub.ts:280-294,345-369,532-628,639-736`; 기존 `test/unit/approvals.test.ts`, `test/unit/hub.test.ts`.
  - Acceptance: `bun test test/unit/approvals.test.ts test/unit/hub.test.ts`. main settled/interrupt/rotate/reopen 후 worker 질문은 남고 답변이 worker에 도착. 기존 main-only 승인 테스트 유지.
  - QA happy: 동일 conv의 main/worker 카드 두 개에 각각 답변. QA failure: 동일 source action ID인 서로 다른 두 scope, stale worker handle, main reopen이 worker 카드에 cancelled를 만들지 않는지 확인.
  - Evidence: `task-4/scopes.log`. Commit: Y, `fix(gateway): isolate dialog ownership from display conversations`.

- [x] 5. 작업 라우터와 OMO 확장 도구를 연결한다
  - Recommended task executor category: deep-high - 호스트 확장/HTTP/RPC 사이의 새로운 전달 계약.
  - What to do / Must NOT do: 새 `src/work.ts`, `host/omo-bridge/task-control.ts`, `host/omo-bridge/bridge.ts`, `src/config.ts`, `src/main.ts`, `test/unit/work.test.ts`, `test/contract/work-routing.contract.test.ts`, `test/contract/harness.ts`, `test/fixtures/fake-model.ts`. 선행 설계의 start/send/list/get/cancel/report/publish 도구, role context, 내부 bearer API, 30초 ACK timeout, pending/unknown 분리를 구현한다. 함수 인터페이스가 없는 stub endpoint를 남기지 않는다.
  - Closes: GAP-1, GAP-2. Blocked by: 1,2. Blocks: 6,7.
  - Execution scope clarification: Task 5 may add the minimal typed work-observation transition in `src/store.ts` and its regression in `test/unit/work-store.test.ts`, because the verified Store lacks a gateway-observation API for the already-required running/unknown work states. Use Store transactions, preserve confirmed terminal states and last observations, and do not issue raw SQL from the router. This closes an existing routing contract, not a new scheduler or feature.
  - References: `src/omo/client.ts`; `host/omo-bridge/bridge.ts`; `model-control.ts`; `src/main.ts:57-82,254-286`; `src/config.ts`; 선행 설계 6·7·9절; 본 계획 Work tracking.
  - Acceptance: `bun test test/unit/work.test.ts`; `bun test test/contract/work-routing.contract.test.ts`. 10 start 접수 도구가 실제 실행 완료 전에 반환. 동일 work는 동일 sessionPath, 추가 지시 순서 보존, CLI 일반 세션/음성 worker에는 전용 도구 미등록.
  - QA happy: HTTP→DB→actual OMO→custom report→DB를 fake model과 실서버로 통과. QA failure: wrong role/token/Origin/LAN, FakeOmo의 typed host_memory_pressure/errorData 거부에서 pending 유지, 중복 start key, ACK 유실 unknown, pending retry, 명시적 supersede, interrupt가 cancelled로 허위 표시되지 않음. 실제 host 메모리 watermark를 강제로 넘겼다고 주장하지 않는다.
  - Evidence: `task-5/routing.log`, `task-5/requests.json`. Commit: Y, `feat(gateway): route work through independent OMO sessions`.

- [x] 6. 메인 대화의 알림·보고·복구를 작업과 연결한다
  - Recommended task executor category: deep-high - 입력 경쟁과 턴 출처를 보존해야 하는 cross-session 계약.
  - What to do / Must NOT do: `src/hub.ts`, `src/main.ts`, `src/speech-summary.ts`, `src/store.ts`, `test/unit/hub.test.ts`, `test/unit/work.test.ts`, `test/unit/speech-summary.test.ts`. user/work_update 시작 원인·입력 참조 저장, Hub single-writer injection, 항상 steer user prompt, wake coalescing, atomic publish, main-first recovery와 handoff에 작업 요약을 넣는다. 보고 전용 `turn.completed`에 발행 message의 `report_event_seq`를 생성한다. worker 이벤트를 음성 provider 선택에 흘리지 않는다.
  - Closes: GAP-2, GAP-3, GAP-7. Blocked by: 4,5. Blocks: 7.
  - Execution scope clarification: Task 6 may narrowly update `src/work.ts` and `host/omo-bridge/task-control.ts` so the existing publish result carries and propagates the report-only termination flag. Ordinary user turns must not terminate merely because they publish a work result. This is the approved reporting contract across its existing callers, not a new tool or compatibility layer. Directly affected `test/unit/work-store.test.ts` expectations are included for the newly persisted `work_update_ids` metadata.
  - Task 6 gate correction scope: narrow regressions in `test/contract/work-routing.contract.test.ts` and `test/fixtures/fake-model.ts` may prove native cold-main notification consumption and the existing publish tool path. Do not suppress native bootstrap or change the engine to make the test pass.
  - References: `src/hub.ts:435-480,532-628,744-839,883-946`; `src/speech-summary.ts:50-85`; `test/unit/hub.test.ts`; 선행 설계 8·9절.
  - Acceptance: `bun test test/unit/hub.test.ts test/unit/work.test.ts test/unit/speech-summary.test.ts`. 알림 주입 직후 user 입력 유실 없음, main 교체에도 worker 유지, 작업 결과가 한 번만 영속 발행, 알림 턴 중단 시 이전 사용자 위임 prompt 재전송 없음.
  - QA happy: 여러 worker 결과를 하나의 알림으로 수집하고 publish/후속 질문 처리. report-only 턴은 저장된 report event seq를, user 턴은 해당 필드 없이 기존 결과를 보낸다. QA failure: 주입 ACK 유실, report DB commit 전/후 disconnect, user+notification 경합, partial publish overlap, stale event, parked/cold resume.
  - Evidence: `task-6/recovery.log`. Commit: Y, `feat(gateway): reconcile work results through the main conversation`.

- [x] 7. 확인함 API와 만료 답변 중계를 완성한다
  - Recommended task executor category: deep-high - live request/영속 결정/후속 명령의 경합을 다룸.
  - What to do / Must NOT do: 새 `src/decisions.ts`, `src/main.ts`, `src/hub.ts`, `src/work.ts`, `src/store.ts`, `src/protocol.ts`, `test/unit/decisions.test.ts`, `test/unit/decision-store.test.ts`, `test/contract/decision-routing.contract.test.ts`, `test/contract/harness.ts`, `test/fixtures/fake-model.ts`, 새 `test/fixtures/seed-inbox.ts`, `test/fixtures/inbox-server.ts`. GET/answer와 decision.updated, 기존 input.action 연결, live/expired/recheck/permission/terminal 분기, 필수 미결정 완료 거부를 구현한다. 완료 검사·답변+명령·질문 교체 transaction은 Store 메서드로 작성한다. 별도 질문별 적용 완료 보고나 보관 API는 추가하지 않는다.
  - Closes: GAP-4, GAP-5, GAP-6. Blocked by: 3,4,5,6. Blocks: 8,9.
  - Task 7 production-surface clarification: narrowly include `host/omo-bridge/task-control.ts` to export and persist typed native permission asked/replied evidence with proven request binding, and to expose same-conversation main question reports through the existing report tool. Test-probe-only export is not shipping delivery evidence. Preserve role/scope authorization; no engine patch, permission-policy widening, test extension in production, or global settings change.
  - The existing `test/unit/work.test.ts` task-control SDK fixture may be minimally updated when the production extension surface requires it; keep unrelated assertions and tests unchanged.
  - References: 본 계획 Durable decisions/Answer routing/Public surfaces 전체; `src/main.ts:118-177,254-286`; `src/hub.ts:639-736`; `test/contract/harness.ts`; `test/unit/devices.test.ts`.
  - Acceptance: `bun test test/unit/decisions.test.ts`; `bun test test/contract/decision-routing.contract.test.ts`. 두 실제 HTTP clients 중 하나만 답변 채택, 수신 근거 없이 delivered로 표시하지 않음, expired permission은 새 요청만 생성. API가 현재 채팅 페이지와 독립. 미답변 required가 있으면 timeout 후에도 completed 거부.
  - QA happy: 질문 생성→timeout→DB 재open→resume 제출→새 work command→수신 ACK→두 client 갱신, 결과는 기존 work report에서 확인. QA failure: route CAS 전/후 crash와 submit-vs-timeout 양 순서, stale options, task completed/cancelled, app revoked, same submission replay, 필수 질문을 창 닫기로 해결 처리하지 않음, live 전달 확인이 불명확할 때 후속 명령 자동 생성 금지. permission 재요청 전·새 질문 생성 후·새 답변 후 각각 완료 차단을 검증하며, request_permission+이전 승인값과 부분 필수 답변은 400으로 거부한다.
  - 추가 closure QA: 형제 질문의 답변이 서로를 stale로 만들지 않음; 일반 질문 needs_review→recheck→명시적 질문 교체→새 답변으로 완료 차단 해제; native permission은 Todo 1에서 증명된 수신 계약을 사용해 새 승인 질문→사용자 Allow 수신 확인→delivered→정상 completed까지 실제 경로로 검증한다. 같은 미확정 native 질문을 반복하는 테스트는 통과로 인정하지 않는다. 재확인 결과가 없으면 계속 차단; receipt_unknown은 badge에 다시 나타남; user cancel/comment-only로 필수 완료 우회 불가; failed/cancelled 질문 정리 및 legacy unknown은 자동 폐기하지 않음. 같은 method의 무관한 새 질문을 교체 대상으로 잡지 않는다.
  - fixture는 기존 Store에 pending 일반 질문, expired 일반 질문, required permission 각 1개를 넣고 counters=3을 검증한다. 실제 답변·worker 재개 QA는 inbox-server의 pinned OMO 흐름을 사용하고, seed-only는 목록·오프라인 접수·표시용이다.
  - Evidence: `task-7/api.log`, `task-7/races.json`. Commit: Y, `feat(gateway): expose durable confirmation inbox and late answers`.

- [x] 8. 웹 확인함과 결과 음성 선택을 구현한다
  - Recommended task executor category: visual-engineering - 기존 웹의 상태·접근성·반응형 화면.
  - What to do / Must NOT do: `web/index.html`, `web/style.css`, 새 `web/decisions.js`, `web/app.js`, `test/unit/decisions-web.test.ts`. UI contract를 기존 스타일로 구현하고 API adapter/state reducer는 작은 순수 함수로 테스트한다. badge, 미결정 목록·더 보기, 원문 링크, 답변/재개/재확인, reconnect/409, report_event_seq 음성을 연결한다. 프레임워크 도입과 별도 UI 설계 문서 추가 금지.
  - Closes: GAP-4, GAP-6, GAP-7. Blocked by: 7. Blocks: 10. Can parallelize with: 9.
  - References: `web/app.js:271-390,600-655`; `web/index.html`; `web/style.css`; 웹 모듈 테스트 선례 `test/unit/slash.test.ts`; 본 계획 UI contract/Public surfaces.
  - Acceptance: `bun test test/unit/decisions-web.test.ts`; browser에서 1440x900·390x844 실제 HTTP/WS 흐름 통과. 확인함 닫기/열기로 항목이 사라지지 않음. 채팅과 확인함 두 표현의 중복 제출 불가.
  - QA happy: browser로 live 질문 답변, expired resume, 더 보기와 전달 후 목록 갱신, 키보드-only 조작, 원문 이동, report 음성 대상 확인. QA failure: offline, 서버 409/500, 긴 질문·많은 옵션, badge와 서버 counters 일치, focus/scroll/좁은 폭 overlap 확인.
  - Evidence: `task-8/web.log`, `task-8/desktop.png`, `task-8/mobile.png`, `task-8/browser-trace`. Commit: Y, `feat(web): add confirmation inbox`.
  - Final acceptance: independent gate `st_01a0f302` APPROVE closes prior full-gate blocker; 17 actual browser assertions, 16 focused tests, retained real-native report/TTS evidence and clean owned resources. The final offline-navigation correction keeps unsent history requests out of response ownership. Commit: `8beccab`. Evidence: `task-8-final-qa/offline-delta-gate/work-routing-confirmation-inbox-gate-review.md`. Concurrent continuity Context fixture diagnostics are outside this approved web commit and remain owned by that lane.

- [x] 9. Android 확인함과 동일한 상태 계약을 구현한다
  - Recommended task executor category: visual-engineering - Compose 화면과 Kotlin 클라이언트 동기화.
  - What to do / Must NOT do: `android/core/src/main/kotlin/dev/zigmini/core/Protocol.kt`, 같은 디렉터리의 `Gateway.kt`, 새 `Decisions.kt`; `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt`, 같은 디렉터리의 `MainActivity.kt` 및 `ui/Screens.kt`; 기존 `android/app/src/test/kotlin/dev/zigmini/app/ScreensTest.kt`, 새 `android/core/src/test/kotlin/dev/zigmini/core/DecisionStateTest.kt` 및 새 `ProtocolTest.kt`. MainActivity의 AppActions 연결에 확인함 조회/제출/닫기 동작을 추가한다. Android 버전 변경은 parent commit 단계에 맡긴다.
  - Closes: GAP-4, GAP-6, GAP-7. Blocked by: 7. Blocks: 10. Can parallelize with: 8.
  - References: `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:42-105`; `android/app/src/main/kotlin/dev/zigmini/app/MainActivity.kt:52-83`; `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:417-508`; `android/core/src/main/kotlin/dev/zigmini/core/Chat.kt`; 같은 디렉터리의 `Protocol.kt:147-211`, `Gateway.kt`; `android/app/src/test/kotlin/dev/zigmini/app/ScreensTest.kt:45-108`; `android/build.sh`.
  - Acceptance: `./android/build.sh test`와 `./android/build.sh screens` 통과. 실제 Compose click이 해당 revision/submission ID를 전송. reconnect 시 server snapshot으로 갱신. report_event_seq를 음성 재생에서 사용.
  - QA happy: Robolectric에서 확인함 열기→선택→submit→전달 중→delivered/목록 갱신→back, Canvas screenshots 직접 확인. QA failure: 390dp 폭, 긴 옵션, 시스템 back, 연결 끊김, stale conflict, 두 update 순서 역전, 만료 permission에 승인 재사용 버튼 없음.
  - Evidence: `task-9/android-tests.log`, `task-9/inbox-pending.png`, `task-9/inbox-expired.png`, `task-9/inbox-conflict.png`. Commit: Y, `feat(android): add confirmation inbox`.
  - Final correction acceptance: the four independent-gate defects were corrected through real AppModel tests; second-pass code review APPROVE and parent independent final voice-delta review. Final screens container exited 0 with 36 app tests, including 6 AppModel and 25 screen tests; core 37 pass and the existing live-env test remains assigned to Task10. All 11 visual states passed independent review; no layout changes in the correction. Evidence: `task-9/integration-fix/parent-final-acceptance.md` and `.omo/evidence/work-routing-confirmation-inbox-task-9-code-review-pass2.md`.

- [x] 10. 실제 경로로 동시 작업·만료·재시작을 검증한다
  - Recommended task executor category: deep-high - 여러 프로세스와 두 클라이언트 사이의 실패 경계 검증.
  - What to do / Must NOT do: 새 `test/e2e/work-inbox.test.ts`, `test/contract/harness.ts`, `test/fixtures/fake-model.ts`, `android/core/src/test/kotlin/dev/zigmini/core/GatewayLiveTest.kt`, `android/build.sh`의 test-live 준비 경로를 확장한다. production 전용 seed API를 추가하지 않는다. test fixture는 별도 임시 DB/서버와 실제 인증 경로를 쓴다.
  - Closes: GAP-1..GAP-7. Blocked by: 8,9. Blocks: 11.
  - References: `test/e2e/smoke.ts`; `test/contract/harness.ts`; `test/fixtures/fake-model.ts`; `GatewayLiveTest.kt`; `android/build.sh:40-51`; 선행 설계 11절.
  - Acceptance: `bun test test/e2e/work-inbox.test.ts`, `./android/build.sh test-live`. 10개 작업이 DB에 한 번씩 접수되고 실제로 admission된 worker 응답을 fake-model latch로 보류한 동안 main 응답을 수신한 뒤 latch를 해제한다. 메모리 제한으로 거부된 open은 pending으로 남아야 하며 10개 동시 추론을 요구하지 않는다. 적어도 한 실제 worker가 실행되지 않으면 환경/계약 실패로 보고하고 이 시나리오를 통과 처리하지 않는다. 테스트 로그에 실제 실행한 scenario 수를 확인하고 skip만 통과한 결과를 거부한다.
  - QA happy: 웹 API client와 실제 Android GatewayApi/GatewaySocket이 같은 decision을 관측하고 첫 제출만 실행. QA failure: ACK/DB commit/main wake/worker report/host restart 경계의 제어된 단절, 질문 만료와 제출 양 순서, engine question 종료, main rotation, native child가 남은 interrupt, 앱 권한 회수.
  - Latest user override (2026-10-01): active or uncertain work stays on the same parent with native automatic compaction; only positively idle conversations may retire under a gateway admission lock. Integration must therefore assert active-source rotation deferral and unchanged ownership, and exercise successful rotation on a positively idle unrelated conversation or after work settles. Existing orphan/source-loss negative cases may use explicit isolated failure injection, not a production bypass that closes an active parent. Preserve all receipt, CAS, expiry and no-replay assertions; this replaces the earlier assumption that an active source parent may be manually rotated.
  - Evidence: `task-10/e2e.log`, `task-10/android-live.log`, `task-10/event-order.json`. Commit: Y, `test(gateway): cover concurrent work and inbox recovery`.
  - Final combined acceptance: `f24c120` integrates proven-idle retirement and `10236fa` fixes legitimate large-frame continuity. Parent final native E2E 20 pass, Android live 7 scenarios with no skipped scenario, compiler and backend bundle passed. Independent gate `st_01a0f41c` APPROVE, high confidence, no blockers; fresh 313 units, 11 transport contracts and both Task10 E2Es. Evidence: `task-10/combined-policy/{acceptance,gate-review}.md`. This is not Task11, live cutover, or +3 completion.

- [x] 11. 운영 가드와 배포 가능한 산출물을 준비한다
  - Recommended task executor category: deep-low - 기존 배포·버전 규칙에 따른 문서와 산출물 검증.
  - What to do / Must NOT do: `src/hub.ts`/`src/work.ts` busy 집계, `src/main.ts` health 연결, `test/unit/work.test.ts`, `host/omo-check/check.ts`의 필요한 계약 테스트, `README.md`, `android/README.md`, `docs/task-routing-design.md`. worker 실행·미확인 중단·unknown은 idle로 보지 않는다. 단순 미답변 decision 자체가 CPU 실행 중인 것처럼 영원히 maintenance를 막지는 않되 native child 생존 여부를 모르면 idle 확정 금지.
  - Active-work protection follow-up: the 04:00 LaunchAgent is temporarily check-only (the `--nightly` auto-apply argument was removed) because legacy `waitIdle()` samples only `health.busy`. Restore the user's nightly auto-apply after verified work-aware restart gating, without changing the production pin during current work. Pending approvals are protected work under the latest user instruction even when CPU-idle. Keep `/session-continuity-protection` safe source behavior or its verified successor across every deployment. Evidence: that worktree's `nightly-check-only-hold.md`, `production-receipt.md` and six-hour checkpoint.
  - Closes: GAP-7. Blocked by: 10. Blocks: F1-F3.
  - References: `host/omo-check/check.ts:34-64`; `src/hub.ts:198-201`; `README.md` 버전/배포 절; `AGENTS.md`; `android/build.sh`; `android/app/build.gradle.kts`.
  - Acceptance: 전체 서버·Android 검사, `docker build -t zigmini-gateway:work-inbox-qa .`, `./android/build.sh apk` 통과. APK versionName/code와 SHA256 확인. health busy fixture에서 main idle+worker running은 true.
  - QA happy: 임시 컨테이너에 새 image와 임시 DB를 사용해 inbox GET/answer smoke 후 종료. QA failure: worker 상태 unknown에서 maintenance 차단, 기존 DB backfill 실패 시 원본 보존, 앱 재연결 및 old client live card 경로 유지.
  - Evidence: `task-11/build.log`, `task-11/apk-metadata.txt`, `task-11/health.log`, `task-11/release-notes.md`. Commit: Y, `feat(gateway): finalize work inbox integration and release artifacts`.
  - 운영 배포·실기기 설치는 이 계획의 구현 완료 판정과 분리한다. 별도 요청을 받으면 idle 확인→컨테이너 내부 백업→`./deploy.sh`→필요한 브리지 확장 로드→health/작업/확인함 확인 순서다. `./stop.sh`나 직접 compose 재빌드는 사용하지 않는다.
  - Final release: `0b5c53c` / `v0.7.0-beta.2`; branch CI `36791050161` and tag CI `36791052404` passed. APK `0.7.0-beta.2` / code 4, SHA256 `2365e1a1f237bda172fef8b74aca013f7fdb54c6b113ad1e9afea7bf123f955f`. Published beta.1 and its failed fixture-race CI remain unchanged; `67ff164` fixes the exact initial-recovery barrier. Final bounded gate approved the correction and fresh artifact. Operational activation remains separate.


- [x] 12. 계약 테스트의 상속 환경 격리를 검증하고 복구한다
  - Recommended task executor category: deep-low
  - Discovered during Task 1: inherited SENPI_RPC_HOST_* watchdog variables shut down the isolated test host. This is a harness isolation defect, not proof of the requested permission contract.
  - Scope: Foundation worktree test/contract/harness.ts and focused harness tests only; preserve unrelated Task 1 probe changes. Read existing tests first and verify parent runtime-control variables never reach the spawned isolated host. No production OMO changes.
  - Acceptance/QA: reproduce safely with synthetic task-owned control paths, then run the existing contract suite against the pinned binary; distinguish its baseline result from the deliberately failing new permission gate. Capture commands, exit codes and cleanup under .omo/evidence/work-routing-confirmation-inbox/task-12/.
  - Blocked by: none; serialize writes with Task 1. Blocks: truthful Task 1 integration validation. Commit: verified harness fix with repository version rules.

- [x] 13. 프로세스 작업자 실행 실패를 진단하고 복구한다
  - Recommended task executor category: deep-low
  - Discovered during execution: process-based task creation fails before startup while in-process native QA still runs. First use a read-only in-process explorer because the prescribed category process runner itself is unavailable; record this routing exception.
  - Scope: task-owned runtime metadata and evidence. Identify the exact failure and a supported recovery path; do not patch OMO internals, change model/auth settings or restart the production bridge. Ask for a concrete owner decision if recovery genuinely requires one.
  - Acceptance/QA: an independently checked fresh process task starts, returns real worktree/command evidence and exits cleanly, or a precise externally blocked finding is recorded without a success claim. Evidence: .omo/evidence/work-routing-confirmation-inbox/task-13/.
  - Blocked by: none. Blocks: process-based implementation lanes. Commit: no product change unless a separately scoped fix is authorized.

- [x] 14. 계약 하네스의 종료 경쟁과 자원 누수를 수정한다
  - Recommended task executor category: deep-low - observed QA lifecycle defect; native QA executor fallback remains available.
  - Discovered in Task 12 independent verification: stopping the isolated harness can leave a transient owned child and allow removed temporary roots to be recreated. This is not a failure of the confirmed RPC environment filter.
  - Scope: test/contract/harness.ts, directly affected contract cleanup call sites and a focused regression under test/contract/. No production or OMO-internal changes. Read existing teardown and reproduce the recorded race before fixing.
  - Acceptance/QA: deterministic termination acknowledgement before final path removal; real retained worker/host cleanup with no owned process or recreated root after stop completes. Subscribe to exact exit/state signals with bounds, no sleeps/polling or hidden leak suppression. Run focused regression and the pinned full contract suite once reliably.
  - Evidence: .omo/evidence/work-routing-confirmation-inbox/task-14/ including reproduction, commands, scoped PID/path ownership and cleanup. Blocked by: Task1/12 fixture writes and release completed. Independent of Task3/4 product files. Commit: Y, PATCH under repository rules.

- [x] 15. 댓글을 포함한 완전한 그룹 답변의 실제 수신을 처리한다
  - Discovered during Task8 real browser QA: native `comment-submitted` is not accepted by DecisionService despite matching complete answers and comment.
  - Scope: `src/decisions.ts`, related unit/contract tests and fixture only if necessary. Reproduce first, preserve exact owner/request/answer/comment and unanswered guards; comment-only must remain unresolved.
  - Acceptance: regression fails before fix and passes after; real native commented complete answer reaches delivered. Preserve evidence and clean only owned test infrastructure.
  - Verification: independent gate `st_01a0f2a4` confirms T15 PASS, including native complete commented receipt and mismatch/partial/owner guards. Source and focused-test hashes still match the reviewed tree. Evidence: `task-15-17/recovery-gate/work-routing-confirmation-inbox-task-15-17-gate-review.md`. The same gate rejected Task17 only; Task8 remains open.

- [x] 16. 교체 질문 카드의 필수 메타데이터를 완성한다
  - Discovered during Task8: report-born `action.request` lacks `createdAt`, `deadlineAt`, and `conv`.
  - Scope: Store report/replacement producer and its direct callers/tests. Keep the existing ActionRequest contract; do not make clients guess missing required fields.
  - Acceptance: generated stored/live replacement has canonical metadata; rollback, ownership and idempotency remain correct.
  - Verification: independent gate `st_01a0f2a4` confirms T16 PASS, including canonical producer fields, rollback and ownership/idempotency. Source and focused-test hashes still match the reviewed tree. Evidence: `task-15-17/recovery-gate/work-routing-confirmation-inbox-task-15-17-gate-review.md`. Live worker card ordering remains the separate Task17 blocker.

- [x] 17. 교체 질문 카드를 실시간으로 전달한다
  - Discovered during Task8: replacement is stored and appears on reload, but its chat card is not pushed live.
  - Scope: report/replacement event publication in Store/WorkRouter/Hub and related tests.
  - Acceptance: authenticated connected client receives the replacement card without reload, once; replay/reconciliation does not duplicate it.
  - Verification: fresh independent delta gate `st_01a0f2ca` APPROVE; 118 focused tests and real native contract 1 pass/67 assertions, typecheck and failure-path probes exit 0. Ordinary worker card seq 134 precedes resolution seq 136/137 and the existing sequence-aware client accepts exactly one card; replay stays silent. Commit: `90408a6`. Evidence: `task-15-17/ordering-fix/delta-gate/work-routing-confirmation-inbox-task-17-gate-review.md`.

- [x] 18. 좁은 화면의 채팅 헤더 넘침을 수정한다
  - Discovered during Task8 visual QA at 390px.
  - Scope: existing web header layout, preserving all controls and theme.
  - Acceptance: actual mobile and desktop rendering has no header overlap/viewport overflow; controls stay operable; retain fresh screenshots.
  - Verification: independent browser QA `st_01a0f29e` passed all 375/390/768/1280/1440 open/closed layout assertions; parent inspected mobile, tablet and desktop captures and confirmed unchanged CSS fingerprint. Evidence: `task-8-final-qa/browser-trace/core-ui-run.json` and `screenshots/final-*.png`. Task8 state-race fixes remain separate.

- [x] 19. 태블릿 폭의 숨겨진 레일 열을 제거한다
  - Discovered during Task18 actual 768px capture: hidden rail still occupies a declared zero-width grid track, moving sidebar/chat into the wrong tracks.
  - Scope: existing <=900px web shell grid definitions.
  - Acceptance: 768px closed inbox retains the sidebar; open inbox temporarily releases its space for readable chat and the right panel. Closing restores navigation; mobile/desktop retain their layouts.
  - Verification: independent browser QA observed 768px closed grid `200px 568px`, open grid `445.453px 322.547px`, with viewport scrollWidth 768 in both states. Parent opened both captures. Evidence: `task-8-final-qa/browser-trace/core-ui-run.json`, `screenshots/final-768-closed.png` and `final-768-open.png`.

- [x] 20. 보고 음성 선택을 실제 서버 이벤트로 검증한다
  - Task8's first QA only injected report completion at the client boundary because the fake worker always reported a generic summary.
  - Scope: explicit test-model report scenario and owned browser QA, not production routing or speech behavior.
  - Acceptance: actual start/report/publish path emits `report_event_seq`; the browser selects that published message for its speech request without injecting the completion frame.
  - Final evidence: fresh native/browser path after the voice correction published seq 47; completion seq 50 named `report_event_seq:47`, and TTS selected exactly the stored published text. Ordinary-user speech passed. Independent final gate `st_01a0f302` verified raw/native artifacts and approved retained evidence. Paths: `task-8-final-qa/browser-trace/task20-qa.json` and `task-8-final-qa/offline-delta-gate/work-routing-confirmation-inbox-gate-review.md`.

## Final verification wave

- [x] F1. Plan and acceptance audit
  - 독립 검증 작업자가 각 작업의 실제 diff/명령 exit/산출물과 아래 IS-1..7 수용 기준을 한 번에 대조하고, parent는 그 증거와 판정을 확인한다. worker의 완료 문장만으로 통과시키지 않는다. 빠진 시나리오는 해당 구현을 고친 뒤 관련 검증으로 증명한다. Evidence: `final/compliance.md`.
- [x] F2. Code quality review
  - 실제 수동 QA 이후 독립 gate reviewer 한 명이 상태·명령 중복·권한 scope·회귀를 검토한다. 구현자가 자기 변경을 승인하지 않는다. Evidence: `final/review.md`.
- [x] F3. Real manual QA
  - 지정된 QA 작업자가 임시 gateway+브라우저와 실제 Compose 렌더를 직접 조작하고 screenshots를 읽는다. parent는 실제 증거와 독립 판정을 확인하며 QA를 직접 실행하지 않는다. F2 호출 전 evidence를 완성한다. Evidence: `final/manual.md`, `final/screenshots/`.
  - Final gate: `st_01a0f46c` APPROVE after the typed-browser boundary correction in `23d0091`; initial B1 rejection remains in the review history. Fresh 420 installed tests, 22 candidate E2Es and the 16-test typed delta passed. Release/tag CI and worktree cleanup remain post-gate obligations.

## Commit strategy

- 2026-09-30 사용자 변경 지시: 검증한 작업마다 커밋·push하되 태스크와 릴리스 버전을 분리한다. MINOR는 완성된 사용자 기능 묶음, PATCH는 기존 제공 기능의 버그 수정 릴리스 기준이다. 개발 중간 빌드는 같은 대상 버전의 `-beta.N`을 증가시킨다. 현재 확인함은 `0.7.0` 묶음이며 Task8/9마다 MINOR를 올리지 않는다. 공개된 태그는 유지한다.
- task별 commit은 독립적으로 green이어야 한다. feature dependency 때문에 단독 동작할 수 없는 변경은 연결된 task와 한 검증 increment로 묶되 placeholder/no-op을 커밋하지 않는다.
- ulw-execute의 사용자 지시에 따라 지정된 릴리스 작업자가 version manifest를 변경하고, parent는 검증 결과를 확인한 뒤 통합만 수행한다. Android APK를 내는 increment에는 앱 versionName을 당시 repo 버전과 맞추고 versionCode를 1 증가시킨 뒤 빌드한다. 이전 APK를 새 버전이라고 보고하지 않는다.
- 문서·테스트 변경만으로는 버전·태그를 만들지 않는다. 버전이 바뀌는 릴리스에는 manifest 변경을 같은 커밋에 포함하고 `v<version>` 태그를 push하며 CI를 추적한다. 매번 README/package/tag와 실제 릴리스 범위를 확인하고 여러 태스크의 버전을 미리 예약하지 않는다.
- CI는 기존 typecheck/unit/contract 디렉터리의 새 핵심 테스트를 자동 포함한다. 신규 e2e와 Android Docker 검증은 이 계획에서는 로컬 실행 evidence이며 CI 통과가 대신하지 않는다. 실제 운영 데이터와 무관한 기존 작업 기록은 stage하지 않는다.

## Success criteria

| IS | Delivering todo(s) | Proving QA scenario | Evidence |
| --- | --- | --- | --- |
| IS-1 | 1,5,6,10 | 10개 작업 접수 후 admission된 worker latch 보류 중 main 응답 도착 | task-10/e2e.log |
| IS-2 | 2,5,6 | ACK 유실, stale result, 추가 지시와 atomic publish | task-2/store.log; task-6/recovery.log |
| IS-3 | 4,6,10 | main 교체·host/gateway restart·미보고 결과 회수 | task-10/event-order.json |
| IS-4 | 3,7,8,9 | 채팅 페이지 밖 expired 질문 조회와 양쪽 화면 표시 | task-3/decisions.log; task-8/desktop.png; task-9/inbox-expired.png |
| IS-5 | 1,7,10 | 필수 미답변 완료 거부, timeout 경합, permission 재요청, terminal 작업 비재개 | task-7/races.json; task-10/e2e.log |
| IS-6 | 3,7,8,9,10 | 두 기기의 제출 CAS와 revision 재동기화 | task-10/android-live.log; task-9/inbox-conflict.png |
| IS-7 | 4,6,8,9,11 | 기존 회귀 검사·인증·음성·busy·APK metadata | task-11/build.log; task-11/apk-metadata.txt; final/manual.md |

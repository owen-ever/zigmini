# 작업 세션 전달·상태 추적 설계

작성: 2026-09-29. 아래 초기 설계와 함께 현재 구현의 검증 경계를 기록한다.

이 문서의 코드 사실은 작성 당시 기준(게이트웨이 `0.2.1-beta`, OMO `5.0.1`, 권한 프리셋 `read-only`)이다. 2026-10-04 기준 운영은 OMO `5.1.10-zgw`, 권한 프리셋 `full-access`다.

## 구현 상태

서버 작업 라우팅과 영속 확인함, 웹·Android 클라이언트는 `0.7.0` 기능 묶음으로
구현되어 있다. Task10 통합은 `10236fa`에서 독립 승인되었으며, 실제 native
HTTP/WebSocket 경로 20개와 Android API·소켓 시나리오 7개를 통과했다. 상세
증거는 `.omo/evidence/work-routing-confirmation-inbox/task-10/combined-policy/`에
있다. 운영 가드와 배포 산출물은 별도의 Task11 판정 대상이다.

이후 사용자 지시가 초기의 주기적 main 교체 가정보다 우선한다. 작업 중이거나
소유권을 확인할 수 없는 부모는 그대로 유지하고 native 자동 컴팩션을 사용한다.
수동 요청도 유휴 검사를 우회하지 않는다. 유휴가 확인된 대화만 입력 잠금 아래
교체하므로, 진행 중 goal·todo를 새 부모로 자동 이관하는 기능은 만들지 않는다.

게이트웨이 재접속은 살아 있는 native 요청자 연결을 유지하는 경로이며, native
호스트 자체의 상실과 같지 않다. 후자의 경우 unknown 상태와 저장된 사용자
의도를 보존한다. 이전 승인을 재사용하거나 접수된 명령을 자동 재실행하지 않는다.
컴팩션 실패 역시 부모 교체의 근거가 아니다.

Task7 native 패치는 승인된 격리 검증 후보이며 운영 설치본이 아니다. 이 문서의
구현·검증 결과를 운영 pin 변경이나 배포 승인으로 해석하지 않는다.

## 1. 목표와 책임 경계

redacted는 지그와의 메인 대화 하나로 여러 프로젝트의 작업을 맡기고, 추가 지시를 보내고, 결과를 받는다. 즉답이나 짧은 확인은 지그가 직접 처리한다. 개발·긴 조사·빌드처럼 대화를 붙잡는 일은 별도 OMO 세션으로 넘긴다.

| 구성 | 맡는 일 | 맡지 않는 일 |
| --- | --- | --- |
| 지그의 메인 세션 | 요청 이해, 작업 선택, 위임, 추가 지시, 결과 설명 | 긴 작업을 끝날 때까지 직접 실행하거나 기다리기 |
| 게이트웨이 | 작업·명령·세션 연결 저장, 전달 확인, 응답 기록, 메인 대화로 결과 연결 | 계획 분해, DAG, 작업 스케줄러, 모델 재시도, 자동 재실행 |
| 게이트웨이 예외: 사용자 예약(개선 477) | 정해 둔 시각에 사용자 스크립트를 한 번 돌리고, 출력이 있으면 작업 하나를 만드는 데까지만 한다. | 작업 순서 정하기·재시도·자동 재실행·DAG는 맡지 않는다. |
| 작업별 OMO 세션 | 실제 실행, OMO의 task/workflow/goal 등 활용, 진행·질문·결과 보고 | 다른 작업의 상태를 임의로 수정하기 |

zigrix를 이식하지 않는다. 새 AI 관리자, 별도 메시지 브로커, 프로젝트 지식 DB, 작업용 앱 화면을 만들지 않는다. 기존 SQLite와 RPC 브리지를 확장한다.

**작업 하나에 독립 RPC 세션 하나를 기본으로 연결한다. 명령마다 세션을 새로 만들지 않는다.** 작업 안에서 필요한 하위 작업은 OMO의 기존 기능을 사용한다. 게이트웨이는 그 하위 작업 그래프를 복제하지 않는다.

메인 세션의 native `task`만으로 모든 장기 작업을 표현하는 방식은 채택하지 않는다. 초기 설계에서는 주기적인 main 교체도 고려했으나, 현재는 작업 중인 부모의 교체를 금지한다. 독립 작업 세션은 작업별 명령·결과·확인 요청의 소유권을 명시하며, 작업 내부의 native 위임은 계속 사용할 수 있다.

## 2. 설계 착수 시점의 코드에서 확인한 사실

기준: 게이트웨이 `0.2.1-beta`, OMO `5.0.1`. 이 문서 작성 중 제품 동작은 바꾸지 않았다.

| 근거 | 현재 동작과 설계에 미치는 영향 |
| --- | --- |
| `host/omo-bridge/bridge.ts`, `spawnOmo` | 하나의 multi-session RPC 호스트를 실행한다. 새 데몬을 만들 필요가 없다. |
| `src/omo/client.ts`, `command`, `handleLine` | RPC 응답과 이벤트를 구분한다. `g1` 같은 ID는 연결 내부 상관관계용이지 영속 명령 ID나 중복 방지 키가 아니다. |
| `src/hub.ts`, `openSession`, `ensureSession` | 경로 기반 세션 열기, `retain_on_disconnect`, `kind`, `context`를 이미 사용한다. |
| `src/hub.ts`, `prompt` | 실행 중 입력에는 `streamingBehavior: "steer"`를 사용한다. |
| `src/hub.ts`, `rotateSession` | 메인 교체 시 옛 세션을 닫는다. 작업 세션을 이 수명에 묶으면 안 된다. |
| `src/hub.ts`, `onEvent` | `sessionToConv`에 없는 이벤트는 무시한다. 작업 전용 이벤트 수신 경로가 필요하다. |
| `src/hub.ts`, `recoverConversation` | 대화 복구에는 자동 이어하기가 있다. 이것을 작업 세션에 그대로 적용하면 중복 실행 위험이 있다. |
| `src/store.ts` | SQLite WAL, 대화 이벤트와 세션 커서를 이미 저장한다. 작업 기록도 같은 DB에 둔다. |
| `src/main.ts` | OMO 이벤트를 Hub와 음성 요약기에 전달한다. 작업 라우터를 여기에 연결한다. |
| `host/omo-bridge/model-control.ts` | 브리지 전용 확장을 CLI `-e`로 로드하는 선례가 있다. 전역 OMO 설정을 변경하지 않아도 된다. |
| `test/contract/senpi-rpc.contract.test.ts` | worker 세션, 재연결, `get_entries`, steer, abort와 질문 중계에 대한 기존 계약 테스트가 있다. |

설치본 `@code-yeongyu/senpi/dist/modes/rpc/rpc-types.d.ts`도 확인했다. `open_session`은 `cwd`, `sessionPath`, `kind`, `context`, `retain_on_disconnect`를 받는다. `list_sessions`는 `include_workers`를 지원한다. `send_custom_message`는 `triggerTurn`, `deliverAs`를 지원한다. `core/extensions/types.d.ts`에는 `registerTool`, `appendEntry`, `sessionContext`, `sessionKind`가 있다.

타입 선언 확인과 실제 동작 검증은 다르다. 기존 테스트를 이번 설계 작업에서 재실행한 것은 아니다. 특히 새 도구 등록, 결과 주입, 중단 범위는 아래 계약 테스트를 통과시켜야 구현 완료다.

## 3. 사용자에게 보이는 흐름

```text
redacted <-> 지그의 메인 대화
              |
       작업 전달용 도구 호출
              |
      게이트웨이 + 기존 SQLite
              |
       기존 OMO RPC 브리지
          |       |       |
        작업 A   작업 B   작업 C
        OMO      OMO      OMO
```

1. "뱅크 쪽 기능 개발해"를 받으면 지그가 목표, 저장소 경로, 제약, 완료 기준을 정리해 위임한다.
2. 게이트웨이가 작업과 첫 명령을 저장한 뒤 OMO 세션에 전달한다. 도구는 작업 완료가 아니라 접수 결과와 작업 ID를 반환한다.
3. 지그는 접수 사실을 알리고 턴을 끝낸다. 이후 일정 질문 등 다른 대화를 계속 받는다.
4. "뱅크 작업에서 이 조건도 바꿔"는 기존 작업 ID로 전달한다. "그거"가 모호하면 지그가 대화에서 확인한다. 서버는 제목 유사도로 대상을 추측하지 않는다.
5. 작업 세션이 질문·결과를 보고하면 게이트웨이가 기록하고 현재 메인 세션에 전달한다. 지그가 자기 말로 설명하되 작업 ID와 결과 근거를 연결한다.
6. 메인 세션이 교체되어도 작업 세션과 기록은 그대로다. 새 메인은 미완료 작업 목록과 미보고 결과 요약을 받고 필요할 때 상세를 조회한다.

추가 지시와 조회는 전체 작업 기록을 매번 프롬프트에 넣지 않는다. 목록에는 ID, 제목, 프로젝트 경로, 상태, 마지막 응답 시각만 포함하고 원문은 상세 조회한다.

## 4. 저장 구조

새 테이블은 `work_items`, `work_commands`, `work_updates` 세 개다. 기존 `events`는 사용자에게 실제 표시된 메시지의 근거로 재사용한다. OMO의 전체 대화·도구 로그를 복제하지 않는다.

### work_items: 맡긴 일과 현재 연결

| 필드 | 의미 |
| --- | --- |
| `id` | 게이트웨이가 생성한 영속 작업 ID |
| `owner_conv` | 결과를 받을 대화 ID. 기본 `main`; 일시적인 메인 OMO 세션 ID가 아님 |
| `title`, `goal`, `cwd` | 작업 요약, 최초 목표, 호스트 기준 절대 작업 경로 |
| `session_path` | 재연결 기준이 되는 OMO 세션 파일 경로. 작업 생성 시 확정 |
| `status`, `status_reason` | 아래의 작업 상태와 근거 |
| `latest_command_seq` | 가장 최근에 저장된 변경 지시 순번 |
| `omo_cursor` | 마지막으로 반영한 OMO 세션 entry ID |
| `created_at`, `updated_at` | 생성·최종 관측 시각 |

`session_path`는 작업 수명 동안 유지한다. 메인의 6시간 교체 규칙은 작업에 적용하지 않고 OMO의 문맥 관리에 맡긴다. 세션 파일이 없거나 손상되면 `unknown`으로 두고 확인한다. 새 세션으로 몰래 재실행하지 않는다.

현재 RPC `session_id`는 메모리 매핑에만 둔다. 문맥 압축 후에도 실제 overflow가 발생하면 자동 새 세션 재실행 대신 `failed/context_overflow`로 보고한다. 이어갈 때는 지그가 기존 작업을 참조하는 새 작업을 명시적으로 만든다.

### work_commands: 보낸 명령

| 필드 | 의미 |
| --- | --- |
| `id`, `work_id`, `seq` | 영속 명령 ID와 작업 내 단조 증가 순번 |
| `request_key` | 호출 재전송 중복 방지 키. 호출 세션 경로와 toolCallId에서 확장이 생성 |
| `kind`, `payload` | `start`, `instruct`, `cancel`과 전달할 지시·첨부 참조 |
| `delivery` | `pending`, `sending`, `accepted`, `rejected`, `unknown`, `superseded` |
| `disposition` | OMO가 반환한 접수 결과. RPC 전송 ID 자체는 저장하지 않음 |
| `source_session_path` | 지시를 요청한 메인 세션의 출처 |
| `created_at`, `accepted_at`, `error` | 전달 근거 |

`UNIQUE(request_key)`, `UNIQUE(work_id, seq)`를 둔다. 같은 키·같은 요청은 기존 결과를 반환하고, 같은 키·다른 내용은 충돌 오류다. 모델이 새 도구 호출로 같은 의도를 두 번 요청한 것까지 자동으로 동일시하지는 않는다.

### work_updates: 응답과 보고 여부

| 필드 | 의미 |
| --- | --- |
| `id`, `work_id` | 응답 ID와 작업 ID |
| `source_key` | report는 entry 본문에 넣은 report ID, 일반 관측은 entry/event 식별자. 작업 내 UNIQUE |
| `kind` | `progress`, `waiting`, `question`, `completed`, `failed`, `cancelled`, `observation` |
| `command_seq` | 이 응답이 처리했다고 명시한 지시 순번 |
| `summary`, `details` | 요약, 결과·검증·산출물 경로 또는 질문 정보 |
| `received_at` | 응답 저장 시각 |
| `notified_session_path` | 메인에 결과를 주입한 마지막 대상. 사용자 보고 완료와 다름 |
| `reported_event_seq` | 사용자용 결과 메시지가 저장된 기존 `events.seq`; 미보고면 NULL |

업데이트 중복 제거, 작업 상태 변경, 커서 갱신은 하나의 SQLite 트랜잭션이다. 사용자 보고 메시지 저장과 `reported_event_seq` 설정도 하나의 트랜잭션으로 묶는다. 외부 RPC 호출 중 DB 트랜잭션을 열어 두지 않는다.

DB는 기존 게이트웨이 컨테이너 안에서만 연다. 호스트 확장은 HTTP/RPC로 통신하고 공유 WAL 파일을 직접 열지 않는다.

## 5. 상태의 의미

| 작업 상태 | 근거 |
| --- | --- |
| `submitted` | DB 접수 완료. 아직 실행 관측 전 |
| `running` | OMO 실행 이벤트 또는 작업 세션의 명시적 진행 보고 |
| `waiting` | 외부 이벤트·OMO 하위 작업 등을 기다린다는 명시적 보고 |
| `waiting_input` | 사용자 질문 또는 권한 요청이 열려 있음 |
| `completed` | 현재 지시까지 처리한 명시적 완료 보고 |
| `failed` | 작업 자체의 실패 보고. 일시적인 연결 장애와 구분 |
| `cancelled` | 작업 세션이 소유한 실행을 정리했다고 보고한 중단 결과 |
| `unknown` | 실행·전달·완료를 확인할 근거가 부족함 |

- RPC `success`는 명령 접수다. 지시 적용이나 작업 완료가 아니다.
- `message_end`, `agent_settled`, `agent_idle`만으로 `completed`로 바꾸지 않는다.
- 최신 지시보다 오래된 완료 보고는 이력에 남기되 현재 작업을 완료로 만들지 않는다.
- 보고가 가리키는 명령이 존재하고 `accepted`인지 확인한다. `pending/sending/unknown`인 후속 명령이 남으면 작업 전체 완료로 확정하지 않는다. 거부·명시적 대체된 명령은 처리했다고 계산하지 않는다. terminal 상태는 늦은 진행 이벤트로 되돌리지 않으며 새 지시 또는 더 최신의 terminal 보고로만 바꾼다.
- 새 `instruct`를 저장하면 이전 완료 표시를 해제하고 `submitted`로 전환한다. 실행 중이면 같은 세션에 steer한다. 조회는 명령 순번을 증가시키지 않는다.
- `cancel`은 별도 명령이다. 접수되어도 기존 상태에 "중단 요청 전달됨"을 붙일 뿐 즉시 `cancelled`로 바꾸지 않는다.
- 연결 단절 시 미확정 작업은 `unknown`과 마지막 관측 상태를 보존한다. 이미 근거가 저장된 완료 결과까지 취소하지 않는다.
- 상태를 읽는 조회는 OMO 실행을 새로 시작하지 않는다.

## 6. 지그와 작업 세션이 사용할 도구

`host/omo-bridge/task-control.ts`를 브리지에만 추가 로드한다. `pi.sessionContext`에 지정한 역할로 도구를 구분하며, 음성 요약용 worker 등에는 등록하지 않는다.

메인을 여는 `Hub.openSession`에는 기존 `zgw_conv`와 함께 `zgw_role: "main"`을 전달한다. 확장 등록은 runtime 생성 시점이므로, 최초 도입은 모든 실행이 idle인 유지보수 시점에 브리지의 새 확장을 로드한 뒤 기존 세션 경로를 다시 연다. 살아 있는 세션에 재attach하면서 context만 보내면 역할이 변경된다고 가정하지 않는다. 이 기능을 켜려고 활성 작업을 끊거나 불필요하게 메인 대화 파일을 버리지 않는다.

| 도구 | 호출 주체와 역할 |
| --- | --- |
| `zgw_work_start(title, goal, cwd, instructions)` | 메인. 새 작업과 첫 지시를 접수하고 ID·전달 상태 반환 |
| `zgw_work_send(work_id, instructions, supersedes_command_id?, wait?)` | 메인. 같은 작업에 추가 지시. `supersedes_command_id`는 불확실 명령을 명시적으로 대체할 때만 사용. `wait: true`는 다음 지시까지 기다리라는 지시에 넣음(버그 931) |
| `zgw_work_hold(work_id, wait 또는 handed_to 또는 cancel)` | 메인. 작업이 서 있는 까닭을 남김: 다음 지시를 기다림, 또는 남은 일을 다른 작업이 맡음. 작업에 아무것도 보내지 않음. 맡은 작업이 완료되면 이 작업도 완료로 닫힘(버그 931, `docs/work-watcher-design.md` 5.6절) |
| `zgw_work_list(filter)` / `zgw_work_get(work_id)` | 메인. 기록 조회, 필요 시 OMO 상태 대조 |
| `zgw_work_cancel(work_id, reason, mode)` | 메인. `cooperative`는 정리 요청, `interrupt`는 즉시 턴 중단. 기본 cooperative |
| `zgw_work_close(work_id, summary)` | 메인. 목표를 이룬 작업을 완료로 닫음. 작업을 깨우지 않으며, 답이 필요한 질문이나 수신이 확인되지 않은 명령이 있거나, 턴이 돌거나, 마지막 지시에 보고가 없으면 거절(버그 767) |
| `zgw_work_report(kind, scope, command_seq, summary, details)` | 작업 세션. 자기 작업의 진행·질문·결과 보고. `completed`에는 `scope`가 필요: `instruction`은 지시만 끝남(작업은 열려 있음), `work`는 작업 전체가 끝남(버그 767) |
| `zgw_work_publish(update_ids, text)` | 메인. 결과 설명을 메인 대화에 저장하고 해당 응답들을 보고 완료로 표시 |
| `zgw_work_retitle(work_id, title)` | 메인. 같은 대화가 만든 작업의 표시 제목만 바꿈(한 줄, 200자 이하). 명령·상태·세션은 그대로 두고 작업을 깨우지 않음(개선 504) |
| `zgw_work_check(work_id, in_minutes 또는 at, reason)` | 메인. 정한 시각에 작업을 한 번 확인하도록 예약함. 작업마다 하나이고 다시 예약하면 바뀜. `cancel: true`로 거둠. 시각이 되면 게이트웨이가 상태를 보고 메인을 한 번 깨움. 작업이 먼저 끝나면 조용히 닫힘. 작업의 상태는 바꾸지 않고 작업을 깨우지 않음 |

메인 도구는 접수·조회만 기다리고 작업이 끝나기를 기다리지 않는다. 긴 실제 실행은 OMO에 남긴다. 모델 선택·추론 수준은 기존 선택값을 새 세션에 적용하고 전역 기본값은 바꾸지 않는다.

`report`는 먼저 OMO `appendEntry`로 `zgw.work_report`를 기록하고 같은 report ID로 게이트웨이에 전달한다. HTTP 전달 실패 시 세션 기록에서 회수할 수 있다. 게이트웨이가 원문 로그에서 "완료"라는 단어를 찾아 추측하지 않는다. `command_seq`는 작업 프롬프트에 붙인 명령 봉투에서 가져오며, 작업자는 그 순번까지의 지시를 확인·반영했다고 보고한다. 이는 작업자의 신고이지 결과의 자동 품질 검증은 아니다.

`publish`는 update ID들의 소유 대화를 검사하고, 미보고 응답들과 사용자용 `message.final`을 함께 저장한다. 전부 이미 보고되었다면 기존 event 참조들을 반환하고 새 메시지는 쓰지 않는다. 일부만 보고된 혼합 요청은 충돌과 미보고 ID를 반환하여 지그가 본문을 다시 작성하게 한다. 이미 보고한 내용이 섞인 본문을 서버가 임의로 분할하지 않는다. 지그는 도구로 발행한 결과를 일반 최종 답변으로 다시 반복하지 않는다. 여러 결과를 한 번에 발행할 수 있다.

발행은 Hub의 기존 emit/broadcast 경로를 사용한다. 보고 전용 턴의 `publish`는 `terminate: true`를 반환하되, 설치본 타입상 이는 모든 도구 결과가 동의해야 하는 batch 종료 힌트이지 무조건 종료 보장이 아니다. 따라서 해당 턴의 `turn.completed`에 발행한 `report_event_seq`를 실어 웹/Android의 기존 음성 재생이 그 메시지를 선택하게 한다. 뒤따른 짧은 모델 문장이 보고 내용을 음성에서 덮어쓰지 않게 하는 최소 계약 변경이며, 별도 화면은 추가하지 않는다. 일반 사용자 턴은 기존 음성 선택을 유지한다.

### 호스트 확장에서 게이트웨이로의 호출

새 `POST /internal/work`는 기존 로컬 HTTP listener에만 등록한다. LAN listener에는 등록하지 않고 `Origin`이 있는 요청과 토큰 없는 요청을 거부한다. 기존 브리지 bearer secret을 재사용하며 브라우저·앱에 노출하지 않는다. 호스트에서 게이트웨이 주소는 기본 `http://127.0.0.1:8700`; 포트 변경은 기존 실행 설정을 따른다.

요청은 `{operation, requestKey, sourceSessionPath, payload}`다. 확장이 세션 정보와 toolCallId를 채우며 모델 인자로 받지 않는다. 게이트웨이는 등록된 현재 메인/작업 세션과 작업 소유 관계를 확인한다. `context` 자체는 인증 수단이 아니다. 이 경계는 신뢰된 로컬 OMO 프로세스 간 라우팅용이며, 같은 계정의 임의 셸에 대한 격리 수단으로 주장하지 않는다.

`start/send/cancel` HTTP 응답은 DB 접수 직후 반환하고 OMO 전송은 비동기로 진행한다. 응답에 `pending`과 작업·명령 ID를 명시하므로 지그는 이 단계에서 "OMO에 전달됐다"고 말하지 않는다. 연결이 없으면 기존 OMO ready 이벤트에서 미전송 명령만 전달한다. 이는 전달함이지 실행 스케줄러가 아니다.

## 7. 명령 전달과 중복 실행 방지

1. 명령을 `pending`으로 영속 저장한다.
2. 작업의 고정 `session_path`로 OMO 세션을 연다. `cwd`, 현재 권한 프리셋, `kind: "worker"`, `retain_on_disconnect: true`, `auto_title: false`, `context: {zgw_role: "work", zgw_work: id}`를 설정한다. 현행 `read-only`를 유지하므로 쓰기 승인은 메인 대화의 작업별 카드로 전달된다. 위임을 이유로 권한을 자동 확대하지 않는다.
3. 명령을 `sending`으로 저장한 뒤 `{work_id, command_id, command_seq}`를 포함한 프롬프트를 전송한다. 실행 중 추가 지시는 steer로 전송한다.
4. prompt RPC ACK가 오면 `accepted`. prompt의 명시적 거부는 `rejected`. ACK를 받기 전에 연결이 끊기면 `unknown`이다. prompt 전송 전 `open_session`의 메모리 부족 등 일시적 거부는 미전달이 확실하므로 `pending`에 원인을 남긴다. 사용자 재요청 또는 다음 연결 ready에서 기존 pending을 다시 전달하며, 자원 재시도 타이머·스케줄러는 추가하지 않는다.
5. 같은 작업의 네트워크 전송만 짧게 직렬화한다. ACK 또는 전달 실패까지만 잠그고 실제 실행 동안은 잠그지 않는다. 다른 작업과 메인 대화는 독립적이다.
6. 재연결 시 명령 봉투가 세션 이력이나 OMO 입력 큐에 있으면 접수 근거로 반영한다. 이력에 없다는 이유만으로 미전달을 확정하지 않는다. 증거가 없으면 `unknown`으로 남기고 지그에게 확인 필요로 보고한다.

전송 ACK에는 bounded timeout을 두어 연결만 살아 있는 무응답이 전달 잠금을 영구 점유하지 못하게 한다. timeout은 거부가 아니라 `unknown`이다. 늦은 ACK는 같은 command ID에만 반영한다. 앞선 지시의 전달이 불명확한 작업에서는 뒤의 일반 지시도 자동 전송하지 않고 확인 필요를 반환한다. 중단 요청은 예외적으로 알려진 같은 세션에 전달할 수 있지만 앞선 지시의 전달 불확실성을 지우지 않는다.

불확실 상태를 영구 잠금으로 만들지 않는다. `get`과 재attach/settled 대조에서 이력 및 `get_state`의 `steering/followUp/ordered`를 확인한다. 양성 증거는 accepted로 반영한다. 이력 단절·호스트 재시작이 있으면 idle·빈 큐·봉투 부재만으로 실행되지 않았다고 단정하지 않는다. 끝내 확인되지 않으면 지그가 위험과 확인 근거를 기록하여 `supersedes_command_id`로 새 지시를 명시적으로 보낼 수 있다. 이전 명령은 `superseded`가 되지만 미실행으로 바뀌지 않는다. 살아 있는 큐에 이전 봉투가 있으면 대체를 거부하고 먼저 취소/소비를 확인한다. 이 경로는 자동 재전송이 아니라 새 지시이며, 본래 사용자 허용 범위를 벗어난 재실행은 사용자에게 확인한다.

pending 재전달은 같은 requestKey의 기존 명령을 대상으로 한다. 새 start로 재시도할 때 제목·목표 문자열만으로 동일 작업을 추측하지 않고 기존 작업 ID를 조회하여 사용한다.

현재 RPC에 프롬프트 exactly-once 실행이나 idempotency 보장은 확인되지 않았다. 따라서 재전송으로 이를 만들어냈다고 주장하지 않는다. `pending`만 자동 전달하며 `sending/unknown`은 먼저 대조한다. 실패한 세션을 새로 만들어 같은 일을 자동 실행하는 정책도 넣지 않는다.

## 8. 응답, 질문, 메인 세션 교체

- `src/main.ts`에서 세션 소유권에 따라 이벤트를 분기한다. `WorkRouter`는 작업 세션, Hub는 대화 세션, 음성 요약기는 자기 worker와 메인 응답만 받는다. 현재 요약기는 모든 비요약 세션의 provider를 읽으므로 작업 이벤트를 그대로 흘리면 안 된다.
- 진행 텍스트는 마지막 관측 정보로 쓰되 모든 delta를 작업 테이블에 저장하거나 메인 채팅에 흘리지 않는다.
- `agent_settled`에서는 `get_entries`로 미수집 `zgw.work_report`를 회수한다. HTTP report의 source key도 같은 report ID를 사용하여 실시간 수신과 이력 회수가 중복되지 않게 한다. 보고 없는 idle은 완료가 아니라 확인 필요로 남긴다.
- 중요한 결과·질문은 Hub를 유일한 메인 입력 경로로 하여 `send_custom_message`로 알린다. `customType: "zgw.work_update"`, update ID와 짧은 요약, `triggerTurn: true`, `deliverAs: "followUp"`을 함께 보낸다. 메인 세션당 알림 wake 하나만 outstanding으로 두고 그동안 새 결과는 DB에 합친다. 처리 턴에서 최신 미보고 목록을 조회한다.
- Hub 사용자 prompt는 실행 여부를 오래된 `rt.running` 값으로 추측하지 않고 항상 `streamingBehavior: "steer"`를 지정한다. idle에서 정상 시작되는 계약을 먼저 검증한다. 결과 알림과 사용자 입력이 동시에 들어와도 plain prompt 거부로 사용자 메시지가 유실되어서는 안 된다.
- `turn.started`에 시작 원인과 입력 참조를 저장한다(`user` + message event seq, 또는 `work_update` + update IDs). work_update 턴은 기존 `recoverConversation`의 마지막 사용자 문장 재전송 대상에서 제외한다. 중단 시 그 턴을 interrupted로 닫고 미보고 결과로 새 알림을 만든다. 이전 사용자 위임 요청을 재실행하지 않는다.
- 주입 성공은 사용자 보고 완료가 아니다. `publish`로 대화 DB에 결과가 저장되어야 보고 완료다. 사용자가 실제 읽었는지는 별도이며 이번 범위가 아니다.
- 주입 ACK가 유실되면 메인의 custom message 이력을 먼저 확인한다. 중복 주입 가능성은 update ID와 `publish` 트랜잭션으로 흡수한다. 임의의 일반 답변까지 exactly-once로 보장하지 않는다.
- 재시작·메인 교체 시 미보고 결과를 재조회한다. 새 메인의 첫 입력이 사용자 prompt든 결과 주입이든 handoff와 전송 시점의 미완료 작업 요약을 함께 넣고 ACK 후 handoff를 소모한다. 메인이 없으면 필요한 때 열고 결과를 알려주는 턴을 시작한다.
- 질문·권한 카드에는 표시용 `conv`와 실행 소유 `scope`(`conv:<id>` 또는 `work:<id>`), `target_session_path`, 원래 question ID를 별도로 둔다. 게이트웨이 action ID도 scope와 원래 ID로 구분한다. `answerQuestion`은 conv의 메인 runtime이 아니라 대상 세션으로 전달한다.
- `DialogGate.cancelConversation`, Hub의 settled/interrupt/rotate/disconnect 처리, `syncQuestions`, rotation guard를 scope 기준으로 변경한다. 메인 종료·교체·재연결은 `conv:` 카드만 처리한다. `work:` 카드는 worker의 실제 pending 목록과 대조하며 메인 재open에 의해 취소되지 않는다. 기존 카드 재사용만으로 해결되지 않으므로 이 분리는 필수다.
- 작업 세션에서 입력 대기가 끝나면 OMO의 question resolution/event에 따라 상태를 갱신한다. 영속된 과거 질문을 새 세션에 임의 재전송하지 않는다.
- 메인 교체 시 worker 질문을 취소하거나 worker 세션을 닫지 않는다.

앱 화면의 대화 event/history 방식은 유지하되 위의 보고 음성 선택 메타데이터만 추가한다. 별도 작업 목록 화면과 푸시 알림은 이번 설계의 필수 범위가 아니다. 앱이 오프라인이어도 보고는 저장되고 다시 접속하면 기존 history 복구로 보인다.

## 9. 중단과 재시작의 정확한 범위

기본 중단은 worker에 구조화된 중단 지시를 steer하여, worker가 OMO의 native 취소 기능으로 자신이 만든 작업을 정리하고 `cancelled`를 보고하게 한다. 결과에는 정리한 대상과 남은 실행 여부를 명시한다.

RPC `abort`는 해당 세션의 턴 중단이지 모든 자식·외부 프로세스의 취소 보장으로 취급하지 않는다. 즉시 턴 중단이 필요하면 `abort`와 해당 세션의 열린 권한 요청 취소를 사용하되, 범위 확인 전에는 `unknown`/중단 확인 필요로 남긴다. 게이트웨이가 별도 프로세스 트리 킬러나 취소 DAG를 구현하지 않는다. "전부 중단됐다"는 보고에는 OMO 측 정리 근거가 있어야 한다.

게이트웨이만 재시작되면 OMO 작업은 계속될 수 있다. ready 시 메인을 먼저 연결하고 `list_sessions(include_workers: true)`를 한 번 조회한다. 먼저 살아 있는 작업에 attach하고, 그 목록에 없는 작업은 별도로 cold reopen하여 기록만 회수한다. cold reopen이 실행을 되살렸다고 간주하거나 prompt를 보내지 않는다. `get_state`, `get_entries`와 커서를 대조하고 작업별 오류를 분리하여 다른 작업·메인 연결을 막지 않는다.

`session_parked`는 핸들을 무효화할 뿐 작업 실패가 아니다. 근거가 있는 waiting/terminal 상태는 유지하고 다음 명령·조회 시 같은 경로로 다시 연다. 예기치 않은 `session_closed`에서 미완료 실행은 상태 정리(reconcile)가 근거로 판정한다. 명령이 세션에 들어갔고 보고 없이 세션이 닫힌 근거가 있으면 `failed`(이유 `reconcile_session_closed`)로 닫고, 근거가 모호하면 닫지 않고 main에 확인 알림(`reconcile_confirm_*`)을 보낸다. 시간만으로는 닫지 않는다. 다만 어느 행에도 맞지 않는 작업이 24시간 동안 활동이 없으면 세션 기록 전체를 읽어 판단한다(버그 335: 돌고 있는 것·하위 작업이 없고 할 일이 남았으면 `reconcile_stalled`로 닫고, 애매하면 `reconcile_confirm_stalled`로 묻는다). 이미 저장된 결과는 유지한다. `session_parked`, `handoff_parked`·`generation_ended` 닫힘은 이 판정에 쓰지 않는다(이전과 같음). 게이트웨이의 메인 교체·완료 처리가 worker에 `close_session`을 보내지 않는다.

OMO 호스트까지 재시작된 경우 파일이 있다는 이유로 실행이 살아 있다고 보지 않는다. 기록된 보고는 회수하되 실행 지속의 근거가 없으면 `unknown`으로 둔다. 이어하기는 지그가 상황을 확인하여 보내는 새 명령이며 자동 재실행 루프가 아니다.

야간 OMO 교체용 busy 판정에는 실행 중인 worker와 미해결 중단도 포함해야 한다. 조회 실패로 상태를 모르면 idle로 간주하지 않는다. 메인이 조용하다는 이유로 OMO 호스트를 재시작하지 않는다.

## 10. 구현 순서와 변경 위치

| 순서 | 변경 | 완료 기준 |
| --- | --- | --- |
| 1 | `test/contract`에서 RPC/확장 계약 증명 | 역할별 도구 등록, worker report 이력 회수, main follow-up 주입, 질문 중계가 실제 고정 버전에서 동작 |
| 2 | `src/store.ts`, `test/unit/work-store.test.ts` | 세 테이블, 중복 키, 명령 순번, cursor/보고 트랜잭션 검증 |
| 3 | 새 `src/work.ts`, `test/unit/work.test.ts` | 전송·ACK·불확실성 해소·재연결 상태 전이 검증. 기존 RPC client를 재사용 |
| 4 | `host/omo-bridge/task-control.ts`, `bridge.ts`, `src/main.ts` | 역할별 도구와 내부 API 연결. toolCallId 기반 중복 방지 및 scope 검사 |
| 5 | `src/hub.ts`, `src/approvals.ts`, `src/main.ts`, `web/app.js`, Android `AppModel.kt` | 결과 발행과 음성 선택, 입력 원인별 복구, 메인 교체 인수, 필수 승인 scope 분리, busy 집계 |
| 6 | `test/e2e`와 운영 문서 | 아래 수용 시나리오 통과 후 기존 버전·커밋·배포 절차 적용 |

새 모듈의 역할은 전달 어댑터다. `TaskScheduler`, 새로운 executor, 작업 DAG 저장, 프로젝트별 자동 우선순위 등은 추가하지 않는다. 서로 다른 저장소는 각자의 cwd로 연다. 같은 저장소에서 충돌 가능한 쓰기는 지그가 같은 작업 세션에 추가 지시하거나 OMO의 격리 기능으로 처리하도록 맡긴다. 게이트웨이가 자동 worktree 병합을 관리하지 않는다.

## 11. 구현 수용 검증

기존 fake-model 계약 harness를 확장한다. 테스트는 실제 이벤트/ACK에 먼저 구독하고 행동을 트리거하며 bounded timeout으로 실패시킨다. 고정 sleep이나 "잠깐 기다린 뒤 맞겠지" 검증을 넣지 않는다.

| 시나리오 | 확인할 사실 |
| --- | --- |
| 10개 작업 접수 중 메인 대화 | 서로 다른 session_path에 연결되고, worker들이 완료되기 전에 메인이 새 질문에 응답한다. 동시 실행 자원 제한은 OMO가 결정한다. |
| 추가 지시 | 기존 worker로 steer, 명령 ID·순번 보존, 다른 작업에 전달되지 않음 |
| 이전 결과가 늦게 도착 | 오래된 command_seq 완료는 최신 지시를 완료로 덮어쓰지 않음 |
| ACK 전 단절 | `unknown`; 같은 작업이 새 세션에서 중복 실행되지 않음 |
| 입력 큐에 있는 지시 | 이력에 아직 없어도 미전달로 판정하거나 재전송하지 않음 |
| 턴만 종료 | `agent_settled`만 받고 작업 완료나 중단 완료로 표시하지 않음 |
| worker report 후 HTTP 단절 | OMO custom entry를 재수집해 결과 1개만 기록 |
| 결과 수신 후 메인 응답 전 재시작 | 미보고 결과를 다시 전달하고 `publish`로 사용자 메시지 1개 저장 |
| 알림 턴 중 호스트 종료 | 오래된 사용자 위임 요청을 재전송하지 않고 미보고 결과만 재주입 |
| 결과 주입과 사용자 입력의 경쟁 | agent_start 이전 입력도 유실되지 않고 중복 wake가 쌓이지 않음 |
| 보고 뒤 모델의 짧은 문장 | 보고 전용 턴의 음성은 지정된 report event를 재생 |
| 불확실 지시 해소 | 양성 증거 또는 명시적 대체로 전달 장벽 해제. 부재를 미실행으로 오인하지 않음 |
| 자원 부족과 parking | 미전달 pending 보존, 같은 명령 재요청 및 동일 경로 재연결 가능 |
| 메인 6시간 교체 | 진행 작업·질문 유지, 새 메인이 목록 조회·추가 지시·결과 보고 가능 |
| 권한/질문 중계 | 작업 ID와 대상 세션이 보존되고 답변이 올바른 worker를 재개 |
| 중단 | 요청 ACK와 정리 완료 구분. 외부/하위 실행이 남으면 cancelled로 허위 표시하지 않음 |
| OMO 호스트 재시작 | 결과 회수와 실행 재개를 구분, 불명확한 작업을 자동 재실행하지 않음 |
| 잘못된 호출 | LAN, Origin, 잘못된 토큰, 타 작업 report, 같은 키의 다른 payload를 거부 |
| 기존 동작 회귀 | 메인 채팅·음성 요약·승인·대화 이력·모델 선택의 기존 테스트 유지 |

구현 시 실행할 검사: 변경 TS 파일 LSP diagnostics, `bun run typecheck`, `bun run test`, `bun run test:contract`, 새 e2e 대상 실행. 컨테이너 빌드와 실제 앱/메인 대화 수동 시나리오까지 통과한 뒤에만 배포한다. 운영 DB가 아닌 임시 DB와 격리된 OMO harness를 사용한다.

설계 문서 자체의 검증은 소스·설치본 타입·기존 테스트와의 대조 및 독립 설계 검토다. 이 문서만으로 위 기능이 구현되거나 10개 실제 작업의 동시 실행이 검증됐다고 주장하지 않는다.

## 12. 구현 전 계약 확인 사항

제품 방향에 대한 추가 결정은 필요 없다. 다음은 사용자에게 떠넘길 질문이 아니라 구현자가 계약 테스트로 확정할 기술 항목이다.

1. worker 역할의 확장 도구가 실제로 로드되고 일반 native task/workflow 사용을 막지 않는지.
2. `send_custom_message`의 idle wake와 busy follow-up, 재접속 시 custom entry 회수 순서.
3. worker 질문의 reconnect replay. 카드 scope 분리는 확인 대기 사항이 아니라 필수 게이트웨이 변경이다.
4. native 하위 작업이 있는 세션에 대한 중단 범위. 지원하지 않는 전역 취소를 가정하지 않을 것.
5. idle prompt의 steer 동작, 입력 큐의 관측 범위, abort 후 큐 잔존 여부.
6. custom entry의 즉시 조회와 디스크 복구, 도구 terminate 힌트, 자원 부족 응답 형식.

계약이 다르면 관련 어댑터만 수정한다. OMO 실행 관리 기능을 게이트웨이에 다시 만드는 것으로 해결하지 않는다.

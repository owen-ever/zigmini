# main 세션 기록 원장(MainEntryLedger) - B

- 브랜치: `fix/main-entry-ledger` (기준 `origin/main` 4bdf1fe)
- worktree: `/Users/janos/Developer/zigmini-gateway-wt/main-entry-ledger-20261001`
- 담당: 구현 OMO. 커밋·병합·운영 반영과 런타임 교체는 지그.
- 상태: 구현 완료. 지그 검토(APPROVE/WATCH) 보완을 반영했다. 커밋과 배포는 지그 쪽에서 한다. 배포 순서는 A 브리지를 먼저, B는 그 다음이다.
- 검증 기록: `.omo/evidence/main-entry-ledger/VERIFICATION.md`

## 1. 목적

게이트웨이가 상태를 대조할 때마다 `get_entries({sessionId})`로 main 세션 기록 전체(약 21.9MB)를 받던 구조를 없앤다. 같은 세션과 작업 상태는 그대로 유지한다.

바꾼 지점(4bdf1fe 기준 `src/hub.ts`):
- `reconcileDecisionMain`(:280)
- `reconcileWorkInput`(:679)
- `reconcileMainUsers`(:770)
- `recoverConversation`/`entriesOfOpenTurn`(:1696, :1706)
- `saveCursor`(:1737)

`entriesOfOpenTurn`과 `saveCursor`는 삭제했다. 정상 경로, 즉 live `message_end`로 소비를 증명하는 경로는 그대로 두었다.

## 2. 계약 전제 (확인한 것)

- 순정 omo 5.0.1(senpi 2026.9.27)과 task7 런타임에서 똑같이 동작하는 것
  - `get_entries { since? }`는 추가 순서상 since보다 엄격하게 뒤의 기록과 `leafId`를 돌려준다.
  - since가 마지막 기록이면 `{entries: [], leafId}`를 돌려준다.
  - 없는 id를 주면 오류 코드가 `Entry not found`로 시작한다.
  - 위 세 가지는 `test/contract/senpi-rpc.contract.test.ts`에서 두 바이너리로 각각 확인했다.
- 기록은 추가만 되고 id는 바뀌지 않는다. 컴팩션은 기록을 하나 더 추가할 뿐이다.
- durable 세션 식별자는 `open_session`의 `state.sessionId`다. 런타임이 이 값을 주지 않으면 `""`로 저장되고, durable 변경은 Entry not found 경로에서만 잡힌다.
- 패치본 기능(`clientInputId`, `queueEpoch`, `resume_queued_input`)은 기존처럼 `state.clientInputIdentity` / `atomicQueuedResume`를 감지했을 때만 쓴다.

## 3. 원칙

1. 증거 저장과 상태 전이를 분리한다. 읽기(ingest)는 `omo_ledger`/`omo_entries`만 쓴다. consume / ack / complete / decision 전이는 기존 경계에서 각 소비자의 generation / run / 세션 / 시한 판정을 거친 뒤에만 일어난다.
2. 시한에 진 호출은 뒤늦게 성공 처리하지 않는다. 그 호출이 띄운 읽기는 커밋 조건을 통과하면 증거로 저장된다. 그 증거는 다음 경계에서 다시 판정할 때만 쓰인다.
3. 증거가 모자라면 unknown이다. 자동 재전송도, 추측으로 완료 처리하는 일도 없다.
4. `since`는 증분 조회이지 분할 조회가 아니다. 부트스트랩이나 오래 밀린 커서는 여전히 큰 응답을 만든다.

## 4. 데이터 모델 (`src/store.ts`)

- `omo_ledger(conv PK, session_path, durable_id, last_entry_id, last_ord, leaf_id, synced_at)`
  - 행이 있다는 것 자체가 그 세션 파일을 전체 조회로 한 번 덮었다는 뜻이다. 별도 coverage 칸은 없다.
- `omo_entries(session_path + entry_id PK, UNIQUE(session_path, ord), parent_id, type, ts, role, stop_reason, custom_type, client_input_id, notification_id, text, data, applied_at)`
  - 모든 기록은 id, parent, type, ts를 저장한다.
  - text는 user와 assistant 메시지만 저장한다.
  - data는 `zgw.native_permission_asked/replied`, `zgw.work_report` custom 기록만 저장한다.
  - tool 결과와 미디어는 저장하지 않는다. user와 assistant 텍스트는 세션 길이만큼 쌓인다.
- 기존 `conversations.omo_cursor`는 읽지도 쓰지도 않는다. 롤백했을 때 구버전이 예전 의미 그대로 쓸 수 있다.

## 5. 읽기 (`hub.ts` `syncLedger` / `readLedger` / `currentLedger`)

- 증분 읽기: 원장 행이 있고 경로와 durable id가 같고 `last_entry_id`가 있으면 `get_entries { since: last_entry_id }`를 보낸다.
  - `appendLedger`는 응답을 순서대로 넣는다. 다시 받은 기록은 INSERT OR IGNORE라서 ord가 바뀌지 않는다.
  - 커서는 응답의 마지막 id다. 빈 응답이면 그대로 둔다. `leaf_id`는 빈 응답이어도 항상 갱신한다.
  - 읽기를 보낸 뒤 커서가 움직였으면 아무것도 쓰지 않는다.
- 전체 읽기(부트스트랩·재구성)는 원장이 없거나, 경로·durable id가 다르거나, Entry not found일 때 한다.
  - 연결 전체에서 동시에 하나만 실행한다.
  - `rebuildLedger`가 해당 세션 행을 지우고 현재 응답만 순서대로 다시 넣는다. 한 트랜잭션이다.
  - `applied_at`은 같은 경로와 같은 durable id이면서 지금도 있는 entry에만 이어진다.
  - get_state로 비교하지 않는다. durable 비교는 `rt.durableId`로 한다.
- 커밋 조건: 요청할 때의 generation, routing handle, durable id, `conv.threadId`가 그대로여야 한다.
  - 하나라도 다르면 `LedgerReadDiscarded`로 reject한다. `currentLedger`는 이것을 null(unknown)로 바꾼다. 예전 행이 최신 읽기 행세를 하지 않는다.
- 기록 하나라도 문자열 id가 없으면 묶음 전체를 저장 전에 거부한다.
- single-flight
  - 호출자는 "자기 마지막 관측(native 이벤트 수 + 연결 상태 변경)보다 뒤에 시작된 읽기"만 공유한다. 실행 중인 읽기가 그보다 오래됐으면 다음 회차를 기다린다(실행 중 1 + 대기 1).
  - native가 이벤트 없이 저장한 기록은 공유된 읽기에서 빠질 수 있다. 그때는 unknown으로 떨어지고 다음 경계에서 보완된다. 잘못된 ACK나 완료는 만들지 않는다.
- 언제 읽는가: 별도의 settled 동기화는 없다. 소비자가 필요할 때만 읽는다.
  - `agent_settled`에서는 decisions가 붙어 있으면 `reconcileDecisionMain`이 읽는다.
  - 대기 중인 사용자 입력이 있으면 `reconcileMainUsers`가 읽는다.

## 6. 소비자 판정

- `reconcileWorkInput`: 현재 원장 경로에 같은 `notification_id`의 `custom_message zgw.work_update`가 있으면 `consumeMainInput`.
- 사용자 입력: native이면 `client_input_id`, 아니면 `text = wire_message`로 찾는다. 찾으면 `consumeMainInput`.
  - 입력이 버려진 분기에 있어도 omo에 도달한 것은 사실이므로 소비로 본다.
- 턴 완료와 놓친 답: `leaf_id`에서 `parent_id`를 따라 입력 entry까지 걷는다(`ledgerPath`).
  - 입력이 활성 경로 위에 있고, 그 뒤 마지막 message가 assistant stop일 때만 완료다.
  - 버려진 분기, 부모 누락, 순환(부모 ord가 자식 이상)이면 unknown이다.
- legacy 턴(입력 기록 없이 `turn.started`만 있는 경우): 지시 시각 -5초 이후에 쓰인 활성 경로 entry 전부를 본다. 중간 사용자 메시지 앞의 답도 포함한다. 기존 타임스탬프 대체 경로와 같은 범위다.
  - 경로가 unknown이면 `session_history_path_unknown` 오류를 낸다. 재전송하지 않는다.
- report 턴: 해당 work_update entry와 그 뒤의 활성 경로.
- `reconcileDecisionMain`
  - user 텍스트 전체를 원장에서 읽어 `reconcileMainDecisionHistory`에 넘긴다.
  - `applied_at IS NULL`인 custom을 ord 순서로 처리한다.
    - work_report: `applyLedgerEntry`가 `recordMainDecisionReport`와 `applied_at`을 한 트랜잭션으로 처리한다. 실패하면 둘 다 롤백되고 다음 경계에서 다시 시도한다. action 이벤트는 커밋한 뒤에 발행한다.
    - 권한 증거: `decisions.recordNativePermissionEvidence`(멱등 저장만, 발행 없음)와 `applied_at`을 한 트랜잭션으로 처리한다.
  - 그 다음 매번 트랜잭션 밖에서 `decisions.reconcileNativePermissions`(unknown 바인딩 대조 + refresh)를 실행한다.

## 7. 테스트

- `test/unit/ledger.test.ts`
  - store: since 순서, 중복 ord 유지, 빈 응답의 leaf 갱신, 오래된 커서·다른 세션 응답 거부, 재구성과 applied 유지 조건, 전이 원자성, 경로 누락·순환·분기
  - Hub
    - 읽기 공유와 증분 전환
    - 커서 유실 재구성
    - 연결이 바뀐 뒤 늦은 응답 폐기
    - 늦은 ingest가 혼자서는 소비를 만들지 않음
    - recover와 queued reconcile 모두 버려진 분기에서는 완료하지 않음(활성 경로 대조군 포함)
    - 부모 사슬 누락
    - legacy 시각 하한과 중간 사용자 메시지 앞의 답 복구
    - id 없는 기록이 묶음 전체를 롤백
    - main work_report 실패 시 미적용과 재시도, 커밋 후 발행, 이후 경계에서 중복 발행 없음
- `test/unit/decisions.test.ts`: 권한 증거를 저장한 뒤 나중에 생긴 decision이 바인딩됨
- `test/contract/senpi-rpc.contract.test.ts`: 순정 5.0.1과 task7에서 since, 빈 tail, Entry not found 확인

## 8. 남는 한계

- 부트스트랩, 오래 밀린 커서, 큰 tool 출력이 있는 실행은 여전히 큰 응답이 될 수 있다. 브리지 A가 필요하다.
- 재구성 읽기에는 시한이 없다. 걸린 전체 읽기 하나가 다른 대화의 부트스트랩을 연결이 끊길 때까지 막을 수 있다. 그동안 소비자는 30초 race로 unknown이 된다.
- omo 쪽에서는 컴팩션 이후 `get_entries`가 호출마다 세션 파일 전체를 다시 읽는다. 게이트웨이에서는 줄일 수 없다.

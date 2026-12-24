# 버그 767 재현: 지시 하나를 끝낸 보고가 작업 전체를 닫음

기준은 커밋 `a12e735cc`, 엔진 OMO 5.1.188 / senpi 2026.12.23-4입니다. 시험은 `test/unit/work-instruction-done.guards.ts`이고, 출력은 `before.txt`입니다.
실제 Store, WorkRouter, WorkWatcher를 썼습니다. 엔진 쪽만 가짜입니다. 형 검사(`tsc --noEmit`)는 종료 코드 0입니다.

## 1. 판정

| 증상 | 판정 | 시험 | before.txt |
| --- | --- | --- | --- |
| (a) 1단계 보고가 작업을 「완료」로 만듦 | REPRODUCED | (a) | 36행, 51행 |
| (b) 같은 보고가 선택 질문을 닫음 | REPRODUCED | (b) | 59행, 78행 |
| (c) 대기 중인 작업이 머지 예고를 받거나 스스로 깨면 `unknown`이 됨 | REPRODUCED | (c1), (c2) | 88행, 103행 / 112행, 127행 |
| (d) 세션이 닫히면 `unknown`이 됨 | REPRODUCED | (d1) | 136행, 151행 |
| (d) 엔진 연결이 끊겼다 돌아와도 `unknown`으로 남음 | REPRODUCED | (d2) | 161행, 176행 |

- (c)와 (d)에서 깨지는 것은 **저장된 상태**입니다. 게이트웨이가 엔진을 읽은 뒤의 카드는 「대기 중」이었습니다(`CARD` 줄의 `connected=waiting`). 확인됨(재현)
- 저장된 상태는 엔진을 읽기 전의 카드에 그대로 나옵니다(`after_restart=unknown`). main의 작업 목록과 대화의 활동 표시도 저장된 상태를 읽습니다. 확인됨(재현: 카드), 확인됨(코드: `src/work.ts:323`, `src/hub.ts:1527`, `:2328`)
- `(kept)` 시험 3개는 지금 통과합니다. 고친 뒤에도 통과해야 합니다.

## 2. 일어나는 순서

- (a), (b): 시작 지시 → 턴 시작 → `completed` 보고 → `completed`. 선택 질문은 `closed/work_completed`가 됩니다.
- (c1): `waiting` → 예고 저장 `submitted` → 턴 시작 `running` → 턴 끝 `unknown/runtime_not_running`(79행).
- (c2): `waiting` → 턴 시작 `running` → 턴 끝 `unknown/runtime_not_running`.
- (d1): `waiting` → `session_closed` → `unknown/session_closed`. (d2): `waiting` → 연결 끊김 → `unknown/omo_disconnected` → 다시 연결해도 그대로입니다.

## 3. 원인

1. `src/store.ts:4549`가 보고 종류 `completed`를 작업 상태 `completed`로 옮깁니다. 지시 완료를 뜻하는 값이 없습니다. 확인됨(재현)
2. `src/store.ts:4579-4584`는 상태가 끝남으로 바뀔 때 남은 선택 질문을 닫습니다. 1번의 결과입니다. 확인됨(재현)
3. `src/store.ts:4416`은 모든 `instruct`에 `submitted`를 쓰고 이유를 지웁니다. 머지 예고도 `instruct`입니다. **버그 본문에 없는 원인입니다.** 확인됨(재현)
4. `src/work.ts:1610`이 `running`을 쓰고, `:1477-1478`이 보고 없는 턴 끝에 `unknown`을 씁니다. 앞서 한 대기 보고를 보지 않습니다. 확인됨(재현)
5. `src/work.ts:1620`(세션 닫힘)과 `:1671`(연결 끊김)이 `unknown`을 씁니다. `Store.observeWork`(`src/store.ts:3937`)는 끝난 작업만 거릅니다. 확인됨(재현)

## 4. 엔진 5.1.188의 영향

없습니다. 원인 줄은 2026-09-30에 들어왔고 모두 게이트웨이 코드입니다. 1671행의 입력 대기 예외만 2026-12-22에 붙었습니다. 확인됨(코드, git 기록)

## 5. 보고 종류와 작업 상태를 읽고 쓰는 곳

| 곳 | 하는 일 | 고칠 것 |
| --- | --- | --- |
| `host/omo-bridge/task-control.ts:55`, `:288`, `:386-413` | 보고 도구의 모양, 작업 지시문, 보고 기록 | `scope` 추가, 글 수정 |
| `src/work.ts:40`, `:1286-1310` `report` | 보고 확인, 저장, 끝난 작업의 머지 차례 정리 | `scope` 해석 |
| `src/work.ts:206` `staleTerminalReport`, `:216` `REPORT_RULE` | 오래된 끝 보고 안내, 지시와 함께 가는 규칙 | 글, 결과 안내 |
| `src/work.ts:430` `finished`, `:848` `goesOn`, `:953` `sendNotice` | 끝난 작업 판단, 이어 갈 작업, 예고 대상 | 그대로 |
| `src/work.ts:1470-1480`, `:1608-1632`, `:1664-1671` | 엔진 관찰로 상태 변경 | 대기 유지 |
| `src/store.ts:214`, `:808`, `:821` | 종류와 상태의 형, DB 제약 | 그대로 |
| `src/store.ts:3933` `observeWork`, `:4407` `insertWorkCommand` | 상태 쓰기 | 대기 유지 |
| `src/store.ts:4499-4592` `recordWorkUpdate` | 종류를 상태로, 질문 닫기 | 입력 대기 보호 |
| `src/store.ts:347` `occurrenceOpen`, `src/schedule/runs.ts:357` | 끝나지 않은 예약 작업이 다음 실행을 막고 시간 한도에 취소됨 | 6절 |
| `src/work-watch.ts:532` `stallJudge`, `:598` `reportVerdict`, `:606` `longWait`, `:616` `mergeJudge`, `:677`, `:793-801` | 멈춤과 대기 판정 | 카드 표시만 |
| `src/work-watch.ts:836` `STATUS_REQUEST_INSTRUCTIONS` | 상태를 묻는 글 | 글 |
| `src/work-status.ts:36`, `:164`, `:185`, `:312` | 카드 자료, 지울 수 있는 상태, 자리 6개 | `waitingFor` 값 추가 |
| `src/housekeeping/reconcile/work.ts:55`, `:107-133` | 보고 없는 작업 정리. `reported`를 봄 | 그대로 |
| `src/protocol.ts` | 작업 상태나 보고 종류의 형이 없음. 형은 `src/work-status.ts:16`에 있음 | 없음 |
| `src/hub.ts:2369` `injectWorkUpdates`, `:2325` `workSummary` | main을 깨우고 보고를 전함 | 표시와 안내 |
| `src/omo-check-policy.ts:14` | 엔진 점검 작업의 보고를 거름 | `scope: work` 지시 |
| `src/merge/queue.ts:198` `prune`, `src/housekeeping/collectors/worktree.ts:207` | 끝난 작업의 차례와 폴더 정리 | 그대로 |
| `web/workstatus.js:51`, `:177`, `:323`, `web/i18n/workstatus.js` | 카드 글, 지우기 | 새 글 |
| `android/core/.../WorkStatus.kt:195`, `android/app/.../WorkStatus.kt:148-158` | 같은 일(앱) | 새 글 |

## 6. 권장 설계

**두 보고를 가르는 법.** 도구에 `scope: "instruction" | "work"`를 더하고, `completed`에는 꼭 쓰게 합니다. 「작업 완료」는 `completed`와 `scope: "work"`일 때뿐입니다.
- 이전 엔진 세션은 `scope` 없이 `completed`를 보냅니다. 게이트웨이는 이를 「지시 완료」로 받습니다. 남은 일이 있는 작업을 닫지 않는 쪽이 안전합니다. 시험 (a)와 (b)가 이 경우입니다.
- 예약 실행 작업은 뒤에 올 지시가 없습니다. 그래서 `scope`가 없는 `completed`를 「작업 완료」로 받습니다. 그러지 않으면 다음 실행이 막히고, 시간 한도에 취소됩니다.

**저장.** 「지시 완료」는 종류 `waiting`과 details의 `instruction_done` 표시로 저장합니다. DB 제약이 `waiting`을 이미 허용하므로 **저장 형식 단계는 필요 없습니다.**
- 주의: 업데이트 전에 `completed`로 저장한 보고를 다시 읽을 수 있습니다. 새 규칙으로 바꾸면 `report_conflict`가 나고 복구가 멈춥니다(`src/store.ts:4507`, `src/work.ts:1462`). `WorkRouter.report`는 이미 저장한 보고의 종류를 그대로 써야 합니다. 확인됨(코드)
- 답이 필요한 질문이 열려 있으면 「지시 완료」 뒤에도 `waiting_input`으로 둡니다.

**main에 알리기.** `waiting` 보고는 지금도 main을 깨웁니다(`src/store.ts:4492`). 그 글에 「지시 완료, 작업은 열려 있음」 표시와 할 일을 더합니다. 할 일은 다음 지시 보내기 또는 작업 닫기입니다.

**목표를 이뤘지만 작업이 말하지 않을 때.** 카드는 「대기 중」으로 남습니다. 시간으로 닫지 않습니다. main에 작업을 「완료」로 닫는 동작을 하나 줍니다(`zgw_work_*`, `src/agent/tool-catalog.ts`에도 등록). 이 동작은 `recordWorkUpdate`와 같은 검사(필수 질문, 미확인 지시)를 거칩니다.
- 이 동작이 없으면 끝난 작업이 카드 자리, 머지 차례, 작업 폴더를 계속 잡습니다. 취소로만 닫을 수 있어서 기록도 틀립니다.

**이전 앱과 열린 웹.** 상태는 `waiting`으로 보내고 `waitingFor: "instruction"`을 더합니다. 이전 웹과 앱은 `children`만 읽으므로 「대기 중」으로 보입니다. 새 화면은 다음 지시를 기다린다고 씁니다. 확인됨(코드)

**대기를 지키는 규칙.** 서 있는 대기는 보고가 필요한 마지막 지시에 대한 최신 보고가 `waiting`인 경우입니다.
1. `insertWorkCommand`: 게이트웨이 예고(`isGatewayNotice`)는 상태와 이유를 바꾸지 않습니다. 보고가 필요 없는 main의 지시는 지금처럼 둡니다.
2. `readEvidence`(`src/work.ts:1477`): 턴이 정상으로 끝났고 서 있는 대기가 있으면 `unknown` 대신 `waiting`으로 돌립니다.
3. `session_closed`와 `omo_disconnected`: 저장된 상태가 **그때 `waiting`이면** 그대로 둡니다. `running`이면 지금처럼 `unknown`입니다. 턴이 잘린 것이기 때문입니다.
4. `ack_timeout`, `prompt_receipt_unknown`, `interrupt_unconfirmed`는 지금처럼 `unknown`입니다.

**멈춘 작업 찾기.** 버그 765의 판정은 `progress` 보고를 봅니다. 이 길은 바꾸지 않습니다. 「지시 완료」 뒤 엔진에 배경 작업이 남아 조용하면 150분 알림(`stall_outside_slot`)이 그대로 갑니다. 모델 오류 판정도 보고보다 먼저 봅니다. 지금은 `completed` 뒤에 아무 판정도 하지 않으므로 더 약해지지 않습니다. 확인됨(코드)

**버린 대안**
- 새 종류 `instruction_done`: DB 제약 때문에 표를 다시 만들고 저장 형식을 올려야 합니다. 이전 버전으로 되돌리기도 어렵습니다.
- 지시문의 글만 고치기: 모델이 잘못 고르면 작업이 다시 닫힙니다. 이전 세션도 막지 못합니다.
- `scope` 없는 `completed`를 「작업 완료」로 받기: 이전 세션에서 같은 버그가 남습니다.
- `observeWork`가 `waiting`을 늘 지키게 하기: 새 지시 뒤에 멈춘 작업과 턴이 잘린 작업이 숨습니다.
- 카드만 고치기: main의 목록과 저장된 상태가 계속 틀립니다.

**함께 고칠 시험.** `completed`를 라우터로 보내는 시험은 `scope: "work"`를 써야 합니다. 후보는 24개 파일입니다(두 낱말로 찾은 수라 더 적을 수 있음). 새 시험의 `MUTATION_REGIONS`와 `test/mutation/work-instruction-done.test.ts`는 고친 줄이 생긴 뒤 넣습니다.

## 7. 작업 7a5c98a4와 겹침

- 그 작업의 `src/hub.ts` 두 곳(2605-2620, 3827 무렵)과 엔진 파일은 고치지 않습니다.
- 같은 파일 `src/hub.ts`의 다른 함수 `injectWorkUpdates`와 `workSummary`(2325-2400)를 고칩니다. 머지 때 줄이 밀릴 수 있습니다.

## 8. 확인하지 못한 것

- 실제 작업 633adf63과 bbd9b2eb의 기록은 읽지 않았습니다. 운영 자료는 볼 수 없습니다.
- 실제 엔진으로는 돌리지 않았습니다. 엔진이 언제 어떤 이유로 대기 중인 세션을 닫는지는 재지 않았습니다. 시험은 `reason: "released"`를 썼습니다.
- 업데이트 뒤 다시 열린 세션이 새 도구 모양을 바로 받는다는 것은 추정입니다. 받지 못해도 「지시 완료」로 처리하므로 작업은 닫히지 않습니다.
- 권장 설계는 코드로 시험하지 않았습니다.

## 9. 만든 것

6절의 설계대로 만들었습니다. 실행 결과는 `after.txt`와 `mutation.txt`에 있습니다.

- **보고:** 보고 도구는 `scope`가 없는 `completed`를 거절하고 고르는 법을 알려 줍니다. `scope: "work"`만 작업을 끝냅니다. 라우터는 `scope`가 없는 보고를 지시 완료로 받습니다. 예약 실행 작업과 엔진 점검 작업은 뒤에 올 지시가 없으므로 작업 완료로 받습니다.
- **저장:** 지시 완료는 종류 `waiting`과 details의 `instruction_done: true`입니다. 저장 형식은 바뀌지 않습니다. 이미 `completed`로 저장된 보고는 종류를 지킵니다.
- **닫기:** main의 `zgw_work_close`가 목표를 이룬 작업을 완료로 닫습니다. 필수 질문, 수신이 확인되지 않은 지시, 도는 턴, 보고 없는 마지막 지시가 있으면 거절합니다. 뒤의 두 경우는 `work_still_running`이고, 보고를 기다리거나 취소하라고 알려 줍니다.
- **대기:** `Store.standingWait`가 서 있는 대기를 정합니다. 예고, 정상으로 끝난 턴, 닫힌 세션, 끊긴 연결이 그 대기를 지우지 않습니다.
- **카드:** `waiting`과 `waitingFor: "instruction"`입니다. 엔진을 읽기 전에도 같습니다.

### 6절과 다른 점

1. 규칙 1(예고)은 저장된 상태가 `waiting`이나 `waiting_input`일 때만 적용합니다. 모든 작업에 적용하면 버그 672의 시험이 깨집니다. 멈춘 작업에 온 예고의 수신을 모른 채 연결이 끊기면, 알림이 10분 늦어졌습니다.
2. 규칙 2(정상으로 끝난 턴)는 마지막 모델 답이 오류나 중단이면 적용하지 않습니다.
3. 엔진 점검 작업도 예약 실행처럼 다룹니다. `zgw_work_close`는 일하는 작업을 거절합니다. 둘 다 조정자의 검토에서 나왔습니다.

### 바꾼 기존 시험

- `reconcile-work.guards.ts`의 stall-567: 기대값 하나가 `unknown`에서 `waiting`으로 바뀌었습니다. 이 작업은 대기를 보고한 뒤 보고가 필요 없는 지시를 받고 정상으로 멈춥니다. 버그 767이 말한 바로 그 경우입니다. 알림이 가지 않는다는 확인은 그대로입니다.
- 라우터나 보고 도구로 `completed`를 보내는 시험과 가짜 모델은 `scope: "work"`를 씁니다. 뮤테이션 기준 줄 두 개는 바뀐 코드에 맞췄습니다.

### 새 도구를 등록한 곳

`zgw_work_retitle`이 나오는 곳을 모두 보았습니다. `task-control.ts`(도구의 모양과 main 도구 목록), `work.ts`(요청의 형, HTTP 경로의 목록, 처리), `docs/task-routing-design.md`에 넣었습니다.
- `src/agent/tool-catalog.ts`: 넣지 않았습니다. 이 목록은 등록 에이전트가 만나는 도구를 분류합니다. main 전용 `zgw_work_*` 도구는 하나도 없고, 없는 도구는 기본으로 거절됩니다. 권한과 이름표도 이 목록에서 나오므로 더할 것이 없습니다.
- `src/main.ts`의 `onRetitled`: 필요 없습니다. 닫기는 이미 있는 `onUpdate`와 `onWorkEnded`를 씁니다.
- `assets/agent`: 완료의 뜻을 말하는 글이 없습니다.

### 확인하지 못한 것

- 실제 모델이 `scope`를 바르게 고르는지는 재지 않았습니다. 계약 시험은 가짜 모델을 씁니다.
- `zgw_work_close`는 실제 엔진으로 돌리지 않았습니다. 실제 저장소와 라우터, 가짜 엔진으로 확인했습니다.
- 전체 시험(`test:all`)은 조정자가 돌립니다.

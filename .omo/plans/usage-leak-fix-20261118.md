# 사용량 누락·낭비 15건 수정 계획 (작업 90f218a9)

- 근거: `.omo/evidence/usage-leak-audit-20261118/report.md` (main 체크아웃 b0f7f6ba 기준). 이 계획은 origin/dev `ffd751c7`로 다시 대조했습니다. 줄 번호는 dev 기준입니다.
- 브랜치: `fix/usage-leak-20261118`, worktree `~/Developer/zigmini-gateway-wt/usage-leak-90f218a9`.
- dev 머지는 전체 완료 뒤 한 번만 합니다. `docs/patch-notes-next.md`는 작업 e21bf47b가 dev에 들어간 뒤 최신 dev를 합쳐서 고칩니다. 그 전에는 고치지 않습니다.
- 엔진 쪽 항목은 기존 OMO 패치 체인(`host/omo-check/patches`, `src/engine/install.ts`)으로만 고칩니다. 설치본은 고치지 않습니다. 앞으로 지그미니 엔진으로 교체할 예정이므로, 엔진 원인이 확인되지 않거나 교체 결정이 필요한 항목은 구현하지 않고 근거와 함께 보고합니다.

## 대조 결과 (dev ffd751c7)

| 번호 | dev 위치 | 바뀐 점 |
|---|---|---|
| 1, 2 | `src/work.ts:319-325` (list) | 없음. 생략 = all, decisions 전체 |
| 4 | `src/work.ts:344-349` (get) | 없음 |
| 5 | `src/work.ts:295-298` (report 응답) | 없음 |
| 6 | `src/hub.ts:1634` (알림 지시문) | 없음 |
| 14 | `src/work.ts:472-475` | 없음 |
| 15 | `src/work.ts:861` (stop 주석) | 없음 |
| 도구 스키마 | `host/omo-bridge/task-control.ts:39-40` | list는 filter all/active만, get은 work_id만 |

## 원인 정리 (확인됨: 코드)

- 응답 크기에 상한이 없습니다. `listWorks`, `allDecisions(scope)`, `listWorkCommands`, `listWorkUpdates`는 모두 전체 행을 돌려주고, 라우터는 그대로 붙입니다.
- `decisions`는 상태와 관계없이 과거 질문을 모두 담습니다. main과 작업자가 쓰는 결정 ID는 아직 열린 결정(교체·답변 대상)뿐입니다. 닫힌 결정은 쓸모가 없습니다.
- 작업 알림 지시문은 `zgw_work_list`를 읽으라고 하지만, 미보고 갱신만 읽는 좁은 방법이 없습니다.
- 큰 응답이 맥락을 채워 자동 요약을 부르고(3), 요약 직후 같은 지시로 또 큰 목록을 읽어 요약이 반복됩니다.

## 설계 결정 (모두 확정)

보낼 결정(이 계획의 "보낼 결정"은 모두 이 규칙 하나를 뜻함):
- 열린 결정(`pending`, `submitted`, `needs_review`) 중 오래된 것부터 10건. 남은 열린 결정 수는 `decisions_remaining`.
- 교체 후보: 열린 결정 중 마지막 조작이 recheck 또는 request_permission인 것(교체를 기다리는 결정)이 있을 때만, 그중 가장 오래된 것과 같거나 늦게 만든, 열리지 않은, 교체되지 않은, legacy가 아닌 결정의 최신 10건.
- 이유: 교체 보고는 마지막 조작이 recheck·request_permission인 결정만 받고(`src/store.ts:4008-4013`), 대상은 그보다 새 결정이며 이미 답한(delivered) 결정도 될 수 있습니다(`src/store.ts:4040-4060`, `test/fixtures/fake-model.ts:73-85`). 열린 결정만 보내면 교체 경로가 깨지고, "가장 오래된 열린 결정 이후 전부"로 하면 세션 교대 뒤 남은 질문 하나 때문에 수백 건이 다시 붙습니다(계획 재검토 지적 2). 그래서 기준점은 교체를 기다리는 결정으로 잡고, 두 묶음 모두 10건으로 자릅니다.

### 항목 1·2·6: `zgw_work_list`

- filter 값: `active`(기본), `unreported`, `all`. 생략은 `active`입니다(지금은 all). 그 밖의 값은 `invalid_filter` 400 그대로.
- 작업 행은 `workSummary`와 같은 짧은 필드(id, title, status, status_reason, latest_command_seq, updated_at)만 보냅니다. goal·payload 같은 긴 필드는 `zgw_work_get`으로 봅니다.
- `active`: 끝나지 않은 작업 전부(짧은 행) + 미보고 갱신 + 보낼 결정.
- `unreported`: 작업 행 없음. 미보고 갱신 + 보낼 결정만. 작업 알림 경로가 쓰는 좁은 읽기입니다.
- `all`: 작업을 최신순으로 페이지에 나눕니다. `limit` 기본 20, 최대 50. `cursor`(이전 응답의 `next_cursor`, 작업 ID)를 받습니다. `total`, `next_cursor`를 함께 보냅니다. 미보고 갱신과 결정은 보내지 않습니다.
- 미보고 갱신은 한 번에 오래된 것부터 최대 20건. 남은 수는 `unreported_remaining`으로 알립니다. 발행하면 다음 호출에서 나머지가 옵니다.
- 알림 지시문(`src/hub.ts:1634`): "Read them with zgw_work_list filter unreported ..."로 바꿉니다. 알림 본문에 이미 있는 작업 요약과 갱신 요약은 그대로 둡니다.

- 알림 한 번도 같은 상한을 씁니다(계획 검토 지적 1 반영). `src/hub.ts` injectWorkUpdates는 아직 알리지 않은 미보고 갱신 중 오래된 20건만 알림에 담고 `rt.notified`에 넣습니다. 나머지는 `rt.notified`에 들어가지 않으므로, 턴이 끝난 뒤 기존 `notifyWorkUpdates`가 main을 다시 깨웁니다. 그래서 발행 뒤 `terminate: true`로 턴이 끝나도 남은 갱신이 빠지지 않습니다.
  - 근거: 첫 publish가 terminate를 돌려줌(`src/work.ts` publish, 계약 시험 `work-routing.contract.test.ts:434`), 재알림 조건은 `rt.notified`에 없는 갱신(`src/hub.ts:1587`).
  - 시험: 미보고 24건 → 첫 알림 20건, 발행과 턴 종료 뒤 둘째 알림 4건, 모두 발행되어 미보고 0건.

### 항목 4: `zgw_work_get`

- 새 인자 `limit`(기본 20, 최대 100), `before`(update ID 커서), `include_observations`(기본 false).
- commands는 최신 `limit`건, updates는 관찰(observation)을 빼고 최신 `limit`건을 시간순으로 보냅니다. `commands_total`, `updates_total`, `next_before`를 붙입니다.
- reconcile 동작은 바꾸지 않습니다.

### 항목 5: 작업 보고 응답

- `decisions`를 그 작업 범위의 보낼 결정으로 줄입니다. 주석이 말하는 목적(교체 보고용 ID)은 이 규칙으로 유지됩니다.

### 항목 3: 요약 반복

- 1·2·4·6이 원인입니다(확인됨: 10회 모두 직전 호출이 list all). 별도 코드 변경 없이 실제 재현 측정으로 확인합니다.

### 항목 7: 요약 실패 뒤 같은 입력 재시도

- 조사 단계에서 `src/hub.ts`의 compaction_failed 처리(실패 횟수, 새 세션)를 읽어 재시도 주체를 확정합니다. 게이트웨이가 같은 입력으로 다시 요청하면 고칩니다(실패 뒤 같은 맥락으로 재요약하지 않고 바로 세션 교대). 엔진이 재시도하면 엔진 항목으로 분류합니다.

### 항목 8·10·11·12·13: 엔진

- 조사 하위 작업이 엔진 5.1.51 소스에서 위치를 확인하고, 기존 패치 체인에 넣을 수 있는지 판정합니다. 원인이 확인되고 패치가 작고 시험 가능할 때만 구현합니다. 그 밖에는 보류하고 근거(파일:행)를 보고합니다. 지그미니 엔진 교체 예정을 판단 근거에 넣습니다.

### 항목 9: 호출별 사용량 기록

- 새 기록 저장소와 화면이 필요한 새 기능입니다. 이 작업 규칙(새 UI·설정 금지)에 맞지 않으므로 보류하고, 필요한 범위를 보고합니다. 결정이 필요하면 main 경유로 질문합니다.

### 항목 14·15: 취소·정지 뒤 실행

- 14: interrupt 취소의 `cleanupConfirmed: false`는 설계상 "작업자 정리 보고 전까지 취소 아님"을 뜻합니다(시험 `interrupt ACK and settled do not claim cancellation`). 조사 단계에서 실제로 남은 실행(cf642e05)이 있는지 확인하고, 남는 경로가 코드로 확인될 때만 고칩니다.
- 15: `stop()` 주석이 업데이트 연속성을 위한 의도임을 밝힙니다. 낭비 근거가 없으면 보류합니다.

## 영향받는 사용자와 이상 상태

| 사용자 | 이상 상태(성공 기준) | 할 일 | QA |
|---|---|---|---|
| main 에이전트 세션 | 결정이 쌓인 상태(교체 대기 결정 1건 뒤 수백 건)에서도 list(생략·active·unreported) 60,000자 미만, list all 한 페이지 20,000자 미만, get 60,000자 미만. dev는 같은 데이터에서 수십만 자 이상 | A1 | 단위 크기 시험, 격리 실측(SIZE 줄, 수정 전후) |
| main 에이전트 세션 | 작업 알림 1회 처리에 읽는 응답이 위 상한 안. 알림 경로가 list all을 부르지 않음 | A1 | 알림 지시문이 filter unreported를 말함, 격리 실측 |
| main 채팅에서 결과를 받는 사람 | 미보고 갱신이 20건을 넘어도 빠짐없이 발행됨(미보고 0건으로 끝남) | A1 | 단위 시험(24건 → 20 + 4), 격리 실측의 알림 뒤 미보고 수 |
| 작업자 | 보고 응답에 교체에 쓸 결정 ID(보낼 결정 규칙)가 계속 옴 | A1 | 단위 시험(보고 응답), test:all 밖의 `bun test ./test/runtime/task7-gateway.test.ts`를 C 단계에서 따로 실행(수정 전 dev와 결과 비교) |
| main 에이전트 세션 | 교체 보고에 쓸 delivered 권한 결정을 list에서 계속 찾음 | A1 | 단위 시험 "main still finds the newer delivered permission…"(request_permission 대기 뒤 delivered 권한 결정이 list active·unreported에 옴)과 감시 `a-request-permission-wait-keeps-the-newer-delivered-permission`. main 경로를 끝에서 끝까지 도는 자동 시험은 없음(최종 보고에 밝힘) |
| 운영자(사용량 부담) | 7~15번이 각각 고침 또는 보류(파일:행)로 판정됨 | A2, B1 | 최종 보고 표 |
| 운영자 | 취소된 작업은 하위 작업 수가 0으로 확인될 때만 닫힘 | B1(14) | 단위 시험, 뮤테이션 감시 |

- compaction 기준: fake model은 실제 토큰 수를 내지 않으므로 dev에서도 compaction이 나지 않을 수 있습니다. 그래서 compaction 반복은 응답 크기로 판정합니다. 사건 세션의 compaction 직전 토큰은 약 31만이고 list all 한 번이 약 108만 자(약 27만 토큰)였습니다. 수정 뒤 알림 경로의 응답이 60,000자(약 1.5만 토큰) 미만이면, 한 번의 알림 처리가 요약 한도를 넘길 수 없습니다.

## A2 조사 결과 반영 (2026-11-18)

- 7: 게이트웨이가 고칠 수 있으나 2026-10-29 운영자 결정("연속 2회")을 바꾸는 일이라 확인함 질문을 올렸습니다. 답이 오기 전까지 7번만 멈춥니다.
- 12: main에서 goal 도구를 막을지는 운영자 결정이라 같은 질문에 넣었습니다. 답이 오기 전까지 12번만 멈춥니다.
- 14: `src/work-watch.ts` 판정이 하위 작업 수를 모를 때 0으로 세어 취소된 작업을 닫습니다. `src/work.ts:67` 규칙("모름은 닫기를 허용하지 않음")과 어긋나므로 고칩니다. 운영 엔진 5.1.51은 `omo.task.list`를 지원하므로(`omo-ai/plugin/extensions/omo-task.js`) 연결 때 하위 작업 수가 채워집니다.
- 8, 13, 15: 보류. 10, 11: 엔진 패치로 작게 고칠 수 있지만 게이트웨이가 엔진 사용량을 읽는 곳이 없어 효과가 없으므로 보류(9와 함께 지그미니 엔진 교체 때 다룸).

## 하위 작업과 단계 (mass-ulw)

| 단계 | 하위 작업 | 파일 | 병렬 |
|---|---|---|---|
| A | A1 게이트웨이 응답 상한(1·2·4·5·6) TDD 구현 | `src/work.ts`, `host/omo-bridge/task-control.ts`, `src/hub.ts`(알림 지시문과 알림 20건 상한), 시험 | A2와 병렬 |
| A | A2 조사: 7·8·10·11·12·13·14·15 원인 위치 확정 | 읽기만 | A1과 병렬 |
| B | B1 A2에서 고칠 수 있다고 판정한 항목만 구현 | 판정에 따름. `src/hub.ts`는 A1 뒤 순서대로 | 순서대로 |
| C | 격리 게이트웨이 실측, test:all, 뮤테이션, 보안검사 | - | - |
| D | e21bf47b dev 반영 확인 뒤 최신 dev 머지, 노트 상태 갱신, CHANGELOG, dev 머지 | 노트, CHANGELOG | - |

## 시험

- TDD: 각 항목 시험을 먼저 쓰고 dev 코드에서 실패를 확인합니다.
  - 단위(`test/unit/work.test.ts`에 추가): list 기본=active, unreported는 작업 행 없음, all 페이지·커서·total, 보낼 결정 규칙(교체 대기 없으면 열린 결정만, 교체 대기 뒤 후보, 두 묶음 10건 상한과 decisions_remaining), 미보고 20건 상한과 remaining, get limit·before·관찰 제외·total, report 응답의 보낼 결정, 알림 지시문이 filter unreported를 말함.
  - 크기 시험: 작업 500건(끝나지 않은 것 약 10건)·교체를 기다리는 열린 결정 1건 뒤에 닫힌 결정 300건·갱신 600건을 만든 저장소에서 각 응답 JSON 길이가 상한(list active/unreported 60,000자, all 한 페이지 20,000자, get 60,000자) 이하.
- 뮤테이션 감시: 새 시험의 20% 이상을 `test/unit/work-bounds.guards.ts` 감시로 지정하고 `test/mutation/work-bounds.test.ts`로 돌립니다. 대상 영역은 list·get·report 응답을 만드는 줄입니다. 새 무작위 시드, 생존 변이 0. 증거 `.omo/evidence/usage-leak-90f218a9/`.
- 기존 계약 시험(`test/contract/work-routing.contract.test.ts`)은 filter all을 씁니다. 동작 계약이 그대로인지 함께 돌립니다.

## 실제 재현 검증

- 격리 홈·격리 포트 게이트웨이(fake model)에서 작업 수백 건, 닫힌 결정 수백 건, 갱신 수백 건을 만듭니다.
- 수정 전(dev)과 수정 후 트리에서 같은 데이터로 list(active, 생략, all), get, 작업 알림 경로의 list unreported 응답 크기를 숫자로 기록합니다.
- 요약 반복: fake model의 usage는 고정값이라 쓰지 않습니다. 위 "영향받는 사용자와 이상 상태" 절의 "compaction 기준"대로 응답 크기로 판정합니다.
- 끝나면 게이트웨이·브리지·엔진 프로세스를 끄고 임시 폴더를 휴지통으로 옮깁니다.

## 완료 기준

- 1·2·4·5·6 구현, 시험 통과, 뮤테이션 생존 0, 실측 전후 숫자 기록.
- 3은 실측으로 확인.
- 7~15는 고침 또는 보류(근거 파일:행)로 판정.
- 최신 dev를 합친 트리에서 `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` 통과(기존 알려진 실패는 깨끗한 dev에서 같은지 확인), 보안검사 종료 코드 0.
- CHANGELOG Unreleased 기록, 노트 상태 갱신(e21bf47b 반영 뒤), dev 머지 1회와 push.

## 하지 않을 것

- 운영 DB 열기, 운영 게이트웨이 변경 API, 운영 업데이트·PR·npm 발행·버전 변경.
- 엔진 설치본 직접 수정, 새 사용자 설정·UI.
- 작업 2db2011d, e21bf47b 건드리기.

## C 단계 기록 (2026-11-18)

- `test/runtime/task7-gateway.test.ts`: 3개 중 2개 통과, "real worker expires an unanswered permission…" 1개가 `inbox_event_timeout`으로 실패. 깨끗한 origin/dev(ffd751c7)에서도 같은 시험이 같은 오류로 실패하므로 이 작업이 만든 실패가 아닙니다(runtime-task7.log, runtime-task7-dev.log).

## D 단계 진입 조건 (4차 검토 반영)

- 7·12번 답이 D 진입 전에 오지 않으면, 두 항목은 "보류(운영자 답 대기)"로 판정하고 D를 진행합니다. 답이 나중에 오면 별도 작업으로 고칩니다.
- 60,000자는 건수 상한(결정 20건, 갱신 20건)에서 나온 목표이고 글자 수를 직접 막지 않습니다. 사건 평균 크기로 모두 차면 약 8만 자가 될 수 있습니다(추정). 최종 보고에 "항상 6만 자 미만"이라고 쓰지 않습니다.
- "미보고 20건 초과도 빠짐없이 발행" 행은 단위 시험으로 확인했고, 격리 실측은 하지 않았습니다. 최종 보고에 밝힙니다.

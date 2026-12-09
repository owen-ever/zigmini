# 작업 감시자 설계

작성: 2026-10-04 (work 18d65122). 기준: dev `f391938`, OMO `5.1.10-zgw`.

## 1. 목적

게이트웨이는 작업의 상태를 OMO 이벤트(`agent_start`, `session_closed`), 재조정의 `isStreaming`, 작업 보고, 명령 ACK 실패로만 알았다. 이 신호로는 다음을 구분하지 못했다.

- `isStreaming=true`인 채 멈춘 세션(끝나지 않는 요청·컴팩션)은 계속 "진행 중"으로 보였다.
- 작업 세션의 모델 오류와 컴팩션 실패는 작업 상태에 반영되지 않았다.
- 보고 없이 턴을 끝낸 작업이 완료인지 고장인지 알 수 없었다.

작업 감시자(`src/work-watch.ts`)는 규칙 기반 코드로 이 빈틈을 메운다. LLM을 쓰지 않는다. 자동 재시작과 자동 취소는 하지 않는다.

## 2. 판정 상태

| 판정 | 화면 표시 | 비우기 | 뜻 |
|---|---|---|---|
| `running` | 진행 중 | 불가 | 실행 중이고 최근 활동이 있다 |
| `waiting` + `waitingFor: "children"` | 하위 작업 대기 | 불가 | 실행은 멈췄고 OMO 하위 작업이 실행 중이다 |
| `waiting` | 대기 중 | 불가 | 실행은 멈췄고 작업이 마지막 지시 뒤에 진행·대기 보고를 남겼다 |
| `waiting_input` | 입력 대기 | 불가 | 미해결 결정(질문·권한)이 있다 |
| `unresponsive` | 응답 없음 | 불가 | 실행 중인데 활동이 기준 시간 이상 없다 |
| `broken` | 고장 | 가능 | 아래 고장 규칙 중 하나에 해당한다 |
| `completed` / `failed` / `cancelled` | 완료 / 실패 / 취소됨 | 가능 | 작업 보고(또는 취소 명령 뒤 소유 실행이 모두 멈췄다는 증거)로 끝났다 |
| `unknown` | 확인 중 | 불가 | 그 밖의 경우. 보고 요청 전후의 짧은 구간을 포함한다 |

`failed`는 작업이 스스로 보고한 실패다. `broken`은 감시자가 신호로 판단한 고장이다. 둘은 다른 상태다.

```
            agent_start / 활동
   ┌──────────────────────────────────────────┐
   ▼                                          │
running ──활동 없음 10분──▶ unresponsive ──20분 더──▶ broken
   │                                          ▲
   │ 정지(agent_settled, isStreaming=false)    │ 오류로 끝난 턴 / 명령 수신 불명 10분
   ▼                                          │
 정지 ─┬─ 하위 작업 실행 중 ─────────▶ waiting(children)
       ├─ 취소 뒤 정지 증거 ─────────▶ cancelled
       ├─ 마지막 지시 뒤 보고 있음 ──▶ waiting (또는 보고의 완료·실패·취소)
       └─ 보고 없음 10분 ──▶ 상태 보고 요청 1회 ──응답 없이 정지 10분──▶ broken
```

작업이 다시 실행되면(`agent_start`, 새 활동, 새 보고, 새 지시) 판정은 그 시점의 신호로 다시 계산된다. 따라서 `unresponsive`와 `broken`은 저절로 풀린다.

## 3. 판정 저장 방식 (결정)

판정은 저장된 작업 상태(`work_items.status`)를 바꾸지 않는 표시 판정이다. b393f409의 "표시 판정만, 작업 기록은 terminal로 쓰지 않음" 원칙을 따른다. 이유는 다음과 같다.

1. 고장 판정은 신호에 근거한 추정이다. 작업이 다시 실행되면 되돌아가야 한다. 저장된 상태를 `failed`로 쓰면 store 규칙상 이후 보고로 되돌릴 수 없고, 미해결 결정도 닫힌다.
2. 중복 방지에 필요한 사실은 이미 있는 영속 기록으로 남는다. 상태 보고 요청은 작업 명령(`work_commands`)이고, 고장 알림은 작업 업데이트(`work_updates`)다. 둘 다 결정적 키(아래 5·6절)를 쓰므로 게이트웨이를 다시 시작해도 중복되지 않는다.
3. 마지막 활동 시각, 열린 도구 호출, 하위 작업 수, 마지막 오류 같은 실시간 신호는 메모리에만 둔다. 토큰 이벤트마다 DB에 쓰지 않는다. 게이트웨이가 다시 시작하면 관찰 시작 시각부터 기준 시간을 다시 센다(오탐보다 늦은 판정을 택한다).

판정 근거는 상태창 항목의 `note`(짧은 한국어 문장)로 보이고, 고장 알림 업데이트의 `details.evidence`에 신호 이름과 시각으로 기록된다.

## 4. 신호

감시자는 작업 세션에 연결된(binding이 있는) 동안 `WorkRouter.onEvent`가 받는 모든 이벤트를 관찰한다.

| 신호 | 출처 | 쓰임 |
|---|---|---|
| 실행 여부 | `agent_start`(실행), `agent_settled`·`session_closed`(정지), 재조정 `get_state.isStreaming` | 실행 중/정지 구분 |
| 마지막 활동 시각 | 작업 세션의 모든 이벤트(`message_update`, `tool_execution_*`, `compaction_*`, `auto_retry_*`, `extension_event` 등) | 응답 없음 판정 |
| 열린 도구 호출 | `tool_execution_start` / `tool_execution_end` | 긴 도구 실행 오탐 방지 |
| 오류 | 어시스턴트 `message_end`의 `stopReason: "error"`·`errorMessage`(`stopReason: "aborted"`는 `errorMessage`가 있어도 제외. 사용자 중단·OMO 출력 규칙의 재시도·브리지 재시작으로 끊긴 응답이며, 뒤이어 실제로 멈추면 보고 요청 규칙이 판정한다. 버그 23), `auto_retry_end`의 `success: false` | 고장 판정 |
| 압축 실패 횟수 | 실패한 차단형 `compaction_end`(hub와 같은 조건)를 마지막으로 적용된 압축(차단형이든 아니든) 뒤부터 연속으로 셈다. 새 실행이나 정상 응답은 횟수를 지우지 않는다. 작업 관찰 기록(`compaction_state`)으로 재시작 뒤에도 다시 센다(버그 383) | 경고·고장 판정 |
| 하위 작업 | senpi-task 확장의 RPC 확장 이벤트 `extension_event` `omo.task.updated` | 하위 작업 대기, 보고 요청 보류 |
| 보고·명령 | `work_updates`, `work_commands` | 보고 여부, 취소, 명령 수신 실패 |
| 소유 실행 정지 증거 | 중단 취소의 엔진 정지 영수증(`interrupt { background: "session" }` 응답, `owned-stop:<명령 id>` 관찰 기록), 작업 세션의 `session_lifecycle` 이벤트와 재조정·영수증 뒤 `get_state.lifecycle` | 취소 완료 판정. 영수증에 멈추지 못한 실행이 있으면 고장(`cancel_stop_failed`), 영수증 뒤 lifecycle이 실행·하위 작업·배경 작업 없음을 보여야 `cancelled`. 경과 시간만으로는 취소 완료로 보지 않는다(agent isolation todo 18). Stop은 작업 세션의 자동 차례를 보류하고(멈춘 실행의 종료 알림도 보류), 게이트웨이는 main의 다음 지시를 보내기 직전에만 `resume_session {mode: "release"}`로 푼다(병합 알림·상태 요청·취소는 풀지 않음). 재조정 D1은 응답을 잃은 취소를 유휴 읽기만으로 닫지 않고, 그 읽기가 소유 실행이 모두 끝났음을 보일 때만 닫는다 |
| 미해결 결정 | `decisions`(pending·submitted·needs_review), 작업 상태 `waiting_input` | 입력 대기 |

### 하위 작업 상태의 출처와 한계

OMO 5.1.10-zgw의 senpi-task 확장(`omo-ai/plugin/extensions/omo-task.js`)은 부모 세션의 하위 작업 목록이 바뀔 때와 실행 중인 하위 작업의 진행 정보가 바뀔 때(150ms 묶음) RPC 확장 이벤트 `omo.task.updated`를 보낸다. 내용은 `{ parent_session_id, tasks: [{ task_id, status, live_progress?, ... }] }`이다. 게이트웨이는 연결할 때 `extension_events` 기능을 이미 요청하므로 브리지·OMO 변경 없이 이 이벤트를 받는다. 감시자는 `status`가 `pending` 또는 `running`인 항목 수를 실행 중인 하위 작업 수로 쓴다.

한계:

1. 목록 조회 RPC가 없다(`omo.task.output`·`send`·`cancel`은 task_id가 필요하다). 게이트웨이가 다시 연결된 직후에는 다음 변경 이벤트가 올 때까지 하위 작업 수를 모른다. 이때 감시자는 "모름"으로 두고, 보고 요청은 관찰을 시작한 뒤 기준 시간이 지나야 보낸다. 실행 중인 하위 작업은 진행 이벤트를 자주 보내므로 그 안에 대부분 알게 된다.
2. 하위 작업이 아닌 대기원(백그라운드 터미널 세션, 터미널 모니터, DAG 실행)은 OMO 내부 버스의 `wake_source_state`로만 알려지고 RPC로 나오지 않는다. 이런 것을 기다리며 턴을 끝낸 작업은 보고 요청을 한 번 받을 수 있다. 작업은 그 요청에 "대기 중" 보고로 답하면 되고, 같은 지시에 대해 요청은 다시 가지 않는다.

이 한계를 없애려면 브리지 확장(`host/omo-bridge/task-control.ts`)이 `wake_source_state`를 RPC 이벤트로 다시 보내야 한다. 이번 범위에서는 브리지를 바꾸지 않는다.

## 5. 상태 보고 요청

다음 조건이 모두 참이면 감시자는 작업에 상태 보고 요청을 한 번 보낸다.

1. 게이트웨이가 OMO에 연결되어 있다.
2. 작업이 끝나지 않았다(저장 상태가 completed·failed·cancelled가 아니다).
3. 실행 중이 아니다.
4. 실행 중인 하위 작업이 알려져 있지 않다.
5. 미해결 결정이 없고 작업 상태가 `waiting_input`이 아니다.
6. 마지막 명령이 수신되었고(`accepted`), 취소 명령이 아니며, 감시자가 보낸 상태 보고 요청도 아니다.
7. 수신 상태가 pending·sending·unknown인 명령이 없다.
8. 마지막 명령에 대한 작업 자신의 보고(`commandSeq`가 마지막 명령의 seq인 보고)가 없다. 이전 명령에 대한 늦은 보고는 답으로 세지 않는다.
9. 정지가 이벤트나 재조정으로 확인되었다. 실행 여부를 모르는 작업(재조정 실패 등)에는 어떤 판정·행동도 하지 않는다.
10. 정지 상태가 `reportRequestMs`(기본 10분) 이상 이어졌다. 이 시간은 정지 시작, 관찰 시작, 마지막 명령의 수신 시각 중 가장 늦은 시각부터 센다. 새 지시는 항상 자기 몸의 대기 시간을 갖는다.

요청은 기존 명령 경로(`work_commands` → `WorkRouter.dispatch` → `ZGW_WORK_COMMAND` 봉투)로 가는 `instruct` 명령이다. `requestKey`는 `watch:status:<work_id>:<마지막 명령 seq>`, `payload`는 `{ instructions, watcher: "status_request" }`이다. main 대화에는 보내지 않는다.

중복과 반복 방지:

- 같은 마지막 명령에 대한 요청 키는 하나뿐이다. DB의 `request_key UNIQUE`가 재시작 뒤에도 중복을 막는다.
- 마지막 명령이 감시자의 요청이면 새 요청을 만들지 않는다(조건 6). 그래서 요청 수는 main·사용자가 보낸 명령 수를 넘지 않는다.
- 작업이 요청에 답하지 않으면 고장으로 판정하고(6절) 더 묻지 않는다.

## 6. 고장 판정과 알림

고장 조건:

1. 실행 중인데 활동 없음이 `unresponsiveMs + brokenAfterMs`(기본 10분 + 20분) 이상 이어졌다. 열린 도구 호출이 있으면 `toolQuietMs + brokenAfterMs`(기본 60분 + 20분)이다.
2. 정지한 작업의 마지막 오류가 마지막 명령 뒤에 났고, 그 뒤에 보고가 없다(오류로 끝난 턴).
3. 상태 보고 요청이 수신된 뒤, 보고 없이 정지 상태가 `reportResponseMs`(기본 10분) 이상 이어졌다.
4. 마지막 명령의 수신이 `unknown`(ack_timeout, prompt_receipt_unknown 등)이고 정지 상태가 `reportResponseMs` 이상 이어졌다.
5. 정지한 작업의 압축 실패 횟수가 2 이상이고(main의 새 세션 교체와 같은 기준, 버그 224), 마지막 실패가 마지막 명령 뒤에 났고, 그 뒤에 보고가 없다. 실패가 한 번이어도 엔진이 마지막 명령을 거절했으면(차례 시작 전 필수 압축 실패) 고장이다. 그 명령을 다시 보내는 곳이 없기 때문이다. 그 밖의 압축 실패는 엔진이 이전 맥락으로 계속하므로 판정을 바꾸지 않고 카드 설명에 경고(`Verdict.warning`)만 붙인다(버그 383).

고장이 되면 감시자는 작업 업데이트 하나를 기록한다. 종류는 기존 체계의 `failed`이고, `commandSeq`는 마지막 명령, `sourceKey`는 `watch:broken:<work_id>:<마지막 명령 seq>`, `details`는 `{ source: "watcher", verdict: "broken", reason, evidence }`이다. 이 업데이트는 observation이 아니므로 기존 `notifyWorkUpdates` 경로로 main을 깨운다. 저장된 작업 상태와 결정은 바꾸지 않는다(`Store.recordWatchAlert`). 새 종류를 만들지 않은 이유: `work_updates.kind`의 CHECK 제약을 바꾸려면 테이블을 다시 만들어야 하고, 롤백한 이미지도 이 행을 읽을 수 있어야 하기 때문이다.

알림은 마지막 명령 하나당 한 번이다. 작업이 다시 실행되어 판정이 풀린 뒤 같은 명령에서 다시 고장이 되어도 다시 알리지 않는다. main이나 사용자가 새 명령을 보내면 다시 알릴 수 있다.

## 7. 기준 시간 (설정값)

| 환경 변수 | 기본값 | 근거 |
|---|---|---|
| `ZGW_WATCH_UNRESPONSIVE_MS` | 10분 | 정상 실행은 몇 초마다 토큰·도구 이벤트를 낸다. 공급자 재시도 대기와 보통의 컴팩션은 수 분 안에 끝난다. |
| `ZGW_WATCH_TOOL_QUIET_MS` | 60분 | Android 빌드·전체 테스트 같은 긴 도구 실행은 출력 없이 수십 분 걸릴 수 있다. |
| `ZGW_WATCH_BROKEN_AFTER_MS` | 20분 | 응답 없음을 한 번 더 기다려, 느린 공급자 응답을 고장으로 알리지 않는다. |
| `ZGW_WATCH_REPORT_REQUEST_MS` | 10분 | 하위 작업 결과로 다시 깨는 작업, 터미널 모니터를 기다리는 작업에 여유를 준다. 기존 하위 작업 대기 유지(30초)보다 충분히 길다. |
| `ZGW_WATCH_REPORT_RESPONSE_MS` | 10분 | 요청을 받은 작업은 다음 턴에서 보고한다. 정지한 채 10분이면 답할 수 없는 상태로 본다. |

하위 작업 대기 중 짧은 실행(30초 미만, `CHILD_WAIT_HOLD_MS`)은 기존처럼 "하위 작업 대기"로 유지해 깜박임을 막는다.

## 8. 오탐 방지

- 열린 도구 호출이 있으면 응답 없음 기준이 60분이 된다.
- 실행 중인 하위 작업이 있으면 보고 요청을 보내지 않고, 하위 작업의 진행 이벤트도 활동으로 센다.
- OMO 연결이 끊긴 동안에는 새 판정과 행동을 하지 않는다(`pause`). 다시 연결되면 작업 재조정이 진행되는 동안 신호만 모으고(`beginObserving`), 재조정이 끝난 뒤 그 신호를 그대로 쓰며 판정을 시작한다(`resume`). 모든 기준 시간은 관찰 시작 시각부터 다시 센다.
- 관찰을 시작하기 전에 시작된 실행(재조정의 `isStreaming=true`로만 알게 된 실행)은 열린 도구 호출을 알 수 없으므로 도구 실행 중과 같은 60분 기준을 쓴다.
- 응답 없음·고장인 작업에 활동이 다시 오면 즉시 다시 판정하고 상태창을 갱신한다.
- 미해결 결정이 있으면 보고 요청과 고장 판정을 하지 않는다.
- 오류 판정은 마지막 명령보다 뒤에 난 오류만 쓰고, 뒤이은 정상 어시스턴트 응답이나 새 실행이 오류를 지운다.

## 9. 기존 코드와의 관계

- `src/work-status.ts`의 `boardWork`·`childWait`(b393f409)를 없애고, 상태창은 감시자 판정 하나만 쓴다. `CHILD_WAIT_MAX_MS`(15분) 규칙은 보고 요청과 고장 판정으로 대체된다. 정지한 작업이 이전 결과를 보고한 뒤 새 명령에 답하지 않은 경우에도 이제는 이전 결과를 보여 주지 않고 보고를 요청한다.
- `WorkStatusItem`에 `unresponsive`, `broken` 상태와 `note`(판정 근거 한 줄)가 추가된다. 웹은 카드 호버에서, 앱은 카드 길게 누르기에서 이름 아래에 `note`를 보인다. 고장 카드는 완료·실패·취소 카드처럼 비울 수 있다.
- `WorkRouter`는 감시자에 이벤트, 재조정 결과, 연결 상태를 넘기고 상태 보고 요청 명령을 받는 진입점(`requestStatus`)을 준다. 명령 전달, ACK, 재조정 규칙은 바꾸지 않는다.
- 브리지(`host/omo-bridge`)와 OMO는 바꾸지 않는다. 운영 반영은 게이트웨이 컨테이너 배포와 앱 업데이트다.

## 10. 테스트 계획

증거 위치: `.omo/evidence/work-watcher-18d65122/`.

| 대상 | 명령·런타임 | 통과 기준 |
|---|---|---|
| 판정 규칙(각 상태 진입·복귀, 하위 작업 실행 중 오탐 없음, 보고 요청 1회, 무응답 → 고장, 오류 → 고장, 재실행 → 복귀, main 알림 1회)과 운영 사례(멈춘 isStreaming, 보고 없이 끝난 턴, 취소 뒤 runtime_not_running) | `bun test test/unit/work-watch.test.ts test/unit/work-status.test.ts`(실제 `Store`, 가짜 시계) | 모두 통과 |
| 저장소 전체 | 단위 브랜치와 dev 통합 뒤 `bun run test:all` | 타입 검사·unit·contract 모두 통과 |
| 실제 보고 요청 경로 | 격리 OMO `5.1.10-zgw`(임시 HOME·세션 폴더)와 임시 게이트웨이(짧은 기준 시간). 보고 없이 턴을 끝내는 작업을 시작한다 | 감시자가 요청 명령 1개를 보내고, 작업의 `zgw.work_report`가 요청 seq로 기록된다 |
| 웹 표시 | Aside 백그라운드 새 탭(focused:false)으로 임시 게이트웨이 화면을 연다 | 응답 없음·고장 카드와 호버의 `note`가 보이고, 고장 카드를 비울 수 있다 |
| Android | `./android/build.sh test`, `screens`, `apk`(버전 변경 없음) | 테스트 통과, 새 상태 화면 렌더, APK 생성 |
| 독립 코드 검토 | 검토 하위 작업 1회 | 오탐·중복 요청·무한 반복·결정 상태 충돌에 대한 차단 지적 없음(지적은 반영) |

정리: 임시 게이트웨이·격리 OMO·RPC 자식·빌드 컨테이너·브라우저 탭·임시 폴더는 성공·실패·중단 모두에서 종료·삭제한다. 운영 게이트웨이·브리지·OMO·운영 DB는 쓰지 않는다.

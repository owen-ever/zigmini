# 버그 720의 작업 쪽: 압축 중에 거절된 지시가 다시 가지 않음

기준: `a12e735cc`, 엔진 OMO 5.1.188 / senpi 2026.12.23-4. 시험: `test/unit/work-refused-resend.test.ts`. 결과: `before.txt`(9개 실패, 2개 통과).
시험의 Store, Hub, WorkRouter, DecisionService, 머지 줄은 진짜입니다. 엔진은 가짜이고, 아래 표의 거절을 그대로 답합니다.

## 1. 판정

| 증상 | 판정 | before.txt |
| --- | --- | --- |
| (a) 압축 중에 거절된 지시가 `rejected`로 끝나고 다시 가지 않음 | REPRODUCED | 22~56줄 |
| (a) 뒤 지시가 거절된 앞 지시를 앞지름 | REPRODUCED | 64~81줄 |
| (b) 머지 알림도 같음 | REPRODUCED | 89~123줄 |
| (b) 확인함 답도 같음 | REPRODUCED | 131~165줄 |
| (c) main이 거절을 듣지 못함 | PARTLY: 아래 세 조건에서만 | 173~270줄 |
| (d) `handoff_preflight_expired`도 같음 | REPRODUCED | 278~312줄 |
| (e) `unknown_session`도 같음(버그 714의 남은 문제) | REPRODUCED | 320~354줄 |

(c)의 세 조건: 하위 작업이 도는 중, 더 새 지시가 이미 들어감, 보고가 필요 없는 지시. 조건이 없으면 main은 듣습니다(356줄의 통과한 시험).

## 2. 일어나는 순서

1. 작업의 대화가 압축 중입니다. 게이트웨이가 지시를 `sending`으로 적고 `prompt`를 보냅니다.
2. 엔진이 글을 받지 않고 거절합니다. 게이트웨이가 `rejected`로 적습니다.
3. 압축이 끝납니다. 보낼 `pending` 지시가 없으므로 아무것도 나가지 않습니다.
4. 그사이에 온 뒤 지시는 바로 나갑니다. 작업은 앞 지시를 모르는 채 뒤 지시를 받습니다.

## 3. 원인

- 엔진이 답한 오류는 모두 `rejected`가 됩니다: `src/work.ts:1056`. 확인됨(재현)
- `rejected`는 `superseded`로만 바뀝니다. `sending`에서 `pending`으로 가는 길도 없습니다: `src/store.ts:4426-4429`. 확인됨(코드)
- 전송 순서는 앞의 `sending`, `unknown`, `pending`만 기다립니다. `rejected`는 줄을 막지 않습니다: `src/work.ts:997`. 확인됨(재현)
- main에 알리는 판정은 보고가 필요한 가장 새 지시 하나만 봅니다: `src/work.ts:1764`. 확인됨(재현)
- 하위 작업이 있으면 판정을 미룹니다: `src/housekeeping/reconcile/work.ts:73`. 확인됨(재현). 답하는 중(`:71`)과 열린 질문(`:74`)도 같습니다. 확인됨(코드)
- 2026-12-23의 실제 세 건이 각각 어느 조건이었는지는 모릅니다. 22:37의 머지 알림은 `src/work.ts:1764`로 설명됩니다. 추정

## 4. 새 엔진에서 달라진 점

- 압축 중 거절은 문구가 같고 오류 코드가 없습니다. 고치지 않은 원본에도 있습니다(`agent-session.ts:7524`). 확인됨(코드)
- `handoff_preflight_expired`가 새로 생겼습니다. 확인됨(코드)
- 자동 압축 중에 온 글은 거절하지 않고 줄에 세웁니다(`agent-session.ts:8534-8546`, `:8719`). 확인됨(코드)

## 5. 엔진 5.1.188의 거절

줄 번호는 `series.json`의 senpi 패치를 모두 적용한 소스 기준입니다. 경로는 `packages/coding-agent/src/` 아래입니다.

글을 받지 않은 것이 확실하고, 다시 보낼 거절:

| 거절 | 소스 | 언제 다시 보내나 |
| --- | --- | --- |
| `Cannot submit a prompt while compaction is in progress. Wait for compaction to finish and retry.`(코드 없음) | `core/agent-session.ts:8450-8455`. 줄에 넣거나 차례를 시작하기 전 | 압축이 끝난 뒤 |
| errorCode `handoff_preflight_expired` | `modes/rpc/session-drain-late-input.ts:15-29`(세션이 보기 전), `modes/rpc/prompt-preflights.ts:7-16`(시작 전에 취소) | 새 세션이 열린 뒤 |
| `unknown_session` | `modes/rpc/session-registry.ts:199-206`, `modes/rpc/session-held.ts:176`, `modes/rpc/session-router-routing.ts:65`. 게이트웨이 라우터는 `src/omo/generations.ts:303` | 새 세션이 열린 뒤 |

같은 `clientInputId`로 다시 보내도 됩니다. 거절되면 엔진의 접수 기록이 남지 않습니다(`modes/rpc/client-admission-intake.ts:91-129`). 확인됨(코드)

글을 받지 않았지만, 기다려도 풀리지 않거나 다른 조치가 필요해 끝난 거절로 둘 것:

- `Context remains above the compaction threshold because compaction did not complete. Retry the prompt …`: `core/required-compaction-error.ts:5-6`
- `session_not_attached`(`modes/rpc/session-attachment-gate.ts:125`), `session_output_overflow`(`session-router-routing.ts:248`), `session_held`(`session-held.ts:133`)
- `host_draining`(`session-router-routing.ts:61`), `generation_session_parked`(`:89`)
- errorCode `session_moved_away`, `client_message_id_conflict`, `account_usage_limit`, `turn_conflict`, `streaming`, `unknown_command`, `provider_credentials_missing`, `provider_credentials_expired`, `no_model_selected`: `modes/rpc/client-input-failure.ts:27-82`
- `agent_session_stopped`: `modes/rpc/connection-handler.ts:1721`

증명이 되지 않아 다시 보내면 안 되는 거절:

- `session_closing`. 보내기 전에 나오기도 하고(`session-registry.ts:204`), 작업자 스레드에 넘긴 뒤 스레드가 끝날 때도 나옵니다(`session-worker-requests.ts:118-125`, `session-worker-client.ts:314`). 코드만으로는 둘을 가를 수 없습니다.
- 표와 목록에 없는 모든 오류.

두 번 보내면 안 되는 지시: `unknown`인 지시입니다. 연결 끊김(`omo_disconnected`, `omo_not_connected`), 답 시간 초과(`ack_timeout`), 게이트웨이 재시작(`gateway_restarted`)이 여기에 듭니다. 355줄의 시험이 지킵니다.

## 6. 권장하는 수정

1. `src/omo/client.ts`: `src/hub.ts:278-289`의 거절 판별(`goesAgain`)을 옮겨 허브와 작업이 함께 씁니다. `unknown_session`은 작업에서만 다시 보냅니다. 허브의 동작은 바꾸지 않습니다.
2. `src/store.ts` `setWorkCommandDelivery`: `sending`에서 `pending`으로 가는 길을 더합니다. `unknown`과 `rejected`에서는 열지 않습니다.
3. `src/work.ts` `transmit`: 위 표의 거절이면 까닭을 적고 `pending`으로 되돌립니다. 작업마다 기다림 하나를 둡니다. `compaction_end`나 세션 종료가 기다림을 풀고, 놓친 알림에 대비해 허브처럼 1초마다 `get_state`를 묻습니다. 기다리는 동안 `transmit`은 `prompt`를 보내지 않습니다. 중지(interrupt)는 `prompt`가 아니므로 기다리지 않습니다.
4. `src/work.ts` `transmit`: 끝난 거절은 지시마다 바로 `recordWatchAlert`로 남깁니다. 키는 `reconcile:reconcile_confirm_unreachable:<지시 id>`로 하여 지금 알림과 겹치지 않게 합니다.
5. `src/work-watch.ts:680`: `pending`에 오류가 있으면 지금은 `command_admission_failed`로 보입니다. 압축을 기다리는 지시는 따로 보여야 합니다.

순서: 거절된 지시는 번호를 유지한 채 `pending`이 됩니다. 그러면 `src/work.ts:997`이 뒤 지시를 막습니다. 새 순서 규칙은 필요 없습니다.

약해지면 안 되는 것: `unknown`은 다시 보내지 않음, 끝난 거절은 다시 보내지 않음, 중지는 줄을 기다리지 않음, 거절 문구는 전체가 같을 때만 인정.

확인할 부작용: `pending`이나 `unknown` 지시가 있으면 완료 보고가 거절됩니다(`src/store.ts:4574-4577`). 기다리는 머지 알림도 완료를 잠시 막습니다. 다시 보낼 때 `resume_session`도 다시 나갈 수 있습니다(`src/work.ts:1026-1032`).

버린 대안:

- 새 지시로 복사해 보내기: 번호가 바뀌어 순서와 확인함 답의 연결이 깨집니다.
- 정한 시간 뒤에 다시 보내기: 압축 시간은 정해져 있지 않습니다.
- `rejected`를 모두 다시 보내기: `session_closing`은 두 번 실행될 수 있습니다.
- 엔진에 오류 코드 붙이기: 더 튼튼하지만 새 엔진 빌드가 필요하고 작업 7a5c98a4의 파일을 바꿉니다.

## 6-1. 고친 내용과 물음에 대한 답

수정안 다섯 단계를 모두 구현했습니다. 원인(3절)은 코드와 맞았습니다. 수정안과 다르게 한 점은 다음과 같습니다.

- `unknown_session`은 한 번만 다시 보냅니다. 연달아 두 번째로 거절되면 끝난 거절이고 main에 알립니다(`src/work.ts` `notTaken`). 압축 거절은 압축이 새로 시작될 때마다 다시 기다립니다.
- 압축이 끝나지 않으면 조용히 기다리지 않습니다. 명령 확인 시간(`reportResponseMs`, 10분)이 지나면 main을 한 번 깨웁니다. 카드는 계속 기다림으로 보입니다.
- 중지는 앞에서 기다리던 명령을 끝냅니다(아래 첫 물음). 수정안에는 없던 내용입니다.
- 세션이 닫혔다는 알림을 놓치면, 상태를 물었을 때 온 `unknown_session` 답으로 옛 연결을 버리고 새로 엽니다. 수정안대로만 하면 없는 세션에 계속 묻습니다.
- 알림 글은 새로 썼습니다. 기존 글은 main에게 운영자에게 물으라고 합니다. 새 글은 작업이 어디까지 했는지 보고 필요하면 다시 보내라고 합니다.

| 물음 | 답 | 시험 |
| --- | --- | --- |
| 운영자가 중지를 누르면 | 중지는 기다리지 않고 바로 나갑니다. 앞에서 기다리던 명령은 `superseded`(`stopped_by:<중지 id>`)로 끝나고 나가지 않습니다. 그대로 두면 멈춘 작업이 옛 지시로 다시 시작됩니다. 중지보다 뒤에 온 지시는 압축 뒤에 나갑니다. | `a Stop goes at once …` |
| 취소(cooperative)가 오면 | 취소도 `prompt`이므로 함께 기다립니다. 압축이 끝나면 앞 지시, 취소 순서로 나갑니다. 기다리는 동안 세션이 완전히 조용하다고 읽히면, 전과 같이 상태 정리가 작업을 취소로 닫습니다(`src/housekeeping/reconcile/work.ts` D1. 코드로만 확인). | `a cooperative cancel is a prompt too …` |
| 새 지시가 대체하면 | 기다리던 지시는 `superseded`가 됩니다. 새 지시가 대신 기다리고, 그것만 나갑니다. | `an instruction that replaces …` |
| 게이트웨이가 다시 뜨면 | `pending`은 DB에 남습니다. 새 게이트웨이가 다시 보내고, 아직 압축 중이면 다시 기다립니다. 작업은 한 번만 받습니다. | `a waiting instruction outlives …` |
| 기다리는 머지 알림이 완료 보고를 압축보다 오래 막나 | 압축이 끝날 때까지 막습니다. 끝 알림을 놓치면 상태를 묻는 간격(1초)만큼 더 걸립니다. 그동안 온 완료 보고는 `unresolved_work_commands`로 거절되고, 알림이 전달된 뒤의 보고는 받습니다. 엔진이 상태를 답하지 않으면 답할 때까지 막힙니다. | `a waiting merge notice holds …` |

남는 점:

- `handoff_preflight_expired`는 횟수 제한이 없습니다. 옛 엔진이 세션을 놓을 때까지 1초 간격으로 다시 보냅니다. 거절마다 아무것도 실행되지 않습니다.
- 확인함 답이 기다리는 동안 그 카드는 전부터 있던 `owner_unavailable` 이유를 보입니다(`src/decisions.ts:784`). 압축이라고 말하지는 않습니다. 이 파일은 맡은 범위가 아니어서 고치지 않았습니다.
- 세션 넘김을 기다리는 짧은 동안 카드는 전과 같이 `command_admission_failed`로 보입니다.

## 7. 작업 7a5c98a4와 겹치는 곳

`src/hub.ts`의 3827줄과 2605-2620줄, 엔진 파일은 고치지 않아도 됩니다. 같은 파일인 `src/hub.ts:278-289`에서 판별 함수를 옮기므로 머지 순서만 맞추면 됩니다.

## 8. 확인하지 못한 것

- `handoff_preflight_expired`와 `unknown_session`은 진짜 엔진으로 돌리지 않았습니다. 코드와 문구는 엔진 소스에서 읽었습니다. 압축 거절은 `test/contract/work-refused-resend.contract.test.ts`가 진짜 엔진으로 확인합니다.
- 중지와 겹치는 경우도 진짜 엔진으로는 돌리지 않았습니다.

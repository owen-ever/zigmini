# 버그 768 재현: 끝났다고 보고한 작업이 엔진의 목표 때문에 스스로 이어서 돎

기준은 커밋 `a12e735cc`(HEAD `c129defc5`와 제품 코드가 같음), 엔진 OMO 5.1.188 / senpi 2026.12.23-4입니다.
시험은 `test/contract/work-ended-goal.contract.test.ts`(실제 엔진, 가짜 모델)와 `test/unit/work-ended-hold.guards.ts`(엔진 쪽만 가짜)입니다.
`before.txt`는 두 시험의 실패 기록이고, `probe.txt`는 정지 명령을 비교한 기록입니다. 형식 검사(`tsc --noEmit`)는 종료 코드 0입니다.
엔진 줄 번호는 5.1.188 원본에 우리 패치를 모두 붙인 상태의 것입니다. `core/`와 `rpc/`는 `packages/coding-agent/src/` 아래의 `core/`와 `modes/rpc/`입니다.

## 1. 판정

| 증상 | 판정 | before.txt |
| --- | --- | --- |
| `cancelled` 보고 뒤 스스로 돈 턴 | REPRODUCED: 2번 끝까지 돌고 3번째가 시작됨 | 124행, 138행 |
| `failed` 보고 뒤 | REPRODUCED: 같음 | 139행, 153행 |
| 목표가 켜진 채 `completed` 보고 뒤 | REPRODUCED: 같음 | 154행, 168행 |
| 게이트웨이가 끝난 작업의 엔진 세션을 멈춰 두지 않음 | REPRODUCED: 단위 시험 5개 | 29, 49, 69, 89, 109행 |

횟수 2는 시험이 정한 수입니다. 시험은 자동 턴을 두 번 보내 주고 셉니다. 단위 시험의 여섯 번째(110행)는 지금도 통과하며, 고친 뒤에도 통과해야 합니다.

## 2. 일어나는 순서

1. 작업이 목표를 만듭니다. 취소(cooperative) 글을 받고 `cancelled`로 보고합니다. 게이트웨이는 200으로 답하고 상태를 `cancelled`로 바꿉니다.
2. 보고한 턴이 끝납니다(`agent_end`).
3. 엔진이 목표 글(`goal-continuation`)을 넣고 새 턴을 시작합니다. 아무도 글을 보내지 않았습니다. 이것이 되풀이됩니다.
4. 카드는 계속 `cancelled`입니다. 그래서 도는 것이 보이지 않습니다.

`failed`와 `completed`에서는 `agent_end` 바로 뒤에 `agent_start`가 옵니다. **그 사이와 뒤에 `agent_settled`가 오지 않습니다**(139행의 `order`). `cancelled`에서는 `agent_settled`, `agent_idle`이 온 뒤 새 턴이 시작했습니다(124행). 확인됨(재현)

## 3. 원인

1. cooperative 취소는 작업에 글만 보냅니다(`src/work.ts:1027-1032`). 엔진 세션을 멈추는 것은 interrupt 취소뿐입니다(`:1031`). 확인됨(재현, 코드)
2. 끝 보고를 받는 `report`(`src/work.ts:1285`)와 턴이 끝날 때의 처리(`:1632-1637`)는 엔진에 아무 명령도 보내지 않습니다. 확인됨(재현, 코드)
3. 엔진은 턴이 끝날 때마다 목표를 봅니다(`core/extensions/builtin/goal/index.ts:445-475`). 목표가 `active`이고, 멈춤이 없고, 되풀이 방지 조건에 걸리지 않으면 다음 턴을 넣습니다(`goal/lifecycle-helpers.ts`의 `admitAndQueueGoalContinuation`, `goal/continuation.ts`의 `evaluateGoalContinuation`). 작업의 보고는 보지 않습니다. 확인됨(코드)
4. 도구를 써서 진전이 있으면 연속 횟수를 다시 셉니다(`goal/monitor-continuation.ts:269-275`). 그래서 한도 8번을 넘을 수 있습니다. 확인됨(코드). 실제 60번이 이 때문이라는 것은 추정입니다.
5. 사람이 시작한 턴으로 보면 10초를 기다린 뒤 이어 갑니다(`monitor-continuation.ts:286-291`, `GOAL_USER_GRACE_DELAY_MS`). 확인됨(코드). `cancelled`만 늦게 시작한 이유가 이것이라는 것은 추정입니다.

## 4. 엔진 업그레이드의 영향

증상은 그대로입니다. 게이트웨이에 멈추는 코드가 없다는 원인도 같습니다. 이전 엔진 5.1.79로는 돌리지 않았습니다.

## 5. 어떤 엔진 명령이 「멈춰 두기」만 하나

| 명령 | 자동 턴 | 대기열의 글 | 배경 셸과 감시 | 하위 작업 | 게이트웨이가 보낼 수 있나 |
| --- | --- | --- | --- | --- | --- |
| `interrupt { background: "session" }`(지금의 중지) | 멈춤 | **지움** | **끝냄** | **취소** | 예 |
| `interrupt { intent: "stop" }` | 멈춤 | 남음 | 남음 | 잠시 멈춤, 풀면 이어 감 | **아니요** |
| `abort` | 막지 않음 | 남음 | 남음 | 그대로 | 예 |

- 앞의 두 줄은 `probe.txt` 10-15행과 17-23행입니다. 확인됨(재현). 하위 작업 칸과 `abort` 줄은 확인됨(코드: `core/agent-session.ts:12010`, `:12024`, omo `task/event-bridge.ts:72`, `stopOwnedTasks`)입니다.
- **운영자가 정한 동작과 정확히 같은 명령은 `interrupt { intent: "stop" }`입니다.** 엔진은 이를 `interactive_user` 연결에만 허용합니다(`rpc/connection-handler.ts:1859`). 게이트웨이 연결은 이를 선언하지 않아 거절됩니다(`src/omo/client.ts:200`, `probe.txt` 18행). 확인됨(재현)
- 두 명령은 같은 멈춤 기록 `session_hold`를 남깁니다. 목표는 `paused`가 됩니다. 감시와 하위 작업의 깨우는 글은 안내로 쌓이고 턴을 시작하지 않습니다.
- 푸는 명령은 `resume_session { mode: "release" }`입니다. 풀기만으로는 턴이 시작하지 않습니다(`probe.txt` 14, 22행). 목표는 다시 `active`가 됩니다(`goal-stop-resumed`, 15, 23행). 확인됨(재현)
- **풀지 않고 보낸 지시는 사라집니다.** 엔진은 `{ disposition: "handled", heldAsNotice: true }`로 답하고 턴을 시작하지 않습니다(13, 21행). 게이트웨이는 이 답을 `accepted`로 적습니다(`src/work.ts:1043`). 확인됨(재현: 엔진의 답), 확인됨(코드: 적는 값)
- 지금 푸는 조건 `stoppedSince`(`src/work.ts:67-70`)는 **interrupt 취소만** 봅니다. 새 멈춤을 넣고 이 조건을 그대로 두면 다음 지시가 사라집니다. 확인됨(코드)

## 6. 권장 수정

**명령.** 엔진 패치 `agent-isolation-t18`에 `interrupt { background: "hold" }`를 더합니다. 하는 일은 `session.stop()` 하나입니다. 대기열, 배경 일, 하위 작업의 끝내기는 하지 않습니다.
- 엔진: `rpc/connection-handler.ts`의 `interrupt`, `rpc/rpc-session-command-types.ts`의 그 형, `rpc/pause-command-validation.ts:17-20`. 새 엔진 revision이 필요합니다.
- 게이트웨이: `src/engine/owned-execution.ts`에 이 명령을 보내는 함수. 이전 엔진이 `background must be`로 거절하면 기록만 남깁니다. 중지(`"session"`)로 바꿔 보내지 않습니다.

**때.** 끝 보고를 받은 뒤 처음 온 `agent_end`입니다. `src/work.ts` `onEvent`에 넣습니다.
- `agent_settled`를 기다리면 안 됩니다. 2절처럼 목표가 이어지는 동안 오지 않습니다. 지금의 `onSettled`와 `onWorkEnded`도 그동안 불리지 않습니다.
- `agent_end`에 보내도 자동 턴 하나가 이미 시작했을 수 있습니다. 멈춤이 그 턴을 끊습니다. 모델 요청 하나가 나갈 수 있습니다(`probe.txt` 25행: `agent_start`, `session_paused`, `agent_end(aborted)`). 확인됨(재현). 그래서 계약 시험은 「끝까지 돈 자동 턴 0」을 봅니다.
- `willRetry`가 참인 `agent_end`는 건너뜁니다. 보고한 턴이 다시 시도되는 중입니다. 이 값은 엔진 확장의 이벤트에서 봤습니다(`goal/index.ts:496`). 게이트웨이가 받는 이벤트에도 있는지는 확인하지 못했습니다.
- 보고를 받자마자 멈추면 안 됩니다. 마무리 중인 턴이 끊깁니다.

**조건.** 상태가 `cancelled`나 `failed`이고, 그 뒤에 main의 새 지시가 없을 때만 보냅니다. 새 지시가 오면 상태가 바뀌므로 상태로 알 수 있습니다. 명령은 작업마다 하나인 전송 순서(`flights`, `src/work.ts:978`) 안에서 보냅니다. 그래야 새 지시와 엇갈리지 않습니다.

**풀기.** 멈춘 사실을 관찰 기록으로 남깁니다(예: `ended-hold:<보고 id>`). 저장 형식은 바꾸지 않습니다. `transmit`의 `lift`는 이 기록도 보고, main의 다음 지시 바로 앞에서 풉니다. 머지 예고와 상태 요청은 지금처럼 풀지 않습니다.

**어긋난 경우**
- 늦은 보고: 턴이 끝난 뒤 `readEvidence`(`:1407`)가 보고를 처음 읽습니다. 그때 `isStreaming`이 거짓이면 바로 멈춥니다. 참이면 다음 `agent_end`를 기다립니다.
- 보고와 턴 끝 사이에 게이트웨이가 다시 뜸: 지금은 끝난 작업을 다시 읽지 않습니다(`:1691-1694`). `onStatus`가 이미 부르는 `list_sessions`(`:1682`)의 답에서, 열려 있고 끝났고 멈춘 기록이 없는 작업만 읽어 위 규칙을 적용합니다. 오래된 작업 전체를 열지 않습니다.
- 턴 끝이 오지 않는 보고: 시간으로 끊지 않습니다. 세션이 닫히면 할 일이 없습니다. 연결이 끊기면 다시 연결할 때 위 규칙을 씁니다.
- 멈춘 뒤 엔진이 다시 뜸: 멈춤은 세션 파일에 있고 다시 읽습니다(`core/engine-turn-hold.ts:86-103`). 확인됨(코드)
- 멈추기가 실패함: 관찰 기록을 남기지 않고 오류를 적습니다. 다음 `agent_end`나 연결 때 다시 합니다.

**완료한 작업.** 「작업 완료」에는 같은 멈춤이 필요합니다. 목표가 켜져 있으면 똑같이 돕니다(154행). 「지시 완료」는 버그 767에서 끝난 상태가 아니므로 이 수정으로 멈추지 않습니다. 다만 그때도 목표는 스스로 이어집니다. 이를 막을지는 767에서 정해야 합니다.
- 운영자의 결정은 `cancelled`와 `failed`만 말합니다. 「작업 완료」를 넣는 것은 제 권장입니다.
- 767이 들어가면 계약 시험의 `completed`는 `scope: "work"`로 보고해야 합니다.

**약해지면 안 되는 것.** 바로 멈추는 중지의 영수증과 닫기 판정(`recordStopReceipt`, `src/work-watch.ts`), 등록 에이전트의 중지, 새 지시가 꼭 실행되는 것.

**버린 대안**
- 지금의 중지를 그대로 씀: 배경 셸, 감시, 하위 작업, 대기열이 사라집니다. 실패한 작업에 이어서 지시할 수 없게 되고, 결정한 범위를 넘습니다.
- 게이트웨이 연결에 `interactive_user`를 선언함: 머지 예고까지 모두 사람의 글이 되어 멈춤을 풉니다(`rpc/automatic-input-gate.ts:22-43`).
- 멈출 때만 사람 연결을 따로 엶: 탐침에서는 됩니다. 새 엔진 revision을 만들 수 없을 때의 차선입니다. 연결과 권한이 둘로 나뉩니다.
- 작업에 목표를 끝내라고 글로 시킴: 모델이 따르지 않으면 다시 생깁니다. 감시와 하위 작업도 세션을 깨웁니다.

## 7. 작업 7a5c98a4와 겹침

`src/hub.ts`는 고치지 않습니다. 엔진의 `rpc/connection-handler.ts`와 `rpc/rpc-session-command-types.ts`는 그 작업도 `prompt` 부분을 고칩니다. 이 수정은 `interrupt` 부분입니다. 줄은 다르지만 패치 순서와 엔진 revision을 맞춰야 합니다.

## 8. 확인하지 못한 것

- 실제 작업 501ea49c, 4fdcf66d, 650ca548의 기록은 읽지 않았습니다.
- 하위 작업이 있는 세션과, 멈춘 세션을 닫았다 다시 여는 경우는 엔진으로 돌리지 않았습니다. 코드로만 봤습니다.
- 권장 수정은 만들거나 시험하지 않았습니다. 단위 시험은 `agent_end`와 `agent_settled`를 함께 보내므로, 보내는 때가 틀린 것은 계약 시험만 잡습니다.

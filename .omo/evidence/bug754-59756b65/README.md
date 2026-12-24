# 버그 754는 엔진 5.1.79-zgw.24에서 생기지 않음 (2026-12-24 KST, 작업 59756b65)

버그 754: 업데이트 때 옛 엔진이 대화를 닫는 데 오래 걸리면, 게이트웨이가 조용한 대화를 멈춘 작업(`runtime_not_running`)으로 적고 새 엔진에서 다시 열지 않습니다. 작업 0d5f1d7d가 엔진 5.1.188에서 찾았습니다.
3.1.0-beta에 고침을 넣을지 정하려고, 지금 엔진에서 같은 순서를 강제했습니다. 생기지 않아서 넣지 않았습니다.

## 실행 (게이트웨이는 고치지 않은 dev `00c43068d`)

| 강제한 순서 | 엔진 | 옮긴 횟수 | 결과 | 기록 |
| --- | --- | --- | --- | --- |
| 작업 대화에 요청 하나를 처리 중으로 붙잡음. 차례는 끝났지만 옛 엔진은 닫지 못함. 그 사이에 main이 작업 상태를 물음 | 고치지 않은 엔진 | 1 | 다시 열림 | `before-754.log` |
| 위와 같고, 엔진의 정기 검사 간격을 50ms에서 1500ms로 늘림 | 사본 | 1 | 다시 열림 | `trace-slow-later.log`, `slow-later.trace` |
| 두 단계 사이에서 옮김. 검사 간격 1500ms | 사본 | 24 | 다시 열림 | `probe-slow*.log`, `slow*.trace` |
| 닫는 과정(`session_shutdown`)을 2초 붙잡음 | 사본 | 1 | 다시 열림(놓은 뒤 0.3초) | `probe-close2.log`, `fast.trace` |
| 닫는 과정을 3초 붙잡고, 그동안 main이 작업 상태를 물음 | 사본 | 1 | 다시 열림(놓은 뒤 0.3초) | `probe-close2.log`, `fast.trace` |
| 기존 계약 시험의 여섯 번 잇따른 업데이트 | 사본 | 6 | 다시 열림 | `trace-fast-six.log`, `fast-six.trace` |

사본은 같은 엔진에 시각 기록을 더한 것입니다. "간격 1500ms"인 사본만 `DRAIN_SWEEP_MS`도 바꿨습니다. 시험 코드는 `before-tree.patch`와 `probe-close.contract.ts.txt`입니다. 엔진 사본과 임시 작업 폴더는 지웠습니다.

## 생기지 않는 까닭 (엔진 `5.1.79-zgw.24`의 `senpi/dist`, 코드 흐름과 위의 기록)

1. 차례가 끝나면 엔진은 `agent_idle`을 냅니다. `modes/rpc/session-router-open.js`가 이 신호를 듣고 같은 순간에(`queueMicrotask`) 검사 `sweepDrain`을 부릅니다. 검사는 닫기 표시(`beginClose`)를 합니다. 게이트웨이의 질문은 그 사이에 처리될 수 없습니다. 기록에서도 두 시각의 차이는 늘 0~1ms입니다.
2. 닫기 표시를 하면 이어 갈 안내가 대화에 맡겨집니다. 그래서 엔진은 상태를 `waiting_background`로 답합니다. 게이트웨이는 이것을 진행 중으로 봅니다(`src/work.ts`의 `sessionWaiting`).
3. `agent_idle` 전에 물으면 엔진은 `running`으로 답합니다.
4. 닫기가 시작된 뒤에는 상태를 답하지 않습니다(`session-registry.js`의 `session_closing`).
5. 세션 번호가 없는 요청이 처리 중이면 검사를 건너뜁니다. 게이트웨이가 옛 엔진에 보내는 그런 요청은 `list_sessions`뿐이고 기다림 없이 끝납니다. 새로 여는 요청은 옛 엔진이 거절합니다(`host_draining`).

새 엔진 5.1.188의 원본에서는 `sweepDrain`이 비동기입니다. 그래서 틈이 생기는 것으로 보입니다(추정, 새 엔진에서는 돌려 보지 않음).

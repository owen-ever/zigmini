# 버그 629 (가) 탐침 (작업 e8d27219)

운영자 결정(2026-12-18): 이번에는 버그 633만 고칩니다. 629 (가) 코드는 브랜치에 넣지 않았습니다. 아래는 그 결정의 근거가 된 탐침 기록입니다.

## 무엇을 했나

- 보조 worktree(origin/dev `2441827f` + 629 (가) 시험 구현)에서 계약 탐침을 한 번 돌렸습니다. 엔진은 계약 엔진 5.1.79-zgw.19입니다.
- 순서: main이 카테고리 하위 작업을 띄움(첫 모델 요청을 붙잡아 계속 돌게 함) → 강제 교체 1(A를 닫고 B) → B에서 그 하위 작업에 all_scope `task_send` → 강제 교체 2(B를 닫고 C) → C에서 다시 all_scope `task_send` → 하위 작업을 풀어 줌.
- 시험용 모델에 `FT_SEND <id>`(all_scope `task_send`를 부름)를 잠시 넣었습니다. 탐침 시험과 이 변경은 커밋하지 않았습니다.

## 결과

| 단계 | 결과 |
|---|---|
| 강제 교체 1 뒤 게이트웨이 다시 연결 | revived |
| B에서 보낸 all_scope task_send | Delivered to st_01a2884f as steer. |
| 강제 교체 2 뒤 게이트웨이 다시 연결(629 (가) 구현) | not_continuable — "no resident session in this process" |
| C에서 보낸 all_scope task_send | Task st_01a2884f has no resident session in this process. Use task_output to read the final result. |
| 하위 작업이 끝난 뒤 C의 완료 알림 | 오지 않음(90초 대기 시간 초과) |

하위 작업 기록의 이벤트 순서: `transition_applied:resident → transition_applied:rpc_detached → suspended → reconcile_reattached → steered → steered → assistant_message → assistant_message → assistant_message → transition_applied:resident`

두 번째 `rpc_detached`가 없습니다. B를 닫을 때 엔진이 이 하위 작업을 넘기지 않았습니다. 하위 작업은 끝났지만(`completed`) 완료 알림은 닫힌 B로 가서 사라졌습니다.

## 원인 (확인됨, 코드 흐름 + 탐침)

- 엔진 `omo-task.js`(sha256 `894b1cf8…`)는 세션이 닫힐 때 `parent_session_id`가 그 세션인 하위 작업만 넘깁니다(2:868044 `D1`, 2:866089 세션 종료 처리).
- 다른 세션의 all_scope `task_send`로 되살려도 `parent_session_id`는 바뀌지 않습니다(되살리기 2:682210는 기록의 부모를 고치지 않음).
- 그래서 B로 되살린 하위 작업은 B를 닫을 때 넘겨지지 않고, C는 다시 연결할 수 없습니다. 게이트웨이가 작업 id를 기억해도 다시 연결은 실패합니다.
- 이 맥의 엔진 사본 5.1.79, 5.1.79-zgw.6~19는 모두 같은 검사를 씁니다. 5.1.91 이상은 확인하지 않았습니다.

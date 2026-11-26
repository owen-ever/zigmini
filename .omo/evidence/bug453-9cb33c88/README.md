# 버그 453 증거 (작업 9cb33c88)

시험: `test/contract/guard-dialog-reopen.contract.test.ts` (격리 게이트웨이, 실제 bridge·엔진 5.1.79-zgw.3, 가짜 모델).
- `fail`: 시험 릴레이가 bridge 프레임을 읽지 않게 멈추고 main 세션 읽기를 몰아 보내, bridge가 게이트웨이 연결을 `fail()`로 끊게 함. 그 뒤 작업의 보안검사 select가 생김.
- `restart`: 게이트웨이를 보통으로 멈췄다 다시 띄우는 동안 select가 생김.

## 고치기 전 (daf6d241 + 시험 파일만, worktree `~/Developer/zgw-wt/prefix-bug453-9cb33c88`)

- 실행 1 (2026-11-26 14:38 KST): `restart` 통과(카드 1개, 답하면 `delivered`, 커밋 실행). `fail`은 bridge가 `lost: omo_requester_disconnected`로 연결을 끊었고(엔진의 bridge 쪽 큐 64MB 넘침), 엔진 `pendingDialogs`에 select 1개, 게이트웨이 카드 0개. 시험은 `gateway_frontend_backpressure` 줄만 기다려 60초 한도로 실패(시험 도구 문제).
- 실행 2 (14:48 KST, 릴레이 일시정지를 unpipe로 고친 뒤): 같은 결과(`omo_requester_disconnected`, 엔진 select 1개, 카드 0개).
- 두 사유 모두 bridge의 같은 `fail()`(`host/omo-bridge/bridge.ts` 217-235행)을 탑니다. 시험 도구가 두 사유를 받도록 고친 뒤 다시 실행했습니다.
- 실행 3 (18:27 KST, 보완한 시험 도구, `-t "bridge failed"`): **실패(버그 재현)**. `bridgeLoss: omo_requester_disconnected`, 창은 연결이 없는 동안 생김(세션 기록 `waiting_human` 09:27:11.819Z), 엔진 `pendingDialogs`에 select 1개(`Git security check: commit refused`), 게이트웨이 카드 0개. 다시 붙은 게이트웨이에서 60초 동안 카드가 오지 않아 `inbox_event_timeout`으로 실패, 종료 코드 1.

## 고친 뒤 (작업 worktree, 커밋 전 트리 71e25e6f + 수정)

- 1차 (18:31 KST, 게이트웨이가 `pendingDialogs`로 카드를 직접 엶): `fail`·`restart` 모두 실패. 카드는 나타났지만 답이 bridge에서 `unknown_extension_ui_request`로 거부됨(bridge가 그 창을 보관하지 않았고, resume 전 답). 그래서 bridge 쪽에서 고치기로 바꿈.
- 2차 (18:41 KST, bridge가 상태 응답의 `pendingDialogs`를 보관): `restart` 통과. `fail`은 보안검사 카드가 나타나 `delivered`됐지만, 같은 차례의 다음 창(eval 권한 요청)이 게이트웨이에 오지 않아 `ZGW_GIT_GUARD_WORK_DONE`을 기다리다 실패. 진단(18:47 KST): 그 창은 엔진 `pendingDialogs`에만 있고 게이트웨이로 온 프레임에 없음. 엔진은 dialog 프레임을 차례를 시작한 연결에만 보냄(`session-event-writer-connections.js` `isTargetedRecord`, `docs/rpc.md` "requester-only").
- 3차 (18:57 KST, bridge가 엔진의 창 관찰 구독 `subscribe_sessions {dialogs: true}`도 씀): **통과**. `fail`: `bridgeLoss: omo_requester_disconnected`, 카드 1개 `pending`/`live` → `delivered`, 커밋 실행, 작업 완료. `restart`: 카드 1개 → `delivered`, 작업 완료. 같은 실행에서 `test/contract/bridge-continuity.contract.test.ts` 10건 통과. 종료 코드 0.

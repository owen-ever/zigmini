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

## 최종 시험 (9af5137b = a22999d6 + origin/dev fc6f5ba2 + fd36874f + 9af5137b)

- `test:all` (heavy test, 깨끗한 환경, 2026-11-26 19:46~20:30 KST): unit shared 341 · alone 5, contract shared 102 · alone 3, `failed=none`, 종료 0.
  - 앞선 025f49ea의 test:all은 unit shared에서 `0 fail, 1 error`(종료 1)였습니다. 원인: 새 guard 두 개가 작업 범위의 창을 열어 둔 채 끝나, 60초 기한 타이머가 저장소가 닫힌 뒤 울려 `RangeError: Cannot use a closed database`가 다른 파일 실행 중에 났습니다(스택 `approvals.ts:49` → `hub.ts` `onDialogResolved` → `store.appendEvent`). 임시 계측으로 그 두 guard가 각각 창 1개를 남긴 것을 확인했고, guard가 끝날 때 창을 닫게 고쳤습니다(fd36874f).
- 뮤테이션(`bun run test:mutation dialog-reopen`, 후보 18개, 표본 10개, 제외 0개):
  - 시드 561711526: 9/10. 살아남은 변이 1개: `src/work-watch.ts` `humanRequests`의 `this.schedule();` 삭제(상태를 읽어도 감시자가 바로 다시 판정하지 않음). 동등 변이가 아니므로 guard를 추가했습니다(9af5137b). 기록: `.omo/evidence/mutation/2026-11-26T101733.165Z-dialog-reopen-seed561711526.json`.
  - 같은 시드 다시 실행: 10/10.
  - 새 무작위 시드 168117685: 10/10.
- 새 시험 수: unit guard 10개(모두 뮤테이션 감시 guard), work.test 2개, 계약 시험 2개. 뮤테이션 감시 비율 10/14.
- 시험 전후 `~/.zigmini`(heavy-slots 제외) 새 파일 10개: 모두 `git-guard/state/pass*`(Git 보안검사 통과 기록). 운영 보안검사 hook이 이 맥의 git 명령에 남기는 기록으로 봅니다(추정). 시험 데이터는 없습니다.

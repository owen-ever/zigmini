# 버그 608 수정 증거 (작업 78679eeb)

기준: origin/dev adbca379. 단위 브랜치 `fix/bug608-nested-exclusive-slot`.

## 고치기 전 실패

- `before-fix-heavy-slot-test.txt`: 새 시험 3개 실패, 나머지 42개 통과.
  - 감시 `bug-608-only-an-exclusive-kind-inside-the-slot-of-another-kind-is-refused`: `nestedExclusive` 없음.
  - 감시 `bug-608-runHeavy-refuses-an-exclusive-kind-inside-another-slot-without-waiting`: 바깥 android 안의 mutation이 대기(sleep)에 들어감.
  - CLI `bug 608: build.sh mutation inside an android, test or omo-check slot ...`: 20초 상한에서 종료 코드 143, stderr에 "슬롯 대기".
- `before-fix-repro-test-omo-check.txt`: 고치기 전 코드로 바깥 test·omo-check도 같은 대기(4초 시점 `exclusive-wait` 주인이 안쪽 실행).

## 고친 뒤 통과

- `after-fix-heavy-slot-test.txt`: 45개 통과, 0개 실패. 461 경우(`heavy mutation -- build.sh test`)와 정상 사용(`heavy mutation -- build.sh mutation`, `build.sh mutation` 단독)도 통과.

## 뮤테이션

- 명령: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation --clean-env -- bun run test:mutation heavy-slot.test.ts`
- 시드 1699542562, 후보 139, 표본 16, 죽임 16/16, 살아남은 변이 0, 동등 제외 0 (`2026-12-11T051252.400Z-heavy-slot-seed1699542562.json`, `mutation-run-heavy-slot.txt`).
- 기준 줄 확인: `bun scripts/mutation-run.ts --list`에서 checked 3140, missing 0 (`2026-12-11T051219.714Z-mutation-select.json`). 이 목록은 `android/build.sh` 주석을 잠시 바꾼 상태에서 만들었고, 그 변경은 되돌렸습니다.
- 새 시험 5개 중 뮤테이션 감시 시험 2개(40%).

## 최종 시험 (커밋 e43cbfff = origin/dev adbca379 + 1커밋)

1. `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun run test:all`, 2026-12-11 14:14:21~15:43:42 KST, 종료 1.
   - tsc 통과. 단위: 공유 418파일 종료 0, 단독 5파일 종료 0(failed=none).
   - 계약: 공유 149파일 594 통과, 1 건너뜀, 1 실패(종료 1). 단독 3파일 종료 0. TREE_CHECK clean.
   - 실패 1건: 마지막 파일 `work-stop-evidence` 뒤 `(fail) (unnamed) [5163.47ms] a beforeEach/afterEach hook timed out`. 버그 572와 같은 증상.
2. main 결정(command_seq 2)에 따라 같은 커밋에서 계약만 다시 실행: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun run test:contract`, 15:45:26~16:57:21 KST(슬롯 대기 포함), 종료 0.
   - 공유 149파일 594 통과, 1 건너뜀, 0 실패. 단독 3파일 종료 0(failed=none).
3. 최종 시험 판정(main 결정): tsc·단위(1번) + 계약(2번) 통과.

## 보안검사

- `zigmini scan <worktree>`(2.5.0-beta): 종료 0, didScan true, total 0.

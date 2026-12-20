# 할 일 13 통합 검사 (개선 477, 작업 4bbda703)

시험한 커밋: `c163c99516ff236e432b8148cad77dc9f20b63e8` (origin/dev `d5e82d48`을 이미 포함, 그 뒤 origin/dev 변화 없음).

| 검사 | 명령 | 결과 |
| --- | --- | --- |
| test:all | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun run test:all` (실제 보안 기준, 지정 변수 없음) | 종료 0. 2026-12-17 20:16~21:3x KST. 로그는 worktree 밖 `$TMPDIR/zgw477-final/testall.log` |
| 뮤테이션 1회차 | `bun run heavy mutation --clean-env -- bun run test:mutation` (172aaf32, 새 시드) | 101개 묶음 중 98개 통과, 3개에서 변이 하나씩 생존. 세 변이 모두 origin/dev에서도 생존(버그 626) |
| 뮤테이션 보강 | 세 묶음 감시 시험 보강 뒤 새 시드 (1ae73dba) | 세 묶음 모두 살아남은 변이 0. 제품 코드 변경 없음이라 통과한 98개는 다시 돌리지 않음 |
| Android | `git diff --name-only origin/dev...HEAD -- android` | 0줄. `./android/build.sh test`는 돌리지 않음(계획 할 일 13 (5)) |
| 개선 477 단위 시험 | env -i, config-timezone과 scheduled-run*.test.ts 9개 | 236 통과, 0 실패 (172aaf32) |

test:all 요약 줄:

```
TREE_CHECK before rows=0
TEST_SPLIT shared files=430 exit=0
TEST_SPLIT alone file=test/unit/android-build-lock.test.ts exit=0
TEST_SPLIT alone file=test/unit/attachment-api.test.ts exit=0
TEST_SPLIT alone file=test/unit/decision-reconcile.test.ts exit=0
TEST_SPLIT alone file=test/unit/private-strings.test.ts exit=0
TEST_SPLIT alone file=test/unit/voice-host.test.ts exit=0
TEST_SPLIT result shared=430 alone=5 failed=none
TEST_SPLIT shared files=152 exit=0
TEST_SPLIT alone file=test/contract/reopened-rotation.contract.test.ts exit=0
TEST_SPLIT alone file=test/contract/update-restart-continuity.contract.test.ts exit=0
TEST_SPLIT alone file=test/contract/work-routing.contract.test.ts exit=0
TEST_SPLIT result shared=152 alone=3 failed=none
TREE_CHECK result clean
Ran 7069 tests across 430 files. [433.93s]
Ran 607 tests across 152 files. [3840.74s]
```

뮤테이션 감시 비율: 감시 53개(scheduled-runs.guards 41, scheduled-runs-web.guards 12) 대 일반 사례 179개 이상, 약 22.8%(실행 사례 기준 23.0%, 선언 기준 27%).

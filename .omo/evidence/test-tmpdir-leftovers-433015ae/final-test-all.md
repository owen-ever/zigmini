# 버그 469 최종 시험 (작업 433015ae)

시각은 2026-11-27 KST입니다. 시험한 커밋은 `2683e849`(origin/dev `61a89523` 위 한 커밋, 시험 동안 origin/dev는 움직이지 않음)입니다.

## 1. test:all (14:46-15:29)

명령: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i HOME PATH USER LOGNAME SHELL TMPDIR=/tmp/zgw-a433/ LANG=en_US.UTF-8 bun run test:all` (빈 TMPDIR)

| 단계 | 결과 |
| --- | --- |
| tree-check | `TREE_CHECK result clean` |
| tsc | 통과 |
| unit | 함께 실행 349개 파일 통과(5,723 통과, 0 실패), 따로 실행 5개 통과. `TEST_SPLIT temp removed` |
| contract | 함께 실행 105개 파일 중 14건 실패, 따로 실행 3개 통과. `TEST_SPLIT temp removed`. 종료 1 |
| 남은 항목 | `/tmp/zgw-a433/` 0개, `/tmp/zgw-test-*` 0개 (고치기 전 같은 입력: 432개, 약 1.59GiB) |

contract 실패 14건은 고치기 전 기준 실행(origin/dev)의 실패 14건과 이름이 모두 같습니다(diff 없음). 모두 `engine_clone_failed:cp: ~/.zigmini/omo/5.1.51-zgw.4: No such file or directory`(13건) 또는 `agent_eval_engine_missing`(1건)입니다. 원인은 버그 471입니다.

## 2. contract 다시 실행 (15:30-16:07)

`~/.zigmini/omo/5.1.51-zgw.4`가 15:18:05에 다시 생겼습니다(폴더 생성 시각). 저장소의 시험 코드는 그 경로에 쓰지 않으므로(`grep` 결과 없음), 다른 프로세스가 만든 것으로 추정합니다. 같은 커밋에서 contract suite만 다시 돌렸습니다.

명령: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i ... TMPDIR=/tmp/zgw-a433/ ... bun run test:contract`

| 단계 | 결과 |
| --- | --- |
| contract | 함께 실행 105개 파일 통과(317 통과, 1 건너뜀, 0 실패), 따로 실행 3개 통과, 종료 0, `TEST_SPLIT temp removed` |
| 남은 항목 | `/tmp/zgw-a433/` 0개, `/tmp/zgw-test-*` 0개 |

1의 tsc·unit 통과와 2의 contract 통과가 같은 커밋의 test:all 전체를 덮습니다.

## 3. 운영 홈

시험 전후로 `~/.zigmini`(data, logs, heavy-slots 제외)의 파일 목록을 비교했습니다. 새 파일은 `~/.zigmini/cache/node-compile-cache`의 항목 4개(운영 엔진의 컴파일 캐시, 버그 451)와 위 `~/.zigmini/omo/5.1.51-zgw.4`입니다. 시험 코드에는 이 두 곳에 쓰는 경로가 없습니다.

## 4. 보안검사

`~/.bun/bin/zigmini scan <worktree>`: 종료 0, `SECURITY_SCAN_SUMMARY` `didScan:true`, `counts.total 0`(커밋 `2683e849`). 머지 전 마지막 커밋에서 다시 확인합니다.

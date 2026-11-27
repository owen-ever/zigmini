# 버그 469 증거: 시험이 $TMPDIR에 임시 폴더를 남김 (작업 433015ae)

모든 시각은 2026-11-27 KST입니다. 기준 코드는 origin/dev `61a89523`입니다. 실행 로그 원본은 저장소 밖 임시 폴더에 두었고, 여기에는 요약만 둡니다.

## 1. 고치기 전 재현

| 입력 | 명령 | 남은 항목 |
| --- | --- | --- |
| 빈 TMPDIR `/tmp/zgw-v433/`, 단위 시험 24개(바꾼 픽스처를 쓰는 파일) | `env -i ... bun test <24개>` (origin/dev 트리) | 342개, 326MB (406 통과, 0 실패) |
| 빈 TMPDIR `/tmp/zgw-b433/`, 전체 시험 | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i ... TMPDIR=/tmp/zgw-b433/ bun run test:all` (origin/dev 트리) | 432개, 약 1.59GiB (종료 1, 아래 3절) |
| 새 시험 2개(test-split 실제 프로세스), origin/dev의 `scripts/test-split.ts` | `bun test ./test/unit/test-split.test.ts -t 'bug 469: a'` | 실패, `collaboration-store-*` 3개 |

단위 시험 24개의 남은 항목(이름별 개수):

```
   1 admission-store-*
  42 admission-world-*
  53 api-world-*
   1 artifact-core-*
   1 artifact-limits-*
   1 artifact-links-*
 121 collaboration-store-*
   1 collaboration-store-migration-*
   4 mutable-b1-*
  32 mutable-core-*
  10 read-guard-*
  75 retired-zgw-agent-session-*
```

test:all 한 번의 남은 항목(이름별 개수, 뒤 6글자 임의 값은 `*`로 묶음):

```
 121 collaboration-store-*
  75 retired-zgw-agent-session-*
  53 api-world-*
  42 admission-world-*
  32 mutable-core-*
  20 retired-zgw-agent-session-contract-*
  18 omo-host-warmup-*
  10 read-guard-*
   7 zgw-question-capability-*
   5 zgw-phantom-attach-*
   5 zgw-image-replay-*
   4 mutable-b1-*
   3 zgw-build-info-*
   2 zgw-update-text-test-*
   2 agent-tool-aside-hold-*
   1 zgw-attachment-*
   1 senpi-rpc-host-locks
   1 senpi-rpc-host-internal-f3cf848a
   1 senpi-rpc-host-internal-bd86308d
   1 senpi-rpc-host-internal-ba6003b8
   1 senpi-rpc-host-internal-ae77ee7d
   1 senpi-rpc-host-internal-9662955f
   1 senpi-rpc-host-internal-8f50c1a4
   1 senpi-rpc-host-internal-83a257e5
   1 senpi-rpc-host-internal-77d7f519
   1 senpi-rpc-host-internal-726bc498
   1 senpi-rpc-host-internal-53612116
   1 senpi-rpc-host-internal-4847481a
   1 senpi-rpc-host-internal-40e5aa2d
   1 senpi-rpc-host-internal-1cbd0b1d
   1 senpi-rpc-host-internal-10a2aab7
   1 senpi-rpc-host-internal-0dec2105
   1 senpi-rpc-host-internal-0d64790f
   1 senpi-rpc-host-internal-0b71816b
   1 senpi-computer-skill-d2ed9af4a3269d57
   1 senpi-computer-skill-a45cc4aadaa068db
   1 omo-keychain-*
   1 node-compile-cache
   1 collaboration-store-migration-*
   1 attachment-selector-8f62efc88a961917
   1 artifact-links-*
   1 artifact-limits-*
   1 artifact-core-*
   1 agent-tool-races-*
   1 agent-tool-aside-list-*
   1 agent-tool-aside-grow-*
   1 agent-tool-aside-act-*
   1 admission-store-*
```

`zgw-attachment-engine`(약 1.1GiB)과 `attachment-selector-*`는 실행 사이에 다시 쓰는 캐시입니다. 첨부 엔진 캐시는 고친 뒤 contract 엔진과 같은 캐시 폴더(`getconf DARWIN_USER_CACHE_DIR`, 버그 449)로 옮겼습니다.

## 2. 고친 뒤

| 입력 | 결과 |
| --- | --- |
| 같은 단위 시험 24개 + test-split 시험, 빈 TMPDIR `/tmp/zgw-u433/` | 413 통과, 0 실패, 남은 항목 0개 |
| test-split 실제 프로세스 시험(실패 파일 + 시간 한도로 멈춘 시험, SIGTERM 중단), 빈 TMPDIR `/tmp/zgw-o433/` | 14 통과, 남은 항목 0개, 실행 폴더 `/tmp/zgw-test-*` 삭제 확인 |

최종 통합 트리의 test:all 결과는 `final-test-all.md`에 씁니다.

## 3. 고치기 전 test:all의 기존 실패 (이 변경과 관계없음)

unit: 함께 실행 349개 파일, 따로 실행 5개 모두 통과. contract: 함께 실행 105개 파일에서 14건 실패, 따로 실행 3개 통과.
실패 14건은 모두 `engine_clone_failed:cp: ~/.zigmini/omo/5.1.51-zgw.4: No such file or directory` 또는 `agent_eval_engine_missing`입니다. 원인은 버그 471(`docs/patch-notes-next.md`)입니다.

## 4. 뮤테이션 감시

새로 쓴 시험 7개 중 5개(약 71%)가 뮤테이션 감시 시험입니다(`test/unit/test-split.guards.ts`의 bug 469 가드 5개). 실행은 `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- env -i ... bun run test:mutation <파일>`입니다.

| 파일 | 시드 | 결과 | 증거 |
| --- | --- | --- | --- |
| test-split | 408421917 | 16/16 죽음 | `mutation/2026-11-27T051611.391Z-test-split-seed408421917.json` |
| test-split (후보 64개 전체) | 1470887054 | 63/64. 살아남은 변이: `runInTemp`의 `let code = 1;` → `2` | `mutation/2026-11-27T054509.536Z-test-split-seed1470887054.json` |
| test-split (후보 63개 전체, 위 초기값 제거 뒤) | 812425410 | 63/63 죽음 | `mutation/2026-11-27T054527.972Z-test-split-seed812425410.json` |
| agent-collaboration-artifacts | 3192297943 | 9/9 죽음 | 실행 출력 `T3_MUTATION` |
| agent-collaboration-mutable-core | 3928559480 | 11/11 죽음 | 실행 출력 `MUTABLE_SUMMARY` |
| agent-session (첫 실행) | 1203393325 | 실패: `mutation_control_slow` 1041ms(한도 1000ms). 같은 시각에 기준 test:all이 돌고 있었음 | - |
| agent-session (다시 실행) | 1480473807, bundle 188829330 | 통과, command21-server 20/20 죽음 | `mutation/2026-11-27T054405.314Z-agent-session-guards-seed1480473807.json`, `...command21-server-seed188829330.json` |

살아남은 변이 `let code = 1;`은 `runPlan`이 예외를 던질 때만 쓰이는 값이었고, 그때 함수는 예외를 그대로 던지므로 값이 밖으로 나가지 않습니다. 동등 변이로 등록하지 않고 쓰이지 않는 초기값을 지웠습니다.

agent-session 대조 실행 시간(같은 부하에서 고친 트리와 기준 트리를 번갈아 3번씩, `ZGW_MUTATION_COUNT=1`): 고친 트리 599-664ms, 기준 트리 613-716ms. 고친 코드가 대조 실행을 느리게 하지 않습니다.

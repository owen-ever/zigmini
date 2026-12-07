# 버그 563 재현 기록

- 작업: d805fb6d, 2026-12-07 KST. 코드: origin/dev `f57dcd50`(+ 문서만 바뀐 `85cd67a3` 쪽 머지, 고치기 전 코드).
- 운영 폴더는 쓰지 않았습니다. 보안검사 변수는 운영 브리지와 같은 함수(`guardEnv`, `src/security/git-guard.ts:914`)로 만들고, 훅·state·홈을 작업이 만든 임시 폴더(`$T/<모드>/home`)로 가리켰습니다. 훅의 검사가 묻는 웹 포트는 닫힌 포트 1입니다.
- 실행: `bun run heavy test --clean-env -- bun $T/repro.ts <모드> <worktree> $T <시험 파일>`, 모드마다 슬롯 하나, 시간 상한 7200초(`run-all.sh.txt`). 시험 파일은 `test/unit/merge-turn.test.ts`, `test/unit/secret-scan.test.ts`입니다.
- 스크립트: `repro.ts.txt`, `probe.test.ts.txt`, `run-all.sh.txt`. 커밋 대상 시험이 아닙니다. 실행 기록: `run-<모드>.txt`(슬롯 대기 줄은 뺌).

## 결과

| 모드 | 시험 프로세스가 받은 보안검사 변수 | `bun test` 결과 | 임시 state 기록 (pass / passed / denials) |
| --- | --- | --- | --- |
| direct (세션 환경 그대로 `bun test`) | 8개 모두 | 46 통과, 2 실패(커밋 거부) | 10 / 10 / 2 |
| clean (`heavy --clean-env`의 `cleanEnv`) | 없음 | 48 통과 | 0 / 0 / 0 |
| split (`test:all`의 `runEnv`) | 없음 | 48 통과 | 0 / 0 / 0 |

- direct에서 실패한 2개는 `secret-scan.test.ts`의 "history: a credential in a diff …"와 "history: personal values alone …"입니다. 일부러 개인정보 모양의 값을 커밋하는 시험입니다.
- 판단: 고치기 전 코드에서, 보안검사 변수를 받은 `bun test`는 그 변수가 가리키는 state 폴더에 기록을 씁니다. 변수를 지우는 두 실행기에서는 기록이 생기지 않습니다. 확인됨.

## 운영 기록과 모양 비교

direct 재현 기록과 2026-12-06 19:10~19:21 KST 운영 기록(`prod-state-compare.md`)의 같은 시험 몫이 같습니다.

| 기록 | 저장소 경로 모양 | 재현 | 운영(그 시각) |
| --- | --- | --- | --- |
| `denials/` commit found | `zgw-*-scan-test-*` | 2 | 2 |
| `passed/` commit | `zgw-*-scan-test-*` | 1 | 1 |
| `passed/` commit | `zgw-merge-turn-*/main`, `wt-a`, `wt-b` | 3, 3, 3 | 3, 3, 3 |

## preload 탐침 (probe)

세션 환경 그대로에 `ZGW_RUNTIME_SLOT=probe-slot`을 더해 `probe.test.ts`를 돌렸습니다.

| 위치 | `ZGW_RUNTIME_SLOT` | `ZGW_GIT_GUARD_STATE` | `GIT_CONFIG_COUNT` |
| --- | --- | --- | --- |
| 시험 프로세스 | 없음 | 있음 | 1 |
| `Bun.spawnSync` 기본 환경의 자식 | 없음 | 있음 | 1 |
| `node:child_process` `spawnSync` 기본 환경의 자식 | 없음 | 있음 | 1 |

- `test/preload.ts:11`은 `PRODUCTION_INSTALL_ENV`를 지우고, 그 삭제는 기본 환경으로 띄운 자식에게도 전해집니다. 보안검사 변수는 지우지 않습니다. 확인됨.
- 그래서 고칠 방향 후보 1(preload가 보안검사 변수도 지움)은 위 두 기본 환경 자식에 효과가 있습니다. 시험이 자식에게 따로 만든 환경을 넘기는 경우는 이 탐침으로 확인하지 않았습니다.

## 운영 폴더 확인

- 재현 전후 운영 `~/.zigmini/git-guard/state`: `pass` 915 → 917, 나머지(`passed` 135, `denials` 7, `approved` 1, `cards` 1)는 같음.
- 늘어난 `pass` 2개의 시각은 07:58:10, 07:58:30 KST입니다. direct 재현 기록 시각(08:55:52~08:55:55 KST)보다 앞이라 이 재현과 관계없습니다. 다른 작업의 커밋으로 추정합니다.
- 운영 `denials/`·`passed/`에 재현 임시 폴더 경로를 담은 기록은 0개입니다.

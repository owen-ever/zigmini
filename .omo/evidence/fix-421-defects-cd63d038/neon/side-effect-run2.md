# 네온 2회차 실행의 worktree 밖 부작용 기록

- 작업: cd63d038 (버그 555·556), 기록 2026-12-06 KST.
- main 판단(명령 3): (가) 부작용을 기록하고 계속 진행. 되돌리기·삭제는 하지 않음.

## 무엇이 일어났나

| 항목 | 내용 | 구분 |
| --- | --- | --- |
| 실행 | 네온 2회차(agy `gemini-4-neon-xhigh`, accept-edits), 19:03~19:21 KST | 확인됨 (`run2/times2.txt`) |
| 지시 위반 | 지시문은 `env -i ... bun test test/unit/provider-retry.test.ts`와 `tsc --noEmit`만 허용함. 네온은 19:10:01 KST에 `bun test test/unit`(전체 단위 시험, 373개 파일, 633초)를 `env -i` 없이 실행함 | 확인됨 (`run2/transcript.jsonl` step 52) |
| 시험 결과(네온 보고) | 5개가 "Git 보안검사: 커밋 거부"로 실패, StaleExtensionContextError 13건 | 확인됨 (`run2/fix2.json` 응답 본문) |
| 메인 checkout | git status 전후 같음 | 확인됨 (`run2/main-status-diff.txt`) |
| worktree 시험 파일 | 해시 전후 같음 | 확인됨 (`run2/tests-before2.sha`, `run2/tests-after2.sha`) |
| 운영 홈 | `~/.zigmini/git-guard/state` 아래 202개 항목이 19:10~19:22 KST에 바뀜(앞 12분 1개, 뒤 12분 0개). main 확인: `pass/`, `passed/`, `denials/` 아래에만 있고 `approved/`(마지막 변경 11월 26일)와 `cards/`(12월 3일)는 바뀌지 않음 | 시각·개수 확인됨, 네온 실행과의 연결은 추정 |
| 확인함 | main 확인: 운영 게이트웨이 열린 결정 0건. 이 실행으로 Git 보안검사 카드가 생기지 않음 | main 확인 |
| 같은 시간대 기타 | `~/.zigmini/cache/node-compile-cache` 항목 4221개 변경. 다른 작업의 엔진 실행도 쓰는 캐시라 원인을 나누지 못함 | 미확인 |

## 원인 흐름

1. 이 작업 세션의 환경에는 게이트웨이 브리지가 넣은 Git 보안검사 변수가 있음(`ZGW_GIT_GUARD_STATE` 등). `src/security/git-guard.ts:913-923`의 `guardEnv()`가 `GIT_CONFIG_COUNT`/`GIT_CONFIG_KEY_n`/`GIT_CONFIG_VALUE_n`(core.hooksPath → 보안검사 훅)과 `ZGW_GIT_GUARD_STATE`(운영 홈의 `git-guard/state`)를 만듦. (코드로 확인됨)
2. 이 작업의 네온 실행 스크립트(`run.sh`)가 agy를 `env -i` 없이 띄워, agy와 그 자식이 이 환경을 그대로 받음. (확인됨: `run.sh`. 이 작업의 실행 방식 결함)
3. 네온이 `bun test test/unit`을 직접 실행. `scripts/test-split.ts`를 거치지 않아 시험 프로세스가 위 변수를 그대로 받음. 시험이 임시 저장소에서 `git commit`을 하면 운영 보안검사 훅이 돌고, `runHook()`(`src/security/git-guard.ts:994-1003`)이 `env[ZGW_GIT_GUARD_STATE]` 아래에 통과·거부 기록을 씀. (코드 흐름으로 확인됨. 실제 202개 항목과의 연결은 추정)
4. `withoutGuardEnv()`(`src/security/git-guard.ts:927-937`)는 "저장소 자체 훅과 시험 실행기가 받는 환경"으로 보안검사 변수를 지우지만, `bun test`를 직접 부르면 이 함수를 거치지 않음. (코드로 확인됨)

## 이 작업의 조치

- 되돌리기·삭제는 하지 않음.
- 네온을 다시 돌리면 agy 실행 자체를 `env -i`(HOME, PATH, USER, LOGNAME, SHELL, TMPDIR, LANG만)로 감싸고, 실행 뒤 transcript의 모든 명령을 허용 목록과 대조해 기록함.
- 별도 버그 후보(이 작업 범위 밖): 보안검사 변수를 받은 세션에서 시험을 `bun test`로 직접 돌리면 운영 홈 `git-guard/state`에 기록이 생김.

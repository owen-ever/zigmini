# 작업 9d34a0f1: 버그 627 수정 (엔진 패치 `omo-5.1.79-detached-child-answer.patch`, 매니페스트 20판 `5.1.79-zgw.20`)

2026-12-19 KST. 원인 조사는 작업 e86e82b7(재현 자료는 이 맥에만 있음, 커밋 안 함)입니다.

## 고친 곳

| 엔진 파일 | 바꾼 내용 |
| --- | --- |
| `omo-ai/plugin/extensions/omo-task.js` 건너뛸 종류 목록 `TJ` | senpi lifecycle 기록 3종 `session-lifecycle`, `work-custody`, `child-lifecycle`을 더함 |

- 매니페스트 20판: 19판의 패치 40개를 그대로 두고 새 패치를 맨 끝에 붙였습니다. 파일 목록은 173개 그대로이고, `omo-task.js`의 `patchedSha256`만 `894b1cf8…`에서 `fcd51dec700fbd11808b167b45287946e024425ccd3069c52cd2620c5c1550c7`로 바뀌었습니다. 새 패치 파일 sha256은 `6b9f008aba534c50e1b1e8f29df61b508aa3eb4bd6afc136f8d2b8737ec5f9d7`입니다.
- 해시는 순정 5.1.79에서 저장소의 `applyPatch`로 41개 패치를 다시 적용해 구했습니다. 같은 재적용이 19판 173개 파일 해시를 모두 그대로 재현합니다(불일치 0).
- 게이트웨이 코드(`src/`)는 바꾸지 않았습니다.

## 상위 omo-ai 5.1.91과 대조

npm `omo-ai@5.1.79`와 `omo-ai@5.1.91`의 `plugin/extensions/omo-task.js`를 받아, 건너뛸 목록부터 기록 끝 읽기 함수까지를 풀어서 비교했습니다(5.1.79 순정 sha256 `7706825d…`는 매니페스트의 `originalSha256`과 같음).

| 항목 | 5.1.79(이 패치 뒤) | 5.1.91 |
| --- | --- | --- |
| 건너뛸 목록 | 5종 + 3종(같은 순서) | 5종 + 3종(같은 순서) |
| `session-lifecycle` 줄 | 건너뜀(skip) | 먼저 `lifecycle` 종류로 읽고 그 줄의 작업 보관 정보(`workEvidence`)를 기록, 멈추지 않음 |
| 읽기 함수를 부르는 쪽 | 함수를 바로 부름 | 감싸는 함수가 파일 없음·깨진 JSON이면 빈 결과로 돌리고, `finishedText`, `needsContinuation`, `endsAtIgnoredUserPrompt`를 더함 |

- 함께 바뀐 줄 중 이 패치에 넣지 않은 것: 위 표의 `lifecycle` 종류와 `workEvidence`, 감싸는 함수입니다. 5.1.91의 작업 보관(work custody) 기능에 딸린 변경이라 5.1.79에는 쓰는 곳이 없습니다(코드 대조로 확인, 5.1.79에서 실행해 보지는 않음).
- 마지막 답을 찾는 동작은 두 판이 같습니다. 어느 쪽도 lifecycle 줄에서 멈추지 않습니다.

## 고치기 전 실패와 고친 뒤 통과 (같은 시험, 엔진 판만 다름)

시험: `test/contract/detached-child-answer.contract.test.ts`. 격리 임시 폴더, 실제 엔진 호스트(운영 브리지와 같은 방식), 로컬 가짜 모델만 씀. 하위 작업(category, process 방식)이 부모 세션이 닫힌 동안 답하고, 그 기록 파일이 `session-lifecycle` 줄로 끝난 것을 확인한 뒤 부모 쪽을 다시 연결합니다.

| 경우 | 19판 (`runs/before-rev19.raw.txt`) | 20판 (`runs/after-rev20.raw.txt`) |
| --- | --- | --- |
| (가) 같은 세션 다시 열기 | 실패: 기록 `error`, 알림 `status:error` "child turn produced no assistant output", `task_output`도 같은 오류 | 통과: 기록 `completed`, 알림 `status:completed` `result:"CHILD_DONE:d627-reopen"`, `task_output`에 같은 답 |
| (나) 다른 세션 all_scope `task_send` | 실패: 기록 `error`. 보낸 쪽은 "could not be revived: task ownership or status changed before delivery". 다시 연 부모의 `task_output`도 오류 | 통과: 기록 `completed`, 다시 연 부모의 `task_output`에 "CHILD_DONE:d627-send" |

두 경우 모두 다시 연결하기 전 기록은 `running`/`rpc_detached`였습니다(시험이 확인함).

### (나)에서 남는 동작 (확인됨, 20판)

- 다른 세션이 보낸 `task_send`는 20판에서도 같은 문구로 거절되고, 보낸 메시지는 하위 작업에 전달되지 않습니다. 되살리기 안의 대조가 기록을 `completed`로 바꾸어 전달 직전 확인(`running`이어야 함)에 걸리기 때문입니다. 패치 예정 노트의 "추정"이 맞았습니다.
- 거절 안내는 "Use task_output to read the final result"라고 하지만, 보낸 세션에서 `task_output`을 부르면 "No task '<id>' in this session."입니다(이 엔진의 `task_output`에는 all_scope가 없음). 답은 원래 부모 세션을 다시 열어 `task_output`으로 읽을 수 있습니다.
- 이 두 가지는 이 패치(기록 끝 읽기)의 범위 밖입니다. 다음 처리를 main에 질문 후보로 올렸습니다.

## 단위 감시

`test/unit/engine-5179-detached-child-answer.test.ts` 5개와 `engine-compaction-original-package.test.ts` 8개 통과(`runs/unit-guards.raw.txt`). 감시는 패치한 번들의 읽기 함수(`TJ`~`CJ`)를 그대로 떼어 실행합니다.

## 엔진 빌드

- 계약 엔진 20판: `runs/build-engine-rev20.raw.txt`(`bun run heavy omo-check --clean-env -- bun test/fixtures/contract-engine.ts`, 종료 0).

## 격리 홈 엔진 시험 (check-omo)

`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy omo-check --clean-env -- env ZGW_HOME=<새 임시 폴더> ZGW_OMO_AGENT_DIR=<그 안의 빈 폴더> ./check-omo.sh 5.1.79`(`--accept`·`--nightly` 없음, 2026-12-19 01:23~01:37 KST). 운영 홈·운영 엔진·운영 게이트웨이는 건드리지 않았습니다. 에이전트 폴더도 빈 임시 폴더라 운영 thread 저장소를 복사하지 않았습니다(`저장소 없음`).

| 항목 | 결과 |
| --- | --- |
| 후보 빌드 | 격리 홈에 `5.1.79-zgw.20`을 만듦 |
| 연동 테스트 | 29 통과, 0 실패 |
| 단위 테스트 | 7019 통과, 120 실패, 오류 24 → check-omo 판정 "기능 실패", 종료 1 |

실패 120건의 원인:

- 119건(확인됨, 코드 흐름): 에이전트 격리 시험(T02~T18, QA-T08, 후보 매니페스트 해시 확인)이 `isolationBaseRoot`로 후보 옆의 기반 엔진 `5.1.79-zgw.14`를 찾는데, check-omo는 그 기반 엔진을 만들지 않습니다(오류 `isolation_base_engine_missing`). 패치와 관계없습니다. 버그 637로 기록했습니다.
- 1건 `git-guard-memory`의 "PreToolUse lets a memory store commit through…": 같은 후보·같은 격리 홈으로 그 파일만 돌리면 9/9 통과합니다(`runs/engine-check-git-guard-memory-alone.raw.txt`). 원인은 추정입니다(한 프로세스에서 모든 단위 시험을 돌릴 때의 간섭, 작업 d668c6ab 기록에도 같은 현상).
- 오류 문구로 보인 것은 `isolation_base_engine_missing`(10)과 이미 알려진 `engine_5179_guard_needs_contract_engine`(1)입니다.

요약: `runs/engine-check-rev20.summary.json`. 원래 기록: `runs/engine-check-rev20.raw.txt`. 격리 홈은 시험 뒤 휴지통으로 옮겼습니다.

## 최종 시험 (dev 머지 전)

모두 `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <종류> --clean-env -- <명령>`입니다. 전체 출력에는 보안검사가 잡는 시험용 값이 있어 커밋하지 않고, 통과·실패 수와 종료 코드 줄만 요약으로 남겼습니다.

| 커밋 | 기준 | 명령 | 결과 |
| --- | --- | --- | --- |
| `aafe0156` | origin/dev `b3e101e9`을 합친 트리 | test:all 1회차 | 종료 1. 단위 7154 통과·0 실패, 계약 613 통과·1 건너뜀·0 실패. 결과 파일을 작업 폴더 안에 써서 TREE_CHECK가 그 파일을 잡음(`runs/test-all-aafe0156.summary.txt`) |
| `aafe0156` | 같음 | test:all 2회차(결과 파일을 저장소 밖에 씀) | 종료 0. 단위 7154·0, 계약 613 통과·1 건너뜀·0 실패, TREE_CHECK clean |
| `aafe0156` | 같음 | test:mutation(새 시드) | 종료 0. 4개 파일 통과, 살아남은 변이 0. 시드 628149714(133개), 930339665(이 패치 감시 3/3), 534976864(15/15). 기준 줄 3290개 누락 0(`runs/mutation-aafe0156.raw.txt`) |
| `21b133a1` | origin/dev `cb79ebed`를 합친 트리 | test:all | 종료 0. 단위 7154 통과·0 실패, 계약 613 통과·1 건너뜀·0 실패, TREE_CHECK clean. fseventsd 10.9MB → 9.1MB(`runs/test-all-21b133a1.summary.txt`) |
| `21b133a1` | 같음 | test:mutation --list(대상 코드를 찾는지만 확인) | 종료 0. 4개 파일 선택, 기준 줄 3290개 누락 0(`runs/mutation-list-21b133a1.txt`) |

`aafe0156` 뒤 origin/dev가 움직였고 `zigmini merge-check`가 CHANGELOG.md 충돌(종료 3)을 냈습니다. 그래서 최신 origin/dev를 합친 `21b133a1`에서 test:all을 다시 돌렸습니다. 중간에 작업 567c0b80의 브랜치를 합친 트리(`36f2617e`)로 시작한 test:all은 그 작업의 시험이 통과하지 않아 멈췄고, 브랜치에서 그 머지를 뺐습니다(push한 적 없는 로컬 브랜치).

새 시험 사례: 계약 2, 단위 5, 뮤테이션 감시 1파일(실행마다 감시 3개). 뮤테이션 감시는 10개 중 3개(30%)입니다.

보안검사(`zigmini scan`): `runs/scan-commit1.txt`, `scan-commit2.txt`, `scan-commit3.txt` 모두 종료 0, 발견 0건. 한 번은 발견 8건(high-entropy-assignment 6, credential-assignment 2)이 나왔고, 위치는 이 작업의 test:all 전체 출력 기록 2개였습니다. 그 기록을 커밋 대상에서 빼고 요약으로 바꾼 뒤 0건입니다. 기준과 허용 목록은 바꾸지 않았습니다.

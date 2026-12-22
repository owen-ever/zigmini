# 증거: 버그 684 수정(겹친 `test:all`이 서로의 프로세스를 세어 계약 시험이 실패함)

- 작업: dc85c7d6, 2026-12-22 KST. 브랜치 `fix/ps-marker-684-dc85c7d6`, 기준 origin/dev `481993b38`.
- 운영자 결정: 2026-12-22 확인함 카드 「시험 버그 수정」 답 "지금 고치기".
- 시험 코드만 고쳤습니다. 제품 코드(`src/`), 운영 게이트웨이, 운영 DB는 건드리지 않았습니다.

## 고친 내용

| 곳 | 전 | 뒤 |
| --- | --- | --- |
| agent-terminal-handles의 표식 | `tick-t13x`, `sleep 30.5`, `sleep 31.25`, `sleep 32.75`(모든 실행이 같음) | `t13-tick-<번호>`, `sleep 40.<번호>`, `sleep 41.<번호>`, `sleep 42.<번호>` |
| forced-takeover의 표식 | `FT_LATE_BG`(모든 실행이 같음, 시험 모델에 고정) | `FT_BG_LATE_<번호>`. 시험이 `FT_BG <표식>`으로 시험 모델에 넘김 |
| 실행 번호 | 없음 | `runId()`: 실행마다 새로 뽑는 9자리 난수(`test/fixtures/process-markers.ts`) |
| 세는 함수 `processesNaming` | `agent-terminal-engine.ts`에 하나, forced-takeover에 같은 일을 하는 함수 하나 | `test/fixtures/process-markers.ts`에 하나 |
| 겹친 실행 확인 | 없음 | 두 시험이 다른 실행의 표식을 가진 프로세스를 함께 띄움. 모든 셈에서 빠져야 통과 |

- 세는 범위는 전처럼 맥 전체입니다. `owned-processes.py`(버그 644 수정의 방식)는 작업 폴더가 시험 폴더 안인 프로세스와 그 자손만 봅니다. 이 방식으로 세면 그 밖에 남은 프로세스를 놓칠 수 있어 쓰지 않았습니다.
- 새 표식에는 옛 표식 글자가 들어 있지 않습니다. 옛 코드로 도는 다른 작업의 `test:all`과 겹쳐도 서로 세지 않습니다.

## 고치기 전 실패 (`before/`)

origin/dev `481993b38` 그대로인 별도 worktree에서 돌렸습니다. 다른 작업의 `test:all`을 깨지 않도록 고정 표식의 값만 재현 전용 고정 값(`repro684-tick`, `sleep 50.5`, `sleep 51.25`, `sleep 52.75`, `FT_REPRO684_BG`)으로 바꿨습니다. 두 실행이 같은 표식을 쓰는 조건은 원래와 같습니다. 줄 번호는 원래 파일과 같습니다.

| 조건 | 결과 | 실패한 줄 |
| --- | --- | --- |
| agent-terminal-handles 두 실행 동시(`before-t13.txt`) | 두 실행 모두 4 통과, 4 실패 | 실행 1: `:120`, `:147`, `:153`, `:221`. 실행 2: `:120`, `:147`, `:153`, `:206`. 모두 기대 1개, 받은 값 2개 |
| forced-takeover, 실행 B가 20초 뒤 시작(`before-ft.txt`) | 실행 A 실패, 실행 B 통과 | 실행 A: `:133` |

## 고친 뒤 통과 (`after/`)

| 조건 | 결과 |
| --- | --- |
| 단독(`after-solo.txt`) | agent-terminal-handles 8/8, forced-takeover 1/1, agent-process-children 10/10(함수 위치만 바뀐 파일), 가드 4/4 |
| agent-terminal-handles 두 실행 동시(`after-t13.txt`) | 두 실행 모두 8/8 |
| forced-takeover, 실행 B가 20초 뒤 시작(`after-ft.txt`) | 두 실행 모두 1/1 |

- 타입 검사: `after-solo.txt`의 `TSC_EXIT 1`은 새 가드 파일 `test/unit/process-markers.guards.ts:64`의 인자 타입 오류 1건입니다(`tsc.run.txt`). 고친 뒤 다시 돌려 종료 0입니다(`tsc-recheck.txt`).
- 이 실행 뒤에 바꾼 코드는 두 곳입니다. 가드 파일(위 타입 오류, 그리고 `holding`이 비동기 콜백을 기다리도록 고침)과 `agent-terminal-engine.ts`의 빈 줄 하나입니다. 가드 시험은 다시 돌려 4/4 통과했습니다(`tsc-recheck.txt`). 계약 시험 파일은 바뀌지 않았습니다.

## 누수 감지 확인 (`leak/`)

고친 시험의 사본에 결함을 하나씩 넣었습니다(`changes.txt`). 네 건 모두 해당 검사 줄에서 실패했습니다. 줄 번호는 고친 파일 기준입니다.

| 사본 | 넣은 결함 | 결과 |
| --- | --- | --- |
| a | 배경 셸을 끄지 않음(`kill_bash` 생략) | agent-terminal-handles `:133` "없음" 검사 실패 |
| b | 이 실행의 표식을 가진 프로세스가 엔진 트리 밖(시험 실행기의 자식)에 남음 | agent-terminal-handles `:133` 실패 |
| c | 이 실행의 표식을 가진 프로세스가 게이트웨이 트리 밖에 남음 | forced-takeover `:136` "없음" 검사 실패 |
| d | 시험 모델이 이 실행의 표식 없이 배경 명령을 띄움. 다른 실행의 프로세스는 돌고 있음 | forced-takeover `:119` "1개 이상" 검사 실패(받은 값 0) |

- b와 c는 `owned-processes.py` 방식이면 놓칠 수 있는 경우입니다.
- d는 고치기 전 `:116` 검사가 다른 실행의 프로세스로 통과할 수 있던 경우입니다.

## 정리

모든 실행의 앞뒤에서 표식 프로세스는 0개였습니다(각 파일의 `BEFORE`, `AFTER`, `left`). 누수 확인용 사본은 휴지통으로 옮겼습니다.

## 뮤테이션

새 시험은 가드 4개이고, 4개 모두 뮤테이션 감시 시험입니다(`test/unit/process-markers.guards.ts`, `test/mutation/process-markers.test.ts`). 변이 후보는 11개입니다.

- 실행: 2026-12-22 20:26 KST, 커밋 `ebf1cc465`, `bun run heavy mutation --clean-env -- bun run test:mutation`(도는 `test:all`이 없을 때 단독 실행). 종료 0, 파일 2개 모두 통과. 전체 출력은 `mutation/run.txt`입니다.
- `process-markers`: 새 무작위 시드 `260947365`, 11개 중 11개 잡음. 후보 전부를 돌렸고, 제외 목록(`EQUIVALENT`)은 비어 있습니다.
- `accounts-api`: 시드 `1647684057`, 133개 중 살아남은 변이 0개. 이 파일은 대상을 읽을 수 없어 도구가 늘 고릅니다. 이번 변경과는 관계가 없습니다.
- 모든 뮤테이션 시험이 대상 코드를 찾는지도 확인했습니다(`MUTATION_ANCHORS`의 `missing=0`).

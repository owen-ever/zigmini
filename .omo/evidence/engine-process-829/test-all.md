# 버그 829: 전수 테스트 결과

작업 8fe87398, 2026-12-26 KST. 명령은 `bun run heavy test --clean-env -- bun run test:all`이고, 공용 헤비슬롯에서 돌렸습니다. 이 작업은 한 번의 실행으로 전부 통과하지 않았습니다. 두 번째 실행의 결과와, 그 실행에서 실패한 파일을 같은 커밋에서 다시 돌린 결과를 합쳐 전수 테스트의 증거로 씁니다(main 지시, command_seq 2).

| 실행 | 시각 | 커밋 | 결과 |
| --- | --- | --- | --- |
| 첫 번째 | 13:31~13:40 | `7473c3b27` | 단위 테스트 1건 실패. 계약 테스트는 돌지 않음 |
| 두 번째 | 13:42~14:40 | `c2abe6baf` | 형식 검사와 단위 테스트 통과, 계약 테스트 1건 실패 |
| 세 번째 | 14:42~14:44 | `c2abe6baf` | 지시에 따라 멈춤. 결과로 쓰지 않음 |
| 실패한 파일만 | 14:44~14:45 | `c2abe6baf` | `test/contract/send-modes.contract.test.ts` 전체 3개 통과, 0개 실패 |

## 두 번째 실행의 수

실행기가 요약에 출력한 수입니다. 계약 테스트 안에서 따로 띄운 실행 8개(93개 통과)는 더하지 않았습니다.

| 묶음 | 통과 | 실패 | 건너뜀 |
| --- | --- | --- | --- |
| 단위 테스트, 함께 돌린 506개 파일 | 9,023 | 0 | 1 |
| 단위 테스트, 따로 돌린 5개 파일 | 107 | 0 | 0 |
| 계약 테스트, 함께 돌린 138개 파일 | 475 | 1 | 12 |
| 계약 테스트, 따로 돌린 3개 파일 | 17 | 0 | 0 |
| 합계 | 9,622 | 1 | 13 |

다시 돌린 결과를 합치면 9,623개 통과, 남은 실패 0개, 13개 건너뜀입니다. 잠긴 기능의 계약 테스트 41개 파일은 정해진 대로 빠졌습니다.

## 첫 번째 실행의 실패

- 테스트: `test/unit/engine-boundary.test.ts`의 "runtime engine dependencies stay behind the Docker-shipped src engine boundary".
- 원인: 이 작업의 실수입니다. `host/omo-bridge/rpc-host-gc.ts`에 엔진 패키지의 이름을 적었습니다. 이름을 `src/engine`으로 옮겨 고쳤고, 검사와 예외 목록은 바꾸지 않았습니다.

## 두 번째 실행의 실패

- 테스트: `test/contract/send-modes.contract.test.ts`의 "Ultra and Swarm send start one work each, with the skill in the work and not in main".
- 오류: `SyntaxError: JSON Parse error: Unrecognized token '\'`, `test/fixtures/send-modes.ts:79`.
- 원인(확인됨): 테스트 도구의 경쟁입니다. 엔진의 기억 추출기(facts extractor)가 턴이 끝난 뒤 약 0.4초에 요청을 보냅니다. 이 요청은 대화를 JSON으로 인용하고 `record_fact`, `record_agreement` 도구를 답니다. 테스트 도구는 도구가 달린 요청을 모두 대화 자신의 요청으로 봅니다(41~43줄). 추출기의 요청이 먼저 도착하면 그 안의 작업 명령을 집어 풀지 못합니다.
- 수정 전 dev `80743c5a9`의 재현: 추출기의 요청이 도착하기 전과 도착한 직후에 같은 함수 `work()`를 불렀습니다. 세 번 모두, 도착하기 전에는 정상이고 도착한 직후에는 같은 오류가 났습니다. 도착은 턴이 끝난 뒤 369, 416, 391ms였습니다.
- 이 테스트 도구는 이 작업에서 고치지 않았습니다. 별도 작업이 기록합니다.

## 다시 돌린 조건

전수 테스트의 실행기(`scripts/test-split.ts`)가 쓰는 함수 `runInTemp()`, `runEnv()`와 같은 계약 테스트용 엔진, 같은 `--clean-env`로 파일 하나를 돌렸습니다. `scripts/tree-check.ts`도 같이 돌렸고 결과는 clean입니다.

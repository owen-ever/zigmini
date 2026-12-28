# 버그 843 검사 결과

2026-12-28 KST. 모두 헤비슬롯에서 `--clean-env`로 돌렸습니다.

| 검사 | 결과 | 기록 |
| --- | --- | --- |
| 새 엔진 소스 시험 `chatgpt-retired-models` | 14개 통과, 실패 0 | [guards.txt](guards.txt) |
| `bun run test:engine-source` 전체 | 2,087개 통과, 실패 0 | [engine-source.txt](engine-source.txt)(파일별 결과만 남김) |
| 타입 검사, 엔진 번호와 문서 시험 7개 파일 | 72개 통과, 실패 0 | [quick.txt](quick.txt) |
| `bun run test:mutation`(바뀐 줄 기준) | 9개 파일 통과, 살아남은 변이 0 | [mutation/run.txt](mutation/run.txt) |
| 뮤테이션 기준 줄 | 4,845개 확인, 사라진 것 0 | 같은 기록 |
| `bun run test:all`(커밋 463e5522c, 최신 dev c4bb050b0 포함) | 9,876개 통과, 실패 0, 건너뜀 24 | [test-all.txt](test-all.txt) |
| `bun run test:parked`(잠긴 기능, 엔진 패치를 바꾼 브랜치의 규칙) | 41개 파일, 231개 통과, 실패 0 | [parked.txt](parked.txt) |
| 옛 엔진에서 새 엔진으로 넘어가기(`engine-handoff-chain`). 옛 엔진은 3.2.0-beta의 `5.1.188-zgw`와 시험 설치의 `0.0.2-beta` | 2개씩 통과, 실패 0, 건너뜀 0 | [engine-handoff-chain.txt](engine-handoff-chain.txt) |

건너뛴 24개는 윈도우에서만 도는 시험과 엔진 두 개가 있어야 도는 시험입니다. 전수 테스트 앞뒤로 운영 홈 `~/.zigmini`의 파일 이름은 같았습니다.

## 새 뮤테이션 시험

- 처음 실행(시드 2077791803)은 후보 133개에서 4개를 뽑았고 모두 잡았습니다. 후보의 대부분이 목록 안의 `true`/`false` 뒤집기였습니다. 그래서 두 모델이나 옛 검색 모델을 되살리는 변이만 후보로 두게 고쳤습니다.
- 고친 뒤 후보 전체(시드 444147895): 6개 가운데 6개를 잡았습니다.
- 고친 뒤 보통 표본(시드 749803864): 4개 가운데 4개를 잡았습니다.
- 기록: [mutation/run-own-operators.txt](mutation/run-own-operators.txt).

다른 8개 파일은 `series.json`의 경로만 보고 뽑혔습니다. 시드는 [mutation/run.txt](mutation/run.txt)에 있습니다.

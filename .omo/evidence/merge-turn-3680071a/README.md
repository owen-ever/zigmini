# 작업 3680071a 증거: 머지 차례·머지 예고·문서만 판정 (개선 388)

## 재현 (고치기 전 실패, 고친 뒤 통과)

- 고치기 전: origin/dev 53756da8에 새 시험 파일만 넣고 `bun test test/unit/merge-turn.test.ts` 실행 → 1 fail (`Cannot find module '../../src/merge/queue.ts'`). 파일: `repro-before.txt`.
- 고친 뒤: 같은 시험 21건(재현 시나리오 3건 포함) 통과. 사례 재현 시험:
  - "today's case": A 최종 시험 중 B의 코드 claim은 거절되고, A는 시험한 트리 그대로 머지(merge-check verdict `same`, 종료 코드 0).
  - "a documentation-only merge during A's final test": B의 문서만 머지가 먼저 들어가도 A의 merge-check는 `docs_only`, 종료 코드 0(다시 시험 없음).
  - "without the turn": 차례 없이 B의 코드가 먼저 들어가면 A의 merge-check는 `code`, 종료 코드 1(오늘 사례의 재시험 원인).
- 라우터 통합(`test/unit/work.test.ts`의 "work 3680071a" 5건): 예고 명령 전달, 버그 75 제외, 버그 236 제외, 감시자 제외, 작업 끝 정리, 도구 HTTP. 제외 규칙 세 곳(store, work-watch, work.ts 대기 지시 알림)을 하나씩 빼면 각각 해당 시험이 실패함을 확인했습니다.

## 뮤테이션 감시 (heavy mutation 슬롯, 새 무작위 시드)

| 실행 | 대상 | 시드 | 결과 | 파일 |
| --- | --- | --- | --- | --- |
| 1 | merge-check (classify.ts, cli/merge-check.ts) | 1359518946 | 32/32 죽음 | `mutation/…merge-check-seed1359518946.json` |
| 1 | merge-turn (queue.ts, notice.ts) | 3309690976 | 38/40, 생존 2 (시험 보강) | `mutation/…merge-turn-seed3309690976.json`, `mutation-run.txt` |
| 2 | merge-turn | 159115930 | 38/40, 생존 2 (시험 보강) | `mutation-run-2.txt` |
| 3 | merge-turn (후보 전체 119) | 2196743308 | 117/119, 생존 2 (1건 동등 변이 기록, 1건 시험 보강) | `mutation-run-3.txt` |
| 4 | merge-turn (후보 전체 118) | 3552452814 | 118/118 죽음 | `mutation-run-4.txt` |

동등 변이 1건: `if (rank(other) !== rank(me)) return rank(other) > rank(me);`의 `>`→`>=`. 두 순위가 다를 때만 비교하므로 결과가 같습니다(`test/mutation/merge-turn.test.ts` EQUIVALENT).

## 비율

새 시험 42건(merge-turn 24, merge-check 13, work.test 5) 중 뮤테이션 감시 시험 34건(merge-turn guards 21, merge-check guards 13) = 81%.

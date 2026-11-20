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

## dev 합친 트리 (2026-11-20, origin/dev a75b1f38)

- 9bce158b, 4e1eada5, d554746c가 들어간 dev를 합쳤습니다. 충돌: CHANGELOG.md, docs/patch-notes-next.md, src/work.ts import 줄(모두 양쪽 유지).
- 합친 트리에서 찾은 결함(확인됨): 개선 357의 `delegatedOriginal`이 머지 예고를 위임 원본으로 보고 압축 보호 영수증을 붙였습니다. 357의 계약은 "알림에는 영수증 없음"입니다. `test/unit/compaction-original-input.guards.ts`에 시험을 더해 고치기 전 실패(`["delegated","delegated"]`)를 보이고, `isMergeNotice` 제외를 넣어 통과시켰습니다.
- 뮤테이션: `compaction-original-input` 시드 14629659(8/8), 시드 230712977(8/8, 새 줄 `if (isMergeNotice(command.payload)) return null;` 삭제 변이가 죽음). 파일: `mutation-run-5-original-input.txt`, `mutation-run-6-original-input-all.txt`.
- 새 시험 합계 43건 중 뮤테이션 감시 35건(81%).

## 첫 최종 test:all 실패와 수정 (2026-11-20, 트리 cadd9fcf)

- 결과: unit 5407 pass 1 fail, 따로 실행한 4개 파일 통과. 실패: `test/unit/formal-verification.test.ts` "the package rules mark the whole repository security check duty". 로그: `test-all-cadd9fcf.txt`.
- 원인(확인됨): 공통 규칙 20번이 `zigmini scan`을 `<!--repo-security-check-->` 구역 밖에서 언급했습니다. "결과물 검사"를 끄면 그 구역만 빠지므로, 꺼도 검사 의무가 남게 됩니다.
- 수정: 규칙 20번은 "보안검사 규칙(10번)"을 가리키게 바꿨습니다. 머지 예고 문구도 "the security check rule still applies"로 바꿨습니다. merge-turn 뮤테이션 후보 전체 다시 실행: 시드 391608228, `mutation-run-7.txt`.

## 최종 test:all (트리 066e13dd = 수정 c8f47cff + 문서만 바뀐 dev aa8e2ba2)

- dev aa8e2ba2(12f3217c, 문서만)를 합쳤습니다. `merge-check`는 CHANGELOG.md 충돌로 verdict `conflict`(종료 코드 3)를 냈습니다. 충돌을 양쪽 유지로 푼 뒤 c8f47cff 대비 바뀐 파일은 `CHANGELOG.md`, `docs/patch-notes-next.md`(문서만)입니다. 파일: `merge-check-aa8e2ba2.txt`.
- `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` 종료 코드 0: unit 공유 327파일 5408 pass 0 fail, 따로 4파일 통과, contract 공유 95파일 300 pass 1 skip 0 fail, 따로 3파일 통과. 결과 줄: `test-all-066e13dd-summary.txt`(원본 로그에는 시험 픽스처의 비밀값 모양 문자열이 있어 커밋하지 않았습니다).
- 시험 전후 ~/.zigmini에 새 파일 없음(data, logs, heavy-slots 제외).

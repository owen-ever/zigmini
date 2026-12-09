# 버그 573 증거 (작업 bddb2dc5)

브랜치 `fix/work-report-tail-read-573-bddb2dc5`. 시험: `test/contract/work-report-large-session.contract.test.ts`(실제 엔진 5.1.79-zgw.17, 가짜 모델, 합성 세션 80 MiB·52 MiB, 공개 채움 문자만).

실행 명령(두 트리 같음): `bun run heavy test --clean-env -- bun test ./test/contract/work-report-large-session.contract.test.ts`

## 고치기 전 (origin/dev 8515459e 그대로인 임시 worktree, 시험 파일만 복사) — `repro-before.txt`

5개 중 5개 실패.

| 갈래 | 보고 응답 | 성공한 읽기 | 거절된 읽기(코드 흐름) |
|---|---|---|---|
| 커서 없음, 80 MiB | 503 `work_unavailable` | 0 | `entriesAfter` → `wholeSession` 전체 읽기 |
| 오래된 커서(`history-0`, 뒤로 52 MiB) | 503 | 0 | `since` 읽기 자체(“Entry not found”가 아니라 그대로 오류) |
| 엔진이 모르는 커서 | 503 | 0 | “Entry not found” 뒤 `wholeSession` |
| 보고가 커서 앞(증거 읽기가 먼저 지나감) | 503 | 2번, 11,566바이트 | 커서 뒤에 보고가 없어 `wholeSession` |

증거 읽기(`readEvidence`)도 “The session history is larger than one answer can carry (50331648 bytes)” 거절을 4번 냈습니다.

## 고친 뒤 — `repro-after.txt`

5개 중 5개 통과.

| 갈래 | 보고 응답 | 읽기 횟수 | 받은 바이트 |
|---|---|---|---|
| 커서 없음, 80 MiB | 200 | 1(끝에서 256 KiB) | 11,550 |
| 오래된 커서 | 200 | 2(커서 뒤 한 쪽, 끝에서 한 쪽) | 3,157,763 |
| 엔진이 모르는 커서 | 200 | 1 | 11,554 |
| 보고가 커서 앞 | 200 | 3 | 23,170 |

증거 읽기 거절 0번.

## 시험 준비물 고친 기록

- `repro-after-run1-profile-fixture.txt`: 시험 서버가 브리지의 `GET /api/profile`에 답하지 않아 실패(시험 준비물 문제).
- `diag-after-run1.txt`, `diag2-after.txt`: 보고 요청이 오지 않은 원인 진단. 읽기 전용 작업 세션이 `zgw_work_report` 전에 도구 허가 카드를 띄웠고 시험이 답하지 않았습니다. `work-routing.contract.test.ts`처럼 시험이 “Allow once”로 답하게 고쳤습니다. 제품 결함은 아닙니다.

## 뮤테이션 — `mutation-run1.txt`, `.omo/evidence/mutation/*-session-entries-seed*.json`

- 1회차(`mutation-run1.txt`): reconcile-stall 시드 1447325455 20/20 죽음. session-entries 시드 1114586661 17/20(생존 3: `stall.ts` 시각 검사 `&&`→`||`, `mainReport` ledger 검사 `||`→`&&`, `reportEntries`의 "Entry not found" 아닌 거절 다시 던지기 삭제).
- 원인: 기록 시험이 같은 코드끼리 비교했고, ledger 불일치와 다른 거절 갈래를 보는 시험이 없었습니다. 독립 기준(`forwardRecord`, 고치기 전 앞으로 읽기 규칙)과 감시 시험 2개를 더했습니다.
- 같은 시드 재생(`mutation-replay.txt`, 1114586661): 20/20 죽음.
- 새 시드(`mutation-fresh.txt`, 833872416): 20/20 죽음, 생존 0.

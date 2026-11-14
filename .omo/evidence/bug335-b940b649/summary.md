# 버그 335 수정 증거 (작업 b940b649)

- 브랜치: `fix/bug-335-stalled-work-reconcile` (dev b6ce8895에서 만듦, origin/dev는 작업 중 바뀌지 않음)
- 커밋: a6724d76(구현·시험·문서·CHANGELOG), 1cd929f5(패치 예정 노트), ae46829a(엔진 경계 수정), 2826ce6b(뮤테이션 감시 보강)
- 형님 결정(2026-11-14 확인함): 기준 시간 24시간, 목표 달성은 규칙으로 판단.

## 원인 4 확인 (CONFIRMED)

- 근거: 운영 세션 파일 `~/.zigmini-gateway/omo-agent/sessions/zgw-work-af8836c2….jsonl`의 구조만 읽음(대화 내용은 읽어 옮기지 않음).
- 마지막 명령 9번(일반 지시, 2026-11-04T01:42:11Z)에 `progress` 보고(01:42:18Z)가 있음 → `src/housekeeping/reconcile/work.ts` A2 조건 `!latest.reported` 불충족 → `keep("no_row")`.
- 그 뒤: 백그라운드 실행 중 엔진 연결 끊김, 세션 상태 `waiting_background` → `waiting_human` → `held`, 할 일 목록 미완료 3개, 실제 활동 없음.
- 운영 `~/.zigmini/logs/housekeeping.jsonl`(6줄)에 10099181 줄 없음, `gateway.log`에 10099181 없음.

## 시험 (깨끗한 환경 `env -i`, `bun run heavy test`)

| 항목 | 결과 |
| --- | --- |
| `tsc --noEmit` | 통과 |
| 단위 (`scripts/test-split.ts unit`, 최종 트리 2826ce6b) | 5116 통과, 1 실패 |
| 실패 1건 | `test/unit/attachment-api.test.ts` "real WS hello …" = 버그 339. 깨끗한 origin/dev(b6ce8895)에서 같은 시험을 단독 실행해 똑같이 실패함을 재현 → 기존 실패 |
| 계약 (`scripts/test-split.ts contract`, ae46829a) | 공유 91파일 286 통과 0 실패, 단독 3파일 통과 (`failed=none`) |
| 고치기 전 실패 확인 | 새 통합 시험 2개(`test/unit/work.test.ts` "bug 335: …")를 origin/dev 코드에 적용 → 2개 모두 실패, 고친 코드에서 통과 |
| 운영 홈 | 시험 전후 `~/.zigmini`에 새 파일 없음. 바뀐 기존 파일 5개(`logs/gateway.log`, `logs/bridge.log`, `data/gateway.sqlite`, `data/gateway.sqlite-wal`, `data/transcripts/main/…`)는 운영 게이트웨이의 평소 기록으로 봄(GUESS, 파일은 열지 않음) |

새 시험 16개 중 뮤테이션 감시 시험 14개(87%): `test/unit/reconcile-stall.guards.ts`(14개, `housekeeping-guards.test.ts`에서 실행). 일반 시험 2개: `test/unit/work.test.ts`.

## 뮤테이션 (`bun run heavy mutation -- bun run test:mutation …`, 로컬, CI 아님)

| 실행 | 시드 | 결과 | 비고 |
| --- | --- | --- | --- |
| reconcile-stall 1차 | 1812123760 | 17/20 | 살아남음 3개 → 감시 보강·동등 처리 |
| reconcile-work | 53714652 | 20/20 | |
| reconcile-stall 전체 후보 | 1029453518 | 91/100 | 살아남음 9개 → 감시 보강 |
| reconcile-stall 전체 후보 | 323106349 | 98/99 | 살아남음 1개 → 감시 보강 |
| reconcile-stall 전체 후보 | 63907825 | 99/99 | 제외 2개 |
| **최종** reconcile-stall | **1001597831** | **20/20** | 새 무작위 시드 |
| **최종** reconcile-work | **1132433560** | **20/20** | 새 무작위 시드 |

각 실행의 변이 목록: `.omo/evidence/mutation/2026-11-14T07*-reconcile-{stall,work}-seed*.json`.

동등 변이 제외 목록(`test/mutation/reconcile-stall.test.ts` `EQUIVALENT`):

1. `src/work.ts` `Math.max(0, at - Date.now())` → `Math.max(1, …)`: Bun은 1 ms 미만 지연을 1 ms로 실행하므로 같은 타이머입니다.
2. `src/work.ts` `if (Date.now() < due) {` → `<=`: 시계가 정확히 due 밀리초일 때만 다릅니다. 변이는 그 밀리초에 타이머를 걸고, 타이머는 1 ms 뒤에 실행되어 같은 읽기와 판정을 냅니다.

## 보안검사

- `zigmini scan <작업 트리> --scope all`: a6724d76 전 종료 코드 0, ae46829a 전 종료 코드 0.

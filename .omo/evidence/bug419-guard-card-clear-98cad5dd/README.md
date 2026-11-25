# 작업 98cad5dd 증거: 버그 419 (git 가드 카드 닫힘), 버그 381 고칠 방향 1

- 단위 브랜치: `fix/bug419-guard-card-clear-98cad5dd` (worktree `~/Developer/zgw-wt/fix-bug419-guard-card-clear-98cad5dd`)
- 기준: origin/dev `5797eeae`(작업 06a6d328 머지 뒤). 수정 커밋 `b542b70d`, 뮤테이션 영역 수정 `37b90008`, origin/dev `7a6169a8`(작업 775360ff) 합침 `27d3332a`.
- 모든 시험은 무거운 명령 슬롯(`bun run heavy test|mutation`)에서 `env -i`(HOME, PATH, USER, LOGNAME, SHELL, TMPDIR, LANG만) 깨끗한 환경으로 돌렸습니다. 시험은 격리 홈과 격리 포트만 썼습니다.

## 최종 test:all

- 트리 `27d3332a`(수정 + origin/dev `7a6169a8` 합침): `bun run heavy test -- bun run test:all`, 깨끗한 환경, 종료 0. 단위 shared 337 파일 + alone 4, 계약 shared 98 파일 + alone 3, failed=none, 통과 5962 / 실패 0. 개인정보 검사는 기본 기준 경로로 돌았습니다(합성 기준 지정 없음).
- 실행 전후 운영 홈(`~/.zigmini`) 최상위 항목은 같았습니다(24개, 새 항목 없음).
- 커밋 `b542b70d`의 첫 test:all은 작업 775360ff가 dev에 먼저 머지되어(merge-check 종료 3, CHANGELOG 충돌) 계약 단계에서 멈췄습니다. 그 실행의 단위 단계는 끝까지 갔습니다.

## 재현 시험 (고치기 전 실패, 고친 뒤 통과)

| 시험 | 코드 | 결과 | 핵심 값 |
| --- | --- | --- | --- |
| `test/contract/git-guard-recommit.contract.test.ts` (버그 419) | 5797eeae (고치기 전) | 실패, 종료 1 | 다시 커밋한 뒤 카드 `pending` / `expired` / `timeout` |
| 같은 시험 | b542b70d (고친 뒤) | 통과, 종료 0 | 카드 `closed` / `git_guard_cleared`, 완료 보고 수락, 작업 `completed` |
| `test/unit/git-guard.test.ts` "bug 381" | 5797eeae (고치기 전) | 실패, 종료 1 | 카드 원인 `Reason: baseline_unavailable` |
| 같은 시험 | b542b70d (고친 뒤) | 통과 | 카드 원인과 거부 기록 모두 `baseline_probe_failed` |

- 419 시험 순서(운영과 같음): main이 작업 시작 → 작업이 기준 값이 든 파일을 eval 안에서 커밋(세션 훅이 거부) → 카드(필수, 기한 15초) → 답 없음, 기한 지남(작업 도구 호출은 "허가 안 함") → 작업이 파일을 고쳐 다시 커밋(통과) → 완료 보고 전에 카드 상태 확인 → 완료 보고.
- 고치기 전 첫 실행(완료 보고를 묶지 않은 판)에서는 카드가 완료 때 `work_completed`로 닫히고 완료 보고가 받아들여졌습니다. 그래서 완료 막힘은 생기지 않고, 완료 전까지 카드가 열려 있는 것이 문제임을 확인했습니다. 그 뒤 시험을 "완료 보고 전 카드 확인"으로 바꿨습니다.
- 고친 뒤 실행 증거 줄: `GIT_GUARD_RECOMMIT_E2E {"refused":{"required":true,"committed":false},"expired":{"status":"pending","bindingState":"expired","reason":"timeout"},"afterFix":{"status":"closed","reason":"git_guard_cleared","reported":false},"work":{"status":"completed","reports":["completed"]}}` (작업 ID는 뺌), 정리 줄 `cleanup=gateway,bridge,native,fake-model,temp-repo`.

## 뮤테이션 (새 무작위 시드, dev 머지 전 로컬)

| 대상 | 시드 | 결과 | 증거 |
| --- | --- | --- | --- |
| git-guard | 283467544 | 10/10 죽임, 살아남은 변이 0 | `mutation/2026-11-25T082658.635Z-git-guard-seed283467544.json` |
| security-scan-cli | 1973920655 | 24/24 죽임, 살아남은 변이 0 | `mutation/2026-11-25T082555.895Z-security-scan-cli-seed1973920655.json` |
| work-question-handoff | 22677787 | 16/16 죽임, 살아남은 변이 0 | `mutation/2026-11-25T082559.899Z-work-question-handoff-seed22677787.json` |

- 첫 git-guard 실행은 변이 전에 `mutation_region_unclosed:function scanError(`로 멈췄습니다. 새 함수 본문의 `{` 글자 때문에 영역 끝을 찾지 못했습니다. 영역에 줄 수(12)를 주고(`37b90008`) 새 시드로 다시 돌렸습니다.
- 동등 변이 목록은 바꾸지 않았습니다. `GuardState.claim`으로 옮긴 `rmSync(target, { force: true })`의 기존 제외 사유 문구만 새 위치에 맞게 고쳤습니다.
- 새 시험 5개 중 3개(60%)가 뮤테이션 감시 시험입니다: `bug-381-a-failed-scan-names-its-own-reason`, `bug-419-a-pass-closes-the-cards-of-its-session-repository-and-kind-once`(`test/unit/git-guard.guards.ts`), `bug-419-a-pass-closes-only-the-unanswered-guard-card-of-its-call-and-title`(`test/unit/work-question-handoff.guards.ts`).

## 항목 B "검사 못 함(baseline_unavailable)" 조사 (2026-11-25 16:05 KST)

- 확인됨: `baseline_unavailable`은 scan 자식 프로세스의 종료 코드 3을 뜻했습니다(고치기 전 `src/security/git-guard.ts` `classifyScan`). 가드는 scan의 세부 이유를 버렸습니다.
- 확인됨: 작업 06a6d328 세션 기록에서 커밋 호출 16:05:19.5, 거부 기록 16:05:20.780(거부 키의 `at`). 같은 세션의 16:18 재시도는 통과했습니다.
- 추정: 버그 381과 같은 `probe_failed`(개정 확인 1초 예산 초과). 게이트웨이 로그에 시각이 없고 그때 scan이 이유를 남기지 않아 입증하지 못했습니다. 새 번호 없이 버그 381에 재발로 적었습니다.
- 두 번째 사례(main 명령 7): 작업 775360ff의 첫 dev push가 17:26:40.952에 같은 이유로 거부됐고, 다시 돌리자 통과했습니다. 같은 시각 이 작업의 test:all 계약 시험 단계(17:22경 시작)와 git-guard 뮤테이션(17:26:58 끝)이 돌고 있었습니다(확인됨). 부하로 1초 예산을 넘겼다는 인과는 추정입니다.

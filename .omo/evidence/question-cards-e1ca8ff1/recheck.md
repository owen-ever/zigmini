# 버그 845, 849: 필요 없어진 질문 닫기, 늦은 거절 표시

2026-12-28. 브랜치 `fix/qc-recheck-e1ca8ff1`, 기준 dev `c0f4b0a71`. 커밋하지 않은 변경입니다.

## 고치기 전 (제품 코드를 바꾸지 않고 새 시험만 넣음)

명령: `bun run heavy test --clean-env -- bun test test/unit/work-question-handoff.test.ts test/unit/git-guard-recheck.test.ts test/unit/report-refused-once.test.ts test/unit/decisions-web.test.ts`

결과: 125개 중 115개 통과, 10개 실패. 실패한 시험:

- `bug-845-a-question-no-longer-needed-closes-with-its-reason-before-and-after-30-seconds`
- `bug-845-the-wait-for-input-ends-with-the-last-required-question-and-stays-while-another-is-open`
- `bug-845-a-wait-for-input-that-ended-with-the-card-is-not-written-back`
- `bug-845-no-longer-needed-is-refused-without-a-visible-reason-or-together-with-another-result`
- `bug-845-a-permission-and-a-git-guard-card-are-never-closed-as-no-longer-needed-and-their-recheck-does-not-offer-it`
- `bug-845-only-the-asker-closes-the-card-on-its-own-recheck`
- `bug-845-the-web-card-says-that-the-asker-no-longer-needs-the-answer`
- `845: main closes its own rechecked card that is no longer needed, and the chat card says why, once`
- `849 a refusal shows on the rechecked card before 30 seconds, after them, and after them with a new instruction, and a new recheck clears it`
- `terminal card truth outranks offline guidance while unresolved cards stay offline` (닫힌 까닭 하나를 더함)

고치기 전에도 통과한 새 시험은 지금 동작을 지키는 것입니다: 카드 이름만 적은 진행 보고, 예전 재확인의 늦은 거절, 다시 답할 수 있거나 끝난 카드, Git 보안검사 카드의 이어서 답하기.

## 고친 뒤 (돌려서 확인함)

1. 지시문이 이름으로 정한 단위 시험 48개 파일을 한 번에 돌렸습니다. 820개 중 819개 통과, 1개 실패.
   - 실패: `bug-845-a-wait-for-input-that-ended-with-the-card-is-not-written-back`의 세 번째 경우. 시험의 준비가 틀렸습니다. 엔진이 취소한 질문은 이어서 답할 수 없는데 그 질문을 썼습니다. 제품 코드는 바꾸지 않고 `waitForAnswer: false` 질문으로 고쳤습니다.
   - 같은 실행의 타입 검사: 오류 1개. 새 시험 파일의 글 비교 한 줄이었고 고쳤습니다. 제품 코드의 오류는 없었습니다.
2. 뮤테이션(위 두 곳을 고친 뒤): `bun run heavy mutation --clean-env -- env ZGW_MUTATION_COUNT=45 bun run test:mutation work-question-handoff git-guard-recheck report-refused-once`

| 시험 | 시드 | 잡음/돌림 | 후보 |
| --- | --- | --- | --- |
| `git-guard-recheck` | 156928399 | 45/45 | 126 (동등 변이 3개 제외) |
| `report-refused-once` | 141422243 | 45/45 | 49 |
| `work-question-handoff` | 1694047903 | 45/45 | 201 |

이 실행은 변이 전에 바꾸지 않은 코드로 감시 시험을 모두 돌리고, 하나라도 실패하면 멈춥니다(`runControl`). 그래서 1에서 실패한 시험도 고친 뒤 통과했습니다. 변이 기록은 `.omo/evidence/mutation/`의 `2026-12-28T0826*`, `2026-12-28T0827*` 파일입니다.

## 아직 확인하지 않음

운영자 지시로 기다리던 명령을 취소했습니다. 합친 트리에서 main이 돌립니다.

- 타입 검사(시험 파일을 고친 뒤): `bun run heavy test --clean-env -- bun run typecheck`
- `bug-845-a-question-no-longer-needed-closes-with-its-reason-before-and-after-30-seconds`의 마지막 확인. 뮤테이션 실행 뒤에 고쳤습니다. 전에는 두 카드의 까닭이 서로 바뀌어도 통과했습니다. 이제 카드마다 자기 까닭인지 봅니다: `bun run heavy test --clean-env -- bun test test/unit/work-question-handoff.test.ts`
- 바꾼 두 묶음의 모든 변이(표본이 아닌 전체): `bun run heavy mutation --clean-env -- env ZGW_MUTATION_COUNT=300 bun run test:mutation work-question-handoff git-guard-recheck`
- `task-control.ts`나 화면 사전을 읽지만 이름으로 고른 목록에 없던 단위 시험: `bun run heavy test --clean-env -- bun test $(grep -lE "omo-bridge/task-control|i18n-dictionaries|web/i18n/main" test/unit/*.test.ts)`
- Android 시험(`guardClosedReason`에 확인 두 줄을 더함): `./android/build.sh test`

`src/work.ts`의 안내문 한 줄은 뮤테이션 감시 영역에 넣지 않았습니다. 글뿐인 줄이라 변이를 잡으려면 문장을 그대로 시험에 적어야 합니다.

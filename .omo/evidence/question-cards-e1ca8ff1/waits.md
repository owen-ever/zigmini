# 버그 846, 847: 작업이 기다리지 않는 카드

- 대상: `src/store.ts`의 카드 조건, `setDecisionBinding`, `endInputWait`
- 브랜치: `fix/qc-waits-e1ca8ff1`, 기준 dev `c0f4b0a71`
- 시험: `test/unit/open-card-waits.*`, `test/mutation/open-card-waits.test.ts`. 실제 Store, DecisionService, WorkWatcher, WorkRouter를 임시 홈에서 씁니다.

## 고치기 전

명령: `bun run heavy test --clean-env -- bun test test/unit/open-card-waits.test.ts`

결과: 17개 중 15개 실패, 2개 통과. 통과한 2개는 지금 동작을 지키는 시험입니다.

- 버그 846: 완료 보고 4가지 길이 모두 `required_decisions_pending`으로 거절됐습니다. 지시를 마친 보고 4가지는 `waiting`이 아니라 `waiting_input`이 됐습니다.
- 버그 847: 시간이 끝난 카드만 있는 도는 작업이 `waiting_input/decision_pending`이고 다음 판정 시각이 없었습니다. 카드의 시간이 끝나거나 다른 질문에 답해도 `waiting_input`이 남았습니다. 선택 질문 카드도 모두 셌습니다.
- 재확인 시험 하나(`a-recheck-on-its-way`)는 처음에 시험의 준비가 틀려서 실패했습니다. 재확인 명령이 작업을 `submitted`로 바꾸는 것을 빠뜨렸습니다. 준비를 고친 뒤 기준 코드의 사본에서 다시 돌리니, 버그 847 때문에 실패했습니다(`waiting_input`이 남음). 전체는 그대로 15개 실패, 2개 통과입니다.

## 고친 뒤

아래는 실제로 돌린 결과입니다. 이 실행 뒤에 시험 두 곳을 더 고쳤습니다("아직 확인하지 않음").

| 확인 | 결과 |
|---|---|
| 새 시험 | 17개 통과, 실패 0. 선택 질문 시험에 한 줄을 더한 마지막 파일은 뮤테이션 실행의 기준 확인(변이 없는 코드)에서 통과했습니다 |
| 이름에 decision, question, work-watch, work-instruction, work-recovery, reconcile, git-guard가 있는 단위 시험(파일 45개) | 856개 통과, 1개 실패. 실패한 시험은 옛 동작을 적은 것이라 고쳤습니다(아래) |
| 타입 검사 `bun run typecheck` | 통과 |
| 새 시험을 `feat/main-watch-int-0f5a41be`의 커밋 전 소스 사본에서(이 수정의 `src/store.ts` 변경을 더함) | 16개 통과, 1개 실패. 그 작업은 선택 질문만 열린 도는 작업을 일부러 "진행 중"으로 판정합니다. 시험이 "입력 대기"를 기대한 것이라 시험을 고쳤습니다. 이제 두 판정이 같은, 멈춘 작업으로 확인합니다 |

## 아직 확인하지 않음

운영자 지시로 헤비슬롯 대기 명령을 취소했습니다. 합친 트리에서 돌려야 합니다.

- 고친 `merge-notice-decision` 시험: `bun run heavy test --clean-env -- bun test test/unit/merge-notice-decision.test.ts`. 코드를 따라 읽어 보기만 했습니다.
- 마지막 시험 수정 뒤의 타입 검사: `bun run heavy test --clean-env -- bun run typecheck`
- 고친 새 시험과 다른 작업의 판정(`judgeRun`)을 합친 확인: 두 브랜치를 합친 트리에서 `bun run heavy test --clean-env -- bun test test/unit/open-card-waits.test.ts`
- 단위 시험 출력의 `Cannot use a closed database`(`decision-rotation` 시험, 시험은 통과)가 기준 코드에서도 나오는지: 기준 dev에서 `bun run heavy test --clean-env -- bun test test/unit/decision-rotation.test.ts`
- `merge-notice-decision`의 뮤테이션: `bun run heavy mutation --clean-env -- bun run test:mutation merge-notice-decision`

## 기대값을 바꾼 기존 시험

- `test/unit/merge-notice-decision.guards.ts`: 새 지시로 낡은 카드가 완료를 막는다고 적은 시험입니다. 버그 846의 동작 그대로입니다. 이제 작업이 완료되고 카드가 함께 닫힙니다. 카드가 `needs_review`, `context_changed`가 되는 확인은 그대로 둡니다.
- `test/unit/reconcile-store.guards.ts`: `awaitingWorkDecisions`가 시간이 끝난 질문도 세던 값입니다(4 → 3).
- `test/mutation/reconcile-store.test.ts`: 동등 변이의 ID에 바뀐 SQL 줄이 들어 있어 ID만 맞췄습니다. 이유는 그대로입니다.

## 뮤테이션

명령: `bun run heavy mutation --clean-env -- zsh -c '... ZGW_MUTATION_COUNT=100 bun run test:mutation open-card-waits; bun run test:mutation reconcile-store'`

| 시험 | 시드 | 잡은 변이 / 전체 | 제외 |
|---|---|---|---|
| open-card-waits | 1453300174 | 35 / 35 (후보 전부) | 0 |
| reconcile-store | 731716292 | 15 / 15 (후보 전부) | 1 (전부터 있던 것) |

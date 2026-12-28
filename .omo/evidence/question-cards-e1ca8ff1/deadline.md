# 버그 848: 대화 카드 기한과 게이트웨이 시계

## 원인과 수정
- 원인(확인됨, 재현): `DialogGate`는 요청의 기한을 보지 않고 자체 한도(10분)로 끝냈고, 확인함만 `Date.now() + event.timeout`을 저장했습니다. 다시 받은 요청은 확인함 기한이 뒤로 밀렸습니다.
- 수정: `src/hub.ts` `handleScopedUiRequest`가 기한(처음 본 시각 + timeout, 0보다 클 때만)을 `DialogGate.open`에 넘기고, 확인함·대화창·시계가 그 한 값을 씁니다. 처음 본 시각은 저장된 결정의 `createdAt`입니다.

## 수정 전 (제품 코드 변경 없음)
`bun run heavy test --clean-env -- bun test test/unit/dialog-deadline.test.ts`

```
(fail) bug 848 guard: a timeout longer than the gate's limit is the one deadline
(fail) bug 848 guard: a timeout shorter than the gate's limit is the one deadline
(fail) bug 848 guard: a timeout of one millisecond is a timeout
(pass) bug 848 guard: a request without a timeout keeps the gate's limit
(fail) bug 848 guard: timeout 0 is no timeout
(fail) bug 848 guard: a request sent again after a lost link keeps its first deadline
(fail) bug 848 guard: a request sent again after a gateway restart keeps its first deadline
(pass) bug 848 guard: a request without a timeout starts its limit again when it is sent again
(pass) bug 848 guard: the gate keeps the first card and timer of a request opened again
 3 pass
 6 fail
Ran 9 tests across 1 file.
```

통과한 3건은 지금 동작을 지키는 검사(기한 없음, 게이트 중복 열기)입니다.

## 수정 후 (allow 검사를 더하기 전의 시험 파일, 제품 코드는 지금과 같음)
`bun run heavy test --clean-env -- sh <묶음 스크립트>`. 묶음: `bun test test/unit/dialog-deadline.test.ts test/unit/hub.test.ts test/unit/git-guard*.test.ts test/unit/dialog-reopen.test.ts test/unit/decision*.test.ts`, `bun run typecheck`.

- 시험: 572 pass, 0 fail (18개 파일)
- 타입 검사: 종료 코드 0

## 뮤테이션

실행: `bun run heavy mutation --clean-env -- bun run test:mutation dialog-deadline`

- 시드 55361544, 후보 7개를 모두 실행: killed 6/7 (실패).
- 살아남은 변이: `src/hub.ts`의 `method === "select" ? allow : null`에서 `===`를 `!==`로 바꾼 것. 바꾼 줄(`deadlineAt,`) 옆의 기존 줄이며 구역에 함께 들어 있습니다.
- 조치: 빠진 검사를 더했습니다(guard "a git card with a timeout still keeps the values its allow option names"). 동등 변이 제외는 없습니다.

## 아직 확인하지 않음
운영자 지시로 새 헤비슬롯 실행을 멈추고 대기 중이던 내 명령을 `bun run heavy cancel`로 철회했습니다(시작 전, 종료 코드 143). 아래는 병합한 트리에서 parent가 실행합니다.

- 더한 allow 검사와 그에 맞춘 시험 파일 2개의 통과: 아직 확인하지 않음. 코드를 읽어 추적만 했습니다.
  `bun run heavy test --clean-env -- bun test test/unit/dialog-deadline.test.ts`
- 관련 시험 묶음의 재실행: 아직 확인하지 않음.
  `bun run heavy test --clean-env -- bun test test/unit/dialog-deadline.test.ts test/unit/hub.test.ts test/unit/git-guard*.test.ts test/unit/dialog-reopen.test.ts test/unit/decision*.test.ts`
- 마지막 시험 파일의 타입 검사: 아직 확인하지 않음. `bun run heavy test --clean-env -- bun run typecheck`
- 뮤테이션 재실행(같은 시드와 새 시드): 아직 확인하지 않음.
  `bun run heavy mutation --clean-env -- env ZGW_MUTATION_SEED=55361544 bun run test:mutation dialog-deadline`
  `bun run heavy mutation --clean-env -- bun run test:mutation dialog-deadline`

# 뮤테이션 결과 (작업 e8d27219)

- 명령: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation --clean-env -- bun run test:mutation` (인자 없음: origin/dev와의 merge base 이후 바뀐 파일을 감시하는 시험 파일 전부, 새 무작위 시드).
- 대상 커밋: `cdf2b510` (test:all 통과한 커밋).
- 선택: `MUTATION_SELECT base=2441827fb6a2eb787b926c7045c1a8ff430164ac changed=14 files=362 selected=55 unknown=1 pathOnly=12`
- 결과: `MUTATION_RUN files=55 passed=54 failed=1 timedOut=0 notRun=0 seconds=977`

## 이 작업의 감시 시험

| 결과 파일 | 시드 | 후보 | 표본 | 잡음 | 살아남음 |
|---|---|---|---|---|---|
| mutation-2026-12-18T115237.937Z-forced-takeover-seed1537339452.json | 1537339452 | 212 | 16 | 16 | 없음 |
| mutation-2026-12-18T115350.726Z-rotation-ownership-seed1375797735.json | 1375797735 | 55 | 16 | 14 | host/omo-bridge/continuity-control.ts#equality-flip#1#open.push({ id: typeof part.id === "string" ? part.id : "", name: typeof part.name === "string" ? part.name : "", args: clip(JSON.stringify(part.arguments ?? null), ARGS_MAX) });, host/omo-bridge/continuity-control.ts#equality-flip#0#open.push({ id: typeof part.id === "string" ? part.id : "", name: typeof part.name === "string" ? part.name : "", args: clip(JSON.stringify(part.arguments ?? null), ARGS_MAX) }); |
| mutation-2026-12-18T115547.105Z-rotation-ownership-seed1375797735.json | 1375797735 | 55 | 16 | 16 | 없음 |
| mutation-2026-12-18T115551.626Z-rotation-ownership-seed210498080.json | 210498080 | 55 | 16 | 16 | 없음 |

## 실패 1건과 조치

- `rotation-ownership.test.ts`(버그 86·72 가드) 시드 1375797735에서 변이 2개가 살아남았습니다. 둘 다 `host/omo-bridge/continuity-control.ts`의 `unresolvedToolCalls`에서 `open.push({ id: typeof part.id === "string" ? … , name: typeof part.name === "string" ? … })`의 `===`를 `!==`로 바꾼 변이입니다.
- 원인(확인됨, 코드): 이 줄은 작업 6f7ef2d9가 강제 교체 목록에 결과 없는 도구 호출의 id·이름을 넣으려고 더했습니다. rotation-ownership 가드의 감시 영역(`// Bug 86` 주석부터 16줄)에 들어가지만, 그 가드는 보통 교체 준비 확인(호출이 있는지 여부)만 봐서 id·이름을 보지 않았습니다. 이 작업은 그 함수와 그 가드를 바꾸지 않았습니다(이전부터 있던 감시 빈틈, 이번 시드가 처음 뽑음).
- 조치: rotation-ownership 가드에 `an-unresolved-call-is-named-by-its-id-and-tool`(강제 교체 목록의 id·이름 확인)을 더했습니다. 감시 영역은 줄이지 않았고 EQUIVALENT도 더하지 않았습니다.
- 재확인: 같은 시드 1375797735 재현 16/16 잡음, 새 시드 210498080 16/16 잡음(위 표).
- 나머지 54개 파일은 처음 실행에서 모두 통과했습니다(바뀐 소스는 그대로이고 이 조치는 rotation-ownership 가드 파일만 바꿈).

## 새 시험 중 뮤테이션 감시 비율

- 새 시험 4개: 단위 가드 3개(`a-category-child-still-starting-holds-the-takeover-until-its-launch-ends`, `a-starting-child-holds-the-forced-rotation-and-the-notice-names-it`, `an-unresolved-call-is-named-by-its-id-and-tool`)와 계약 시험 1개(`forced-takeover-launch`).
- 뮤테이션 감시 시험: 가드 3개(75%, 기준 20% 이상).
- 고치기 전 실패 확인: 새 가드 2개는 origin/dev 코드에서 실패했습니다(continuity-control의 childKind 없음, 대기 이름표 없음). 세 번째 가드는 위 생존 변이 2개를 잡습니다.

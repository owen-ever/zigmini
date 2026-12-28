# 질문 카드 버그 845~849 (작업 e1ca8ff1)

브랜치 `fix/question-cards-e1ca8ff1`, 기준 dev `c0f4b0a71`. 2026-12-28 KST.

## 실제 엔진의 같은 흐름, 고치기 전과 뒤

`live/run.ts`가 격리 게이트웨이(임시 홈, 실제 게이트웨이·브리지·엔진, 대본 모델)에서 카드 하나를 처음부터 끝까지 움직입니다. 고치기 전 결과는 `live/before.json`, 고친 뒤 결과는 `live/after.json`입니다.

| 확인 | 고치기 전 | 고친 뒤 |
|---|---|---|
| 848a 확인함과 대화창의 기한 | 15초와 5초 | 둘 다 15초 |
| 848b 15초 카드가 끝난 때(게이트웨이 제한은 5초) | 5.0초 | 15.002초 |
| 847 새 지시 전, 시간이 끝난 카드가 열린 작업 | 웹 `waiting_input` | 통과 |
| 846a 새 지시를 마친 보고 뒤의 저장된 상태 | `waiting_input` | 통과 |
| 847 새 지시를 마친 뒤의 웹 상태 | `waiting_input` | `waiting` |
| 849 30초 뒤에 거절된 재확인의 까닭 | `context_changed` | `replacement_rejected` |
| 845 "필요 없어짐" 보고 | 카드가 열린 채 남음 | 카드가 `no_longer_needed`로 닫힘 |
| 846b 재확인만 누른 카드가 있는 작업의 완료 보고 | 409 `required_decisions_pending` | 받음. 카드도 닫힘 |

두 번 모두 남은 프로세스와 임시 폴더는 0개입니다.

## 웹 화면

위의 고친 뒤 실행을 단계마다 멈추고 봤습니다. 브라우저는 1순위인 Aside CLI(`aside repl`)이고, 이 작업이 연 탭만 쓰고 닫았습니다. 폭은 1280x860과 390x844입니다. 채팅 카드와 확인함을 함께 봤습니다. 모든 단계에서 옆으로 넘친 카드는 0개입니다. 그림은 저장소 규칙(`.gitignore`)에 따라 커밋하지 않습니다.

| 단계 | 화면의 글 |
|---|---|
| 카드가 열림 | 채팅 "Due 18:42", 확인함 "Deadline 18:42". 작업은 "Waiting for input" |
| 시간이 끝난 뒤 재확인을 누름 | 카드 "Expired", 작업은 "Running" |
| 30초 뒤 거절됨 | "The gateway refused the recheck result the work sent." |
| 필요 없어짐 | "Closed: the asker no longer needs an answer." / "질문한 쪽이 더 필요 없다고 알려 닫았습니다." 확인함은 비었고 작업은 "Waiting" / "대기 중" |

- 첫 단계의 그림은 저장하지 못했습니다. Aside의 한 번짜리 세션이 끝나면서 그림 폴더를 지웠습니다. 화면의 글은 두 폭에서 읽었습니다.
- 작업이 적은 까닭 글은 이벤트에만 남고 카드에는 나오지 않습니다.

## 시험

| 시험 | 결과 |
|---|---|
| 타입 검사 | 통과 |
| 관련 단위 시험 103개 파일을 한 프로세스에서 | 2,263개 통과, 1개 시간 초과(아래) |
| `bun run test:mutation`(바뀐 줄을 감시하는 38개 파일, 새 시드) | 모두 통과, 살아남은 변이 0개 |
| `./android/build.sh test` | core 252개(건너뜀 1), app 948개(건너뜀 10), 실패 0개 |

- 시간 초과는 `test/unit/agent-tool-web.test.ts`의 "every new key exists in both languages…"입니다. 버그 823과 같습니다. `accounts-web.test.ts`와 한 프로세스에서 돌면 5초 한도를 넘습니다. 이 파일만 따로 돌린 결과는 `agent-tool-web.txt`에 있습니다.
- 뮤테이션 시드: `dialog-deadline` 774598147(7/7), `open-card-waits` 962108809(16/16), `work-question-handoff` 267291261(16/16), `git-guard-recheck` 1466667972(16/16), `report-refused-once` 272486187(16/16), `merge-notice-decision` 1074065438(12/12), `reconcile-store` 1611948904(15/15).
- 새로 쓴 감시 시험은 모두 뮤테이션 시험이 함께 씁니다(20% 기준을 넘음).

## 갈래별 기록

`deadline.md`(848), `waits.md`(846, 847), `recheck.md`(845, 849)는 합치기 전의 기록입니다. 거기에 "아직 확인하지 않음"으로 남긴 것은 위의 시험에서 확인했습니다. 합친 뒤 두 곳을 바꿨습니다.

- `src/store.ts` `workDecisionEndedAt`: 답 없이 시간이 끝난 질문도 "기다림이 끝난 시각"으로 셉니다. 세지 않으면 멈춘 작업의 질문이 끝나는 순간 바로 상태를 묻거나 멈춤으로 알립니다.
- `src/hub.ts` `handleScopedUiRequest`: 다시 온 요청은 저장된 첫 기한을 그대로 씁니다. `deadline.md`의 계산 방법(만든 시각 + timeout)은 이것으로 바뀌었습니다.

## 남은 것

전수 테스트는 작업 0f5a41be, 3733c3bb와 묶어 한 번 돌립니다. 통합과 실행은 0f5a41be가 맡습니다.

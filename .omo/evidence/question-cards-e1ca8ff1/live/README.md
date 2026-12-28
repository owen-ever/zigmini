# 버그 845~849 실제 동작 확인 스크립트

질문 카드 하나를 격리 게이트웨이(임시 홈, 실제 게이트웨이·브리지·고정 엔진, 대본 모델)에서 처음부터 끝까지 움직입니다. 시험 모음에는 넣지 않는 증거용 도구입니다.

| 파일 | 하는 일 |
| --- | --- |
| `run.ts` | 시나리오, 확인 8개, 멈춤 모드, 정리 |
| `model.ts` | `run.ts`가 쓴 도구 호출 대본을 그대로 따르는 모델 |
| `ask-extension.ts` | 기한이 있는 `ctx.ui.select`를 여는 시험용 도구 `qc_ask` |
| `before.json` | 고치기 전 코드(dev `c0f4b0a71`)의 결과 |

## 실행

```
bun run heavy test --clean-env -- bun .omo/evidence/question-cards-e1ca8ff1/live/run.ts --out <결과.json>
bun run heavy test --clean-env -- bun .omo/evidence/question-cards-e1ca8ff1/live/run.ts --hold <폴더> --out <결과.json>
```

- 확인이 모두 통과하고 남은 프로세스와 폴더가 없을 때만 종료 코드가 0입니다.
- 재확인 두 번은 제품의 30초 제한이 지나야 하므로 한 번 도는 데 2분쯤 걸립니다.
- 멈춤 모드는 `card-open`, `card-expired`, `recheck-refused`, `no-longer-needed`에서 `READY {"stage","webUrl"}` 한 줄을 찍고 `<폴더>/<단계>.go` 파일을 기다립니다(단계마다 최대 30분).
- 브라우저는 `webUrl`만 열면 됩니다. 이 맥에서 여는 웹에는 로그인이 없습니다. 새 프로필에는 둘러보기 안내가 먼저 나오므로 "건너뛰기"(Skip)를 누릅니다.
- `card-open`의 카드는 20분 동안 열리는 별도 카드입니다. `.go`가 생기면 지우고 15초 카드로 시나리오를 시작합니다. 고치기 전 코드에서는 버그 848 때문에 이 카드도 5초 뒤에 끝납니다.

## 고치기 전 결과: 8개 모두 실패

| 확인 | 본 것 | 원인 |
| --- | --- | --- |
| 848a | 확인함 기한 15초, 대화창 기한 5초 | 대화창은 `DialogGate`의 기한, 확인함은 엔진의 기한을 씁니다 |
| 848b | 15초 카드의 기다림이 5초에 끝남 | `DialogGate`가 늘 `approvalTimeoutMs`를 씁니다 |
| 847 (새 지시 전) | 저장된 상태는 `waiting`, 웹은 `waiting_input` | `judgeRun`이 끝난 카드도 셉니다. 846과 섞이지 않은 847의 원인입니다 |
| 846a | 카드 `needs_review/context_changed`, 저장된 상태 `waiting_input` | `expiredUnansweredQuestion`이 `pending`만 봅니다 |
| 847 | 새 지시를 마친 뒤에도 웹은 `waiting_input` | 위의 두 원인이 겹칩니다 |
| 849 | 30초 뒤의 거절(400 `invalid_decision`)이 카드에 없고 `context_changed`로 남음 | `noteReplacementRejected`가 `submitted`일 때만 적습니다 |
| 845 | `progress` 보고는 받았지만 카드가 열려 있음 | `no_longer_needed`를 읽는 코드가 없어 보통 진행 보고로 저장합니다. 노트의 400은 `question` 보고에서 납니다 |
| 846b | 완료 보고가 409 `required_decisions_pending`, 카드 `recheck_incomplete` | 846a와 같은 조건입니다. 새 지시 없이 재확인만 눌렀습니다 |

845가 실패하면 카드가 남으므로 스크립트가 확인함의 삭제로 지우고 다음 단계로 갑니다(`before.json`의 `notes`).

## 멈춤 모드 확인

고치기 전 코드에서 네 단계가 모두 `READY`를 찍었습니다. `card-expired`에서 새 프로필의 헤드리스 Chrome으로 로그인 없이 화면을 열어 끝난 카드와 작업 카드의 "Waiting for input"을 봤습니다. 마지막 단계에서 SIGTERM을 보내자 `CLEANED`가 나왔고 남은 프로세스와 폴더는 0개였습니다.

## 아직 확인하지 않음

- 고친 코드에서 8개가 모두 통과하는지: `bun run heavy test --clean-env -- bun .omo/evidence/question-cards-e1ca8ff1/live/run.ts --out .omo/evidence/question-cards-e1ca8ff1/live/after.json`
- 고친 코드에서 `card-open` 카드가 `.go`까지 열려 있는지: `bun run heavy test --clean-env -- bun .omo/evidence/question-cards-e1ca8ff1/live/run.ts --hold <폴더> --out <결과.json>`

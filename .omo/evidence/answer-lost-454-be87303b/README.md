# 버그 454: 주인의 답이 B에게 전달되지 않고 요청이 interrupted로 닫힘 (작업 be87303b)

기준 커밋은 `4f9077787`입니다. 재현은 고정 대기 없이 순서를 코드로 정했습니다.

## 재현과 두 실패 기록의 비교

실제 엔진과 게이트웨이 코드를 쓰는 계약 시험에서 B의 기록 조회(`get_entries`)를 주인의 답이 저장될 때까지 붙잡았습니다. 이 조회가 질문한 턴의 소비 증거(B의 세션이 입력을 읽었다는 기록)를 만듭니다.

| 항목 | 2026-11-26, 2026-12-22 기록 | 재현 |
| --- | --- | --- |
| 요청 상태 | running, waiting_owner, running, interrupted | 같음 |
| final_reply | interrupted, result_missing | 같음 |
| 질문한 턴과 새 입력의 순서 | 질문한 턴 전달, waiting_owner, 답 입력, 질문한 턴 정리, result_missing (2026-12-22 기록) | 같음. 답 입력과 정리 사이에 소비 증거가 기록됨 |
| 답 입력의 전달 | 전달(admitted)되지 않음 | 같음 |
| B의 모델 요청 | request 0, 1. answer 없음 | 같음 |
| 남은 확인 결정 | pending, agent_tool_migration | 같음. 정상으로 끝난 실행에도 있으므로 이 버그와 관계없음 |
| 질문 결정 | needs_review, receipt_unknown | 단위 재현에서 같음. 답을 보낸 뒤 30초(`src/decisions.ts`의 `receiptMs`)가 지나면 이 상태가 됨 |
| errors | 비어 있음 | 같음 |

## 순서별 결과 (고치기 전, 저장소 단위)

| 순서 | 결과 |
| --- | --- |
| 답, 소비 증거, 정리 | interrupted. 답이 사라짐 |
| 소비 증거, 질문, 답, 정리 | 정상. 답이 정리보다 먼저 들어온 것만으로는 생기지 않음 |
| 정리, 답 | 정상 |
| 답, 소비 증거, 질문한 턴의 결과 제출 | completed. B는 답을 받지 못함 |
| 질문 두 개에 답, 첫 답의 턴이 결과 없이 끝남 | interrupted. 둘째 답이 사라짐 |
| 하위 요청의 회신이 답보다 먼저 전달되고 그 턴이 결과 없이 끝남 | interrupted. 답이 사라짐 |
| 질문이 삭제됨, 또는 질문이 없음. 결과 없이 끝남 | interrupted. 맞는 동작 |

붙잡지 않은 실제 실행 3회 가운데 2회에서도 소비 증거는 `waiting_owner`보다 늦게 기록됐습니다(`contract-before.txt`의 `native2`, `native3`).

## 고친 뒤

주인의 답이 전달을 기다리는 동안 요청은 `waiting_owner`로 남습니다(`src/store.ts`의 `resumeAgentRequest`).

- 같은 순서에서 B는 답을 한 번 받고, 결과는 요청자에게 한 번 갑니다. 답을 저장한 뒤 게이트웨이를 강제로 멈추고 다시 띄워도 같습니다. 두 경우 모두 같은 답을 두 번 제출합니다.
- 평소 순서(기존 Q-06, Q-07, Q-13)는 그대로 통과합니다.
- 기다릴 답이 없이 결과 없이 끝나면 `interrupted`이고, 답을 기다리는 동안 취소하면 `cancelled`입니다.

## 파일

- `store-order-before.txt`: 고치기 전 순서별 상태 기록. P9는 주인의 질문과 관계없는 버그 693입니다.
- `unit-after.txt`, `contract-after.txt`: 고친 뒤의 단위 시험과 계약 시험.
- `mutation.txt`: 뮤테이션 71개 파일의 시드와 결과. 버그 454를 감시하는 시험은 변이를 모두 잡았고, 이 변경과 관계없는 두 시험에서 변이 3개가 살아남았습니다. 이 빈틈은 버그 694로 기록하고 감시 3개를 더했습니다. 더한 뒤에는 같은 시드, 해당 줄의 변이 후보 전부, 새 시드에서 살아남은 변이가 0개입니다.

- `unit-before.txt`: 고치기 전 `test/unit/agent-collaboration-questions.test.ts`. 4건 실패, 8건 통과.
- `contract-before.txt`: 고치기 전 계약 재현과 붙잡지 않은 실행 3회. 재현용 임시 시험 하나는 `receipt_unknown`을 기다리는 방식이 잘못되어 시간을 넘겼습니다. 이 항목은 단위 재현으로 확인했습니다.

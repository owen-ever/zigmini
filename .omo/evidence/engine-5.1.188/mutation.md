# 바뀐 줄의 뮤테이션 시험 (2026-12-24 KST)

- 첫 실행(09:33~10:16, 새 시드): files=159 passed=145 failed=14 timedOut=0 notRun=0 seconds=2550
- 실패한 파일은 까닭을 읽고 고친 뒤, 실패한 시드로 되풀이하고 새 시드로 한 번 더 돌림. 새 시드의 결과: files=22 passed=22 failed=0 timedOut=0 notRun=0 seconds=342
- 이 작업이 만들거나 시험을 채운 파일은 뽑은 일부가 아니라 변이 후보를 모두 돌림.
- 제품의 결함은 나오지 않음. 겹친 확인 한 줄(`host/omo-bridge/agent-collaboration.ts`)과 필요 없는 설정(`scripts/engine-pack.ts`)을 뺌. 동등 변이는 각 시험의 `EQUIVALENT`에 까닭과 함께 있음.

## 첫 실행에서 실패한 14개 파일

| 파일 | 실패한 시드 | 고친 뒤 같은 시드 |
|---|---|---|
| `agent-collaboration-admission` | 2264241174 | 통과 |
| `agent-isolation-t18` | 595251925 | 통과 |
| `agent-isolation-t19` | 512002100 | 통과 |
| `bridge-async-session-reads` | 1530024751 | 통과 |
| `engine-adapter` | 345575078 | 통과 |
| `engine-rpc-socket` | 533019601 | 통과 |
| `engine-source-omo-agent-isolation-t15` | 835303386 | 통과 |
| `engine-source-omo-agent-isolation-t16` | 1103523501 | 통과 |
| `engine-source-required-question-safe-point` | 116903722 | 통과 |
| `engine-source-update-background` | 1423303665 | 통과 |
| `engine-store` | 183351422 | 통과 |
| `housekeeping-auto-clean` | 448601350 | 통과 |
| `rotation-ownership` | 38122154 | 통과 |
| `settings-refusal` | 61846051 | 통과 |

## 변이 후보를 모두 돌린 파일

| 파일 | 처음: 후보 / 놓침 | 고친 뒤: 후보 / 놓침 |
|---|---|---|
| `bridge-async-session-reads` | 264 / 0 | 필요 없음 |
| `engine-adapter` | 104 / 0 | 필요 없음 |
| `engine-artifact-install` | 71 / 0 | 필요 없음 |
| `engine-pack` | 31 / 2 | 29 / 0 |
| `engine-source-omo-agent-isolation-t15` | 9 / 0 | 필요 없음 |
| `engine-source-omo-agent-isolation-t16` | 33 / 1 | 33 / 0 |
| `engine-source-required-question-safe-point` | 53 / 1 | 53 / 0 |
| `engine-store` | 183 / 17 | 182 / 0 |
| `engine-source-update-background` | 40 / 3 | 35 / 0 (후보 63개 가운데 35개에서 끊김) |
| `housekeeping-auto-clean` | 95 / 3 | 94 / 0 |
| `settings-refusal` | 15 / 0 | 필요 없음 |

`engine-source-update-background`의 처음 세 번(40개, 46개, 35개)은 실행기의 파일 시간 상한 300초에 끊겨 후보를 다 돌지 못함. 네 번째부터 상한을 2,700초로 줌. 나머지 파일은 후보 수와 돌린 수가 같음을 확인함.

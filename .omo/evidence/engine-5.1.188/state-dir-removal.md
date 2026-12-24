# 버그 766: 감시의 상태 폴더를 두 곳에서 동시에 지움 (2026-12-24 16:13~16:22 KST)

엔진 원본 시험 `command-keeper`가 커밋 f0296f27a에서 `EPERM`으로 한 번 실패함. 함께 돌던 무거운 명령은 없었음.

| 확인 | 고치기 전 | 고친 뒤 |
|---|---|---|
| 실패한 시험을 60번 반복 | 두 지우기가 60번 모두 겹침, `EPERM` 13번, 실패 13번 | 겹침 0번, `EPERM` 0번, 실패 0번 |
| 순서를 고정하고 Bun의 진짜 `EPERM`을 `restore-session` 쪽에 줌 | 실패. 그 뒤의 종료 기록과 잠금 파일(`.lease`) 풀기가 돌지 않음 | 통과. 지우기가 하나뿐이라 겹치지 않음 |
| 같은 순서에서 `extension-state` 쪽에 줌 | 통과(이쪽은 오류를 받음) | 통과 |
| 엔진 시험 `state-dir-removal` | 고치지 않은 소스에서 실패 | 8개 통과 |
| 엔진 시험 `command-keeper` | 위의 실패 | 45개 통과 |
| 변이 7개 전부(시드 1682128783) | | 모두 잡음 |

지우는 자리는 네 곳(`extension-state.ts`, `restore-session.ts`, `tools/kill-bash.ts`, `stop-all.ts`)이고 모두 `removeMonitorStateDir` 하나를 씀. 고침은 이 함수에만 있음.

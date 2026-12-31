# 버그 908, 910, 911, 967의 확인 결과

2026-12-31 KST, 브랜치 `fix/heavy-slot-908-910-911-3d7cb095`(바탕 `488adc882`), 이 맥(코어 14개, 메모리 24GB)에서 돌렸습니다. `test:all`과 Android 전체 시험은 돌리지 않았습니다. 다음 버전의 묶음에서 한 번 돌립니다.

## 고치기 전 실패와 고친 뒤 통과

최종 시험을 바탕 코드(`488adc882`)와 고친 코드에 돌렸습니다. 시간은 가짜 시계입니다.

| 버그 | 새 시험 | 고치기 전 실패 | 고친 뒤 통과 |
| --- | --- | --- | --- |
| 908 | 9 | 8 | 9 |
| 910 | 13 | 11 | 13 |
| 911 | 11 | 10 | 11 |
| 967 | 3 | 1 | 3 |

고치기 전에도 통과한 새 시험은 바뀌면 안 되는 동작을 지킵니다.

- bug 908: another kind still needs two runs of its own and never goes by the runs of other commands
- 911: an owner whose record failed blocks others, never itself
- 967: a large command that waits for memory keeps its place, and a small one behind it that fits starts after the seconds of its rank
- 967: a command that waits for memory takes no slot, not even for a moment
- 910: the first android run at 08:49:37 keeps the 08:50:48 first test back until 08:52:37
- 910: absent machine, other owner and old history keep the full reservation

개선 741의 시험 28개는 고치지 않았고, 두 코드에서 모두 통과합니다. 2026-12-23의 사고(타입 검사 6개), "3분 동안 혼자", 기록이 있는 명령의 시작, 큰 명령이 10분과 60분 뒤에 새 시작을 막는 것이 들어 있습니다.

## 2026-12-31 10:23:44의 줄을 넣은 재현

전체 자리는 4이고, 기록 없는 뮤테이션 하나가 돌고, 14개가 기다립니다. 줄을 선 시각과 종류, 뮤테이션의 메모리(최대 2.85 GiB, 지금 0.05 GiB)는 실제 값입니다. 나머지는 가정입니다: 뮤테이션은 10:29:47에 끝나고, 기다리는 명령은 저마다 1분 돌고 0.2 GiB를 쓰며, 뒤에 선 명령이 먼저 확인합니다.

| 코드 | 뮤테이션이 도는 동안 시작 | 끝난 뒤의 순서(줄을 선 순서의 번호) |
| --- | --- | --- |
| 고치기 전 | 없음 | 1, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 2, 3 |
| 고친 뒤, 옛 기록 | 없음 | 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14 |
| 고친 뒤, 앱 테스트가 새 도구로 한 번 성공함 | 3(앱 테스트) | 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14 |

도는 동안 시작하지 못하는 까닭은 메모리 규칙입니다. 패치 예정 노트의 개선 969에 적었습니다.

## 시험과 타입 검사

| 검사 | 결과 |
| --- | --- |
| `bun run typecheck` | 종료 코드 0 |
| `heavy-schedule`, `heavy-use`, `heavy-turn`, `heavy-queue` 시험 | 122 통과, 0 실패 |
| `heavy-slot` 시험 | 205 통과, 0 실패 |
| 나머지 헤비슬롯 시험 13개 파일 | 0 실패(윈도우에서만 도는 시험은 건너뜀) |
| `work-status-web`, `work-status`, `doc-tests` 시험 | 57 통과, 0 실패 |
| 문서를 읽는 시험 6개 파일(`manual`, `doc-links` 등) | 102 통과, 0 실패 |

웹·문서 묶음은 처음에 1개가 실패했습니다. 908에서 지운 코드의 예외 표시가 `doc-tests.test.ts`에 남아 있었고, 그 표시를 지웠습니다.

## 뮤테이션

새 시험 41개 가운데 40개가 뮤테이션이 돌리는 감시 시험입니다. 결과 파일은 `mutation/` 폴더에 있고, 이름에 시드가 있습니다. 시드는 실행마다 새로 뽑았습니다.

| 대상 | 잡은 변이 | 시드 |
| --- | --- | --- |
| `src/heavy-slot.ts`에서 바뀐 줄의 변이 전부 | 55개 가운데 54개, 시험을 더한 뒤 남은 1개도 잡음(55/55) | 전부 돌리므로 없음 |
| `heavy-slot` 표본 | 16/16 | 500234178 |
| `heavy-schedule` 전부 | 225/225 | 1513206429 |
| `heavy-use`와 `tree-use` 전부 | 173/173 | 1581221177 |
| `heavy-order` 전부 | 87/87 | 1321531260 |
| `heavy-turn` 전부 | 47/47 | 1876378940 |
| `heavy-queue` 전부 | 36/36 | 983402852 |
| `windows-heavy` 표본 | 32/32 | 1140024762 |
| `work-heavy-web` 표본 | 24/24 | 626952675 |

- 첫 실행에서 `heavy-queue` 8개, `heavy-schedule` 2개, `heavy-slot` 3개가 살아남았습니다. 시험을 더하거나 필요 없는 코드를 지웠습니다.
- 마지막에 남은 1개는 버그 967의 줄이었습니다. 순서는 지켜지지만, 메모리를 기다리는 명령이 자리를 잠깐 잡았다가 놓는 변이입니다. "메모리를 기다리는 명령은 자리를 한순간도 잡지 않는다"는 시험을 더했습니다.
- `heavy-use`와 `heavy-turn`은 967을 넣기 전에 돌렸습니다. 그 뒤로 이 파일들은 주석 한 줄만 바뀌었습니다.
- 새로 뺀 동등 변이는 없습니다.

## 실제 기록의 재생

`replay.md`에 있습니다.

# 버그 1120: 글을 밀 때 밀기가 풀림 (작업 5ce4d2d0)

2027-01-02 KST. 브랜치 `fix/swipe-hold-5ce4d2d0`, 시작한 커밋은 098197479입니다.

## 원인의 근거 (코드)

| 까닭 | 고치기 전 코드 | 근거 |
|---|---|---|
| 밀다가 높이가 8dp를 넘음 | `referenceSwipeCancels`가 이미 시작한 밀기도 취소함 | `ReferenceSwipe.kt`의 `abs(dy) > touchSlop` |
| 같은 때 목록이 손가락을 가져감 | `messageSwipe`가 움직임을 가져가지 않음 | `ChatScreen.kt`, Compose foundation 1.10.0 `Draggable.kt`의 `processAwaitTouchSlop` |
| 움직이는 목록에 손가락을 댐 | 목록이 닿는 순간 가져가고, 방향을 가리지 않고 모든 움직임을 씀 | 같은 파일의 `processInitialDownState`, `processDraggingState`. `Scrollable.kt`의 `shouldScrollImmediately` |

까닭이 아닌 것도 코드로 확인했습니다. 새 답이 와서 화면이 다시 그려져도 밀기는 다시 시작하지 않습니다. 앱이 넘기는 동작은 화면 밖에서 한 번만 만들기 때문입니다(`MainActivity.kt`의 `AppActions`).

## 시험으로 본 것

같은 시험(`SwipeHoldScreenTest`)을 고치기 전 코드와 고친 코드에서 돌렸습니다.

| 시험이 보는 것 | 고치기 전 | 고친 뒤 |
|---|---|---|
| 활 모양으로 밀면 참조가 되고 목록은 가만히 있음 | 풀림 | 됨 |
| 같은 길로 오른쪽으로 밀면 북마크가 됨 | 풀림 | 됨 |
| 아직 움직이는 목록에 손가락을 대고 곧게 밈 | 풀림 | 됨 |
| 한쪽만 되는 글: 되는 쪽은 밀기, 안 되는 쪽은 스크롤 | 되는 쪽도 스크롤됨 | 됨 |
| 비스듬한 스크롤 7가지가 밀기 없는 목록과 똑같이 움직임 | 됨 | 됨 |
| 두 번째 손가락이 닿으면 밀기가 끝나고 스크롤됨 | 됨 | 됨 |
| 두 번 눌러 끌면 글을 고름 | 됨 | 됨 |

- `tests/before.txt`: 고치기 전 코드의 결과입니다.
- `tests/after.txt`: 고친 코드의 결과입니다. 커밋한 시험 파일로 돌렸습니다.
- `mutation/messageSwipe-changed-lines.txt`: 지금의 시험을 고친 코드와 그 변이 10개에서 돌린 결과입니다. 고친 코드(`none`)는 통과했고, 살아남은 변이는 없습니다.
- `mutation/android-reference-swipe-*.txt`: 밀기 규칙(`ReferenceSwipe.kt`)의 변이 51개를 모두 돌린 결과입니다. 시드는 1051537532357933이고, 살아남은 변이는 없습니다. 뺀 6개는 까닭과 함께 적혀 있습니다.
- `tests/whole-app.txt`: 앱 전체 시험의 결과입니다. 1107번의 시험 하나만 실패했습니다.

전체 시험과 변이 시험 뒤에 `SwipeHoldScreenTest`의 설명 한 줄과 이름 두 가지(`recorded`, `everyRecordedSwipe…`)를 바꿨습니다. 시험의 내용은 같습니다. 위 결과 파일에는 바꾸기 전 이름이 있습니다.

## 아직 하지 않은 것

- 운영자의 폰에서 손가락의 길을 기록하지 못했습니다. 무선 디버깅이 켜져 있을 때 폰이 이 맥의 키를 받지 않았고(`SSLV3_ALERT_CERTIFICATE_UNKNOWN`), 그 뒤로 꺼졌습니다. 지금 시험의 길은 모두 만든 것입니다.
- 고친 앱을 진짜 폰에 설치하지 않았습니다. 설치는 운영자의 허가가 따로 필요합니다.

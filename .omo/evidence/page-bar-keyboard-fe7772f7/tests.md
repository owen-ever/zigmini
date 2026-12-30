# 시험 기록: 아래 메뉴가 키보드와 함께 내려가고 올라옴 (fe7772f7)

수는 모두 시험 개수입니다.

## 새 시험
- 새 시험 9개 중 2개가 뮤테이션 감시입니다(22%).
- `MotionGuardTest`: 2개
- `PageBarKeyboardTest`: 7개

## 통과 확인
- 확인 트리 `c84585a8e`에서 시험 클래스 38개, 시험 378개 중 376개가 통과했습니다(2026-12-30 11:03:01 KST에 끝남, 종료 코드 1). 실패한 2개는 시험 쪽 문제라 시험을 고쳤습니다.
- 여섯 변경을 합친 트리(`bundle-next-f4f8f4e3`)에서 시험 클래스 30개, 시험 302개를 돌려 실패가 없었습니다(2026-12-30 12:05:33 KST에 끝남, 종료 코드 0, `BUILD SUCCESSFUL`). 고친 시험도 들어 있습니다.
- 그 뒤 3f00c800의 `markCover`를 같은 값을 내는 더 짧은 식으로 바꿨습니다. 바꾼 뒤의 시험은 합친 앱(커밋 `d38137f1b`)의 전체 테스트에서 통과했습니다(2026-12-30 13:20:14 KST에 끝남). `PageBarKeyboardTest` 7개, `MotionGuardTest` 13개, 실패 0개입니다.

## 옛 코드에서의 실패 확인
8735b5c40의 제품 코드에 새 시험을 돌렸습니다. 옛 코드에 없는 이름만 옛 동작으로 채웠습니다.
- `MotionGuardTest.aKeyboardLowerThanTheBarTakesAllOfItsRoomEvenly`: [99, 67, 50, 2]가 아니라 모두 0. 키보드가 보이면 자리가 바로 없어짐
- `MotionGuardTest.theKeyboardTakesTheRoomOfTheBarBeforeAnyOther`: [99, 60, 1, …]이 아니라 모두 0. 키보드가 보이면 자리가 바로 없어짐
- `PageBarKeyboardTest.aKeyboardLowerThanTheBarHasItGoneWhenItIsOpen`: `the composer goes one way`: 작성 칸이 먼저 내려갔다가 400에서 다시 올라감
- `PageBarKeyboardTest.aKeyboardThatFloatsLeavesTheBarInItsPlace`: 떠 있는 키보드에도 막대가 없어지고 작성 칸이 576에서 390으로 내려감
- `PageBarKeyboardTest.aKeyboardThatTurnsBackTurnsTheBarWhereItIs`: 움직이는 중간에 막대가 없음(null). 바로 없어짐. 고친 시험으로 다시 확인
- `PageBarKeyboardTest.aStartWithTheKeyboardOpenAndAFoldMoveNothingAndAKeyboardGoneAtOnceMovesOnlyTheBar`: `the bar comes up`: 막대가 첫 프레임부터 252에 서 있음
- `PageBarKeyboardTest.inTheLowSpecLookTheBarIsThereOrGoneAtOnceAndTheComposerStillGoesOneWay`: `up`: 작성 칸이 576에서 390으로 내려갔다가 올라감
- `PageBarKeyboardTest.noPressReachesTheBarOnItsWayDownAndOneDoesOnItsWayUp`: 올라오는 길에 `page-bar`가 화면에 없음
- `PageBarKeyboardTest.theComposerGoesOneWayAndTheBarGlidesDownWithTheKeyboardAndUpAfterIt`: `the composer waits for the keyboard`: 작성 칸이 576이 아니라 390

## 뮤테이션
- 시드 4311278865834754854, 모든 변이, 2026-12-30 12:06:01 KST에 끝남, 종료 코드 1. 움직임 규칙 전체는 mutants=66 excluded=3 chosen=63, 잡은 변이 59개, 살아남은 변이 4개입니다. 기록은 `mutation-motion-seed4311278865834754854.txt`입니다.
- `barRoom`: 잡은 변이 11개, 살아남은 변이 0개, 제외 3개.
- 제외한 3개는 경계 변이입니다. 키보드 높이가 다 올라온 높이와 같을 때, 막대 높이와 같을 때, 다 올라온 높이가 막대와 같을 때 두 길의 값이 같습니다. 컴파일된 코드에서 세 위치를 확인했습니다.
- `markCover`를 바꾼 뒤 다시 돌렸습니다: 시드 8426899580194673086, 모든 변이, mutants=68 excluded=4 chosen=64, 살아남은 변이 0개(2026-12-30 13:22 KST). 기록은 `../bundle-f4f8f4e3/mutation-app/motion.txt`입니다.

## 초점 테두리의 고침 (작업 f4f8f4e3, 2026-12-30)

시험 패키지(`1ded50635`)에서 손가락으로만 써도, 확인함에 들어갔다 나오면 메뉴의 "확인함"에 초점 테두리가 남았습니다.

- **원인(테스트로 입증):** 숨은 메뉴의 초점을 막는 줄 `focusProperties { canFocus = bar }`가 메뉴가 보일 때도 "초점을 받는다"고 정했습니다. 버튼은 손가락으로 쓸 때 초점을 받지 않는 것이 기본인데, 그 기본이 덮였습니다.
- **고침:** 숨을 때만 막고 보일 때는 정하지 않습니다(`ui/Motion.kt` `noFocusWhen`). 앱에서 `canFocus`를 정하는 곳은 이 한 곳뿐입니다.
- 새 테스트 3개 중 1개가 뮤테이션 감시입니다(33%).

| 코드 | 손가락: 초점이 남지 않음 | 숨은 메뉴: 키가 듣지 않음 | 나머지 |
|---|---|---|---|
| 고치기 전(14:47~14:51 KST) | 실패: `inbox-open`이 `Focused = 'true'` | 통과 | 통과 |
| 고친 뒤(14:51~14:56 KST) | 통과 | 통과 | 클래스 10개, 테스트 172개, 실패 0개 |

키보드로 쓸 때 초점이 "확인함"으로 돌아오는 것은 원래 있던 `ScreensTest.withAKeyboardTheInboxTakesFocusEscapeClosesItAndFocusReturnsToItsButton`이 지킵니다. 고친 뒤에도 통과했습니다.

움직임과 초점 규칙의 뮤테이션: `seed=6713083728647818759 mutants=71 excluded=4 chosen=67`, 살아남은 변이 0개. 기록은 `mutation-motion-focus.txt`입니다.

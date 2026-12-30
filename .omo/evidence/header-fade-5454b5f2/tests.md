# 시험 기록: 머리말 아래에서 메시지가 흐려짐 (5454b5f2)

다섯 변경을 합친 확인 트리에서 돌린 결과입니다. 수는 모두 시험 개수입니다.

## 새 시험
- 새 시험 8개 중 2개가 뮤테이션 감시입니다(25%).
- `ChatEdgeScreenTest`: 6개
- `ChatRowsGuardTest`: 2개

## 통과 확인
- 확인 트리 `c84585a8e`에서 시험 클래스 38개, 시험 378개를 한 번에 돌려 376개가 통과했습니다(2026-12-30 11:03 KST에 끝남, 종료 코드 1).
- 실패한 2개(`PageBarScreenTest`, `PageBarKeyboardTest`에서 하나씩)는 시험 쪽 문제라 시험을 고쳤습니다. 제품 코드는 그대로입니다.
- 고친 두 클래스는 여섯 변경을 합친 트리에서 다시 돌렸습니다. 시험 302개 중 실패 0개입니다(2026-12-30 12:05:33 KST에 끝남).

## 옛 코드에서의 실패 확인
8735b5c40의 제품 코드에 새 시험을 돌렸습니다. 옛 코드에 없는 이름만 옛 동작으로 채웠습니다.
- `ChatEdgeScreenTest.aMessageFadesIntoThePageUnderTheHead`: `no word and no message is cut at the head`: 메시지가 머리말에서 잘림
- `ChatEdgeScreenTest.aMessageThatTheChatGoesToStandsClearOfTheFade`: 날짜가 24dp 이상이 아니라 16dp에 섬
- `ChatEdgeScreenTest.aNoticeAboveTheMessagesDoesNotFade`: `under the notice the messages fade`: 알림 아래에서 흐려지지 않음
- `ChatEdgeScreenTest.atTheStartOfTheChatNothingStandsInTheFade`: 첫 날짜가 24dp 이상이 아니라 16dp에 섬
- `ChatEdgeScreenTest.besideTheRailALineDividesTheMessagesFromTheHeadAndNothingFades`: 옛 코드에서도 통과. 넓은 화면은 바뀌지 않아야 한다는 것을 지킵니다
- `ChatEdgeScreenTest.whatStandsInTheFadeIsStillPressedAndPulled`: 옛 코드에서도 통과. 새 덮개가 누르기와 끌기를 막지 않는 것을 지킵니다
- `ChatRowsGuardTest.thePageCoversTheMessagesAtTheHeadAndLeavesThemSlowly`: 0 위치의 덮임이 1이 아니라 0. 덮개가 없음
- `ChatRowsGuardTest.theStepsOfTheFadeAreEqualAndKeepBothEnds`: [1, 0]이 아니라 [0, 0]. 덮개가 없음

## 뮤테이션
- `mutation-chat-rows-seed4311278865834754854.txt`: seed=4311278865834754854 mutants=102 excluded=3 chosen=99. 잡은 변이 99개, 살아남은 변이 0개입니다.
- 합친 앱(`d38137f1b`)에서 다시 돌렸습니다: 시드 8426899580194673086, 변이 107개, 살아남은 변이 0개. 기록은 `../bundle-f4f8f4e3/mutation-app/chat-rows.txt`입니다.

## 스크롤할 때와 가만히 있을 때의 CPU
가상 폰(안드로이드 15)에서 흐림만 다른 두 앱을 번갈아 세 회씩 쟀습니다(2026-12-30 14:13~14:17 KST, `fade-check.ts … costs:3`, 원본 `costs.json`). 스크롤은 한 회에 약 10초입니다.

| 앱 | 가만히 있을 때 CPU | 스크롤할 때 CPU(세 회) | 평균 | 초당 화면 수 | 장면 시간의 90% 자리 |
|---|---|---|---|---|---|
| 고치기 전(`8735b5c40`) | 0% | 33.6, 34.8, 34.4 | 34.3% | 58.7~58.9 | 24, 18, 18ms |
| 고친 뒤 | 0% | 33.9, 33.8, 33.5 | 33.7% | 58.8~58.9 | 25, 25, 26ms |

CPU와 초당 화면 수는 늘거나 줄지 않았습니다. 장면 시간의 90% 자리는 고친 뒤가 조금 깁니다. 가상 폰의 세 회뿐이라 실제 폰에서도 그런지는 모릅니다.

## 저사양 모드
합친 앱(`1ded50635`과 같은 코드)에서 저사양 모드를 켜고 찍었습니다(14:29 KST). 사진은 저장소에 넣지 않고 이 맥의 작업 폴더 `lowspec/`에만 있습니다. 앱이 저장한 값으로 켜진 것을 확인한 뒤에 찍습니다.
라이트와 다크 모두 메시지가 머리말 아래에서 흐려지고, 버튼은 단색입니다.

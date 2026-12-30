# 시험 기록: 아래 메뉴의 선택 표시가 옆으로 미끄러짐 (3f00c800)

수는 모두 시험 개수입니다.

## 새 시험
- 새 시험 8개 중 2개가 뮤테이션 감시입니다(25%).
- `MotionGuardTest`: 2개
- `PageBarScreenTest`: 6개

## 통과 확인
- 여섯 변경을 합친 트리(`bundle-next-f4f8f4e3`)에서 시험 클래스 30개, 시험 302개를 돌려 실패가 없었습니다(2026-12-30 12:05:33 KST에 끝남, 종료 코드 0).
- 그 뒤 `markCover`를 같은 값을 내는 더 짧은 식으로 바꿨습니다(커밋 `0a173b6ae`). 바꾼 뒤의 결과: 합친 앱(커밋 `d38137f1b`)의 전체 테스트에서 통과했습니다(2026-12-30 13:20:14 KST에 끝남). `PageBarScreenTest` 6개, `MotionGuardTest` 13개, 실패 0개입니다.

## 옛 코드에서의 실패 확인
8735b5c40의 제품 코드에 새 시험을 돌렸습니다. 옛 코드에 없는 이름만 옛 동작으로 채웠습니다. 8개가 모두 실패했습니다.
- `MotionGuardTest.theMarkCoversWhatItStandsOn`: 1.25 위치에서 1번 항목이 0.75가 아니라 1로 덮임. 옛 표시는 항목 하나에만 통째로 섭니다
- `MotionGuardTest.theMarkOfTheChosenOneStandsOnItsItemAndGoesEvenlyToTheNext`: 항목 사이 위치가 [125, 376]이 아니라 [251, 501]. 중간 위치가 없습니다
- `PageBarScreenTest.aFoldAnUnfoldAndAnotherWidthMoveNothing`: `without a jump`: 첫 프레임에 2로 뜀
- `PageBarScreenTest.aFrameOfTheWayComposesNothingAndAtRestNoFrameIsAskedFor`: `the mark went on`: 3.0에서 3.0으로, 움직이는 중간이 없음
- `PageBarScreenTest.aPressOnTheWayTurnsTheMarkFromWhereItIs`: `it goes on from there`: 누른 다음 프레임에 바로 1.0
- `PageBarScreenTest.inTheLowSpecLookTheMarkChangesAtOnce`: `without a jump`: 저사양이 아닌 첫 단계에서 2로 뜀
- `PageBarScreenTest.theMarkGoesSidewaysToTheNewPageAndPastThoseBetween`: `without a jump`: 첫 프레임에 2로 뜀
- `PageBarScreenTest.theWordsTakeTheirColorFromTheMarkAsItComesAndTheCountStaysOverIt`: `the page it leaves`: 떠나는 글자색이 중간 색 없이 바뀜

## 뮤테이션
- 바꾸기 전의 `markCover`에서 변이 4개가 살아남았습니다(시드 4311278865834754854, 2026-12-30 12:06 KST). 넷은 값이 달라지지 않는 변이였습니다. 제외 목록에 넣지 않고, 그런 변이가 생기지 않는 더 짧은 식으로 코드를 바꿨습니다.
- 바꾼 뒤: 시드 8426899580194673086, 모든 변이, 커밋 `d38137f1b`, 2026-12-30 13:22 KST. 움직임 규칙 전체는 mutants=68 excluded=4 chosen=64, 살아남은 변이 0개입니다. 기록은 `../bundle-f4f8f4e3/mutation-app/motion.txt`입니다.

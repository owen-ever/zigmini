# 시험 기록: 작업 화면을 떠나면 작업 상세가 닫힘 (14dfda7e)

다섯 변경을 합친 확인 트리에서 돌린 결과입니다. 수는 모두 시험 개수입니다.

## 새 시험
- 새 시험 5개 중 2개가 뮤테이션 감시입니다(40%).
- `MoreFirstScreenGuardTest`: 2개
- `UsageWorkModelTest`: 2개
- `WorkDetailScreenTest`: 1개

## 통과 확인
- 확인 트리 `c84585a8e`에서 시험 클래스 38개, 시험 378개를 한 번에 돌려 376개가 통과했습니다(2026-12-30 11:03 KST에 끝남, 종료 코드 1).
- 실패한 2개(`PageBarScreenTest`, `PageBarKeyboardTest`에서 하나씩)는 시험 쪽 문제라 시험을 고쳤습니다. 제품 코드는 그대로입니다.
- 고친 두 클래스는 여섯 변경을 합친 트리에서 다시 돌렸습니다. 시험 302개 중 실패 0개입니다(2026-12-30 12:05:33 KST에 끝남).

## 옛 코드에서의 실패 확인
8735b5c40의 제품 코드에 새 시험을 돌렸습니다. 옛 코드에 없는 이름만 옛 동작으로 채웠습니다.
- `MoreFirstScreenGuardTest.aScreenOfMoreThatOpensStraightClosesWhatWasOpen`: 더보기 화면을 열어도 작업 상세가 남음
- `MoreFirstScreenGuardTest.anotherPageClosesTheDetailOfAWorkAndTheWorkPageKeepsIt`: 대화 화면으로 가도 작업 상세가 남음
- `UsageWorkModelTest.everyWayFromTheWorkPageClosesTheDetailWithItsReadAndALateAnswerDoesNotOpenItAgain`: `the page Chat closes the detail`: 상세가 닫히지 않음
- `UsageWorkModelTest.theWorkPagePressedAgainKeepsItsDetailAndTheReadOfIt`: 옛 코드에서도 통과. 작업 화면을 다시 눌러도 상세를 지키는, 이미 맞던 동작을 지킵니다
- `WorkDetailScreenTest.theWayBackToTheWorkPageShowsItsFirstScreenFromTheFirstFrameOn`: 돌아온 첫 프레임에 `work-page` 대신 상세가 보임

## 뮤테이션
- `mutation-more-first-screen-seed4311278865834754854.txt`: seed=4311278865834754854 mutants=29 excluded=0 chosen=29. 잡은 변이 29개, 살아남은 변이 0개입니다.

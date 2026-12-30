# 시험 기록: 로그인한 모델 계정을 앱에서 제거 (23ece008)

다섯 변경을 합친 확인 트리에서 돌린 결과입니다. 수는 모두 시험 개수입니다.

## 새 시험
- 새 시험 15개 중 4개가 뮤테이션 감시입니다(27%).
- `AccountsApiTest`: 1개
- `AccountsFlowTest`: 1개
- `AccountsGuardTest`: 4개
- `AccountsModelTest`: 4개
- `AccountsScreenTest`: 5개

## 통과 확인
- 확인 트리 `c84585a8e`에서 시험 클래스 38개, 시험 378개를 한 번에 돌려 376개가 통과했습니다(2026-12-30 11:03 KST에 끝남, 종료 코드 1).
- 실패한 2개(`PageBarScreenTest`, `PageBarKeyboardTest`에서 하나씩)는 시험 쪽 문제라 시험을 고쳤습니다. 제품 코드는 그대로입니다.
- 고친 두 클래스는 여섯 변경을 합친 트리에서 다시 돌렸습니다. 시험 302개 중 실패 0개입니다(2026-12-30 12:05:33 KST에 끝남).

## 옛 코드에서의 실패 확인
8735b5c40의 제품 코드에 새 시험을 돌렸습니다. 옛 코드에 없는 이름만 옛 동작으로 채웠습니다.
- `AccountsApiTest.aRemovalNamesTheAccountAndARefusalKeepsTheEnginesReason`: work의 제거 표시가 true가 아니라 false. 옛 앱은 표시를 읽지 않음
- `AccountsFlowTest.anAccountIsRemovedAfterItsQuestionAndTheLastOneWarns`: 제거 버튼이 없음
- `AccountsGuardTest.aRemovalEndsOnlyTheSignInOfItsAccount`: `starting`: 그 계정의 로그인으로 보지 않음
- `AccountsGuardTest.onlyTheGatewaysOwnMarkOffersARemoval`: (true, false)가 아니라 (false, false). 표시를 읽지 않음
- `AccountsGuardTest.theLastUsableAccountIsTheOneTheWebWarnsAbout`: `the only account`: 마지막 계정으로 보지 않음
- `AccountsGuardTest.theQuestionOfARemovalGoesWithItsAccount`: 계정이 없어져도 질문이 남음
- `AccountsModelTest.aRefusedRemovalSaysWhyAndReadsTheListAgain`: 단계가 REFUSED가 아니라 없음
- `AccountsModelTest.aRemovalAsksFirstAndThenTakesOnlyThatAccount`: `one question at a time`: 질문이 열리지 않음
- `AccountsModelTest.leavingTheScreenClosesTheQuestionAndDropsALateEnd`: 단계가 RUNNING이 아니라 없음
- `AccountsModelTest.removingAnAccountEndsItsOwnRunningSignInFirst`: 로그인 중인 계정 이름을 모름(null)
- `AccountsScreenTest.aMarkedAccountOffersItsRemovalBehindTheWebsQuestion`: 제거 버튼이 없음
- `AccountsScreenTest.theEndOfARemovalStandsAtItsAccountOrUnderItsProvider`: 제거 결과 줄이 없음
- `AccountsNarrowScreenTest.theQuestionOfTheLowestAccountComesIntoView`: 제거 버튼이 없음
- `AccountsScreenTest.theQuestionUnfoldsUnderItsAccountAndAtOnceInTheLowSpecLook`: 줄 높이가 146에서 바뀌지 않음. 질문이 없음
- `AccountsScreenTest.withAKeyboardTheQuestionGivesKeepTheFocus`: `account-remove-keep` 버튼이 없음

## 뮤테이션
- `mutation-accounts-seed4311278865834754854.txt`: seed=4311278865834754854 mutants=300 excluded=50 candidates=250 chosen=250. 잡은 변이 250개, 살아남은 변이 0개입니다.

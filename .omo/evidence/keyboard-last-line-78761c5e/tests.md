# 시험 기록: 키보드가 열려도 대화의 마지막 줄이 작성 칸 위에 남음 (78761c5e)

수는 모두 시험 개수입니다.

## 새 시험
- 새 시험 7개 중 2개가 뮤테이션 감시입니다(29%).
- `ChatFollowScreenTest`: 5개
- `MotionGuardTest`: 2개

## 통과 확인
- 여섯 변경을 합친 트리(`W/bundle-next-f4f8f4e3`)에서 시험 클래스 30개, 시험 302개를 돌려 실패가 없었습니다(2026-12-30 12:05:33 KST에 끝남, 종료 코드 0, `BUILD SUCCESSFUL`). 고친 시험도 들어 있습니다.
- 그 뒤 3f00c800의 `markCover`를 같은 값을 내는 더 짧은 식으로 바꿨습니다. 바꾼 뒤의 시험은 통과했습니다. 작업 f4f8f4e3이 합친 앱 `1ded50635`에서 돌림(2026-12-30 13:45 KST에 끝남). `ChatFollowScreenTest` 14개, `MotionGuardTest` 13개입니다.
- 사진 때문에 작성 칸이 커지는 경우는 `aComposerThatGrowsLeavesTheLastLineInSight`의 한 단계로 돌았고 통과했습니다. 필름은 없습니다.

## 옛 코드에서의 실패 확인
8735b5c40의 제품 코드에 새 시험을 돌렸습니다. 옛 코드에 없는 이름만 옛 동작으로 채웠습니다.
- `ChatFollowScreenTest.aChatALittleAboveItsEndMakesThatUpWithoutAJump`: `step 0 went by 0.0`: 줄이 따라가지 않음
- `ChatFollowScreenTest.aChatThatDoesNotFollowKeepsItsPlaceInLessRoomAndInMore`: 옛 코드에서도 통과. 따라가지 않는 대화는 제자리에 있는, 이미 맞던 동작을 지킵니다
- `ChatFollowScreenTest.aComposerThatGrowsLeavesTheLastLineInSight`: 다섯 줄 초안에서 1835가 아니라 1747. 첫 단계에서 실패해 사진 단계는 옛 코드에서 확인하지 못함
- `ChatFollowScreenTest.aPhoneThatFoldsBringsTheChatBackAtItsEnd`: 390x500에서 1835가 아니라 1491
- `ChatFollowScreenTest.theLastLineGoesWithTheComposerOnEveryFrameWhileTheKeyboardComesAndGoes`: 높이 816에서 1835가 아니라 1807. 마지막 줄이 가려짐
- `MotionGuardTest.aListALittleAboveItsEndNeverJumpsThere`: [16, 10, 160]이 아니라 [10, 0, 100]
- `MotionGuardTest.aListAtItsEndGetsThereAgainInLessRoom`: 3px 줄어든 자리에서 끝에 닿지 않음

## 뮤테이션
- 시드 4311278865834754854, 모든 변이, 2026-12-30 12:06:01 KST에 끝남, 종료 코드 1. 움직임 규칙 전체는 mutants=66 excluded=3 chosen=63, 잡은 변이 59개, 살아남은 변이 4개입니다. 기록은 `mutation-motion-seed4311278865834754854.txt`입니다.
- `endOffset`: 잡은 변이 4개, 살아남은 변이 0개.
- `markCover`를 바꾼 뒤 다시 돌렸습니다: 시드 8426899580194673086, mutants=68 excluded=4 chosen=64, 살아남은 변이 0개. 기록은 `../bundle-f4f8f4e3/mutation-app/motion.txt`입니다.

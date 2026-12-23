# 버그 717 Android 앱: 끊기기 직전에 보낸 채팅 글 지키기

`./android/build.sh test`가 통과했습니다(2026-12-23 23:31 KST, 270511de의 `f76daae48`과 합친 트리). core와 앱의 시험 1136개 가운데 실패는 0개, 건너뜀은 11개입니다. 디버그 APK도 만들었습니다. 고치기 전 앱에서 버그를 재현했고(아래 표), 뮤테이션도 통과했습니다.

처음 돌렸을 때 두 가지를 고쳤습니다.

- `AppModel.kt`의 컴파일 오류 하나. 화면 상태의 `gateways`가 저장소의 `gateways`를 가렸습니다.
- `AccountsFlowTest`의 시험 하나. 아래의 `AccountsModelTest`와 같은 까닭입니다.

## 고치기 전과 후

`LostTextTest.kt`는 고치기 전 앱에도 있는 이름만 쓰므로 두 코드에서 그대로 돕니다. `before-after.sh deb82e1be <폴더> <폴더>`로 돌렸습니다(2026-12-24 00:36, 00:46 KST).

| 시험 | 고치기 전(`deb82e1be`) | 고친 뒤 |
| --- | --- | --- |
| 끊긴 연결에 보낸 글이 다시 연결한 뒤 도착함 | 실패. `[fix it]`을 기대했지만 `[]` | 통과 |
| 끊긴 연결에 보낸 글이 앱을 다시 연 뒤 도착함 | 실패. `[fix it]`을 기대했지만 `[]` | 통과 |

## 바뀐 동작

- 게이트웨이가 `textReceipts: 1`로 답하면, 보낸 글은 입력칸에서 나와 "보내는 중" 말풍선이 됩니다. 영수증이나 같은 번호의 `message.user`가 오면 말풍선이 사라집니다.
- 다시 연결되면 첫 `state.snapshot` 뒤에, 확인되지 않은 글을 쓴 순서와 같은 번호로 다시 보냅니다. snapshot 전에 쓴 글은 그 뒤에 섭니다.
- 거절된 글은 "전해지지 않음", 영수증이 없는 옛 게이트웨이로 바뀌어 확인할 수 없는 글은 "전해졌는지 모름"이 됩니다. 두 경우에 "다시 보내기"와 "지우기"가 나옵니다.
- 연결이 끊겼거나 연결하는 중이면 글이 입력칸에 남습니다. 전에는 연결하는 중에 쓴 글을 OkHttp가 받아 두었다가 연결에 실패하면 버렸습니다.
- 확인되지 않은 글은 보내기 전에 기기에 저장합니다(`commit`). 저장본은 영수증이나 `message.user`가 오거나 사용자가 지우면 사라집니다. 거절된 글의 저장본은 상태와 함께 남습니다.
- 앱을 다시 열거나 그 게이트웨이로 돌아오면 저장된 글이 같은 상태로 나옵니다. "보내는 중"이던 글만 첫 snapshot 뒤에 쓴 순서와 옛 번호로 가장 먼저 나갑니다. 영수증이 없는 게이트웨이면 "전해졌는지 모름"이 됩니다.
- "전해지지 않음"과 "전해졌는지 모름"인 글은 저절로 나가지 않습니다. "다시 보내기"를 누르면 "보내는 중"으로 저장한 뒤 옛 번호로 대기열 끝에서 나갑니다. 상태가 없는 옛 저장본은 "보내는 중"으로 봅니다.
- 저장본은 게이트웨이마다 따로인 설정(`GatewayStore.settings`)에 있어서 다른 게이트웨이로 가지 않습니다. 게이트웨이를 앱에서 지우면 함께 지워지고, 임시 ID가 실제 ID로 바뀌면 함께 옮겨집니다.
- 읽을 수 없는 저장본은 글 단위로 버립니다. 저장에 실패해도 글은 보냅니다.

## 바뀐 파일 (`android/` 기준)

| 파일 | 내용 |
| --- | --- |
| `core/.../core/Outbox.kt` (새 파일) | 대기열 규칙과 저장본 인코딩·디코딩(순수 Kotlin) |
| `core/.../core/Chat.kt` | 참조를 저장할 수 있게 `MessageReference`에 `@Serializable` |
| `app/.../app/GatewayStore.kt` | 게이트웨이별 저장본 읽기·쓰기, ID 변경 때 옮기기 |
| `core/.../core/Protocol.kt` | `hello`에 `textReceipts`, 글에 `submissionId` |
| `core/.../core/strings/ScreensStrings.kt` | 한국어·영어 문구 5개(웹과 같은 문구) |
| `app/.../app/AppModel.kt` | 전송, 연결 상태, 수신, 게이트웨이 전환에 대기열 연결 |
| `app/.../app/MainActivity.kt` | 두 단추 연결 |
| `app/.../app/ui/OutboxRows.kt` (새 파일) | 말풍선과 두 단추 |
| `app/.../app/ui/Screens.kt` | 목록에서 말풍선 호출, 맨 아래로 가기 계산, `MessageRow`와 `ReferenceTag`를 `internal`로 변경 |
| `DESIGN.md` | 말풍선 설명 한 단락 |
| `app/src/test/.../AccountsModelTest.kt`, `AccountsFlowTest.kt` | 글을 보내기 전에 snapshot을 받게 함. 검사 내용은 그대로 |

저장은 메인 스레드에서 합니다. 게이트웨이 목록과 자격 증명도 이미 그렇게 `commit`하기 때문입니다. 스레드를 옮기지 않으므로 보내는 순서도 바뀌지 않습니다.

두 시험을 고친 이유: 이 시험들은 연결만 열고 snapshot 없이 글이 바로 나가기를 기대했습니다. 게이트웨이는 연결마다 `hello`에 snapshot으로 답합니다. 새 계약은 snapshot 전에 아무것도 보내지 않습니다.

## 시험

### `OutboxTest` (core, 17개)

| 시험 | 확인하는 것 |
| --- | --- |
| `aBreakBeforeTheGatewayTookTheTextStoresItOnceAfterTheReconnect` | 닿기 전에 끊긴 글이 한 번 저장됨 |
| `aBreakAfterTheGatewayStoredTheTextDoesNotStoreItTwice` | 저장 뒤 영수증만 잃은 글이 두 번 저장되지 않음 |
| `threeTextsAcrossABreakKeepTheirOrderAndTheirIds` | 세 글의 순서와 번호 유지 |
| `aTextWrittenBeforeTheSnapshotWaitsBehindTheOlderOnes` | snapshot 전에 쓴 글은 옛 글 뒤에 섬 |
| `nothingGoesOutTwiceOnOneConnection` | 같은 연결에서 다시 보내지 않음 |
| `anOlderGatewayGetsTheFramesItAlwaysGotAndNothingTwice` | 옛 게이트웨이에는 번호 없는 옛 프레임 |
| `aTextTakenByAnEarlierConnectionIsNotResentToAGatewayWithoutReceipts` | 확인할 수 없는 글은 저절로 다시 가지 않음 |
| `aRefusedTextGoesAgainWithItsIdAfterTheWaitingOnesOrLeaves` | 거절, 다시 보내기, 지우기 |
| `everyReceiptStateAndTheStoredMessageEndTheWait` | `stored`·`done`·`held`와 `message.user`가 기다림을 끝냄 |
| `theFrameCarriesEverythingTheMessageHasAndItsId` | 이미지·참조·보내기 방식·번호가 프레임에 들어감 |
| `savedTextsGoFirstWithTheirOldIdsAfterTheAppWasClosed` | 저장된 두 글이 옛 번호로 먼저 나가고, 한 번씩만 저장되고, 저장본이 사라짐 |
| `savedTextsAreNotResentToAGatewayWithoutReceipts` | 옛 게이트웨이에는 저장된 글을 다시 보내지 않음 |
| `aSavedTextKeepsEverythingWithItsState` | 이미지·참조·문서·보내기 방식·상태가 저장본에 남음 |
| `afterTheAppWasClosedOnlyATextStillOnItsWayGoesOutByItself` | 다시 연 뒤 "보내는 중"이던 글만 저절로 나감 |
| `aSavedCopyWithoutAStateIsOnItsWay` | 상태가 없는 옛 저장본은 "보내는 중" |
| `aBrokenSavedCopyIsDroppedAndItsReadableTextsStay` | 깨진 저장본은 버리고 읽을 수 있는 글은 남김 |
| `onlyAChatSocketDeclaresTextReceipts` | 알림 전용 연결은 기능을 알리지 않음 |

### `OutboxModelTest` (앱 모델, 18개)

| 시험 | 확인하는 것 |
| --- | --- |
| `aTextLostWithTheConnectionGoesAgainAtTheNextSnapshotAndEndsAsOneBubble` | 닿기 전 끊김, 말풍선 하나로 끝남 |
| `aTextStoredBeforeTheBreakIsConfirmedByItsReceiptAndShownOnceFromHistory` | 저장 뒤 끊김, 기록과 영수증 뒤 말풍선 하나 |
| `textsAcrossABreakKeepTheirOrderAndATextWrittenBeforeTheSnapshotWaitsBehindThem` | 세 글과 snapshot 전 글의 순서 |
| `anOlderGatewayGetsPlainFramesAndNothingIsResent` | 옛 게이트웨이는 전과 같음 |
| `aTextTakenBeforeTheGatewayLostReceiptsIsMarkedUnknown` | "전해졌는지 모름" 상태 |
| `aRefusedTextShowsTheReasonAndGoesAgainWithItsIdOrLeaves` | 거절 이유 표시, 다시 보내기, 지우기 |
| `aCommandAndAHeldTextLeaveTheOutboxWithoutAStoredMessage` | `done`·`held` 영수증 |
| `anUnconfirmedTextStaysWithTheGatewayItWasWrittenFor` | 다른 게이트웨이로 보내지 않고, 돌아오면 보냄 |
| `aKnownBreakKeepsTheDraftInTheComposer` | 끊김·연결 중에는 글이 입력칸에 남음 |
| `aSocketThatStopsTakingTextsLeavesThemForTheNextConnectionInOrder` | 소켓이 받지 않은 글은 다음 연결에서 순서대로 나감 |
| `photosAndASendModeGoThroughTheOutboxToo` | 사진과 스웜 전송도 같은 길로 나감 |
| `aTextSentJustBeforeTheAppClosedGoesAgainOnceAndItsCopyLeavesWithTheReceipt` | 보내기 전에 저장됨, 다시 열면 같은 번호로 한 번 나감, 영수증 뒤 저장본 없음 |
| `twoSavedTextsKeepTheirOrderAndAnOlderGatewayGetsNeither` | 저장된 두 글의 순서, 옛 게이트웨이에서는 "전해졌는지 모름" |
| `aRefusedTextIsNotSentAfterReopeningUntilTheUserSendsItAgain` | 거절된 글은 다시 열거나 게이트웨이를 바꿨다 돌아와도 나가지 않고, "다시 보내기"로 옛 번호로 한 번 나감 |
| `aRefusedTextStaysSavedUntilItIsRemoved` | 거절된 글은 지울 때까지 저장됨 |
| `aBrokenSavedCopyDoesNotStopTheAppOrTheNextText` | 깨진 저장본이 있어도 앱이 열리고 새 글이 나감 |
| `aPhoneThatCannotSaveStillSends` | 저장에 실패해도 글이 나가고 확인됨 |
| `theTextsOfARemovedGatewayLeaveWithIt` | 지운 게이트웨이의 저장본이 사라짐 |

### 화면과 뮤테이션 감시

- `OutboxScreenTest`(1개): 상태 문구 셋, 저장된 글 아래의 위치, 실패한 글에만 있는 두 단추, 다른 대화의 글을 숨기는 것.
- `GatewayStoreTest`에 1개 추가: 저장본이 ID 변경 때 옮겨지고, 다른 게이트웨이에 보이지 않고, 게이트웨이와 함께 지워지는 것.
- `OutboxGuardTest`(11개): 감시 규칙 9개와 변이 도구 확인 2개. 규칙은 연결 단계, 보내는 순서, 옛 게이트웨이, 답 처리, 다시 보내기와 지우기, 프레임, 기능 값, 저장본, 다시 연 뒤의 전송입니다.
- `OutboxMutationTest`(1개, 로컬 전용): 실행마다 새 시드로 `Outbox.kt`의 변이 24개를 골라 감시 규칙으로 잡습니다.
- 비율: 새 시험은 일반 실행 48개와 로컬 전용 `OutboxMutationTest` 1개를 합쳐 49개입니다. 이 가운데 뮤테이션 감시는 감시 규칙 9개와 `OutboxMutationTest`를 합친 10개(20%)입니다.
- 함수마다 변이 후보가 있는지는 `OutboxGuardTest`의 `theMutatorFindsMutantsInEveryRule`이 확인합니다. 통과했습니다.

## 남은 일과 알아 둘 점

1. 뮤테이션은 살아남은 변이가 없습니다. `Outbox.kt`의 변이 205개 가운데 동작이 바뀌지 않는 76개를 빼고 129개를 `ZGW_MUTANTS=all`로 모두 돌려 모두 잡았습니다(`../mutation/android-outbox-20261224-013053-seed23081322260.txt`).
2. 저장 뒤에 끊긴 글은 다시 연결된 직후 잠깐 두 번 보일 수 있습니다. 기록에는 번호가 없어서, 저장된 글이 먼저 나오고 영수증이 올 때까지 "보내는 중" 말풍선이 남습니다. 영수증이 오면 하나가 됩니다. 이 순간까지 없애려면 기록에도 `submissionId`가 있어야 합니다.
3. 거절되면 말풍선의 "전해지지 않음"과 함께 채팅에 오류 줄도 나옵니다. 거절 이유는 오류 줄에만 있어서 남겼습니다.
4. 앱을 실제 게이트웨이와 함께 돌려 보지는 않았습니다.
5. 저장본에는 글 내용이 암호화 없이 앱 전용 설정 파일에 들어갑니다. 앱 백업은 꺼져 있습니다(`allowBackup=false`).
6. 시험은 같은 프로세스에서 앱 모델을 새로 만들어 "다시 열기"를 흉내 냅니다. 프로세스가 실제로 끝난 뒤 파일이 남는지는 폰에서 확인하지 않았습니다.

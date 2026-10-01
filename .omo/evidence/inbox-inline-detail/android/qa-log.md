# Android 확인함 inline detail QA (2026-10-02)

Toolchain: `./android/build.sh screens` and `./android/build.sh test` inside the `zigmini-android-toolchain` Docker
image (linux/amd64); no host JDK/SDK, no device, no APK produced in this lane.
Screenshots (this directory, Robolectric 390x844dp xxhdpi, not committed): `inbox-stale-choices.png`,
`inbox-live-descriptions.png`, `inbox-expired.png`, `inbox-pending.png`.

## What changed on screen

- Live/resumable question items: each option pill now carries its description under the label (PillButton
  `description`), same as the web's option buttons; picking and sending is unchanged.
- Every other item (needs_review recheck, expired permission, submitted, finished work) shows 원래 선택지 with each
  question's header line and its options as read-only ChoiceTags with descriptions, instead of one compressed muted line.
- 원문 보기 stays the last, secondary link of the action row.

## Behavioral test (ScreensTest.everyInboxItemShowsItsQuestionsAndChoicesInsideTheInboxWithoutOpeningTheOriginal)

- A needs_review question item renders 4 `decision-choice` tags, the question header, both option descriptions, and
  no `answer-choice` / no clickable node carrying an option label.
- Tapping the question header and a choice tag keeps the inbox displayed, opens nothing (`opened` empty) and sends nothing.
- An expired permission renders its 3 options as tags; no clickable node carries an approval label.
- The live item's MVP pill contains its description, selects on tap, and 답변 보내기 sends
  `DecisionAnswerRequest(expectedRevision = 1, submissionId, "answer", Answers(scope -> ["MVP"]))` exactly once.

## Results

- `./android/build.sh screens` (`:app:testDebugUnitTest`): BUILD SUCCESSFUL in 2m 16s; ScreensTest 34/34 pass
  (new test 1.18s), AppModelTest 8/8, ReminderNotifierTest 8/8, AttachmentsTest 2/2. Log: `../android-screens.log`.
- `./android/build.sh test` (`:core:test`): BUILD SUCCESSFUL in 33s, all tests passed, GatewayLiveTest skipped as
  designed without a live fixture (core sources untouched). Log: `../android-core-test.log`.

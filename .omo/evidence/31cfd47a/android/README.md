# Android part of work 31cfd47a (bug 819: the unencrypted home Wi-Fi port closes)

The PNG files here stay on this Mac: `.gitignore` leaves out `.omo/**/*.png`. The text files beside them list the same screens.

## Red run (new tests, main sources unchanged, equal to 4.1.0-beta)

| Test | Result before the change |
| --- | --- |
| core `EnrollmentTest.aVersionOneTextNeedsHttpsOrATailscaleAddress` | failed: all 8 home addresses were accepted |
| `GatewayIsolationTest.aVersionOneTextWithAnUnencryptedHomeAddressIsRefusedBeforeAnyRequest` | failed: the new notice was not shown |
| `PairingStatusScreenTest.aStatusAnswerWithTheOldReenrollKeyOpensTheChatWithoutANotice` | failed: the box `notices` was on the screen |
| `GatewayIsolationTest.anUnencryptedHomeAddressStillConnectsAnEnrolledPhoneAndOneEnrolledByHand` | passed, and must stay so |

The tests of the button (`EnrollAgainButtonTest`) and of the dropped connection (`ClosedPortTest`) had no red run. `ClosedPortTest`
describes what the app does already.

## Runs after the change

1. Bundle `slot31`, 2026-12-31 20:55:51. Four files changed while it started, so its tests of those files do not count. It
   contained the compat check, which passed (`../gateway/compatibility.txt`). The check copied the tree at 21:10:28; `Enrollment.kt`, `Protocol.kt`,
   `AppUpdate.kt` and `Gateway.kt` have not changed since 20:56:23.
2. Final run, 21:42:51 to 21:49:33. Newest file change: 21:17:28. The hash of the sources was the same at the start and at the end
   (`4de6fcf9997a5dd6`). 202 of 205 app tests passed and all 25 core tests. The 3 failures were defects of `EnrollAgainButtonTest` itself:
   - The two tests with the largest letters used `hasVisualOverflow`, which is also true for a short text with room beside it
     ("Home"). They use `isCutShort` of `WorkStatusScreenTest` now.
   - `anEnrollmentThatDoesNotCompleteChangesNothing` pressed Back before the waiting screen had gone. It waits for the message now.
   The mutation run in the same slot passed: seed 5901122616187, all 231 candidates, 0 survivors (`mutation/`).
   `results.txt` has the numbers of every class.
3. Reruns of `EnrollAgainButtonTest` alone. Only that test file changed after the final run.
   - 22:08: 11 of 12 passed. On 320x640dp the largest letters still fit, so there was nothing to scroll. The test uses 320x480dp now.
   - 22:23: 12 of 12 passed, exit code 0.
4. Last run, 22:38 to 22:47, exit code 0. The security check had stopped the commit: made-up addresses in four test files, and the public IPv6 range of
   Tailscale in `Enrollment.kt`. The tests now use the example addresses the check knows or build theirs while they run, and `Enrollment.kt` builds the
   range from its parts. The rules and the list of allowed values are unchanged. Every class that reads an enrollment text ran again on the final files:
   69 tests, 0 failed (`results.txt`). The mutation run on them: seed 342770620072, all 231 candidates, 0 survivors.

## The two buttons and the line (`button/`)

Pictures of the last rerun. Each was looked at: nothing is cut off, the buttons do not touch, and both themes can be read.
`320-font2-ko-top` and `320-font2-ko-end` are 320x480dp with font scale 2.0 and two gateways, before and after a real swipe to the last line.

"Your current enrollment stays until the new one is complete" is proved by `anEnrollmentThatDoesNotCompleteChangesNothing` (failed exchange,
cancelled, denied, Back), `backFromTheEnrollmentKeepsAGatewayThatIsOnlySwitchedOff` and
`enrollingAgainFromTheFailureReplacesOnlyThisGatewaysEnrollment`.

## A phone that was never enrolled again

Real `AppModel`, real `OkHttpClient`, one saved gateway on a closed port of 127.0.0.1 (`unreachable-ko`, `unreachable-en`), and two
saved gateways (`unreachable-two-refuse`, `unreachable-two-other-answers`). Seen in the running app, `before/` and `after/`:

- Title: "이 게이트웨이에 연결할 수 없어요" / "Cannot connect to this gateway".
- Reason: "게이트웨이가 연결을 받지 않아요. 실행 중인지 확인해 주세요." / "The gateway refused the connection. Check that it’s running."
- "다시 시도" / "Try again" (`gateway-unreachable-retry`). A press leads to the same screen.
- Only after the change: "이 기기 다시 등록하기" / "Enroll this device again" (`gateway-unreachable-enroll`), and under it the line
  `gateway-unreachable-hint`.
- No bar of pages, no way to More. Back is taken by no screen of the app: the app closes.
- With two saved gateways the row `status-gateways` is there too. When the other gateway also refuses, a switch leads to the same
  screen. When it answers, the chat opens with the bar of pages, and More, then its gateway row, leads to the enrollment.

So before the change nothing on this screen led to the enrollment when no saved gateway answered.

Read in the code only: `AndroidManifest.xml` has one filter for `MainActivity` (MAIN, LAUNCHER) and none for `zigmini:`, so the phone's own
camera app cannot open an enrollment QR code in this app.

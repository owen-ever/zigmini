# Work f94a15dd: question card input split (web, Android)

Rule: per question, a picked choice turns off the typed-answer field (the note stays on); a non-blank typed answer turns off the choices; undoing one turns the other back on. A hint under the question says why. Answer data and the gateway API are unchanged.

## Code

| Part | Where |
| --- | --- |
| Web rule | `web/decisions.js` `questionInputLock` |
| Web cards | `web/app.js` `syncQuestionLock` in `renderAnswerFields` (chat card and inbox) and `renderLegacyBody`; `setCardState` keeps rule locks |
| Android rule | `android/app/src/main/kotlin/dev/zigmini/app/ui/QuestionInput.kt` |
| Android cards | `Screens.kt` `QuestionFields` (chat card and inbox); disabled choice descriptions dim too |
| Text | `web/i18n/main.js` `approval.lockedBy*`, `ScreensStrings.kt` `screens.answer.lockedBy*` |

## Before and after

- Web: an isolated test gateway (`test/fixtures/question-input-split-web-qa.ts`, temp home, test engine) with synthetic question frames, driven in an owned Aside tab at 1280x900 and 390x844. Screenshots `web/before/*.png` and `web/after/*.png` stay local (`.omo/**/*.png` is gitignored). DOM states: `web/dom-state-before.json` (no control is ever disabled) and `web/dom-state-after.json` (choice picked: typed field disabled with `aria-describedby` and hint; typed answer: choices disabled; cleared: all on; note never disabled; the no-choice question never locks).
- Android: Robolectric captures from `QuestionInputSplitGuardTest` (`android/before/*.png` on the old UI, `android/after/*.png` on the new UI, local only).
- Tests that fail before the fix: `web/unit-before-fix.txt` (8 of 8 new web guards fail on origin/dev 5a774c7f), `android/unit-before-fix.txt` (the two split guards fail on the old UI).

## Gates

| Check | Commit | Result |
| --- | --- | --- |
| Web unit (8 related files) | working tree before 9c8add42 | 158 pass, 0 fail |
| Web mutation (`bun run test:mutation question-input-split-web`) | same web code as 10f6c23f | seed 2057362714, 24/24 killed, 0 survivors |
| Android mutation (`./android/build.sh mutation '' dev.zigmini.app.QuestionInputMutationTest`) | 10f6c23f code | seed 1146678586489457, 12/12 killed, 0 survivors, 2 excluded by the mutator as equivalent (reasons in the log) |
| `bun run test:all` | 2b7f4dcd | unit 5560 tests in 338 shared files + 4 alone, contract 307 in 99 + 3 alone, 0 fail |
| `./android/build.sh test` | 2b7f4dcd | 587 app tests, 1 fail: `ScreensTest` expected a pick plus a typed answer in one question (old rule); fixed in 10f6c23f |
| `./android/build.sh test` | 10f6c23f | app 587 tests 0 fail, core 186 tests 0 fail (1 skipped), APK built |

10f6c23f differs from 2b7f4dcd only in `android/app/src/test/kotlin/dev/zigmini/app/ScreensTest.kt`, which `test:all` does not run.

New tests: web 8 guards (all mutation-watched), Android 6 guard tests + 1 rule test + 1 mutation test (the rule guard is mutation-watched). Mutation-watched share is above 20%.

## Notes

- The engine's own question fallback (`degradeQuestion`, engine 5.1.79) no longer asks a trailing "Anything else?"; a choice and "Other (type an answer)" sit in one list, so it has no such confusion.

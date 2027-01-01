# Attaching files on a Windows gateway

Base: `8de3a14ff`. Branch: `feat/easy-setup-attach-47ca2c5d`. Nothing is committed.

## Read this first: what "the attach button" means here

The paperclip opens a menu with four rows: images, a file of this computer, a message reference, a command. On Windows only the file row does not work. `/api/upload` (`src/main.ts:1585`) has no Windows rule, so images do work there. That is read from the code and not tried on a real Windows PC.

So the dimmed control is the row "Attach a file of this computer", and the paperclip stays as it was. Pasted and dropped images are still attached. Every other file shows the sentence. Dimming the whole paperclip would have taken images, references and commands away from Windows users.

## Where the sentence and its flag were used

| Place | Before | Now on Windows |
|---|---|---|
| `web/i18n/attachments.js:5`, `:42` | the old sentence | the new sentence, English and Korean |
| `web/attachments.js:402` (note above the chat's composer) | always visible | empty, and it takes no room |
| `web/app.js:3140` (file row of the menu) | typed `@`, then nothing | dimmed, a press shows the sentence |
| `web/app.js:3054` (paste and drop in the chat) | a line in the chat about image kinds | the sentence for a file that is no image |
| `web/workchat.js:433` (paste and drop in a work's conversation) | a line about picture kinds | the sentence for a file that is no image |
| `android/.../ui/Composer.kt:493` (line under the composer) | always visible, and it spoke of a Mac | gone |
| `android/.../ui/Composer.kt:639` (file row of the menu) | switched off without a reason | dimmed, a press shows the sentence in a toast |
| `android/.../AppModel.kt:2043` (a typed `@`) | a notice about a Mac that stayed until it was closed | nothing, `@` is plain text, as on the web |

`unsupportedFeature` in `src/runtime/platform.ts` has no entry for attachments. The flag is the missing capability `hostFileAttachments` in the first frame (`src/attachments/api.ts:42`). No file below `src/` changed.

## Other sentences that are always visible on Windows (not changed)

| Source | English | Korean | Where it is seen |
|---|---|---|---|
| `src/runtime/platform.ts:38`, drawn by `web/app.js` `renderVoiceToggle` | Voice is not supported on Windows yet. | 윈도우에서는 음성을 아직 지원하지 않습니다. | Settings, under the name of the Voice switch |
| `src/runtime/platform.ts:39`, drawn by `web/schedules.js:455` | Scheduled scripts are not supported on Windows yet. A written instruction works. | 윈도우에서는 스크립트 예약을 아직 지원하지 않습니다. 글로 쓴 지시문은 예약할 수 있습니다. | The form of a scheduled run, under the kind, as long as the form is open |

## Checked in a real browser

Headless Chrome that this work started, with `--mute-audio` and a fresh profile, because the check needs fixed widths and both colour schemes. The gateway was the preview server `test/preview/pages-server.ts` with the new choice `windows=1`.

- The composer area went from 147 to 108 px at 1440 and from 139 to 100 px at 390. A Mac gateway has the same 108 and 100 px.
- Mouse, touch, Enter and Space on the row, a pasted PDF and a dropped PDF each showed the sentence 8 px above the composer. It went away by itself after 4 seconds.
- A dropped PDF together with a PNG showed the sentence and attached the PNG.
- No file dialog opened, nothing was posted, and a text paste was left to the browser.
- The accessibility tree has the row as focusable and disabled, with the sentence as its description.
- On a Mac gateway the row typed `@` as before.
- In the conversation of a work, a pasted and a dropped PDF showed the sentence at 1440 and 390 px. A Mac gateway named the picture kinds there, as before.

Pictures: `before-windows-*`, `after-windows-*` and `after-mac-*`, at 1440 and 390 px, light and dark, at rest, with the menu open and, on Windows, right after a press. Every one was looked at. `.gitignore` leaves `.omo/**/*.png` out, so a commit has to add them by exact path.

## Commands and results

Every command ran as `bun run heavy <kind> --clean-env -- <command>` in the worktree.

| Command | Result |
|---|---|
| `bun run typecheck` | exit 0, before the last edit of `test/unit/attach-windows-web.guards.ts`; the lead asked for no further one here |
| `bun test` over the 102 unit files that read a changed file | 2000 pass, 0 fail |
| the six new web guards against the old `web/` of `8de3a14ff` | 6 of 6 fail, as they should |
| `bun run test:mutation --list` | 8 files watch the changed lines, 5831 anchors checked, 0 missing |
| the 7 older mutation files of those 8 | 12 pass, 0 fail, no survivor; for `web/workchat.js` seed 313521817, 20 of 20 mutants killed out of 146 candidates, none excluded (its record is not here: the security check takes a word of that code for an address) |
| `test/mutation/attach-windows-web.test.ts`, seed 342660068 | 11 of 12 killed, one survivor, see below |
| the six new web guards after the guard was fixed | 6 pass, 0 fail |
| `test/mutation/attach-windows-web.test.ts`, fresh seed 1632929755 | 12 of 12 killed |
| the same file with all its mutants, seed 230840760 | 42 of 42 killed, none excluded |

## The Android app: the lead brings these results

No Android test of this change has passed or failed in this lane. By order of main, every Android run of this work is one run by the lead. The three runs that waited here were cancelled for that reason, which is no failure.

| Result | Who | How |
|---|---|---|
| The new app tests fail without the change | lead | `app-test 'dev.zigmini.app.Windows*'` in the copy of this tree where `filesRefused` (`AppModel.kt:438`) is always false |
| The new app tests, the older app tests, the core tests with `I18nTest`, and the debug build | lead | `./android/build.sh test` on the merged tree |
| The presses on an emulator | lead | `emulator/presses.sh <tools> <raw> <apk>` in the shared emulator run |

- Expected in the copy: the press, the keyboard, the language answer, the next start and the mutation test fail. `aGatewayThatTakesFilesHasTheRowAsEver` passes both ways.
- The first app run of this lane stopped at a compile error in `I18nTest.kt:72`, a missing text argument. It is fixed and not compiled since.
- `presses.sh` was tried with stand-in tools only: it passed on right screens and failed on a wrong one. `gateway.ts` is its stand-in Windows gateway and `check.py` reads the saved screens. The two pictures of the toast have to be looked at.

## Notes on the runs

The survivor of seed 342660068 turned the red look of the line about image kinds off (`web/app.js:3054`). Guard A04 did not look at it. It does now.

The first unit run had 9 failures in `workchat-web`. The stand-in page of those cases lacked the new function `documents.refuseFiles`. It has it now, and case K05 also checks that a refused file reaches it.

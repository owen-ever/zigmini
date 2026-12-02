# Work c7ceb4bd: multi-line typed answers on question cards (improvement 506)

Request (operator): typed fields on a question card ("type your own" per question, input answers) must take line breaks, because long answers are hard to write in one line.

Rule now: every typed field on a question card (per-question typed answer, input and editor answers, the note) takes several lines. Enter (the phone keyboard's new-line key) makes a new line; only the Send button sends. A field grows with its text up to eight lines and then scrolls inside itself. Answers keep their inner line breaks up to the session; only leading and trailing blanks are trimmed, as before. The answer format (`answers` with `selected`/`text`) and the gateway API are unchanged.

## Cause of the old behavior (confirmed by code and by the before runs below)

| Surface | Before | Where |
| --- | --- | --- |
| Web chat card, decision path (chat and inbox) | per-question field was `make("input", ...)`: one line, Enter does nothing, pasted line breaks become spaces | `web/app.js` `renderAnswerFields` |
| Web chat card, legacy path | `document.createElement("input")`, same | `web/app.js` `renderLegacyBody` |
| Web note, input/editor answers | already `textarea`, but fixed rows and no height limit | same functions |
| Web answer summaries | `white-space: normal` on `.approval-meta` and `.inbox-note`, so a kept line break showed as a space | `web/style.css` |
| Android per-question field | `singleLine = true`: Enter runs the IME action instead of a new line | `Screens.kt` `QuestionFields` |
| Android note, input/editor answers | multi-line but no `maxLines`, so a long answer pushed the buttons down without limit | `Screens.kt` `QuestionFields`, `AnswerFields`, chat card `else` branch |

No question card had its own Enter-to-send handler (the inbox keydown handles only Escape and Tab), so nothing had to be removed; IME composition stays with the browser and the keyboard.

## Code

| Part | Change |
| --- | --- |
| `web/app.js` | per-question field is a `textarea` with `rows = 1` in both paths |
| `web/style.css` | `textarea.approval-input`: `field-sizing: content`, first height from its rows (1, 2 or 6 lines), max 8 lines then scroll, no resize handle; `.approval-meta` and `.inbox-note` use `white-space: pre-wrap` |
| `Screens.kt` | per-question field drops `singleLine`; every typed answer field gets `maxLines = ANSWER_MAX_LINES` (8) |

## Before and after (web)

Isolated test gateway: `test/fixtures/question-multiline-web-qa.ts` (temp home, own ports, contract engine 5.1.79-zgw.8, fake model, main on full-access like an installed main). The chat sends "please ask me later"; the fake model asks an optional question; the card is answered in the browser. Browser: Aside CLI (`aside repl`, rank 1), owned tabs only, closed after each run; phone width set with `setViewportSize` and restored to the tab's own 1440x900 before closing. Only the dark theme exists (improvement 502), so there is no light capture.

- Screenshots `web/shots/{before,after}-{desktop,phone}[-ko]-{enter,paste,resolved}.png` and `after-inbox-ko.png` stay local (`.omo/**/*.png` is gitignored). Desktop 1440x900, phone 390x844, English and Korean (`after-*-ko`).
- `web/dom-states.json` holds the measured DOM state of every run:
  - before: the field is `INPUT`; typing "first line", Enter, "second line" gives `first linesecond line`; pasting 12 lines gives one line with spaces; height stays 32 px; the answered summary has `white-space: normal`.
  - after: the field is `TEXTAREA`; the same keys give `first line\nsecond line`; height 36 px (1 line), 59 px (2 lines), 193 px for 12 lines with scrolling (scrollHeight 281 > clientHeight 191); the card stays open on Enter; the Send button stays inside the card at 390 px; the summary keeps each line (`pre-wrap`). In the inbox (Korean), "첫 줄 답변" Enter "둘째 줄 답변" keeps the line break and the mirrored chat card shows it at the right height.
- Session delivery: `web/session-answer-before.json` and `web/session-answer-after.json` are the user message the engine gave the model after the answer (taken from the fake model's request log). Before: `first linesecond line`; after: `first line\nsecond line`. The note `note 1\nnote 2` arrives with its line break in both, so the gateway and engine path already kept line breaks; only the field lost them.
- Unit: `web/unit-before-fix.txt` (the 6 new guards on the web/ of origin/dev 1af49961: 4 fail, 2 pass; the 2 pass because input and editor answers were already multi-line boxes) and `web/unit-after-fix.txt` (7 related web files, 141 pass, 0 fail).

## Before and after (Android)

`QuestionMultilineGuardTest` (Robolectric, 390dp x 844dp): Enter key in a typed field, pasted lines, the answer sent, and field heights (1 < 3 < 8 lines, 8 = 14 lines).

- `android/unit-before-fix.txt`: on origin/dev 1af49961, 5 of 7 fail (Enter joined the lines, the per-question field stayed one line high, the note and input/editor answers grew to 14 lines).
- `android/unit-after-fix.txt`: `./android/build.sh app-test 'dev.zigmini.app.Question*'` on the fix, 22 tests, 0 fail.
- Captures `android/{before,after}/question-card-multiline-long-answer.png` (local only).

## Mutation (local, `bun run heavy mutation -- bun run test:mutation <target>`)

| Run | Seed | Result |
| --- | --- | --- |
| question-input-split-web (guards updated for the textarea) | 1920040100 | 24/24 killed |
| question-multiline-web, first run | 51227565 | 19/24 killed. Survivors showed real guard gaps: the blank-send check, `describeAnswer` value and empty cases, and an anchor that matched another function's `const box` |
| question-multiline-web, all candidates after regions were narrowed to this feature | 1596816580 | 42/52 killed. Survivors: legacy editor rows, timed-out question summary, `answers: null`, and branches outside this feature (confirm, cancel) |
| question-multiline-web, all candidates after guards were added | 355253317 | 36/36 killed, 1 excluded |

Excluded as equivalent (reason in `test/mutation/question-multiline-web.test.ts`): `flatten-lines` on the blank-note check; that line only asks whether the note is blank, and collapsing whitespace before `trim()` cannot change that.

New tests: web 6 guards (all mutation-watched), Android 7 tests. Mutation-watched share 6/13.

## Final gates on 5af3ab0a (origin/dev b9b171a1 merged in)

| Check | Result |
| --- | --- |
| `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` | unit 5791 tests in 355 shared files + 5 alone, contract 325 in 109 shared files + 3 alone, 0 fail, tree check clean, exit 0 (includes the private-data check `test/unit/private-strings.test.ts`) |
| `bun run heavy android -- ./android/build.sh test` | core 188 tests (1 skipped), app 620 tests, 0 fail, debug APK built |
| `zigmini scan` on the work folder | exit 0, `didScan: true`, total 0, baseline revision 6 |

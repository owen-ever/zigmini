# Web addresses in the app's chat open in the browser (work bdff6bd7, 2026-12-24)

## Cause (confirmed in the code)

- The web page draws every chat text as Markdown (`web/app.js`, `textBlock` and `cardMarkdown`), and marked turns addresses into links.
- The app drew the user's text as plain `Text`, and its own small Markdown (`markdownLite` in `ui/Theme.kt`) knew only headings, lists, quotes, bold and code.

## Where an address is a link

| Place | Web | App before | App now |
|---|---|---|---|
| The user's message, also while it is being sent | link | text | link |
| Zig's answer and the tables in it | link | text | link |
| Short notice (precomment) | link | text | link |
| Question card: detail, question, option description | link | text | link |
| Manual | link | text | link |
| Permission card's command, system line, quoted context in the inbox | text | text | text |

## What becomes a link

| Written | Web (marked) | App now |
|---|---|---|
| `https://…`, `http://…` | link | link |
| `www.…` | link to `http://www.…` | the same |
| `[text](https://…)` | link | link |
| `[text](#section)` | link inside the page | only the words, no link |
| An address in code or a code block | text | text |
| Period, comma or closing bracket behind it | not part of the link | not part of the link |
| Korean particle behind it (`https://example.com/에서`) | part of the link | not part of the link |
| Korean in the address (`/wiki/한국`) | part of the link | part of the link |
| `mailto:`, `ftp:`, `intent:`, `file:`, `javascript:`, a relative path | marked makes a link; what DOMPurify leaves of it was not checked | text |

The patterns were also run on ICU, the regular expression engine Android uses (through `NSRegularExpression` on the Mac), with the same
results. Lines of up to 20,000 characters took at most 29 ms there.

## Why Compose's own links are not used

The first version used Compose's link areas. Four of the new tests failed with it, so it would have broken what worked before:

- a long press or a drag on an address copied nothing,
- a left swipe that starts on an address added no reference,
- a tap on the line below an address opened it.

`LinkedText` only watches for a tap on the letters of a link, with `awaitWatchedTap` of the diagrams. The same tests pass now.

## Results

- Android, `./android/build.sh test`: core 248 passed, 1 skipped; app 900 passed, 10 skipped; no failure; debug APK built.
- 23 new tests for the links (`LinkGuardTest` 10, `ChatLinkTest` 13) and 2 mutation runs (`LinkMutationTest`). Seven of the 23 run the guards
  that the mutation runs use, so 9 of the 25 new tests (36%) belong to the mutation guards.
- Section links: the five tests for them and the one that loads the guards failed before the change, because `[text](#section)` showed as
  written. They pass now.
- Mutation: with every mutant (seed 1798084296328026) 134 of 134 were caught; 73 more change nothing that can be seen, and each has its
  reason in the log. The first run of every mutant had found three gaps in the tests; they have cases now: an address in a code
  block that is not closed yet, code inside the user's bold text, and the color of bold text. The run with a new random seed is in
  `../mutation/android-link-text-*-seed1798084297202306.txt` and `../mutation/android-web-address-*-seed1798084297202306.txt`; the files with
  seed 1798079188345000 are the same run before the section links.
- Pictures with the phone in light and in dark mode are identical, because the app has only its dark colors. The links are readable in
  the chat, in a table, in a notice and on the option buttons. Pictures under `.omo` are not committed.
- Not checked: a real phone. An app that the phone has set to open the addresses of its own site may open instead of the browser.

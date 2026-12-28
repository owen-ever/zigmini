# Copy buttons of code blocks and quotes (work 08397c67)

Branch: feat/block-copy-08397c67, from dev 1671b0636, with 3.3.0-beta merged in. The full test runs once for the bundle of three works
(this one, 081cb495 and 2174bf4f), after this file was written.

## What a button copies
- Code block: the lines without the fence and the language. Tabs, blank lines and spaces at the end of a line stay.
- Quote: the lines without their first `>`. Numbers, lists, tables, blank lines and Markdown marks stay.
- Quote in a quote: one button, on the outer quote. The inner text keeps its own `>`, which tells whose words they are.
- Code block in a quote (web): the code has its own button, and the quote's text holds it with its fence. The Android app draws such
  code as lines of the quote, so there it has the quote's button only.
- No button: drawn diagrams, inline code, empty blocks, question cards, the inbox, the manual.

## Web, looked at in a browser (web/web-result.json: 85 checks, 0 failed)
- Page: the shipped `web/` files, with a stand-in for the gateway's frames. Browser: headless Chrome owned by the work, with a fresh
  temporary profile. Aside and BrowserSkill were not used because a press there replaces the operator's real clipboard, which was
  compared before and after the run and did not change.
- 1440, 390 (touch) and 320 wide, Korean and English. The page has one theme: a light colour scheme draws the same colours.
- The clipboard after each of the 5 buttons equals the block's source: by mouse, by touch, and on a plain-http name where
  `navigator.clipboard` is missing. A refused copy says so and leaves the clipboard.
- Tab reaches the button and Enter copies. The names are 코드 복사 and 인용 복사.
- An answer of 37 parts: no button showed before the end, no place of a button moved, and nothing moved at the end.
- The drag copy works as before and leaves the button's word out. A press while other text is selected copies the block.
- At 390 and 320 the code has the whole width of its block (240 of 240px and 170 of 170px, in a quote 226 and 156). The button
  stands in a 20px high line above it, and a one-line block is 56px high. In a quote only the first line is shorter, and a
  one-line quote is 32px high. 44x44px around every button take the press, and the 참조 button above keeps its own.
- The first version had a 44px square beside the code at 390, which left the code two thirds of the width. It was changed for that.
  At 1440 every block and button stands where it stood before that change.

## Tests before and after
- With web/app.js of dev the two guards that watch it fail (`app_function_missing:renderMessage`), and web/blockcopy.js does not exist
  there. On this branch the type check and 319 tests of the 17 web test files around the change pass.
- Web mutation (`bun run test:mutation`): 4,852 watched places found, none missing. The 4 files that watch changed lines pass; the new
  one killed 16 of 16 (seed 1980685264). All of its candidates: 36 of 36 (seed 2094996844), 2 excluded with their reason.
- Android (`./android/build.sh test`): 252 core and 961 app tests, none failed, 11 skipped, and the app was built.

## Android mutation: one survivor, and what the compiled code showed
The run of all Android mutation tests (2026-12-28 17:21) failed in the new one only: `quoteAt@ICONST_0#1:0to1` survived (seed 30363316097).
In the compiled MarkdownKt this 0 stands for the `limit` that the call of `joinToString` leaves out. The mask of that call is 30, which has
the bit of the limit (8), so the called function puts -1 in its place and no text can show the change. It is excluded for that reason, like
the three other sites of this kind. A test checks that every excluded site still exists.
Reading all 64 candidates in the same way showed two real gaps in the guards, which that seed had not drawn: an empty code block, and a
line that ends like a closing fence (x and three backticks). Both have a case now. Two mutants never move past their line and would fill the
memory in the splitter's loop; the guards now stop them first.
After that the new test ran with every candidate: 48 of 48 killed, 16 excluded with their reason (seed 345187653).

## Android, looked at on emulators (app/app-result.json: 14 checks, 0 failed)
The built app on Android 13 and Android 8, enrolled at an isolated real gateway without an engine whose history held the messages
(app/appqa.ts; the emulators were made with the scripts of `../send-glass-270511de/emulator`).
- What each of the 4 buttons copied was pasted into the message field and equals its source: a quote with a list, an inner quote and code, a
  one-line command, code of 7 lines with quotes and angle brackets, and a short quote at the end of the chat.
- The lowest button is clear of the floating scroll buttons, also at 320dp with letters of 1.3 times the size.
- Two earlier runs did not reach their end, both because of the script: it could not read a text with double quotes, asked for buttons below
  the screen, and pressed the enroll button while the closing keyboard still moved it. The app was the same in all three runs.

## Found beside the work, not changed
web/memo.js:19 calls `crypto.randomUUID` while the page loads. A plain-http page that is not on 127.0.0.1 has no such function, so the
whole page stops there (since 3a1581f36, 2026-10-01). A default installation does not reach this: the web port listens on 127.0.0.1
only (src/config.ts:62) and the phone port serves no web page (src/main.ts, the branch for the app port). The http check above filled
in that one function.

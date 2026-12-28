# Copy buttons of code blocks and quotes (work 08397c67)

Base: dev 1671b0636. Branch: feat/block-copy-08397c67. State of this file: before the 3.3.0-beta release, so without a build, the
full test, the type check, the mutation run and the Android check. Those follow after the release.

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
The guards of test/unit/blockcopy-web.guards.ts ran in the work's own kernel, not as a `bun test` run: 11 of 11 pass. With web/app.js of
dev the two that watch it fail (`app_function_missing:renderMessage`), and web/blockcopy.js does not exist there. 147 guards of the
neighbouring web tests pass (diagram 64, question cards 22, unsent texts 21, send modes 26, heavy slots 12, turn start 2).

## Found beside the work, not changed
web/memo.js:19 calls `crypto.randomUUID` while the page loads. A plain-http page that is not on 127.0.0.1 has no such function, so the
whole page stops there (since 3a1581f36, 2026-10-01). A default installation does not reach this: the web port listens on 127.0.0.1
only (src/config.ts:62) and the phone port serves no web page (src/main.ts, the branch for the app port). The http check above filled
in that one function.

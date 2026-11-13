# Work 782dd8c5: question cards drawn as Markdown (web and Android)

Branch `feat/question-card-markdown` (web work, merged with `feat/question-card-markdown-android` and origin/dev 08821af0).

## Criteria and evidence

| # | Criterion | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Web card: list, bold, inline code, table render like chat; desktop and 390px; light and dark | PASS (the web has one dark theme, so the light and dark captures are the same) | `web/aside-facts.json` (Aside CLI, browser rank 1; isolated inbox server; per-card counts of lists, bold, code, tables; table scroll widths; button overlap 0). PNG captures `web/*.png` stay local (`.gitignore`). |
| 2 | Android card renders the same Markdown (Robolectric capture) | PASS (the app has one dark theme) | `android/README.md`, `QuestionMarkdownGuardTest`, `QuestionMarkdownTest`; PNG captures `android/*.png` stay local. |
| 3 | `<img onerror>` and `<script>` never run | PASS | Web: `web/aside-facts.json` `xss` (window flags null, 0 `onerror` attributes, 0 scripts in cards; DOMPurify via `renderMarkdown`); unit test "question-card text reaches the page only through the sanitizing chat renderer". Android: `htmlAndScriptAreVisibleLiteralTextOnTheRealCard` (literal text). |
| 4 | Choice, send, several questions, plain text, existing tests | PASS | Web guards (choices, send, two questions, plain question), Android `markdownOptionsStillSubmitMultipleQuestionAnswers`, `plainTextQuestionDetailAndDescriptionStayLiteral`; `test:all` and `./android/build.sh test` results in the work report. |

## Decisions

- Markdown: the question text, the detail, each option description. Plain text: title, `[header]`, option names, hints, status lines.
- A permission request's detail is tool input (a command) and stays literal in its monospace box on both platforms.
- Android option descriptions keep the smaller 12sp text under the option name (`OptionMarkdown`).

## Mutation (local, fresh seed, not in CI)

- Web: `test/mutation/question-card-markdown-web.test.ts`, final seed 605080223, 39/39 killed, 0 survived (`mutation/*.json`). Earlier runs: seed 1610868413 16/16; seed 2134803218 35/36 (survivor `!tool || payload.detail` led to a stronger guard); seed 1199036973 36/36; seed 520712992 39/39.
- Android: `QuestionMarkdownMutationTest`, final seed 57979333102052, 2 killed, 0 survived (`android/android-question-markdown-*-seed57979333102052.txt`).
- New tests: web 11 (8 mutation-watch guards), Android 9 (2 mutation-watch guards); 10 of 20 = 50%.

## Failing before the fix

- Web: `failing-before-run.ts.txt` ran the guards against origin/dev `web/app.js`: 6 of 7 guards failed (`app_function_missing:cardMarkdown`).
- Android: the live-chat guard failed on the unchanged app (`android/README.md`).

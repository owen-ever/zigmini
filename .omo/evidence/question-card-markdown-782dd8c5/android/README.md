# Android question-card Markdown verification

Date: 2026-11-13. Baseline: `origin/dev` at `5368b9d0`.
Branch: `feat/question-card-markdown-android`.

## Implementation

Question bodies, request details, and option descriptions use the existing
`AnswerMarkdown` renderer through `QuestionMarkdown`. Headers, option labels,
titles, status, and answer hints remain literal text. Question headers are
separate outlined tags. The inbox retains its six-line preview and expand/collapse
control for text-only details. Tables retain the chat renderer's horizontal
scroll viewport; they are not truncated into a plain-text preview.

Layout: the chat/inbox owns vertical scrolling. Each Markdown table owns only
its horizontal viewport. Option selection and the submit controls remain below
the question content; a horizontal table drag must not submit an answer.

## Tests

All runs used the shared heavy slot in the foreground, with a clean environment:
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8`.
Free disk was at least 128 GiB before every run.

Gate command:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test
```

- Before the production change: exit 1, `569 tests completed, 2 failed`.
  The live-chat Markdown guard found no `md-table` nodes. The second failure was
  the initial inbox fixture, which incorrectly used a closed decision that the
  inbox does not list; that fixture was corrected to a read-only needs-review
  decision.
- Final production tree: exit 0, `BUILD SUCCESSFUL in 1m 51s`.
  App: 573 passed, 0 failed, 0 skipped, across 87 suites.
  Core: 184 passed, 0 failed, 1 existing live-gateway test skipped, across 29 suites.
  Debug APK assembly passed.
- Existing `ScreensTest` expectations were updated only for the separated
  header/body nodes. The long-detail preview test still passes unchanged.
- The six new regular tests cover both live-chat and read-only inbox rendering,
  bold and code spans, lists and tables in all three prose fields, literal
  labels, plain text, literal HTML/script strings, grouped answers, and narrow
  option-table scrolling without button overlap.
- New tests: 7 total, including 2 mutation-watch guard cases (28.6%) and 1
  mutation runner. The guards run the same visible Markdown assertions as the
  mutation runner. The four remaining cases cover literal text and interactions.

## Real-code mutation evidence

Command:

```sh
ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/question-card-markdown-782dd8c5/android \
  bun run heavy mutation -- ./android/build.sh mutation "" dev.zigmini.app.QuestionMarkdownMutationTest
```

The existing `CodeMutator` rewrites the compiled production call in
`QuestionMarkdown.kt`: delete the renderer statement, replace its text with an
empty string, or replace its text with plain text. Each normal run picks a fresh
seed and a random subset of 2 candidates from 3. The run is bounded to 120 seconds.
The original compiled renderer must pass the same Compose guard before mutation.
Only assertion failures count as kills. There are no equivalent exclusions.

Final seed: `85287775353604`. Exit 0, 2 killed, 0 survived.
Replay command substitutes that seed for `""`; replay also exited 0 with 2
killed and 0 survived. Both final log files have identical contents:

- `android-question-markdown-20261113-160757-seed85287775353604.txt`
- `android-question-markdown-20261113-160841-seed85287775353604.txt`

Earlier implementation evidence is preserved in the two
`seed84866907339205` logs: 3 killed and 0 survived in the initial run and replay.
The final runner selects a subset rather than merely randomizing all candidates.

## Native Robolectric captures

All captures use Robolectric SDK 35 with native graphics and the real Compose
card. The app exposes only its fixed dark theme (`ui/Theme.kt`); there is no light
theme to capture. The requested external capture skill could not be read because
the tool denied cross-identity memory access. Capture follows the existing
`ChatTableTest` and `SecuritySettingsCaptureTest` bitmap/Canvas procedure instead.

The following PNGs are local evidence, intentionally not staged because
`.gitignore` excludes `.omo/**/*.png`:

- `question-card-markdown-chat-dark.png`: 390 x 844 dp, list/bold/code/table in
  detail, body, and selectable option.
- `question-card-markdown-inbox-dark.png`: 390 x 844 dp, read-only inbox decision
  with the same three Markdown fields.
- `question-card-plain-dark.png`: 390 x 844 dp, plain text and submit controls.
- `question-card-html-script-dark.png`: 390 x 844 dp, literal HTML/script in body,
  detail, and option description.
- `question-card-wide-option-dark.png`: 320 x 700 dp, horizontally scrolled table
  inside the selected option with unobstructed submit/cancel controls.

Visual inspection: all five native captures are nonblank, text is readable,
question prose follows chat Markdown styling, header and option labels remain
literal, and the narrow table stays inside the card above the submit controls.

## Environment and cleanup

Build containers use single-use Gradle daemons and report
`Daemon will be stopped at the end of the build`. They exit with `--rm`; no host
Gradle wrapper or persistent Gradle daemon was started by this task. No temporary
directory was created by the task. Evidence and ignored build outputs are kept.
No phone installation, merge, push, production service operation, or database
access was performed.

Pre-existing warnings: Kotlin nullable-receiver warning in
`HostRevokeMutationTest.kt:13`; Android SDK XML/tooling-version warning. No new
unrelated application bug was found.

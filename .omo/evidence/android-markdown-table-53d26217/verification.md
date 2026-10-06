# Verification ledger

Work 53d26217, command_seq 2. Local verification and independent review are complete; dev integration is pending.

## Completed

- Baseline: origin/dev 5805266aa6d1094e2533fbbb12b48d59d5f17694.
- `bun install --frozen-lockfile`: exit 0, 7 packages installed; no lockfile change.
- `bun run test:all`: exit 0; TypeScript check passed, 594 unit tests and 68 contract tests passed, 0 failed.
  Evidence: `test-all.log`. Contract runtime is the unchanged 5.1.10-zgw production pin, isolated fake-provider fixtures.
  The unit suite prints `error: invalid_decision` in its negative-path coverage; the suite itself reports 0 failures.
- `./android/build.sh test`: exit 0, `BUILD SUCCESSFUL in 1m 2s`.
  Evidence: `android-core.log`, Android core JUnit XML in `android/core/build/test-results/test/`.
- Initial document changes: `git diff --check` passed; item 27 has one list row and one heading.

These checks ran while the independent Android UI implementation was being written.
Before integration, compare all machine-consumed inputs with the tested baseline. Reuse these results only for unchanged inputs.

## Baseline update

Origin/dev moved to 9a114f22c981e45f018533ae935ae084ca093682 (work 14bc7a50).
The feature worktree was fast-forwarded to that revision without changing the in-progress Android edits.
The other work changed patch-plan item 26; item 27 remains available and was restored without touching item 26.
The upstream change modifies gateway code and unit tests, so `test:all` must run again for this changed input.
Android sources, Gradle configuration and core tests did not change upstream; the core result remains applicable.

- `bun run test:all` on the 9a114f2-based worktree: exit 0; typecheck passed, 642 unit tests and 68 contract tests passed, 0 failed.
  Evidence: `test-all-dev-9a114f2.log`. This supersedes the earlier gateway-suite result for integration.
- Kotlin LSP diagnostics were attempted for Tables.kt but the host has no `kotlin-lsp` executable.
  Kotlin compiler and Robolectric results, not an invented LSP pass, will be the Android validation evidence.

## Android results and actual-surface QA

- `./android/build.sh test`: 69 core tests passed; the existing GatewayLiveTest is excluded without its separate live fixture.
  No skip was added or changed. The requested command exited 0. Core sources and build inputs are unchanged from that run.
- Initial `./android/build.sh screens`: 119 app tests passed, exit 0, in 2m 15s (`android-screens.log`).
- Code inspection found that appending the streaming cursor to table syntax could drop the cursor as an excess cell.
  The cursor is now passed separately through AnswerText/AnswerMarkdown. A real chat delta-to-final regression test covers it.
- Final `./android/build.sh screens`: 120 app tests passed, no skipped or failed app tests, exit 0, in 2m 15s
  (`android-screens-final.log`, `android/app/build/test-results/testDebugUnitTest/TEST-*.xml`).
- SDK XML version warning is emitted by the existing toolchain; Kotlin compilation and tests succeed.

All capture paths below are under this retained worktree's `android/app/build/screenshots/`.
The parent opened all six initial captures. The final run regenerated them; the image reader returned identical display-image bytes for those six captures.
The parent separately opened the seventh (streaming) final image. PNG signatures are valid.
The 390dp capture originals are 1170x2532px (the image reader displays them at 924x2000px); the 320dp capture originals are 960x1920px.

| Scenario | Action / test | Observation | Artifact |
| --- | --- | --- | --- |
| Header, rows, columns, alignment | ChatTableTest.aMarkdownTableRendersAsAlignedCellsAndPipeTextStaysText | Three clear columns, dark header, consistent grid; start/center/end alignment asserted; no horizontal range at 390dp | chat-table.png |
| Long cell and wide table | ChatTableTest.aWideTableScrollsSidewaysInsideTheAnswerWithoutWideningTheChat | Long cell wraps at <=220dp, table clips only at viewport edge; composer and chat width intact | chat-table-wide.png |
| Horizontal navigation | Same test, drag to range end | Last column visible, first clipped; chat position unchanged; no clipboard or toast | chat-table-wide-scrolled.png |
| Narrow phone | ChatTableTest.tablesStayInsideTheNarrowestPhoneAndTheWideOneStillScrolls | Both table viewports bounded by 320dp chat body; composer stays usable | chat-table-narrow.png |
| Narrow horizontal navigation | Same test, drag to end | End columns visible, grid stays inside answer | chat-table-narrow-scrolled.png |
| Literal/code/escaped text | ChatTableTest.fencedTablesHeaderOnlyLinesAndEscapedPipesStayExact | Fenced table and incomplete header remain literal text; escaped pipe stays in one cell | chat-table-fence.png |
| Streaming cursor | ChatTableTest.streamingCursorDoesNotBecomeATableCellAndDisappearsWhenTheAnswerFinishes | Cursor is visible below live table; final event removes it; two body cells remain exact | chat-table-streaming.png |
| Selection and auto-copy | ChatTableTest long-press, intro-to-table and cross-cell drag tests; existing ChatCopyTest | Clipboard content and toast count asserted after real gestures; existing non-table selection and scroll preserved | TEST-dev.zigmini.app.ChatTableTest.xml, TEST-dev.zigmini.app.ChatCopyTest.xml |
| Vertical chat scroll | Wide table test vertical swipe on table | Chat list moves; table's horizontal offset stays fixed; no copy | TEST-dev.zigmini.app.ChatTableTest.xml |
| Existing Markdown/images | Existing ScreensTest, unchanged markdownLite; AnswerText still uses splitImages and ChatImage | Existing render/image tests pass; no web or general Markdown rewrite | TEST-dev.zigmini.app.ScreensTest.xml |

Physical-device display and installation are unverified and explicitly out of scope. No emulator was launched.
The existing chat navigation arrows overlay the lower-right message area; this change does not redesign that navigation.
Table content remains reachable through chat/table scrolling.

## Documents and scope

- 24 numbered headings and 24 list rows; no duplicate or unmatched number. Item 27 occurs once in each.
- Work 14bc7a50's item 26 and its other documents are preserved.
- CHANGELOG links to `docs/patch-notes-next.md`; the patch note links back to `../CHANGELOG.md`.
- Changes are confined to Android chat rendering, its tests/design contract, the requested notes and this work's evidence.
- No new dependency, version bump, web change, main change, deployment, phone install, OMO/bridge restart or schedule activation.

## Pending

- Dev integration/push, exact-SHA CI.
- Cleanup and completion audit.

## Independent review

- st_01a10e85 approved feature commit 242d1cd9d3854934d776e5366adeb3d6afae122b for dev integration with no blockers.
- Reviewer directly opened all seven captures and read production code, tests, logs and JUnit XML.
- Report: `/Users/janos/Developer/zigmini-gateway/.omo/evidence/android-markdown-table-53d26217-gate-review.md`.
- The report corrected the original-versus-displayed pixel dimensions above. This is a documentation correction, not a product change.
- Known limits remain physical devices, other Android versions/font scales and OEM selection behavior. No physical-device pass is claimed.
- Final staged diff and document numbering/link checks passed. No source or test changed after the final Android run.

# Android Markdown tables: scope and verification

- Work: 53d26217-b88f-431e-ab93-7c1a961ed16c, command_seq 2.
- Initial baseline: origin/dev 5805266aa6d1094e2533fbbb12b48d59d5f17694.
- Existing auto-copy: dev merge 5d52d195629b248d508c5e4b811ac7430c95296b.
- Worktree: docs-android-markdown-table-53d26217.
- Scope: Android chat answer tables and directly related tests/design documentation; patch-plan item 27 and CHANGELOG.
- No production deployment, phone installation, version bump, main PR/merge, runtime replacement, service restart or schedule activation.

## Confirmed cause and implementation boundary

`Screens.kt:816-819` sends answers through `CopyOnSelect`, `AnswerText`, and one `Text(markdownLite(...))`.
`Theme.kt:65-101` styles headings, lists, quotes, bold text, inline code and fences, but has no table parser or layout.
The user's device symptom has not been reproduced on a physical phone.

Keep the existing Compose dependencies and styling. Add a narrow table block recognizer and a real cell layout.
Keep non-table text on markdownLite and preserve AnswerText image/link processing and CopyOnSelect.
Recognize header/separator rows, optional outer pipes, alignment, escaped pipes and fenced-code boundaries.
Bound cell widths and wrap long content. Only the table owns horizontal scrolling; the chat list owns vertical scrolling.
Headers, columns and rows must remain distinguishable. No truncation that makes long cell content inaccessible.

## Verification matrix

| Target | Runtime / command | Pass condition | Owner / evidence |
| --- | --- | --- | --- |
| Parser and real chat render paths | Existing Android app test location; Robolectric SDK 35 | Tables become distinct cells; plain text and fenced tables remain text; alignment and escaping covered | Implementation tests and parent review |
| Selection and auto-copy | Existing ChatCopyTest gesture harness | Table cells and surrounding text copy selected content; ordinary scroll/tap does not copy | Robolectric test report |
| Ordinary and wide table layout | `./android/build.sh screens`, Docker linux/amd64, existing toolchain image | Native Robolectric PNGs at phone widths show header/rows, long-cell wrap, horizontal navigation to last column, intact composer | Parent inspects every new screenshot; independent review |
| Android core behavior | `./android/build.sh test` | Exit 0 | Build log and JUnit results |
| Gateway required suite | `bun run test:all`, unchanged production `omo/current` 5.1.10-zgw | Typecheck, unit and contract all pass on latest-dev merged tree | Test log; isolated test processes only |
| Documents and scope | Unique list/heading numbers, matching source citations and local links, `git diff --check` | Item number unique; only in-scope files; no whitespace errors or secrets | Diff and evidence summary |
| Integration | Latest dev merged into feature, verified then one dev merge/push; exact-SHA CI | All required jobs succeed; remote dev contains commit | Git SHA and CI URL |

Read-only official Compose references were retrieved through Context7:

- https://developer.android.com/develop/ui/compose/text/user-interactions
- https://developer.android.com/develop/ui/compose/touch-input/copy-and-paste
- https://developer.android.com/develop/ui/compose/layouts/intrinsic-measurements
- https://developer.android.com/develop/ui/compose/quick-guides/content/display-nested-list

## Resources and cleanup

Use the existing `zigmini-android-toolchain` image, SHA 945de9f8575455920b22b9dc65fdb94dcd1e4b08223e12de961f8749449465a9.
Android scripts use `docker run --rm`; do not stop unrelated containers or user emulators.
Contract tests own isolated data/processes; do not open the production database.
Keep source, PNGs, test reports and logs. End owned monitors/processes when their work ends.

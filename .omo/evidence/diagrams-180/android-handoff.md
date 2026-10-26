# Android diagrams handoff

## Scope and implementation

- Tree: `~/Developer/zigmini-diagrams-78cbbf36`, branch `feat/chat-diagrams-180`.
- Baseline: `55fd077a29e5084f84123f5c6cd498918d93a984`.
- Android-only implementation; no dependency, build version, engine, deployment or installation change.
- `DiagramParser.kt` validates the fixed version 1 JSON schema before creating a DAG.
  Body length is checked before JSON parsing. A bounded nesting scan also rejects deeply nested
  hostile JSON before it reaches the parser. Kahn traversal uses maximum parent depth and retains
  input order within each level.
- `Markdown.kt` recognizes only complete exact fences. Invalid and unfinished input remains source.
  Raw offsets preserve CRLF code units for size limits and the selectable source foldout.
- `Diagrams.kt` draws inert edges and uses native 15sp/22sp labels inside the existing selection
  container. Labels wrap at 220dp and respect font scale. The bounded viewport scrolls without
  shrinking text. Previous/next controls sit below the graphics, never on top of labels.
  Source is native monospace text in a separate bounded foldout.
- `DiagramLayout.kt` routes adjacent edges through empty level gaps. Skipped-depth edges use a
  right gutter outside all node boxes. The A→B→C plus A→C regression checks every line segment
  against every node interior, including a taller intermediate node.
- `Screens.kt` changes only the answer rendering call. The new entry point shields complete,
  invalid and unfinished diagram source from the old image splitter. Diagram labels containing
  image Markdown therefore cannot invoke the image loader. Ordinary images retain their path.
- Stored messages, history, reference payloads, gateway selection and authorization are unchanged.
  The native chat-history test verifies reference sequence and original fenced message text.
- Design contract: `android/DESIGN.md`, inline chat diagrams section.

## Checks and first failure

Required command:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test
```

The first execution failed during `:app:compileDebugUnitTestKotlin`.
The new test used `SemanticsProperties.CustomActions` instead of `SemanticsActions.CustomActions`
and read `.text` from the sealed `ChatItem` rather than its `ChatItem.Bot` subtype.
Both test compilation errors were corrected. Production compilation and APK assembly had succeeded.

The corrected intermediate run exited 0 (`BUILD SUCCESSFUL in 2m 19s`):

| Module | Discovered | Passed | Skipped | Failed/errors |
| --- | ---: | ---: | ---: | ---: |
| core | 116 | 115 | 1 | 0 |
| app | 419 | 419 | 0 | 0 |

The one pre-existing skipped core case is `GatewayLiveTest`; it explicitly requires
`./android/build.sh test-live`. The separate delivery lane owns live transport checks.
The final run after raw-offset preservation and skipped-depth routing exited 0
(`BUILD SUCCESSFUL in 3m 13s`). It compiled both production and test Kotlin again and assembled
the debug APK:

| Module | Discovered | Passed | Skipped | Failed/errors |
| --- | ---: | ---: | ---: | ---: |
| core | 116 | 115 | 1 | 0 |
| app | 420 | 420 | 0 | 0 |

Final XML counts were read from `android/core/build/test-results/test/TEST-*.xml` and
`android/app/build/test-results/testDebugUnitTest/TEST-*.xml` before the separate mutation run.
`DiagramGuardTest` contains 7 passing cases; `ChatDiagramTest` contains 6 passing cases.
Four of these 13 new ordinary cases (30.8%; 28.6% including the separate mutation test)
also run against production-code mutants.
No existing assertion was removed or weakened. The existing live-only skip is unchanged.
`git diff --check` passed.

Viewed the final-source Robolectric captures:

| Capture under `android/app/build/screenshots/` | Observation |
| --- | --- |
| `android-diagram-skipped-depth.png` | Real chat route: A→B→C and A→C edge uses the right gutter; all three labels remain clear; composer and navigation stay separate. |
| `android-diagram-history-source.png` | Same history message with exact fenced source expanded below the drawing; source toggle and composer do not overlap. |
| `android-diagram-font-scale-150.png` | 320dp harness at 1.5 font scale: native text stays large, overflow clips only inside the horizontal viewport, previous/next controls remain below it. |

## Mutation contract

`DiagramMutationTest` reuses four of the parser regression cases against mutations of the actual
compiled production parser, using the repository's existing `CodeMutator`.
It does not mutate a duplicate parser or count random input generation as code mutation.
The ten candidate mutations change the five live schema limits by +1 or -1.
Each run chooses eight candidates with a fresh seed; replay uses `ZGW_MUTATION_SEED`.
Every selected mutation has a two-second bound. Only assertion failures count as kills.
All four reused cases execute for every selected mutant, even when an earlier case already
detects the mutation.
Timeouts, loading failures and survivors fail the run. Seed and mutation IDs are printed and
written by the existing mutation harness. Mutation is excluded from the default test run and CI.

Targeted command, separate from Android tests:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME \
  ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/diagrams-180 \
  bun run heavy mutation -- ./android/build.sh mutation "" dev.zigmini.app.DiagramMutationTest
```

The corrected targeted mutation run exited 0 (`BUILD SUCCESSFUL in 1m 16s`).
One mutation test passed in 0.468 seconds. Seed: `2382893837979970`.
Candidates: 10; selected: 8; killed: 8; survivors: 0; excluded: 0.
The final mutation test source was compiled after its last edit. Production sources and ordinary
regression tests did not change after the successful full Android run.

Generated evidence:
`android-diagrams-20261023-104014-seed2382893837979970.txt` in this directory.

| Actual production instruction mutation | Result |
| --- | --- |
| `parseChatDiagram@BIPUSH#1:17to16` | killed by assertion |
| `parseChatDiagram@BIPUSH#2:24to23` | killed by assertion |
| `parseChatDiagram@BIPUSH#0:80to79` | killed by assertion |
| `parseChatDiagram@BIPUSH#2:24to25` | killed by assertion |
| `parseChatDiagram@SIPUSH#0:16384to16383` | killed by assertion |
| `parseChatDiagram@SIPUSH#0:16384to16385` | killed by assertion |
| `parseChatDiagram@BIPUSH#0:80to81` | killed by assertion |
| `parseChatDiagram@BIPUSH#3:48to49` | killed by assertion |

The first mutation attempt failed before executing mutants, with
`AssertionError: all five schema limits have two mutations`, seed `2382766155275495`.
`javap` showed that Kotlin compiles the inclusive node range `1..16` using the exclusive upper
comparison constant 17; the other two constants 16 are collection capacities.
Candidate selection now targets 17, not unrelated capacity instructions. The assertion still
requires exactly ten candidates, and no survivor or assertion was excluded.

Replay:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME \
  ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/diagrams-180 \
  bun run heavy mutation -- ./android/build.sh mutation 2382893837979970 dev.zigmini.app.DiagramMutationTest
```

## Parent QA boundary

The parent owns real emulator light/dark, normal/1.5 font scale, real source selection/copy,
horizontal touch navigation, reference swipe, transport/isolation and the one final reviewer.
No emulator, SDK installer, phone install, gateway process or paid provider was started here.
Robolectric captures are generated under `android/app/build/screenshots/android-diagram-*.png`.
They do not replace parent emulator QA.

Kotlin LSP is unavailable in this session. No language server was installed; the existing Docker
Kotlin compiler, Robolectric tests and APK assembly provide the compile/runtime checks.
Parent-owned fixed security scans and full repository integration gates remain parent work.
No scanner or allowlist was changed.

## Completion and cleanup

The Android implementation, 13 new ordinary cases, separate bounded mutation test and this
handoff are complete. No in-scope blocker remains.
Final diff whitespace check passed. The build containers exited and Docker reports no remaining
container with the Android build label. No owned emulator, browser tab, gateway or server needs
cleanup. Build outputs and the three listed screenshots remain for parent inspection.
Disk available was 46 GiB before the first build and 44 GiB after checks; no large Bun/Node
process or fseventsd entry appeared in the bounded process observations.

Parent-owned web, docs and delivery changes in this shared tree were left untouched.
There are no commits, pushes, PRs, version changes or production updates from this lane.

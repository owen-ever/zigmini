# Android side of zigmini-diagram version 2 and diagram interaction (work 893de5cc)

Contract: `.omo/evidence/diagram-v2-df9b799d/spec.md` (the section "Decisions added by work 893de5cc" wins), shared cases
`android/core/src/test/resources/diagram-conformance.json`, format `docs/zigmini-diagram.schema.json`. The web half is
`web/diagram.js`; where the spec leaves room, Android follows what the web does.

## Files changed (all uncommitted, Android only)

Production:

- `android/app/src/main/kotlin/dev/zigmini/app/ui/DiagramParser.kt`: `validateChatDiagram` (Valid or Invalid with reason,
  path, min, max), `parseChatDiagram` on top of it, new fields of `ChatDiagram`/`DiagramNode`/`DiagramEdge`,
  `DiagramGroup`, back edges and levels.
- `android/app/src/main/kotlin/dev/zigmini/app/ui/DiagramLayout.kt`: `diagramLogicalLayout`, `diagramSelection`,
  `diagramLines` (the lines of every edge with their ports), `diagramSceneV1` (the old drawing as a pure function),
  `diagramSceneV2`, `diagramHit`.
- `android/app/src/main/kotlin/dev/zigmini/app/ui/Diagrams.kt`: `MarkdownDiagram` with selection, `MarkdownDiagramInvalid`,
  the text functions (`diagramAnnouncement`, `diagramDescription`, `diagramNodeName`, `diagramEdgeName`,
  `diagramInvalidReason`).
- `android/app/src/main/kotlin/dev/zigmini/app/ui/Markdown.kt`: `MarkdownBlock.DiagramInvalid`; a complete exact fence is
  always a diagram block (drawing or notice).
- `android/app/src/main/kotlin/dev/zigmini/app/ui/Tables.kt`: one dispatch line for the new block.
- `android/core/src/main/kotlin/dev/zigmini/core/strings/DiagramsStrings.kt`: selection, state and notice texts (EN/KO).

Tests:

- `DiagramConformanceTest.kt` (new): every shared case; also the guard pair `guardDiagramValidCases` /
  `guardDiagramInvalidCases`.
- `DiagramGuardTest.kt`: the four old guards (version 2 rejection replaced by version 3 and version-1-only keys), nine
  new guards (check order, groups, nodes, edges, nesting, loops, rows, ports, selection), the fence tests.
- `DiagramSceneTest.kt` (new): exact geometry of version 1 and version 2, tap precedence, announcement and notice texts,
  dictionary completeness.
- `ChatDiagramTest.kt`: Compose tests for selection, keyboard, no-move, notice, streaming, captures.
- `DiagramMutationTest.kt`: all bytecode mutants of the parser and of the logical layout (grid, selection, lines and ports).

## Results (2026-12-18)

- Fail-first (`fail-first.txt`): the new tests against API stubs, 50 tests, 38 failed. The 12 that passed are unchanged
  version 1 behaviours.
- Full Android check (`android-test-full.txt`): `./android/build.sh test` exit 0. App 784 tests, 10 skipped, 0 failures;
  core 221 tests, 1 skipped, 0 failures; debug APK built. Diagram classes: `ChatDiagramTest` 21, `DiagramConformanceTest` 4,
  `DiagramGuardTest` 17, `DiagramSceneTest` 11 (53 in total, all pass).
- Mutation (`mutation-all-seed600408796412886.txt`): seed 600408796412886, `ZGW_MUTANTS=all`. 480 mutants of 20 functions
  (15 in `DiagramParserKt`, 5 in `DiagramLayoutKt`), 21 excluded with a written reason, 459 run, 459 killed, 0 survivors,
  0 timeouts. The pinned check "each of the nine schema limits has two mutations" (18 limit mutants) holds.
- New test cases: 40 (`ChatDiagramTest` 15, `DiagramGuardTest` 10, `DiagramSceneTest` 11, `DiagramConformanceTest` 4).
  Mutation-watched among them: 11 guards (check order, groups, nodes, edges, nesting, loops, rows, ports, selection, shared
  valid cases, shared invalid cases), which is 27.5%. The four older guards (size, labels, schema, graph) run in the same
  mutation run.

How the mutation run got to zero survivors:

- Run 1 (seed 594278385306301) stopped at its eighth mutant: a damaged diagram made the shipped layout throw, and the old
  harness counted only assertion failures. Now a guard that breaks on a damaged result counts as a kill, because the same
  guard is a JUnit test that would fail; loading a mutant and finding its functions still stop the run.
- Run 2 (seed 595349192310579): 409 candidates, 400 killed, 9 survivors.
  - `diagramNestingAllowed@ICONST_0#2` (two mutants): the first string of a body started as escaped. New case: an empty key
    first, deep nesting after it.
  - `diagramBackEdges@ICONST_0#1:0to1`: the root pass skipped the first node. New case: two roots that reach one loop from
    different sides (`p>a q>b a>b b>a`, back edge 3).
  - `diagramLogicalLayout@ICONST_0#6:0to-1` and `@IF_ICMPGE#3:boundary`: an extra pass of the per-lane level loop placed
    nothing. The loop now reads its node row first, so the extra pass fails on the index.
  - Equivalent, each with its reason in `DiagramMutationTest.kt`: `diagramNestingAllowed@ICONST_1#0:1to2` and `#1:1to2`
    (true assigned to a boolean local that only a zero test reads), `diagramLogicalLayout@ICONST_1#0:1to2` (the same for
    `labeled`), `diagramLogicalLayout@ICONST_0#0:0to1` (the level loop starts at 1; a level 0 node keeps the 0 its array cell
    starts with).
- Run 3 was cancelled while it was still queued, because the port order decision changed the code first.
- Run 4 (seed 600408796412886) is the result above. It includes the port order (`diagramLines`, `diagramGutter`,
  `diagramPortBefore`: 54 mutants, all killed by `guardDiagramPorts`).

## Old app behaviour (origin/dev 2441827fb; the same lines at 2e565c34a, where origin/dev was at the end of this work)

An app built before this change shows a version 2 block as an ordinary code block:

- `android/app/src/main/kotlin/dev/zigmini/app/ui/DiagramParser.kt:89`: the root key set must be exactly
  `version, nodes, edges` (plus `title`), so a body with `groups` returns null here.
- `DiagramParser.kt:90-91`: `version.doubleOrNull != 1.0` returns null for every other version 2 body.
- `android/app/src/main/kotlin/dev/zigmini/app/ui/Markdown.kt:47-48`: `parseChatDiagram(body)` is null, so the fence stays in
  the text block and `markdownLite` shows it as code.

Nothing was changed for old apps.

## Points the spec leaves open, and what Android does

1. **"Not JSON" follows each platform's parser.** Version 1 acceptance had to stay exactly as it was, so the kotlinx parser
   is used as before. It reads an unquoted token as a literal and accepts raw control characters inside a string. So a
   few bodies that `JSON.parse` refuses get a later reason on Android (`type`, `text`, `version`), and a body such as
   `{"version":01,...}` is still accepted as version 1, as on origin/dev. Not changed on purpose; no shared case covers it.
2. **Blank text.** Kotlin `isBlank` does not count U+FEFF as blank, JavaScript `trim` does. A label of only U+FEFF is
   accepted on Android (as on origin/dev) and refused on the web. Not changed, for the same reason.
3. **`back` order.** Ascending edge index (same as the web), not discovery order. `DiagramGuardTest` has a case where the
   two differ (`a>b b>c b>a c>a` gives `[2, 3]`).
4. **A group without a node** has no lane and no box (same as the web).
5. **An empty fence** (the closing line right after the opening line) is not an exact fence: it stays an ordinary code
   block, as on the web (parent decision). A fence with one empty body line has the body `""` and gets the `json` notice on
   both platforms.
6. **Evenly spaced band values**: `top + (bottom - top) * (k + 1) / (n + 1)`, as the web. One line in a 48dp gap is at
   +24dp, which is the version 1 turn height.
7. **Bottom reserve**: one row gap when a line leaves the last row (parent message, same as the web); else 8dp when a group
   box reaches the last row; else 0. **Top reserve**: one row gap when a gutter line enters row 0, else 32dp when a group
   starts at row 0.
8. **Content right** is the right edge of the last column, plus 8dp with groups. This equals the web rule except when a
   group name widens its lane (point 9); then the gutter starts right of the wider group box.
9. **A lane is at least as wide as its group name** (capped at the node text width limit), so a name is not cut while its
   nodes are narrow. The missing width is spread over the lane's columns. Not in the spec; the web lets CSS decide.
10. **Ports**: on each side of an item the lines to the next row come first and the gutter lines last, then by the other
    end's column, then by edge index (parent decision after the first screenshots showed a gutter line crossing a straight
    line under "API"; web sort key `(isGutter, otherCol, edgeIndex)`). `diagramLines` holds this rule and is a mutation
    target; `guardDiagramPorts` checks it on the shared groups case and four more shapes.
11. **Double tap.** Two taps on the same text within the double-tap time are the message's own word selection gesture.
    The diagram then toggles twice (on, off) and the word is selected and copied as before. Taps that are further apart
    in time toggle normally. A long press selects text and does not toggle.
12. **"A click that ends a text selection does not toggle"** is a mouse rule of the web. On Android a quick tap always
    toggles; a press past the long-press time, a drag past the touch slop, a second finger, or a tap that another handler
    consumed does not.
13. **State words for a screen reader.** While something is selected, nodes and edge handles joined to it say "Linked",
    the others "Not linked" (`stateDescription`); the picked item has `selected`. This is the same information a sighted
    reader gets from the dimming. The web only sets `aria-pressed`.
14. **Edge names**: "A → B (label) (both ways) (goes back)", also in the edge announcement, as the web.

## Drawing choices on Android (tokens of `android/DESIGN.md`)

- Version 1: unchanged. `diagramSceneV1` is the old measure code as a pure function; `DiagramSceneTest` and
  `ChatDiagramTest.versionOneLevelsStayCentredWithTheSameGapsAndGutter` pin the old formula.
- Version 2 grid: columns 24dp apart, items centred in their column and top-aligned in their row.
- Group box: `Zig.bg` fill, 1dp `Zig.neutral` line, 6dp corners; name 12sp Bold `Zig.muted` in the 32dp strip, with the
  box fill behind it so a line that enters the first row passes behind the name.
- Label cell: 13sp/19sp `Zig.muted` text, 6x2dp padding, no box.
- Changed node: `Zig.warn` border and a 3dp `Zig.warn` bar inside the left edge.
- Selection: picked node 2dp `Zig.accent` border on `Zig.highlight`; joined node 1dp `Zig.botName` border; active edge 2dp
  `Zig.botName`; everything else at 40% opacity (the PillButton disabled value). Keyboard focus: 2dp `Zig.text` border on a
  node, a 2dp `Zig.text` ring on an edge handle.
- Returning edge: dashed 6dp/4dp. Both-ways edge: a second arrowhead at the source.
- Edge handle: an empty 24dp box right above the arrowhead (focus, keyboard and screen reader stop). Touch uses the 12dp
  line reach, the label cell or the node box, not the handle.
- Live region: a 1dp empty box with `liveRegion = Polite` and the announcement as content description.

No colour, size or font outside the existing tokens was added.

## Proposed text for `android/DESIGN.md` ("Inline chat diagrams"); the file is not in this task's list

> `zigmini-diagram` complete fences use the version 1 or version 2 contract (`docs/zigmini-diagram.schema.json`). A complete
> fence that the format refuses shows a notice: `deep` box, 15sp SemiBold title, 13sp `errorText` reason, and the source
> toggle. Unfinished fences remain code. Version 1 keeps its drawing. Version 2 uses the shared logical grid: one lane of
> columns per group, a label row under a level that a labeled edge leaves, 24dp between columns, 48dp between rows or 72dp
> with groups. Group boxes are `bg` with a 1dp `neutral` line and 6dp corners; the group name is 12sp Bold `muted` in a
> 32dp strip above the first member row. Edge labels are 13sp `muted` text in their own cell. A changed node has a `warn`
> border and a 3dp `warn` bar on its left. Returning edges are dashed and use the right gutter; both-ways edges have two
> arrowheads. A tap or Enter/Space on a node or an edge selects it: the node gets a 2dp `accent` border on `highlight`,
> joined nodes a `botName` border, active edges 2dp `botName`, and the rest 40% opacity. The same item, empty space or
> Escape clears it. A selection never changes a size or a position. Tags: `md-diagram-edge`, `md-diagram-edge-label`,
> `md-diagram-group`, `md-diagram-status`, `md-diagram-invalid`, `md-diagram-invalid-title`, `md-diagram-invalid-reason`.

## Evidence in this folder

- `fail-first.txt`: the new tests against API stubs, 50 tests, 38 failed (run on a copy of `android/`).
- `diagram-tests-pass.txt`: first green run of the focused diagram tests (51 tests, before the port order change).
- `android-test-full.txt`: the full Android check on the final code.
- `mutation-all-seed600408796412886.txt`: the mutation log with the seed, every excluded mutant and every kill.
- `heavy-metrics.txt`: free disk and fseventsd memory before and after each heavy command.
- Screenshots (phone width 390dp unless the name says chat): `android-diagram-v2-idle.png`,
  `android-diagram-v2-node-selected.png`, `android-diagram-v2-edge-selected.png`,
  `android-diagram-v2-edge-selected-lower.png` (scrolled to the end), `android-diagram-v2-groups-idle.png`,
  `android-diagram-v2-groups-node-selected.png`, `android-diagram-v2-chat-idle.png`,
  `android-diagram-v2-chat-node-selected.png` (inside the real chat screen), `android-diagram-invalid-notice.png`,
  `android-diagram-invalid-source.png`; version 1 for comparison: `android-diagram-skipped-depth.png`,
  `android-diagram-history-source.png`, `android-diagram-font-scale-150.png`. PNG files under `.omo` are git-ignored.

## Not done here (for the owner of the branch)

- `CHANGELOG.md`, `docs/patch-notes-next.md`, `android/DESIGN.md`, `android/README*.md`: not in this task's file list.
- The "about" text of `diagram-conformance.json` names `DiagramGuardTest` as the Android reader; the reader is
  `DiagramConformanceTest` (its two guards also run in `DiagramMutationTest`).
- No commit, merge or push.

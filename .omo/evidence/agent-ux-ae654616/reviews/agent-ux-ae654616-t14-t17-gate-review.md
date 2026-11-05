# Gate review: agent-ux-ae654616 todos 14-17

## Recommendation

**REJECT.** The ordinary file workflows are substantially implemented and the retained desktop/mobile captures match the intended visual style. However, switching agents during an upload can strand the next agent's queue, and both required web regression checks below fail at the pinned revision. No implementation was changed by this review.

```json
{
  "recommendation": "REJECT",
  "reviewedHead": "9ce943d8984c67785b0e841e531e0505867d4288",
  "originalIntent": "Let an operator upload multiple knowledge files with clear progress and immediate-use feedback, identify their locations, delete and restore individual files, and retrieve agent outputs through the normal desktop/mobile editor.",
  "desiredOutcome": "A styled, keyboard-accessible upload zone; reliable per-file outcomes and retry; source/output/note sections; last-daily display; archive-only delete/restore; correctly named downloads and per-agent turn-end refresh. No replace or zip feature.",
  "userOutcomeReview": "Ordinary upload, classification, delete/restore and download paths work in inspected artifacts and independent probes. A cross-agent upload transition leaves a selectable file waiting with no active runner or retry action. The required broad web suite is not green, despite narrower executor pass reports.",
  "blockers": [
    {
      "id": "T14-B1",
      "severity": "high",
      "todos": [14],
      "violatedCriterion": "IS-9 / todo 14: selected files upload sequentially and reach a per-file success or failure state",
      "observation": "A global uploading flag suppresses agent B's runner while A uploads; when A finishes, its id guard exits without starting B. B's row remains waiting indefinitely.",
      "evidencePointer": "web/app.js:5977-5995; web/app.js:5002-5005; this report, Independent reproduction T14-B1"
    },
    {
      "id": "T14-T17-B2",
      "severity": "medium",
      "todos": [14, 15, 16, 17],
      "violatedCriterion": "COMMON-WEB-GATE: brief-common.md requires all web unit tests before finishing; review assignment requires the broad web/API command",
      "observation": "The requested suite exits 1: 515 pass, 2 fail. The dictionary assertion omits agents.js strings and the tooltip assertion still expects four markers after the upload picker adds a fifth. Both passing pre-change assertions are broken by the reviewed commits.",
      "evidencePointer": "test/unit/settings-i18n-web.test.ts:136-146; test/unit/tooltip-web.test.ts:51; .omo/ulw-execute/brief-common.md, Tests; this report, Independent command results"
    }
  ]
}
```

The labels `COMMON-WEB-GATE` and `T14-T17-B2` name the explicit common-brief requirement and this finding; they are not invented additional product criteria. Todos 15-17 have no independently demonstrated failure of their ordinary product behavior, but cannot receive a clean completion verdict while this required regression gate fails.

## Scope and provenance

Review date: 2026-11-05. Reviewed these four commits with `git -C <worker> show <sha>`, not the worker's changing working files:

| Todo | Commit | Deliverable |
| --- | --- | --- |
| 14 | `dbf9aeb5` | Upload zone, queue and XHR progress |
| 15 | `5307009a` | File sections, paths, upload feedback and lastDaily |
| 16 | `05952036` | Per-file archive/delete and restore |
| 17 | `9ce943d8` | Outputs/download UI, modified time and turn-end refresh |

Worker: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-w3b`. Report owner: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`. Todo 18 work and the separate todo 12 redesign were not modified or reviewed as deliverables.

The original intent comes from the supplied review task, the plan's IS-8 through IS-12, IS-19 display part, IS-20, the four todo descriptions, Must NOT have, Success criteria, and the common executor brief. The three operator decisions were applied literally: delete only, use the existing screen style rather than a makeshift upload control, and show outputs under `knowledge/outputs/`.

All four commits name author and committer `owen-ever <215776236+owen-ever@users.noreply.github.com>`. No `Co-authored-by` trailer was found. A scan of every added line in their patches found zero `/Users/` or `/home/` absolute-path occurrences. This is a scoped literal check, not a replacement for the repository's final private-baseline security scan.

## Findings

### T14-B1: switching agents can leave the new upload queue permanently waiting

**Criterion:** IS-9 and todo 14's sequential per-file upload behavior.

`runAgentUploads()` uses one `agentView.uploading` boolean for every editor (`web/app.js:5977-5979`). Opening another agent replaces the queue (`web/app.js:5002-5005`) without changing ownership of the in-flight runner. A newly picked B file calls the runner but returns at the global busy check. A's runner later clears busy and exits because the current editor is B (`web/app.js:5982,5992-5995`). There is no continuation for B.

Reproduction uses production functions extracted with the existing `appFunctions` test helper, real `File` values and queue functions, and a deferred transport promise. No timing delay or browser tab is involved:

1. Open A and start uploading `a.txt`; hold its request unresolved.
2. Open B, which replaces the editor and queue as the real `showAgentView` does.
3. Pick `b.txt` before A's request finishes.
4. Complete A's request and await A's runner.
5. Only A was sent; B is still `waiting`, while `uploading` is false. The row has no failure/retry state.

Observed result:

```json
{"sent":[{"path":"/api/agents/a/source","name":"a.txt"}],"uploading":false,"secondRows":[{"name":"b.txt","status":"waiting"}]}
```

This is an ordinary existing-editor transition, not a request for an upload-cancellation feature. Fix the runner/queue ownership or handoff so a new editor's accepted files cannot be stranded. Add a deterministic regression at the runner boundary, rather than another source-string assertion.

### T14-T17-B2: required broad web checks fail

**Criterion:** `.omo/ulw-execute/brief-common.md`, Tests: "Before finishing, run ALL web unit tests if you touched web/"; the review assignment also specifies this command with the API tests.

Failures at `9ce943d8`:

1. `test/unit/settings-i18n-web.test.ts:142`: the key registry at line 136 combines only `mainStrings` and `manualStrings`. New `app.js` calls name 23 keys registered by `web/i18n/agents.js`. The test treats them as missing. The actual bilingual dictionary exists; this is a stale test contract, not evidence that the production UI displays 23 untranslated keys.
2. `test/unit/tooltip-web.test.ts:51`: expects four `data-tip-keep` occurrences. Todo 14 adds the upload picker tooltip, making five. The assertion was not reconciled with the new control.

Independent commit attribution, applying the same relevant assertions to each committed `app.js`:

| Revision | Named keys absent from the test's registry | `data-tip-keep` count |
| --- | ---: | ---: |
| `dbf9aeb5^` | 0 | 4 |
| `dbf9aeb5` | 8 | 5 |
| `5307009a` | 10 | 5 |
| `05952036` | 19 | 5 |
| `9ce943d8` | 23 | 5 |

Thus these are introduced failures relative to the scoped pre-change parent, not an excuse based on an already-red baseline. The executor's `task-14..17-after.txt` files record focused suites only; they do not establish the required all-web result. Reconcile the tests with the actual registered dictionaries and intended tooltip surface without skipping them, dropping their meaningful checks, or changing production translations merely to satisfy an incomplete registry.

## Independent command results

Created the authorized detached checkout at `$TMPDIR/verify-t1417`, pinned to `9ce943d8`, and linked its `node_modules` to the main checkout's installed dependencies. No source/test file was edited there.

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/agent-api.test.ts
bunx tsc --noEmit -p .
```

Observed with Bun 1.4.2:

```text
515 pass
2 fail
2969 expect() calls
Ran 517 tests across 31 files.
TEST_EXIT=1
TSC_EXIT=0
```

Both failures are named above. The exposed background tool returned handles without a readable completion interface; bounded foreground captures were used to recover the complete summary and then both failure names. The same two deterministic failures remained. No repeat was used to select a passing result. TypeScript independently exited 0 with no diagnostics.

`git diff dbf9aeb5^ 9ce943d8 --check` exited 2 for trailing whitespace in five evidence lines: `task-14-before.txt:9`, `task-15-before.txt:7`, `task-15-qa.txt:25`, `task-16-before.txt:9`, and `task-17-before.txt:27`. This is a nonblocking evidence-cleanliness note; no product criterion is inferred from it.

## Independent behavioral probes

These probes executed pinned production functions through the repository's existing `appFunctions` seam. DOM probes used strict test elements whose `innerHTML` setter throws; they are not represented as new browser E2E runs. Real file actions used the existing isolated `AgentApi` fixture, including its real store, file archive and request handlers.

| Probe | Result and evidence |
| --- | --- |
| Sequential uploads, XHR progress, oversized row, continuation, retry | PASS. Executed `uploadAgentSources`, `runAgentUploads`, `setAgentUpload` and `uploadWithProgress` with an event-controlled XHR transport. Maximum in flight: 1. Sends: `a.txt`, `retry.txt`, `z.txt`, then only `retry.txt` on retry. A 10MB+1 `huge.bin` was never sent. A 50% uploading state was observed. Final states: done, failed(size), done, done. |
| Agent switch while request is active | FAIL, T14-B1. B's row remained waiting after A finished and no runner remained. |
| Drag highlight, drop and picker activation | PASS at production-handler seam: file dragenter sets highlight, dragleave clears it, drop calls `onFiles`, and the native `type=button` picker activates a hidden multiple input. Native keyboard focus and mobile layout were additionally inspected in retained QA/captures. |
| File name XSS | PASS at renderer seam: a filename containing a quote and `<img src=x onerror=alert(1)>` remains text in file, upload and archive rows. No HTML sink or image node was created. Download path encoding round-trips the exact path, and the download attribute retains the original name. |
| Area classification and protected rows | PASS. Existing unit/guard cases and direct rendering distinguish source, outputs, memory and notes; MEMORY.md/notes get no delete control. Paths use `<code>` and the monospace CSS rule. |
| Rename and unchanged applied definition | PASS against real API: second upload becomes `보고서 (2).md`. An agent with a matching recorded `agent.applied` hash remains `stale:false` after uploads, with applied and definition hashes equal. This is stronger than only testing a never-opened agent. |
| Delete and restore | PASS against real API via production web action functions: source file leaves live list, appears in archive, returns after restore, archive becomes empty. |
| Server 400 preserves list | PASS. Production delete action on MEMORY.md receives real 400 and leaves the existing files array unchanged, displaying `이 파일은 삭제할 수 없습니다`. |
| Unicode download | PASS. Production download action against real API gives a blob with exact `report body` and download name `보고서.md`. Existing independently rerun API guard also checks `outputs/보고 서.md`, exact body, and RFC 5987 attachment filename. |
| Last daily and per-agent refresh | PASS at action/predicate seam. Refresh reads current agent files and lastDaily; empty daily date remains null; another conversation returns false from `turnEndRefreshes`. The retained real-socket QA and capture show `after-turn.md` appearing after the matching `turn.completed`. |
| Missing download | Existing QA shows 404 translated into a sentence and the stale row removed; direct source inspection confirms the fetch failure branch refreshes the list instead of saving an error body. API tests independently verify missing files are refused. |

One additional stale-response problem was reproduced: after A finishes uploading, hold its list GET, switch to B, then resolve A's GET. At `web/app.js:5995-6002`, the id check is before the await, so B ends with A's file rows. Observed: `{"editor":"b","files":["source/a.txt"]}`. The old single-file uploader also lacked post-await ownership checks, so this is recorded as a pre-existing/still-present concern rather than a separate new blocker. It is relevant when correcting T14-B1's ownership boundary.

The first DOM probe incorrectly fed raw tree-depth rows directly into `renderFileArea` and failed its exact text assertion on indentation. The probe was corrected to use the production `fileAreas` pipeline, then passed. No product edit or test weakening was involved.

## User-visible outcome and criterion matrix

| Criterion | Review |
| --- | --- |
| IS-8 | Source and outputs headings show `knowledge/source/` and `knowledge/outputs/` in code font. Notes/memory are separate. The agent prompt counterpart belongs to todo 4 and was not re-reviewed here. |
| IS-9 | Three-file ordinary upload, progress, per-row refusal and retry are supported, but T14-B1 prevents approval of the complete upload behavior. |
| IS-10, upload part | Visible immediate-save/no-new-session note and singular/plural/renamed messages are present in both languages. Active applied-hash API probe stays not stale after uploads. Unchanged-definition saving belongs to todo 13. |
| IS-11 | Source/output file delete buttons, in-row 30-day archive confirmation, Cleanup-to-Trash wording, restore disclosure and server-refusal preservation are present. No permanent deletion or replacement control was added. |
| IS-12 | Desktop dashed drop area, familiar text buttons/colors, progress bars and mobile wide picker match the existing app styling. Native browser file input is hidden. |
| IS-19, display only | Last daily date and empty-state text appear in the notes block. No new automatic daily-note writer is introduced. |
| IS-20 | Outputs carry name, size, modified time and a download link; source files also download. Empty guidance names outputs. Matching turn-end refresh is wired; no zip action is added. |
| Shared verification | FAIL, T14-T17-B2. The ordinary product findings do not override the required web regression failures. |

Korean/English wording was read directly. The archive wording preserves the distinction between 30-day retention and later operator-selected Cleanup/Trash rather than promising automatic permanent deletion. The Korean `을(를)` filename interpolation is understandable but mechanically phrased; this is a copy note, not an additional rejection.

## Visual inspection

Viewed these actual PNG files from the worker's `.omo/evidence/agent-ux-ae654616/`, rather than accepting image counts:

- `task-14-desktop-1440-zone-dragging.png`
- `task-14-mobile-390-zone.png`
- `task-15-mobile-390-files.png`
- `task-16-desktop-1440-confirm.png`
- `task-16-mobile-390-trash-open.png`
- `task-17-mobile-390-outputs.png`
- `task-17-desktop-1440-turn-refresh.png`

The controls are visibly buttons, path tags and file groups fit the captured widths, and the mobile picker is large. No blank or overlapping upload surface was observed. The task-14 capture predates the todo-15 section rearrangement and was interpreted at that revision, not as the final section layout.

Nonblocking usability note: the mobile archive capture truncates `source/a.txt` to roughly `so...` because the timestamp/size and Restore action consume the row. The mobile outputs capture also truncates `summary.md`. See `web/style.css:728-730,794-808` and those two mobile captures. Consider a wider filename line, but this report does not invent a full-filename-on-mobile acceptance criterion.

No browser tabs were opened, attached to, navigated or closed by this review, as requested. Retained screenshots establish the inspected real rendered appearance; direct probes establish selected behavior, not a fresh browser-layout run.

## Direct remove-ai-slops and programming review

Loaded and consulted the installed skills:

- `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/remove-ai-slops/SKILL.md`
- `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/programming/SKILL.md`
- `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/programming/references/typescript/README.md`

Their implementation/refactoring workflows do not authorize changes in this report-only task. Applied the perspectives directly to the four diffs, final production functions, tests and guards:

| Check | Finding |
| --- | --- |
| Excessive/useless tests | `test/unit/agent-web.test.ts:685-884` adds four very broad tests containing useful data cases plus many CSS/function-spelling assertions. The latter create maintenance cost without proving interactions. They stayed green despite T14-B1. |
| Deletion-only/requested-removal tests | Negative source checks such as `EMPTY_FILES_LINE` absence and no `agents.file.replace`/`pe-file-replace` spelling (`:792,843`) only check those strings. The no-replace guardrail is real, but the string test is not complete behavior coverage. No deletion-only test was treated as proof of the whole feature. |
| Tautological tests | No wholly self-equal assertion was found in these added tests. Several assertions merely compare translated constants with literal copies, which is prose pinning rather than interaction coverage. |
| Implementation mirroring | The upload runner is asserted by exact `for`/`await`/busy-check source strings (`:733-736`), not executed by that test. This gives false confidence about cross-editor state. Independent execution demonstrated the missing case. |
| Prose pins | Upload feedback, confirmation and empty guidance are pinned verbatim in tests/guards (`agent-web.test.ts:762-777,824-826,865-866`; `agent-web.guards.ts:487-491`). The plan asks for bilingual wording checks, but narrower parameter/branch checks plus direct copy review would avoid freezing sentences. Recorded as maintenance notes, not a new product gate. |
| Unnecessary production extraction | `web/agents.js:966` exports `uploadSummary`, used only by the new unit/guard assertions and its declaration, not by production UI. This is a concrete test-only production helper and should be reconsidered. No speculative subsystem or dependency was added. |
| Parsing/normalization | `knowledgeArea` adds an older-gateway fallback even though this plan supplies the area field. Boundary handling otherwise follows existing file-row conventions. No new general parser was introduced. Upload name checks mirror the existing server acceptance boundary. |
| Errors and async correctness | The queue ownership failure is blocking. Broad catches and silent list-load fallbacks can hide distinctions between load failure and empty state; they follow surrounding patterns but deserve focused behavior tests, not expanded abstraction. |
| Modules/style/scope | Existing large app.js architecture remains; a module split is not an acceptance criterion here. No Android changes, replace API/button, zip feature, definition-hash knowledge input, or new automatic note writer appears in the reviewed changes. |
| Guard coverage | Todos 14, 15 and 16 each add the named guard; todo 17 explicitly does not require another. Three of the seven new unit/guard cases are guards, exceeding the plan's 20% requirement by case count. Counts do not prove behavior; direct probes and the gap above are the substantive evidence. |

Peer-report comparison: no separate current code-review report for todos 14-17 was supplied or found in the scoped evidence/reviews directories. Therefore I cannot confirm that another report explicitly performed the same skill-perspective and overfit checks. The executor QA reports enumerate scenario classes but do not provide that code-review checklist. This missing input is an evidence note, not an additional product rejection; the independent pass above was performed directly.

## Checked artifacts and exact gaps

Checked paths, relative to the named worktrees:

- Report owner's `.omo/plans/agent-ux-ae654616.md` (scope, constraints, verification, todos 14-17, success rows) and `.omo/ulw-execute/brief-common.md`.
- Each pinned commit's production/test diff and metadata; pinned final `web/app.js`, `web/agents.js`, declarations, `web/style.css`, `web/i18n/agents.js`, `web/i18n/main.js`, `src/agent/api.ts`, `web/DESIGN.md`, `package.json` and relevant tests/guards.
- Worker `.omo/evidence/agent-ux-ae654616/task-{14,15,16,17}-{before,after,qa}.txt` in full.
- Corresponding `task-{14,15,16,17}-qa.json` structure and relevant check records, cross-checked against the text reports and viewed PNGs. These are executor observations, not independently authenticated browser traces.
- The seven PNGs named above.
- `/tmp/zgw-agent-ux-w3b-qa/qa.ts`, opening driver/helpers: confirms the reported Aside, XHR spy, DOM-observer waits and blob-download interception approach. Its complete scenario body was not read or rerun, and its current worker path must not be confused with a pinned immutable driver.
- `test/unit/settings-i18n-web.test.ts:132-149`, `test/unit/tooltip-web.test.ts:43-56`, `test/unit/agent-web.test.ts:685-884`, `test/unit/agent-web.guards.ts:452-515`, and `test/unit/agent-api.guards.ts:290-315` for independently checked test limitations and server coverage.

Exact evidence gaps:

1. No original full conversation transcript, separate current code-review report, or dedicated notepad was supplied or located by the scoped search. Intent is grounded in the explicit task, plan and common brief.
2. No fresh browser E2E or actual OS file-save was run because the task prohibits browser tabs. Retained real-browser QA and inspected captures are distinguished from headless function/API probes. The executor also intercepts blob anchor clicks rather than saving into Downloads.
3. The newly added mutation regions were inspected, but mutation execution and the plan-wide `test:all`, private-baseline scan and E2E-1 were not rerun. The common brief assigns the final mutation gate to the orchestrator. No old mutation report is claimed as proof of these new commits.
4. The todo-15 executor stale check used an agent without an applied session. The independent API probe supplied the stronger matching-applied-hash case. Cross-agent upload state was absent from the executor matrix and failed independently.
5. The complete worker scratch QA driver is not committed. Future reruns should pin both source revision and driver rather than relying on a mutable scratch path.

## Adversarial classes

- **Malformed input:** oversized, empty/invalid names, unsafe download paths and protected delete targets covered by the rerun API/unit suite and direct oversized/400 probes.
- **Prompt injection:** model prompting is outside these UI todos; hostile filename markup was tested as XSS/data, not trusted as instructions.
- **Cancel/resume and repeated interruptions:** delete cancellation is visible in retained QA; changing editor during an active upload was directly exercised and found T14-B1. No unrequested upload cancel control is assumed.
- **Stale state:** failed-row retry, duplicate naming, archive restore, wrong-conversation predicate and late upload/list responses examined; findings above distinguish new and pre-existing issues.
- **Dirty worktree:** no review execution used the worker's uncommitted todo 18 state. Detached checkout remained unchanged except its authorized node_modules symlink.
- **Hung commands:** deterministic deferred probes settle explicitly; the required suite completed in under a second in captured runs, and TypeScript exited 0. No polling or fixed sleep was used in review probes.
- **Flaky tests:** both reported failures were stable assertion mismatches, not timing failures. No retry-to-green or test suppression was performed.
- **Misleading success output:** the focused executor PASS reports were not treated as evidence that the broad web suite passed; actual failure names and exits are retained above.

## Cleanup

The isolated checkout was moved by `/usr/bin/trash` using its absolute path, then `git worktree prune --verbose` removed only the stale `verify-t1417` registration. The source path's absence was checked. Receipt:

```text
Removing worktrees/verify-t1417: gitdir file points to non-existent location
CLEANUP_OK: isolated verify-t1417 checkout moved to macOS Trash and worktree metadata pruned.
```

No worker source file, active todo 18 artifact, production database, production API/service, browser tab, branch or commit was modified. The only authored report is this file.

## Per-todo AdversarialVerify

```json
[
  {"type":"AdversarialVerify","todo":14,"commit":"dbf9aeb5","recommendation":"REJECT","verdict":"needs-fix","findings":[{"id":"T14-B1","violatedCriterion":"IS-9 / todo 14","observation":"Switching to B while A uploads leaves B's selected file waiting after A finishes, with no active runner.","evidencePointer":"web/app.js:5977-5995"},{"id":"T14-T17-B2","violatedCriterion":"COMMON-WEB-GATE","observation":"The upload adds unaccounted dictionary keys and a fifth tooltip marker; both required web checks fail.","evidencePointer":"test/unit/settings-i18n-web.test.ts:142; test/unit/tooltip-web.test.ts:51"}]},
  {"type":"AdversarialVerify","todo":15,"commit":"5307009a","recommendation":"REJECT","verdict":"needs-fix","findings":[{"id":"T14-T17-B2","violatedCriterion":"COMMON-WEB-GATE","observation":"The file-section keys extend the introduced dictionary-check failure; the required all-web run is not clean.","evidencePointer":"test/unit/settings-i18n-web.test.ts:136-146"}],"productOutcome":"Ordinary classification, path display, lastDaily and immediate-upload feedback passed."},
  {"type":"AdversarialVerify","todo":16,"commit":"05952036","recommendation":"REJECT","verdict":"needs-fix","findings":[{"id":"T14-T17-B2","violatedCriterion":"COMMON-WEB-GATE","observation":"The delete/restore keys extend the introduced dictionary-check failure; the required all-web run is not clean.","evidencePointer":"test/unit/settings-i18n-web.test.ts:136-146"}],"productOutcome":"Delete/restore, protected rows and real server-400 preservation passed."},
  {"type":"AdversarialVerify","todo":17,"commit":"9ce943d8","recommendation":"REJECT","verdict":"needs-fix","findings":[{"id":"T14-T17-B2","violatedCriterion":"COMMON-WEB-GATE","observation":"The output/download keys extend the introduced dictionary-check failure; the requested final command reports 515 pass and 2 fail.","evidencePointer":"test/unit/settings-i18n-web.test.ts:136-146; test/unit/tooltip-web.test.ts:51"}],"productOutcome":"Outputs/download rendering, Unicode filename/body, empty guidance and per-agent refresh checks passed."}
]
```

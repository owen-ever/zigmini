# Gate review: todo 18 attempt 1; todos 14-17 attempt 2

## Recommendation

**REJECT todo 18. APPROVE todos 14-17 on the reviewed revision.** The old B1 and B2 findings are closed. Two independently reproduced create/draft ownership failures remain in todo 18. No implementation or test was edited.

```json
{
  "recommendation": "REJECT",
  "reviewedHead": "b067e794982713ff561caa590464d393ea641e07",
  "originalIntent": "Let an operator select knowledge files while creating an agent, then upload those files to that agent after successful creation, with visible progress, recoverable failures and metadata-only drafts. Preserve reliable existing-agent upload, classification, archive/restore and download workflows.",
  "desiredOutcome": "The selected files belong to the correct creation/draft across asynchronous requests and dialog transitions. Creation refusal sends no files and preserves the queue. Successful creation shows the new editor and sequential outcomes. Reopened drafts remember names/sizes and request reselection; existing-agent uploads continue without cross-agent interference.",
  "userOutcomeReview": "Ordinary creation, refusal, sequential upload, retry, existing-agent switching and closing an active upload work in the checked evidence and independent probes. Closing and opening another creation while the first POST is pending sends the second draft's file to the first agent. A delayed draft autosave can also erase the original draft's file metadata after a close/reopen transition. These fail the requested outcome despite 520 passing tests and a clean TypeScript check.",
  "blockers": [
    {
      "id": "T18-B1",
      "severity": "high",
      "todo": 18,
      "violatedCriterion": "IS-7 / todo 18: upload the selected queue after its definition is created",
      "observation": "After A's create POST starts, closing the dialog and selecting B-only.txt on a new create screen causes A's successful response to upload B-only.txt to created-a. A-only.txt is lost from the queue and B's queue is cleared.",
      "evidencePointer": "web/app.js:6232-6256, especially :6244; independent CREATE_CLOSE_REOPEN_OWNERSHIP reproduction below"
    },
    {
      "id": "T18-B2",
      "severity": "medium",
      "todo": 18,
      "violatedCriterion": "TODO-18-DRAFT: retain picked-file names/sizes in the draft and request reselection on reopen",
      "observation": "With an earlier draft PUT held, add another file, close, and open another create screen. The queued save for the original draft reads the now-empty global pendingUploads and overwrites its files with []. Reopening has neither file names nor the reselection notice.",
      "evidencePointer": "web/app.js:4741-4747, :4955-4999; web/agents.js:820-830; independent DRAFT_CLOSE_WITH_SAVE_IN_FLIGHT reproduction below"
    }
  ]
}
```

`TODO-18-DRAFT` is a local identifier for the explicit todo 18 draft clause and the assignment's "draft stores only names/sizes and asks to pick again on reopen" check, not an additional product requirement.

## Findings

### T18-B1: a late create response consumes another creation's file queue

`saveAgentEditor()` captures the original editor before awaiting, but does not capture or associate that editor's files. After the create POST resolves, `web/app.js:6244` reads the shared `agentView.pendingUploads`. `showAgentView()` resets that shared queue when opening another create screen (`:4999`), and subsequent picks populate it for the new draft. The old continuation then clears that queue and opens the old creation's editor (`:6250-6256`).

Independent deterministic reproduction against the pinned production functions:

1. Open creation A and pick `A-only.txt`.
2. Call the real `saveAgentEditor()`; hold its POST response at the transport boundary. Observe zero uploads.
3. Call the real `closeAgents()`, then open a new create editor with the real `showAgentView()` and select `B-only.txt` through `queueNewAgentFiles()`.
4. Resolve A's POST with `{id:"created-a",name:"A"}`.
5. Observe the real upload runner's request destination and File object.

```json
{"sent":[{"path":"/api/agents/created-a/source","name":"B-only.txt"}],"pending":[],"editor":"created-a"}
```

The probe asserted that exact bad destination/name pair and settled the transport afterward. This is not merely a stale label: the wrong File is handed to the upload transport. It also violates the prohibition on uploading a creation's selected files before that creation succeeds: B has never been created.

Required correction: bind the pending files to the editor/draft that initiated creation, and have the successful continuation consume only that queue. Preserve another draft's pending files. Add a held-POST regression that closes/reopens before the response, using distinct file names and contents. A fix limited to the established-agent Map does not cover this shared pending queue.

### T18-B2: a deferred autosave forgets file names after a dialog transition

`saveDraft(state)` receives the correct draft state but obtains files from the current global pending queue at send time (`web/app.js:4746`). The real `createDraftAutosave()` can defer a state behind an in-flight PUT (`web/agents.js:820-830`). Closing flushes the deferred state, but opening another creation clears the queue before that deferred state is sent. The original state's `draftFiles` does not contain the newly selected files.

Independent reproduction used the real autosave implementation with an injected scheduler, plus the real save, close, show and queue functions:

1. Create draft A and pick `first.txt` (5 bytes). Flush autosave; hold the PUT response.
2. Pick `second.txt` (6 bytes). Close the dialog, which flushes this latest state behind the held PUT.
3. Open a fresh create screen. Its pending queue is empty.
4. Resolve the first PUT. Await the exact second-PUT signal, not a delay.
5. Both PUTs target the same original draft ID; their payloads are:

```json
[
  {"files":[{"name":"first.txt","size":5}],"source":"---\nname: Draft A\n---\n"},
  {"files":[],"source":"---\nname: Draft A\n---\n"}
]
```

Reopen the draft using the final persisted payload:

```json
{"draftFiles":[],"pending":[],"repickNoticeCondition":false}
```

The expected final metadata is both selected names and sizes. The notice in `renderAgentEditor()` is conditional on `editor.draftFiles.length` (`web/app.js:5844-5849`), so this failure also removes the required reselection guidance.

Required correction: carry the selected-file metadata with the draft state being queued/saved, rather than consulting another screen's mutable queue later. Exercise an in-flight PUT plus a second selection and close/reopen in the regression. Do not serialize File contents into the draft.

## Scope and provenance

Review date: 2026-11-05. Source of intent: the supplied assignment; report owner's `.omo/plans/agent-ux-ae654616.md` (IS-7 through IS-12, IS-19 display, IS-20, todos 14-18, verification, guardrails and success table); `.omo/ulw-execute/brief-common.md`; and the prior gate report. No full original conversation transcript was supplied.

Reviewed delta: `9ce943d8..b067e794`, including:

- `2b3c89bd`: create-screen upload.
- `b23d513f`: per-agent upload queues and the dictionary/tooltip regression fixes.
- `b067e794`: null/absent file-pick guard coverage and mutation evidence.

All three commits have author and committer `owen-ever <215776236+owen-ever@users.noreply.github.com>`. Scoped checks found zero `Co-authored-by` trailers, zero added home-absolute-path lines, and zero home-absolute-path occurrences in these commit messages. This literal delta check does not replace the final private-baseline security scan.

Production changes: `web/app.js`, `web/agents.js`, `web/agents.d.ts`, `web/i18n/agents.js`, `web/style.css`. Test changes: `test/unit/agent-web.test.ts`, `test/unit/agent-web.guards.ts`, `test/unit/settings-i18n-web.test.ts`, `test/unit/tooltip-web.test.ts`. Remaining changed paths are executor QA/test/mutation evidence.

The worker worktree was read-only. Execution used the requested detached checkout at `$TMPDIR/verify-t18`, pinned to `b067e794`, with its `node_modules` symlink to the main checkout. No browser tab was opened or manipulated. No production service or database was accessed.

## Independent checks

Executed the requested commands in the detached checkout:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/agent-api.test.ts
bunx tsc --noEmit -p .
```

Captured results with Bun 1.4.2:

```text
520 pass
0 fail
3873 expect() calls
Ran 520 tests across 31 files. [1372.00ms]
TEST_EXIT=0
TSC_EXIT=0
```

The first background invocation returned a handle and partial output, but this tool surface exposes neither `bash_output` nor `monitor`; no completion receipt arrived in the review. A bounded foreground invocation recovered the complete results above. The repeat was for missing completion evidence, not retry-to-green. The first invocation's final result is not claimed independently.

`git diff 9ce943d8 b067e794 --check` exited 2 for one trailing-whitespace line in `.omo/evidence/agent-ux-ae654616/task-18-before.txt:9`. This is an evidence-cleanliness note, not a product blocker.

The one-off behavioral probes executed the pinned production functions through the existing `appFunctions` seam. They used real File objects, real queue/state functions, and explicit deferred transport/scheduler signals. DOM painting was stubbed; these are behavioral probes, not fresh browser E2E tests. Each command had a 30-second process deadline; no sleeps or polling were used. No probe file was written.

## Old blockers and acceptance matrix

| Check | Result and evidence |
| --- | --- |
| Previous T14-B1: B stalls while A uploads | CLOSED. The broad run executes the new regression at `test/unit/agent-web.test.ts:952-1042`, using real `showAgentView`, queue and runner functions with a held transport. B sends while A is held; A's second file still sends while B is open; A never paints its queue into B. `web/app.js:5988-6041` now owns queues/runners by agent ID. |
| Previous stale list response | CLOSED in the same regression. The post-await editor check at `web/app.js:6033` prevents A's late list from replacing B's files. |
| Previous T14-T17-B2: dictionary registry | CLOSED without weakening. The diff adds the actual agents dictionary to the key registry and checks each named key in both languages. Unknown-key, dynamic-prefix, nonblank-language and hard-coded-language checks remain. See `test/unit/settings-i18n-web.test.ts:136-149`. |
| Previous T14-T17-B2: tooltip count | CLOSED without weakening. Expected count is five, and `renderUploadZone` is explicitly added to the per-function allowed-use checks. Existing four allowed uses and the cleanup-list prohibition remain. See `test/unit/tooltip-web.test.ts:43-56`. |
| Todo 18: nothing uploaded before POST success | PASS on the ordinary path, including while the POST is held. T18-B1 fails association across two creation screens. |
| Todo 18: create 400 preserves queue | PASS independently. Three rows remain queued, editor remains new, and upload calls stay at zero. |
| Todo 18: transition to new editor, sequential upload, partial failure/retry | PASS independently. The real create/save/queue/runner path sends `a.txt`, `b.txt`, `c.txt`, then only failed `a.txt` on retry. New agent editor stays open; states become failed/done/done, then all done. |
| Todo 18: ordinary metadata draft and reopen | PASS independently for the ordinary path. Two same-name files produce only `{name,size}` records; contents do not appear in the payload. Reopen has zero File objects queued and retains metadata. The bilingual dictionary contains explicit reselection guidance. T18-B2 fails the delayed-save transition. |
| Close during an established-agent upload queue | PASS independently. Close after the first send; the second file still sends. On reopening, the done row is dropped and the failed row remains available for retry. |
| Drop done rows on reopen | Acceptable within stated scope. Completed files belong in the file list; retained failed rows preserve recovery. No criterion requires a permanent completed-upload history. |
| Duplicate file names | PASS at the queue and API seams. The independent close probe sends both distinct File objects named `same.txt`; normal draft serialization retains both entries. The rerun API guard `same-name-upload-and-restore-take-the-next-free-number` verifies server rename behavior. This is not claimed as a new browser duplicate-name run. |
| Todo 14: styled zone, progress and refusal | PASS under the scoped review. Existing web state/guard tests rerun; production renderer/XHR flow inspected; revised executor QA records per-agent sequential sending, oversized-file refusal, retry, keyboard focus and mobile controls. |
| Todo 15: areas, paths, immediate-use text, lastDaily | PASS. Existing web tests rerun, `renderAgentFiles` and related area functions inspected, ordinary retained QA checked. No definition-hash change is present in this delta. |
| Todo 16: archive/delete/restore | PASS. Web/API regression suite rerun; production action and renderer paths inspected; retained real-surface QA records delete/restore, protected rows, cancel and 400 list preservation. |
| Todo 17: output/download and turn-end refresh | PASS. Web/API suite rerun; source/output links, filename-preserving blob download, missing-file refresh and per-agent turn predicate inspected; retained QA includes HTTP 200/body and matching-turn refresh. |

Independent ordinary-flow output:

```json
{"sent":["a.txt","b.txt","c.txt","a.txt"],"editor":"agent-a","open":true}
{"sent":["same.txt","same.txt"],"remaining":["failed"]}
{"files":[{"name":"same.txt","size":15},{"name":"same.txt","size":5}],"pending":[]}
```

The first metadata probe did not register the main dictionary and printed the untranslated notice key. The subsequent probe registered the actual main dictionary and confirmed the English notice resolves to a sentence asking the user to pick the files again. That harness omission was not a product finding.

## Visual and executor-evidence review

Viewed all seven actual todo 18 PNGs in the worker's `.omo/evidence/agent-ux-ae654616/`:

- `task-18-desktop-1440-queued.png`
- `task-18-desktop-1440-create-refused.png`
- `task-18-desktop-1440-created-uploading.png`
- `task-18-desktop-1440-created-done.png`
- `task-18-desktop-1440-en-queued.png`
- `task-18-mobile-390-queued.png`
- `task-18-mobile-390-created.png`

The Korean desktop/mobile captures show the styled zone, queued states, preserved rows after refusal, a failed row with Retry, completed rows, path headings and mobile picker. No blank or overlapping upload surface was seen in those captures. The file called `task-18-desktop-1440-created-uploading.png` actually shows one failed row and two completed rows, not an in-flight progress frame. The file called `task-18-desktop-1440-en-queued.png` shows the top of an empty English create form; the upload zone is outside the captured viewport. Neither misleading filename was treated as proof of its claimed image content. English dictionary and QA text provide separate evidence.

Also viewed `task-17-mobile-390-outputs.png`: the path headings and download actions fit, but the output filename is ellipsized. This is the same nonblocking usability limitation as the earlier report, not a newly invented full-filename criterion.

Read the todo 18 before/after/QA text reports, relevant records of `task-18-qa.json` and `task-14-17-fix-qa-t18.json`, the B1/B2 before/after/QA text reports, and the failure/summary records of `task-14-17-fix-qa-t14.json`. Read `task-15-qa.txt`, `task-16-qa.txt` and `task-17-qa.txt` to compare earlier intended outcomes with current source and the rerun suite.

The revised todo 14 QA is **not wholly green**: its JSON has `pass:false` because the driver expects the old multi-file status text. The recorded actual line reports three uploaded files and immediate use, matching todo 15's explicit replacement. This is a stale driver assertion, not evidence of a product violation. The same report discloses fixture descendant-drain timeouts after results were written. I did not independently reproduce those teardown timeouts or authenticate its process-cleanup assertion.

Mutation evidence `mutation-1656805509.txt` reports a 23/24 sample followed by a 24/24 same-seed replay after adding the null-pick guard. The referenced replay JSON exists and contains the corresponding killed null-pick mutation and sampled result records. This was not independently rerun and is not exhaustive evidence for the create lifecycle. Its pure-helper regions do not exercise either blocking asynchronous transition.

## Direct remove-ai-slops and programming review

Consulted the installed skills directly:

- `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/remove-ai-slops/SKILL.md`
- `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/programming/SKILL.md`
- `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/programming/references/typescript/README.md`

Their editing/refactoring workflows do not override the explicit report-only assignment. Applied the perspectives to the scoped diff, production functions and added/changed tests myself; a peer claim or test count did not substitute for this pass.

| Criterion | Direct finding |
| --- | --- |
| Excessive/useless tests | The todo 18 test at `test/unit/agent-web.test.ts:892-950` bundles helper validation, copy, CSS/source assertions and one save scenario. Some assertions guard function spelling instead of the lifecycle outcome. The useful behavioral portion does not switch editors while the POST is unresolved. |
| Deletion-only / requested-removal tests | No new deletion-only test is the basis of approval. B2 keeps the existing tooltip prohibition and expands explicit allowed locations; it does not simply delete the failing assertions. |
| Tautological tests | No wholly self-equal new assertion found. Several expected values are derived through the same presentation helpers; these are not independent copy correctness evidence. Distinct request paths, file names and externally controlled promise completion make the new B1 regression substantive. |
| Implementation-mirroring | Todo 18 pins exact calls and source order at `:914-925`; this cannot detect wrong queue ownership after an await. The guard at `test/unit/agent-web.guards.ts:515-530` proves queued-state filtering, not literally zero network calls in every create lifecycle. Its name/comment overstate that coverage. |
| Prose pins | The queued-state sentence is pinned in both unit and guard tests (`agent-web.test.ts:896`, `agent-web.guards.ts:530`). This adds maintenance friction but is not an additional product acceptance gate. |
| Unnecessary extraction/parsing/normalization | No new generic parser or dependency. The new queued-state and draft metadata functions have production callers. The older test-only `uploadSummary` concern remains, but this delta does not introduce it. No architectural redesign is demanded by this review. |
| Async correctness and boundaries | Existing-agent Map/Set ownership is a shared-root fix, and post-await file-list ownership is checked. The new create/draft path still reads global pending state across asynchronous boundaries; T18-B1/B2 are concrete consequences. |
| Type discipline / error handling | New readonly declarations follow the surrounding declarations. Tests retain non-null assertions and add an `as never` malformed-input cast; catches continue existing broad patterns. These are maintenance notes, not unsupported reasons to reject the requested behavior. |
| Scope and false confidence | No replacement upload API, zip feature, Android change or operational deployment appears in the delta. One added guard among three new test cases satisfies the scoped numerical 20% requirement, but the passing count does not establish the two missing lifecycle cases. |

The previous `agent-ux-ae654616-t14-t17-gate-review.md` explicitly includes both skill perspectives and the requested overfit/slop categories. No separate current code-review report for these three new commits was supplied or found in the scoped review directories/search. Consequently I cannot confirm that a second current report covers the delta. This is an input gap, not a product blocker; the direct pass above covers it for this review.

## Adversarial classes and exact gaps

- **Malformed input:** the rerun suite covers size limits, invalid/null picks, invalid definitions, protected deletes and download paths. Independent create-400 and upload-refusal probes preserve state and recover by retry.
- **Prompt injection:** these changes do not execute model prompts. Filename paths inspected here use textContent rather than HTML insertion. No fresh hostile-filename DOM probe was run in this attempt; the prior report's probe is not claimed as newly reproduced.
- **Cancel/resume and repeated interruptions:** closing during active established-agent upload passes; closing/reopening while creation or draft saving is pending exposes T18-B1/B2. No unrequested upload-cancel control is assumed.
- **Stale state:** old cross-agent upload/list problems are covered by the independently rerun regression; create and draft ownership failures were reproduced separately.
- **Dirty worktree:** pinned checkout execution avoided worker state. Its tracked-file status was clean before cleanup. Existing main-checkout changes seen in status were not touched.
- **Hung commands / flaky tests:** exact promise signals and the injected autosave scheduler avoid timing luck. The bounded complete suite and TypeScript commands exited 0. No test suppression or retry-to-green was used.
- **Misleading success output:** executor counts, the incomplete background handle, stale QA assertion, screenshot filenames and sampled mutation claims are explicitly qualified above.

Evidence gaps, not additional blockers:

1. No full original conversation transcript, dedicated notepad path or current peer code-review report was supplied. Intent is grounded in the explicit assignment, plan and common brief.
2. No new browser E2E, actual OS download, or viewport rendering was run because the assignment prohibits browser tabs. Retained PNG inspection is distinguished from independent function execution. Old todo 15-17 QA was not rerun in a browser.
3. No final plan-wide `test:all`, private-baseline scan, E2E-1 or fresh mutation run was performed. Those remain orchestrator gates; this verdict is not permission to merge or deploy.
4. The JSON QA records were inspected at relevant scenario/summary records rather than treated as authenticated traces. The mutable scratch QA driver was not rerun. The post-fix PNGs referenced by the fix report were not retained there; inspected todo 18 captures are the earlier retained set.
5. No JS eval/toolkit status tool is exposed in this child. The latest explicit report-path instruction was followed instead of attempting a different currentAttemptDir/fallback artifact.

## Checked artifact paths

Path roots: **owner** = `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`; **worker** = `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-w3b`; **pinned** = `$TMPDIR/verify-t18` while it existed.

- Owner: `.omo/plans/agent-ux-ae654616.md`, `.omo/ulw-execute/brief-common.md`, `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-t14-t17-gate-review.md`.
- Pinned source/test paths: the nine changed production/test files listed under Scope, plus the `appFunctions` helper in `test/unit/settings-i18n-web.guards.ts`, main dictionary draft guidance, and the inspected file/queue/save/refresh handlers. The requested test command executed the full matching web/API files.
- Worker evidence: `.omo/evidence/agent-ux-ae654616/task-18-{before,after,qa}.txt`, `task-18-qa.json`, the seven todo 18 PNGs listed above; `task-14-17-fix-{before,after,qa}.txt`, `task-14-17-fix-qa-t14.json`, `task-14-17-fix-qa-t18.json`; `task-{15,16,17}-qa.txt`; `task-17-mobile-390-outputs.png`; `mutation-1656805509.txt`.
- Worker mutation artifact: `.omo/evidence/mutation/2026-11-05T104834.581Z-agent-web-seed1656805509.json` (sample metadata and relevant result records).
- Three commit metadata records, complete scoped non-evidence diff, changed-path inventory, literal identity/path scans, and diff whitespace check.

## Cleanup

The detached checkout was moved to macOS Trash with `/usr/bin/trash` using its absolute path. `git worktree prune --verbose` removed its stale registration; the source path's absence was checked. Receipt:

```text
Removing worktrees/verify-t18: gitdir file points to non-existent location
CLEANUP_OK: verify-t18 moved to Trash and worktree metadata pruned.
```

No implementation, test, branch or commit was changed. The only authored artifact is this requested gate report.

## Per-todo AdversarialVerify

```json
[
  {"type":"AdversarialVerify","todo":14,"attempt":2,"reviewedHead":"b067e794","recommendation":"APPROVE","verdict":"pass","findings":[],"closedFindings":["T14-B1","T14-T17-B2"],"evidence":"test/unit/agent-web.test.ts:952-1042; web/app.js:5988-6041; independent 520-pass web/API run"},
  {"type":"AdversarialVerify","todo":15,"attempt":2,"reviewedHead":"b067e794","recommendation":"APPROVE","verdict":"pass","findings":[],"closedFindings":["T14-T17-B2"],"evidence":"test/unit/settings-i18n-web.test.ts:136-149; web/app.js:5427-5444; retained task-15-qa.txt and independent regression run"},
  {"type":"AdversarialVerify","todo":16,"attempt":2,"reviewedHead":"b067e794","recommendation":"APPROVE","verdict":"pass","findings":[],"closedFindings":["T14-T17-B2"],"evidence":"test/unit/settings-i18n-web.test.ts:136-149; retained task-16-qa.txt; inspected delete/restore handlers and independent web/API regression run"},
  {"type":"AdversarialVerify","todo":17,"attempt":2,"reviewedHead":"b067e794","recommendation":"APPROVE","verdict":"pass","findings":[],"closedFindings":["T14-T17-B2"],"evidence":"test/unit/settings-i18n-web.test.ts:136-149; retained task-17-qa.txt and mobile capture; inspected download/refresh handlers and independent web/API regression run"},
  {"type":"AdversarialVerify","todo":18,"attempt":1,"reviewedHead":"b067e794","recommendation":"REJECT","verdict":"needs-fix","findings":[{"id":"T18-B1","violatedCriterion":"IS-7 / todo 18 selected-queue ownership","observation":"A held create response consumes the new screen's B-only.txt and sends it to created-a after close/reopen.","evidencePointer":"web/app.js:6244-6256; CREATE_CLOSE_REOPEN_OWNERSHIP reproduction in this report"},{"id":"T18-B2","violatedCriterion":"TODO-18-DRAFT names/sizes and reselection on reopen","observation":"A deferred PUT reads another screen's empty pending queue, persists files:[], and removes the original draft's reselection notice.","evidencePointer":"web/app.js:4746; web/agents.js:820-830; DRAFT_CLOSE_WITH_SAVE_IN_FLIGHT reproduction in this report"}]}
]
```

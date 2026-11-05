# Todo 22 independent gate review, attempt 2

## AdversarialVerify

```json
{
  "type": "AdversarialVerify",
  "recommendation": "APPROVE",
  "goalId": "agent-ux-ae654616-task-22",
  "attempt": 2,
  "commit": "0f066671c4b39e0fd661dec9784cf18a5c8177f6",
  "branch": "feat/agent-ux-ae654616-t22",
  "originalIntent": "Explain an archived agent's same-ID conflict and offer restoration under a new ID without overwriting the existing agent.",
  "desiredOutcome": "Keep both agents, provide truthful restore feedback, and prevent duplicate requests for one archive entry across notice replacement, cancellation and redraw while allowing different entries to proceed independently.",
  "userOutcomeReview": "The original race reproduces on the parent commit but is prevented by this fix. Pending ownership survives notice replacement, view switches and language redraw. Success and failure release ownership; an actual retry works after failure. Different archive entries, including two copies of the same agent ID, remain independent. No settled-request map leak was observed.",
  "blockers": [],
  "needsFix": [],
  "resolvedFindings": ["T22-B1"],
  "checks": {
    "originalReproOnParent": "Reproduced: four requests, success followed by late 404 failure",
    "originalReproOnFix": "PASS: two requests total, one success, no duplicate request",
    "replacedNoticeWhilePending": "PASS",
    "cancelWhilePending": "PASS",
    "viewSwitchWhilePending": "PASS",
    "languageChangeWhilePending": "PASS",
    "archiveRedrawWhilePending": "PASS",
    "differentEntriesConcurrent": "PASS, including two archive entries with the same agent ID",
    "networkFailureAndRetry": "PASS",
    "successThenStaleReply": "PASS for synthetic superseded 404, 200 and network-error completions",
    "releaseAfterSuccessAndFailure": "PASS",
    "settledRequestMapLeak": "PASS: map empty after each of 30 sequential mixed outcomes",
    "requiredWebTests": "465 pass, 1 known unrelated failure, 3057 expect calls, 30 files",
    "requiredTypecheck": "PASS: TYPECHECK_EXIT=0",
    "commitIdentity": "PASS: author and committer owen-ever, no Co-authored-by trailer",
    "changedFileHomePathScan": "PASS: no home absolute paths in the six changed files"
  },
  "evidenceGaps": [
    "No fresh browser run or screenshot of the pending-state dimming; browser tabs were explicitly prohibited. All eight retained baseline screenshots were viewed.",
    "No separate attempt-2 peer code-review report or notepad path was supplied or found in the scoped artifacts. The prior gate report has explicit skill/overfit coverage, but only for attempt 1.",
    "LSP diagnostics could not initialize because the workspace TypeScript installation provides no tsserver.js. The requested CLI typecheck passed.",
    "The asynchronous test command returned its complete test summary but no separate exit-code receipt through the available tools. The known failure is reported, not treated as a green run.",
    "Full test:all, mutation, lint, private-baseline scanning and fresh server-lane integration were outside this isolated review and were not run."
  ]
}
```

Reviewed on 2026-11-05. T means `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t22`; P means `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`. Source references are relative to T. The only reviewer-written file is this report. No implementation edits, commits, browser tabs, operational requests or database opens were made.

The explicitly mandated destination overrides the generic attempt-directory convention. This tool session exposes no JS eval/toolkit status tool, so no `currentAttemptDir` lookup is claimed.

## Findings and disposition

No needs-fix finding remains against the stated task-22 criteria. T22-B1 is resolved at the shared `restoreAgent` entry point, not merely by disabling a disposable button.

- `web/app.js:5370-5373` acquires ownership by full archive entry before dispatch. Both plain and new-ID callers use this same guard.
- `web/app.js:5346-5348,5424-5425` makes newly rendered rows and notices inherit pending state.
- `web/app.js:5382-5384` checks the request token, releases the entry and unlocks the currently mounted controls before reporting the outcome.
- `web/app.js:5395-5403` scopes control updates to one full archive entry. Two archived copies of the same agent do not share a lock.
- `web/style.css:668` extends the existing disabled appearance to archive-row buttons.

Non-blocking findings from the direct programming/overfit review:

| ID | Pointer | Observation and disposition |
| --- | --- | --- |
| N1 | `test/unit/agent-web.test.ts:559-569`; `web/app.js:5370-5383` | The stale-token portion directly deletes/replaces the map entry. No production writer other than `restoreAgent` was found, and that function refuses a second owner while one exists. This is a synthetic branch test, not evidence that ordinary UI actions can supersede an owner. It also leaves a fabricated owner in its private harness. Do not mistake that final state for a production leak. Independent probes separately checked actual request completion and map release. |
| N2 | `test/unit/agent-web.test.ts:447-573` | The two long scenarios combine many assertions and transitions; an early failure can hide later coverage. Literal copy expectations at lines 466-467 predate this fix. The shared DOM harness is useful, but map mutation and exact class/copy assertions couple parts of the tests to implementation. These are maintenance notes, not failed task-22 outcomes. |
| N3 | Prior gate report, section `Direct remove-ai-slops and programming review`; scoped evidence directories | The prior report explicitly covers both skill perspectives and all requested overfit classes. There is no separate current peer review to confirm the same coverage for this fix. This review performed the pass directly. Missing peer documentation is an input gap, not a stated product acceptance failure. |
| N4 | `test/unit/decisions-web.test.ts:32,130,152` | Required broad web tests reproduce the known `ReferenceError: botRow is not defined` in the explicit-unloaded-canonical-card test. No file in that failure path changed in this fix. The brief identifies it as fixed elsewhere; that other fix was not inspected here. |

## Original intent and criteria

The source of intent is `.omo/plans/agent-ux-ae654616.md:430-438` plus the attempt-2 review brief. No separate original-user transcript was supplied. The plan requires a same-ID explanation below the archive row, New ID and Cancel choices, an explicit `{newId:true}` retry, successful-result text, failure feedback, no overwrite choice, web unit coverage and screen QA.

The unchanged ordinary flow remains supported by the executed web tests, actual request/outcome functions and inspected QA artifacts. All eight retained screenshots show the expected progression: two archive entries, conflict notice, English notice, cancellation, successful new-ID restoration, inline refusal, mobile conflict and mobile success. The notice and both buttons fit the mobile viewport; no blank or overlapping output was visible. The success screenshots show both agents. These captures establish the baseline layout, not a fresh rendering of the new disabled opacity.

| Criterion / requested probe | Independent evidence | Result |
| --- | --- | --- |
| T22-B1 original replacement race | Same controlled-response harness against parent `0f066671^` and current source | Parent reproduces; current prevents it |
| Replacement notice while retry pending | Force a replacement through actual `showRestoreConflict`, then invoke its handler as well as disabled-click simulation | New button disabled; handler sends nothing |
| Cancel while pending | Remove notice, try plain restore through shared entry point | Entry remains owned; no new request |
| View switch while pending | Execute actual `showAgentView("list")`, then actual `showAgentView("trash")` | Mounted replacement row stays disabled |
| Language change while pending | Register actual `rerenderAgentDialog` with `onLanguageChange`, subscribe to archive paint, then call actual `setLanguage` | Redraw completes with entry still locked; reply uses current language |
| Archive redraw while pending | Execute actual `renderAgentTrash` before releasing held response | New row locked; success releases ownership |
| Two different entries at once | Two full entry names sharing `abcdef01`, separate timestamps; settle second before first | Two concurrent requests; finishing one leaves only the other locked |
| Network failure | Reject actual fetch seam with TypeError while retry notice remains mounted | Inline failure, both controls unlock, next retry dispatches and succeeds |
| Success then stale reply | Synthetic removal of old ownership, new request succeeds, then old 404/200/network rejection settles | No stale status or update; map remains empty |
| Release on success and failure | Success, conflict, 404, rejected fetch and invalid JSON/503 outcomes | Empty map after settlement; mounted controls usable |
| No map leak | 30 consecutive operations, alternating plain/new-ID requests and five outcome classes | Map size zero after every operation |
| No overwrite choice | Existing request builder, actual notice buttons and retained screenshots | Only new-ID and Cancel choices |
| Commit identity and privacy | Full commit metadata and literal scan of all six changed files | Required author, no coauthor trailer, no home absolute paths |

The late error from a *different* archive entry is a legitimate independent failure, not a stale completion of the successful entry. In that probe the global status reflects the later operation while the successful agent update remains recorded. The brief requires independent operations, not retaining every operation's status simultaneously; this behavior is not a blocker.

## Deterministic reproduction and probe evidence

Executed a read-only `bun -e` probe from T. It used `appFunctions` from `test/unit/settings-i18n-web.guards.ts` to execute actual production functions with an independently constructed DOM fake. Unlike the worker harness, this probe executed actual `showAgentView` and `rerenderAgentDialog`; the final agent-list painter was the narrow stub. The fake preserved parent/child removal, descendant selectors, disabled clicks and explicit handler invocation. The gateway list and fetch were faked; request construction, response classification and translations were real.

Every fetch had an individually addressable resolver/rejecter. No sleeps or response-order polling were used. For the void language redraw, the probe registered a paint promise before triggering the language change and resolved it when the archive section was attached. The whole probe had a 30-second process deadline and completed immediately with exit code 0.

The parent source was loaded from `git show 0f066671^:web/app.js` into memory; neither checkout nor files were changed. Original sequence:

1. Plain restore receives 409 `exists`.
2. Start new-ID retry and hold its response.
3. Attempt plain restore again. On the parent this dispatches; return 409 so it replaces the notice.
4. On the parent, click the replacement retry, deliver success to the first new-ID request, then 404 to the second.
5. On the fix, step 3 dispatches nothing. Additionally force notice replacement directly, invoke the new button's handler, cancel, and attempt plain restore again. All are blocked by ownership. Deliver the original successful response.

Exact English probe output:

```json
{"probe":"baseline_original_repro","pass":true,"expectedDefect":true,"requests":4,"statuses":[{"text":"Restored under a new ID: Both remain","kind":"ok"},{"text":"Could not restore under a new ID: Agent not found","kind":"error"}]}
{"probe":"fixed_original_repro_replacement_cancel","pass":true,"requests":2,"statuses":[{"text":"Restored under a new ID: Both remain","kind":"ok"}],"mapSize":0}
{"probe":"archive_redraw_success_releases_owner","pass":true}
{"probe":"different_entries_same_agent_concurrent_reverse_replies","pass":true,"requests":4,"statuses":[{"text":"Restored under a new ID: Second entry","kind":"ok"},{"text":"Could not restore under a new ID: Agent not found","kind":"error"}],"mapSize":0}
{"probe":"network_error_inline_and_retry_usable","pass":true}
{"probe":"success_then_synthetic_stale_reply","pass":true,"lateStatus":404,"mapSize":0}
{"probe":"success_then_synthetic_stale_reply","pass":true,"lateStatus":200,"mapSize":0}
{"probe":"success_then_synthetic_stale_reply","pass":true,"lateStatus":0,"mapSize":0}
{"probe":"settled_requests_no_map_leak","pass":true,"requests":30,"mapSize":0,"outcomes":["success","conflict","404","network","invalid-json"]}
```

The additional `view_switch_language_redraw_failure_then_retry` probe passed with three requests and map size zero: Korean failure feedback after language change, followed by successful plain restoration named `Again`. Its output contained Korean strings; this ASCII report summarizes them rather than claiming the English excerpts above contain that output. The terminal ended with `ADVERSARIAL_EXIT=0` and process exit code 0.

The stale-token scenarios deliberately manipulate the injected map. Natural UI activity is separately proven unable to create the duplicate outstanding request that caused T22-B1. A still-pending network request retaining its entry is intentional ownership; the leak claim here is only about settled requests.

## Required commands and diagnostics

Ran the requested web suite once, without excluding or modifying the known failure:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts
```

Observed Bun 1.4.2, 465 pass, 1 fail, 3057 expect calls, 466 tests across 30 files, 225 ms. Both task-22 tests passed. The sole failure was `an explicit unloaded canonical card shows Loading despite historical resolution`, with `ReferenceError: botRow is not defined`, at the locations in N4. The command ran in a background session and returned the full final summary; no separate exit receipt was available through this session's tool set. The summary is sufficient to establish failure, not success.

Ran:

```sh
bunx tsc --noEmit -p .
```

Observed `TYPECHECK_EXIT=0`, no diagnostics. The initial background invocation returned only a handle; no monitor or session-output tool is exposed here. After a one-time process check found neither validation command running, the typecheck was repeated in the foreground to obtain its explicit exit code. The web suite was not repeated. `tsconfig.json` includes `src`, `test` and `host`; this is not a claim that tsc checks browser JavaScript.

The additional LSP diagnostic request for `test/unit/agent-web.test.ts` failed initialization: workspace TypeScript 7.0.2 provides no `tsserver.js`, and no other valid TypeScript installation was found. No LSP-clean claim is made. The CLI typecheck is the successful compiler evidence.

## Direct remove-ai-slops and programming pass

Loaded and consulted these actual files before approval:

- `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/remove-ai-slops/SKILL.md`
- `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/programming/SKILL.md`
- `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/programming/references/typescript/README.md`

Their cleanup/refactoring procedures do not authorize implementation changes in this report-only assignment. Broad module splitting, replacing the HTTP client, new parsing dependencies and stricter project-wide type conventions are not task-22 success criteria.

Direct diff, test and production assessment:

- **Excessive/useless tests:** One focused regression scenario was added and the prior harness was extracted for reuse. It exercises meaningful request counts, controls and statuses; it fails on the old ownership behavior. The long combined scenarios and synthetic token tail are the N1/N2 maintenance notes, not additional independent acceptance failures.
- **Deletion-only and requested-removal tests:** None introduced. Cancel checks exercise an actual user action rather than proving source deletion. No failing existing test was removed or weakened to pass.
- **Tautological and implementation-mirroring tests:** No new output-derived expected value hides the duplicate-dispatch bug. Exact class/copy assertions and direct map mutation are coupled to implementation. The previous source-string pin for `restoreAgent(entry, true)` was removed in favor of observing the request. The independent parent/current repro proves behavior, rather than relying on worker counts.
- **Mock fidelity:** The revised worker fake now removes archive content when switching views, correcting the earlier false-confidence seam. It still replaces `showAgentView` with a narrow fake. The independent probe exercised the real view switch and language redraw to cover that gap. Neither fake proves browser layout or native keyboard event delivery.
- **Unnecessary production extraction, parsing and normalization:** No new parser, coercion, normalization, dependency or generic request framework. `archiveRow` serves both locking and conflict rendering. `lockRestore` is used for acquisition and release. The shared map fixes both caller paths at their common entry point.
- **Comments and complexity:** The new map comment explains ownership and the race, although some wording repeats the code. New functions are small and follow the existing app style. The pre-existing large app module is not a reason to demand an unrelated refactor.
- **Defensive and dead code:** The token comparison is defensive under current single-owner production callers, and its synthetic branch coverage is labeled accordingly. It adds no parser or recovery framework. No unused helper or debug output was introduced. The map's normal acquire/release path is load-bearing.
- **Boundary and async correctness:** Request ownership begins before fetch and persists through response JSON parsing. Success, HTTP refusal, rejected fetch and invalid JSON settle into release. Absent DOM rows are normal after view changes, so optional DOM queries are justified. Request construction remains governed by archive-entry strings from the existing API contract; hypothetical malformed entry hardening was not promoted into a blocker.
- **Typing and scope:** Tests retain the repository's non-null assertions and casts; no type suppression was added. Existing response-shape assumptions in `restoreOutcome` were not changed. No API, server, package, lockfile or unrelated production behavior changed in the fix.
- **Nondeterminism and performance:** The new regression uses explicit responses and no timers. The independent probes use exact response/paint events. The historical QA driver's already-true one-notice condition at `/tmp/zgw-agent-ux-qa-t22/qa.ts:150-151` does not prove request ordering; it was not used as race evidence. Full-entry lookups and a small map add no demonstrated performance concern.
- **Peer-report coverage:** The prior gate report explicitly lists excessive/useless, deletion-only, requested-removal, tautological/mirroring, extraction/parsing/normalization, mock fidelity and programming/async criteria. No separate fix-specific peer report was supplied or found. That historical coverage was checked but did not replace this direct pass.

## Checked artifacts

Intent and history:

- T/`.omo/plans/agent-ux-ae654616.md:430-438`.
- P/`.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-task-22-gate-review.md`, complete prior report including its repro and skill assessment.
- Full metadata, changed-file list and diff of `0f066671`; parent source executed in memory for the baseline reproduction.

All six changed files were inspected:

- T/`web/app.js`, archive implementation and surrounding view/language/button functions.
- T/`web/style.css`, disabled-control rule and context.
- T/`test/unit/agent-web.test.ts`, complete changed harness and task-22 scenarios.
- T/`.omo/evidence/agent-ux-ae654616/task-22-fix-before.txt`.
- T/`.omo/evidence/agent-ux-ae654616/task-22-fix-after.txt`.
- T/`.omo/evidence/agent-ux-ae654616/task-22-qa.txt`, including the T22-B1 amendment.

Supporting execution and QA artifacts:

- T/`test/unit/settings-i18n-web.guards.ts`, function extraction helpers.
- T/`web/agents.js`, restore request/outcome implementation.
- T/`web/i18n.js`, registration, language change and listeners.
- T/`tsconfig.json`, compiler scope.
- T/`.omo/evidence/agent-ux-ae654616/task-22-qa.json`, complete structured QA matrix.
- `/tmp/zgw-agent-ux-qa-t22/qa.ts`, complete retained browser driver.
- `/tmp/zgw-agent-ux-qa-t22/run2.log`, complete retained successful QA output.

All eight PNGs were actually viewed, not merely counted. Each is under T/`.omo/evidence/agent-ux-ae654616/`:

- `task-22-desktop-1440-archive-two-entries.png`
- `task-22-desktop-1440-conflict-notice.png`
- `task-22-desktop-1440-conflict-notice-en.png`
- `task-22-desktop-1440-conflict-cancelled.png`
- `task-22-desktop-1440-restored-new-id.png`
- `task-22-desktop-1440-new-id-failed.png`
- `task-22-mobile-390-conflict-notice.png`
- `task-22-mobile-390-restored-new-id.png`

The worker's fix-before artifact records 40 pass/1 fail at the ownership assertion; fix-after records 41 pass/0 fail. These were inspected and then checked against the independently executed broad suite and parent/current behavioral repro. Historical screen evidence dates to 2026-11-05T04:57:05.423Z; it was not represented as a post-fix browser run.

## Exact evidence gaps and final disposition

1. No fresh browser execution, native keyboard traversal or pending-opacity screenshot was performed, honoring the explicit no-tabs instruction. Actual DOM-mutating functions were exercised through controlled fakes; retained baseline screenshots and the driver/log were inspected. The changed disabled styling was reviewed as CSS only.
2. No standalone current code-review report or notepad path was supplied or found in the scoped evidence. The prior gate supplies historical review coverage, not a current peer approval. No stated task-22 criterion makes this missing input a blocker.
3. No full private-baseline scan, full test:all, lint, mutation or server-lane rerun was claimed. The author/message check and six-file path scan have only that scope. The initial worktree status showed an untracked `node_modules` entry, which was left untouched.
4. LSP diagnostics were unavailable, and the first background typecheck lacked a receipt. The foreground typecheck supplied exit 0; the suite supplied its complete pass/fail summary. These limitations are not hidden behind a generic green-check claim.
5. The independently injected stale-owner cases validate the defensive token branch; actual UI probes establish that the original duplicate-request race cannot be created. The map leak result covers settled requests, not an indefinitely outstanding network operation.

Recommendation: **APPROVE** for todo 22 attempt 2. T22-B1 is closed by reproduced behavioral evidence. The known decisions-web failure and documentation/real-browser limitations remain explicitly reported, not new blockers against this scoped fix.

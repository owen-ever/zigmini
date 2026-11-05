# Todo 12 and wave-3 merge gate review, attempt 5

Date: 2026-11-05
Reviewer task: st_01a1ab63
Reviewed head: 88f51fbe40f2772670ff8b10f93d41b5a3ee5058
Reviewed merge: ff72bbdcc75375b908704e09508c432ffe8bbe65
Merge parents: b067e794 (wave 3), 60034430 (preview/wave-4 base)
recommendation: REJECT

## Finding

### T12-E1 - Medium: the combined tree fails the required HTTP contract check

- violatedCriterion: COMMON-COMMIT-GREEN, `.omo/ulw-execute/brief-common.md:15` ("Never commit a failing state"), and this assignment's required `agent-api.contract.test.ts` check. The plan's todo 2 also explicitly requires that contract to pass; todo 17 extends its file-list response.
- evidencePointer: `test/contract/agent-api.contract.test.ts:99-100`; `src/agent/api.ts:334-340`; command result below.
- Observation: the required contract command exits 1 with 11 pass and 1 fail. The lifecycle assertion expects an exact file row without `modifiedAt`, while the real endpoint returns that row with its intended modification timestamp. The test stops before exercising the remainder of its clone/delete/restore lifecycle.
- Attribution: todo 17 commit `9ce943d8` introduced the timestamp. Both it and the stale assertion are already present in merge parent `b067e794`. This is an inherited wave-3 test integration defect, not a new D1/D2 defect or an incorrect hand resolution in `ff72bbdc`. It is part of the combined artifact being reviewed. No parent contract execution is claimed; attribution comes from exact committed diffs.
- Required action: reconcile the file-row contract with the intentional `modifiedAt` field while preserving the existing path/type/size/area checks and checking the timestamp appropriately. Do not remove the production timestamp or skip the lifecycle test. Rerun the required contract to completion.

This is the only blocker. The preview behavior passes the named acceptance cases, including both previous blockers. No new merge-specific user-visible regression was reproduced. The rejection is for the combined artifact's failing required regression gate, not a claim that the timestamp is wrong product behavior.

## Intent and outcome

originalIntent: An operator creating or editing an agent should see what the current settings permit, including shared defaults, overrides and valid preserved YAML, without guessing server permissions. Joining this with wave 3 must retain upload queues, file areas, archive/restore, downloads and create-screen uploads.

desiredOutcome: The box uses the server's evaluation of the exact composed editor source. Obsolete answers cannot replace a current/pending preview. Failed current requests communicate uncertainty instead of displaying historical permissions as current. Preview and file workflows coexist in the merged editor.

userOutcomeReview: Advancing the sequence at every edit prevents D1, and the explicit failed state removes old fields for D2. Real API comparisons preserve R4-R7 and C1-C3. The merged editor retains both parent state sets and its intended API request topology. The combined tree cannot be reported as fully verified because its required HTTP lifecycle contract fails at a stale assertion.

## Independent required commands

Created the requested detached checkout with `git -C ~/Developer/zigmini-gateway worktree add --detach "$TMPDIR/verify-t12e" 88f51fbe`, and linked its `node_modules` to the worker's existing dependency link. Ran each required command once there, with Bun 1.4.2:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/agent-api.test.ts test/unit/tour-web.test.ts
bunx tsc --noEmit -p .
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test test/contract/agent-api.contract.test.ts
```

| Check | Independently observed result |
| --- | --- |
| Web/i18n/API/tour units | 557 pass, 0 fail, 4096 expectations, 32 files; exit 0 |
| TypeScript | No output; exit 0 |
| HTTP contracts | 11 pass, 1 fail, 89 expectations, 12 tests; exit 1 |

Contract failure, reduced to the relevant row:

```text
test/contract/agent-api.contract.test.ts:100
expect(files).toContainEqual({ path: "source/reference.txt", type: "file", size: 8, area: "source" });

Expected: { path: "source/reference.txt", type: "file", size: 8, area: "source" }
Received row: {
  path: "source/reference.txt", type: "file", size: 8, area: "source",
  modifiedAt: "2026-11-05T11:06:28.076Z"
}

11 pass
1 fail
error: script "heavy" exited with code 1
```

The preview HTTP assertions earlier in this test executed successfully before the failure. The separate app-port denial test passed. No test was edited, weakened or rerun to select a green result.

## Independent D1/D2 reproductions

Executed actual `agentApi`, `commitEditor`, `requestPreview`, `renderCapabilities`, `refreshCapabilities` and `resetPreview` through the existing `appFunctions` seam. Used the real `createDraftAutosave` controller with an injected scheduler and a minimal DOM sink. Transport delivered actual `AgentApi` Responses from the isolated repository fixture; only response delivery or network rejection was controlled. No sleeps, polling, browser tabs or operating gateway were involved.

The fixture created an agent with `tools.web: true`. Off/on states came from actual `setField` operations; requests used actual `previewRequest`/`saveRequest` composition.

### D1: current edit before old response and before latest debounce

Commit off, flush and hold its Response. Commit on without firing its debounce. Deliver off and await the controller's current request promise. Assert no box replacement, retained on fields, busy true and latest state still queued. Finally flush and deliver on.

```json
{"label":"D1-old-off-before-latest-debounce","status":"ready","busy":"true","web":true,"queued":true,"columns":2}
{"label":"D1-current-on","status":"ready","busy":"false","web":true,"queued":false,"columns":2}
```

PASS. `web/app.js:4699-4705` invalidates the old response at edit time; `web/app.js:4777` rejects it. This exercises the serialized production sequence, not two direct concurrent calls to the request function.

### D2: changed permission followed by a failed current request

From verified on, commit off and flush. Reject transport with `TypeError("network down")` and await the controller. Assert failed/null fields/busy false, zero columns, and English copy equal to the shipped dictionary value. Save the exact current editor state through the real API: 200, `tools.web: false`. Commit on and deliver its real response to verify recovery.

```json
{"label":"D2-network-failure","status":"failed","busy":"false","web":null,"queued":false,"columns":0}
{"label":"recovery","status":"ready","busy":"false","web":true,"queued":false,"columns":2}
```

The probe printed `D2_SAME_SOURCE_SAVE_ORACLE_PASS`. PASS: historical permissions are no longer presented as current. Evidence: `web/agents.js:617-621`, `web/app.js:4722-4727,4778-4779`.

### Other asynchronous/accessibility states

| Scenario | Direct result |
| --- | --- |
| Loading before any response | loading, busy true, zero columns |
| Ready while edited source is pending | retained columns, busy true |
| Latest debounce fires while old request remains on wire | old request cannot clear busy; latest sends after settlement |
| Obsolete request fails with latest request queued | obsolete failure does not replace box; latest succeeds as ready/on/busy false |
| Invalid current YAML | unavailable, fields null, busy false, no columns |
| Editor generation changes while response is held | response dropped, no replacement; `CLOSED_EDITOR_RESPONSE_DROPPED_PASS` |
| Controller cleanup | zero scheduled callbacks and held responses |

Actual renderer `aria-busy` is pending OR loading (`web/app.js:4720`). Settled failed/unavailable states are idle. No fresh assistive-technology browser session is claimed.

## R4-R7 and C1-C3 oracle

A separate independently authored probe used real editor operations and real API handlers. Each case submitted `previewRequest(state)`, checked no new agent or emitted event, then submitted `saveRequest(state)`. It asserted full `fields` and `origins` equality, expected create/save status and expected web permission.

| Case | Result |
| --- | --- |
| R4 block shared defaults, new and existing | web true, notify true, shared skills; create 201/save 200 |
| R5 clear override to shared default | web true |
| R5 clear override to package default | web false, notify false, no skills |
| R6 flow-root defaults, new and existing | web true, notify true, shared skills |
| R7 own anchored tools/notify/skills | web true, notify true, own skills |
| C1 raw YAML on and off | both directions agree with save |
| C2 retained YAML merge key, off then clear | off false; clear true; both agree with save |
| C3 real draft PUT/GET, reopen/create | anchored values agree with create; 201 |

All 12 comparisons passed; the probe printed `R4_R7_C1_C3_REAL_PREVIEW_SAVE_ORIGINS_PASS`. Required units also reran the four web/notify combinations, zero-skills case, malformed answers and server preview boundary guards.

## Merge review

Inspected the combined merge diff and preview-side additions relative to the first parent; compared `showAgentView` with both parents.

- Independently evaluated committed `agentView` declarations: the merged object is the exact union of both parent state objects. Preview remains alongside per-agent upload Map/Set, lastDaily, fileTrash, fileConfirm, fileTrashOpen and pendingUploads (`web/app.js:4687`).
- New/reopened editor retains file resets and starts preview. Existing editor retains files/trash reads and completed-row pruning, uses one detail GET and initializes preview from detail fields (`web/app.js:5045-5076`).
- Exact body comparison against wave-3 parent passed for 16 functions: `renderUploadZone`, `uploadWithProgress`, `renderAgentFiles`, `renderFileArea`, `refreshKnowledge`, `refreshKnowledgeAfterTurn`, `downloadKnowledgeFile`, `uploadAgentSources`, `uploadQueue`, `setUploadQueue`, `retryAgentUpload`, `setAgentUpload`, `runAgentUploads`, `renderNewAgentFiles`, `queueNewAgentFiles`, `saveDraft`.
- Create integration retains queued uploads after success (`web/app.js:6306-6318`). Existing-agent save stops superseded preview work and uses save-response fields.
- No production `effectiveFields`, `mergedFields` or `defaultsSource` references remain in the inspected app/agent modules. The sole app `capabilities` call uses `preview.fields` (`web/app.js:4731`). Browser layer helpers still serve editor rows, not permission preview computation.

An independent merged-view probe used actual `showAgentView`, `requestPreview`, `agentApi`, `resetPreview`, controller and API fixture:

1. Existing agent with an archived source file and done/failed/uploading queue entries: exactly detail GET, files GET and trash GET; no defaults GET. Done rows pruned; failed/active rows, another agent's queue and active runner set retained. Archive, lastDaily reset, cleared confirmation and ready preview correct.
2. Anchored draft: exactly defaults GET and preview POST. Pending create uploads, files and trash reset; draft filename metadata retained; other agents' queues/runners survived; anchored web permission evaluated true.

Output: `MERGE_EXISTING_DETAIL_FILES_TRASH_PREVIEW_QUEUES_PASS` and `MERGE_NEW_DRAFT_RESETS_AND_PREVIEW_WITHOUT_UPLOAD_LOSS_PASS`.

Required units also executed the real per-agent upload runner regression, sequential/progress/oversize/retry cases, file/archive/download predicates and create-success/create-refusal transitions. Earlier cross-agent queue and late-list fixes remain. These establish no reproduced merge behavior regression; they do not erase T12-E1.

## Copy and visual evidence

Read actual bilingual `agents.cap.failed` text. English explains that current settings have no preview and retry occurs on the next change; Korean is natural and polite. Rendering distinguishes failed from invalid-definition unavailable. Coalescing unreadable/HTTP responses into connection-trouble wording remains an explanatory limitation, not the old false-ready defect.

Read full merge QA text/JSON and the scratch driver's merge step (`/tmp/zgw-agent-ux-w3b-qa/qa.ts:570-611`). Checks cover fresh unavailable text, named ready text, queued files before creation, no premature upload, successful creation/uploads and reopening without done rows. They do not exercise D1/D2; independent probes above do.

Viewed all five referenced desktop merge captures: create-box, create-queued, editor-box, editor-files and reopened. Columns and file controls are present. The first-run tour visibly dims the page and covers part of the lower form, as reported; these are not unobscured final-layout evidence. Viewed `task-18-mobile-390-created.png`: picker/file section fit, with completed upload and actions. This predates the merge/fix and does not prove current failed-state layout. No fresh browser interaction is claimed.

Read fix-4 before/after evidence. Before includes actual D1 busy/replacement and D2 old-ready failures, plus signature-migration failures. After unit/typecheck results were reproduced. It contains no passing current contract claim.

## Direct remove-ai-slops and programming review

Loaded `remove-ai-slops/SKILL.md`, `programming/SKILL.md` and `programming/references/typescript/README.md` under `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/`. Applied their perspectives directly to fix diff, merge integration, production paths and tests. Report-only authorization overrides their editing/refactoring procedures.

| Perspective | Direct assessment |
| --- | --- |
| Excessive/useless tests | New 90-line async test combines D1/D2/recovery and repeats a minimal DOM class. Real serialized-controller execution is valuable; grouping/duplication are maintenance notes. |
| Deletion-only/removal checks | Existing absence assertions for effectiveFields/mergedFields/defaultsSource certify spellings, not accurate permissions. Not accepted as behavioral proof. |
| Tautologies | Real preview/save comparisons are independent paths. Request-body equality using the same composeSource helper proves wiring only. Mocked API answers alone do not prove semantics; independent probes supplied real responses. |
| Implementation mirroring | `test/unit/agent-web.test.ts:754` pins the exact sequence increment after testing its effect. Earlier renderer/controller source pins similarly create unnecessary maintenance coupling. |
| Prose pins | Failed Korean copy is duplicated in assertions (`:653,743`); unavailable copy is pinned too. Shipped-copy equality would avoid freezing prose. The prior async test title still claims failed requests retain valid fields although expectations were corrected. |
| Mutation-driven extras | Four guard lines for non-finite upload sizes/archive size labels accompany this preview fix, addressing sampled survivors outside preview. Non-finite sizes do not arise from normal browser File objects. Small test-only scope expansion, not a product blocker. |
| Production extraction/parsing/normalization | Fix 4 adds no parser, normalizer, dependency or helper framework. It removes the historical-state parameter and fixes freshness at the shared edit seam. Upload functions survive byte-identically. |
| Async/errors | Edits invalidate responses before debounce. Failure is explicit without stale fields. Broad catch still coalesces errors, but the demonstrated uncertainty contract holds. |
| Types/maintenance | PreviewState is not a discriminated union; tests retain assertions/non-null escapes. Existing modules remain large. These do not establish failed scoped outcomes or justify unrelated refactoring. |
| False confidence | Sampled mutations do not establish app.js sequencing coverage. The failing required contract is the concrete integration gap, T12-E1. |

Read mutation note and every final replay entry for seed 930567574: 24 sampled mutants out of 435 candidates, killed with no exclusions/survivors in that recorded replay. The note describes two earlier survivors and added guards. No fresh mutation campaign or exhaustive coverage claim.

Peer-report comparison: attempt-4 and prior todos-14-17 gate reports explicitly cover both skills and requested overfit categories. No separate attempt-5 code-review report/notepad was supplied or found in scoped evidence/brief searches; worker `.omo/notepads` is absent. Current peer coverage cannot be confirmed. This is an input gap, not another blocker, and does not replace this direct check.

## Adversarial classes

| Class | Result/applicability |
| --- | --- |
| Malformed input/answers | Required guards pass; direct invalid YAML becomes unavailable, not guessed fields. |
| Stale state/rapid edits | D1 and queued-before-settlement variant pass using real controller and controlled delivery. |
| Network failure | D2 failed/null/idle and next-edit recovery pass with real save oracle. |
| Cancel/resume | Closed-editor generation drops held response; anchored draft reopen/create passes. |
| Dirty worktree | Pinned detached checkout; worker read-only with existing dependency link only. |
| Misleading success | Units/typecheck reproduced; HTTP failure independently exposed; visual/mutation limits audited. |
| Hung/flaky checks | Required commands complete promptly once. Probes use promise/controller signals and injected scheduling, no sleeps. |
| Prompt injection | No model execution/new prompt path in preview or merge; no prompt attack claimed. |
| Repeated interruptions | No external interruption occurred; latest-state and view-generation supersession exercised. |

## Checked artifacts and exact gaps

Code paths refer to 88f51fbe unless a parent is named. Checked both commit metadata/diffs, four combined app hunks, changed production/declaration/i18n/test/guard hunks, relevant API preview/detail/tree handlers, agent preview/capability/controller/editor helpers and app request/render/view/save/upload functions. Read contract failure site, API fixture and app-function loader.

Report-owner inputs:
- `.omo/plans/agent-ux-ae654616.md`: intent, guardrails, verification, todos 12-18, success rows.
- `.omo/ulw-execute/brief-common.md`.
- `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-task-12-attempt-4-gate-review.md`.
- `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-t14-t17-gate-review.md`: findings and skill/evidence sections.

Worker evidence under `.omo/evidence/agent-ux-ae654616/`:
- `task-12-fix4-before.txt`, `task-12-fix4-after.txt`, `task-12-fix3-qa.txt`.
- `task-w4-merge-qa.txt`, `task-w4-merge-qa.json`.
- All five `task-w4-merge-desktop-1440-*.png` images named above; `task-18-mobile-390-created.png`.
- `mutation-930567574.txt` and referenced `.omo/evidence/mutation/2026-11-05T110313.946Z-agent-web-seed930567574.json`.
- Scratch `/tmp/zgw-agent-ux-w3b-qa/qa.ts`, merge-step body; not run/edited.

Exact gaps:
1. No full original conversation, current independent peer report or dedicated notepad supplied. Intent grounded in assignment/plan/common brief.
2. Browser tabs prohibited. Real functions/controller/API were exercised with a minimal DOM sink; current browser focus, full-page integration and failed-line desktop/mobile layout were not freshly exercised.
3. Required lifecycle stops at line 100; subsequent lifecycle steps remain unverified in this run. Eleven other contracts passed. No green contract-completion artifact from this review.
4. No full test:all, lint, private-baseline scan, new mutation campaign or plan-wide E2E. This is scoped review, not deployment approval.
5. No JS eval/status, todo or monitor tool exposed. Used exact assigned report destination rather than querying currentAttemptDir. Short foreground commands returned observable exit results; no inaccessible background result claimed.
6. Prior fix-3 browser images were not re-inspected; textual QA/earlier review are historical context, not new visual proof.

## Hygiene and cleanup

Both commits independently checked: author/committer owen-ever, no Co-authored-by trailer, zero home absolute-path matches in inspected metadata/patch content, merge against both parents. Scoped hygiene, not the full private-baseline scan.

Before cleanup, detached checkout and worker each showed only `?? node_modules`. No implementation/tests/worker evidence edited. Moved verification checkout with `trash "$TMPDIR/verify-t12e"`, then `git worktree prune` completed. Receipt: `VERIFY_T12E_TRASHED_AND_PRUNED`. Fixtures and isolated contract gateways cleaned up through existing finally blocks. No browser, operating database/API, deployment or commit operation. This report is the only authored artifact.

## AdversarialVerify

```json
{
  "type": "AdversarialVerify",
  "goalId": "agent-ux-ae654616",
  "todoId": 12,
  "attempt": 5,
  "commit": "88f51fbe40f2772670ff8b10f93d41b5a3ee5058",
  "mergeCommit": "ff72bbdcc75375b908704e09508c432ffe8bbe65",
  "recommendation": "REJECT",
  "status": "needs-fix",
  "blockers": [
    {
      "id": "T12-E1",
      "severity": "medium",
      "violatedCriterion": "COMMON-COMMIT-GREEN / required agent-api HTTP contract gate",
      "observation": "Required contract run fails because exact file-row assertion omits intentional modifiedAt; inherited from todo 17, not introduced by preview fix.",
      "evidencePointer": "test/contract/agent-api.contract.test.ts:99-100; src/agent/api.ts:334-340; this report, Independent required commands",
      "requiredAction": "Reconcile assertion without dropping existing checks, retain and verify modifiedAt, then rerun contract to completion."
    }
  ],
  "checks": {
    "unit": "557 pass, 0 fail, exit 0",
    "typecheck": "exit 0",
    "contract": "11 pass, 1 fail, exit 1",
    "D1": "PASS: obsolete response discarded; latest edit stays busy",
    "D2": "PASS: failed current request clears fields and renders failed, idle",
    "R4-R7_C1-C3": "PASS: 12 real same-source comparisons; fields and origins equal",
    "merge": "PASS: both state sets retained; real existing/new view probes pass; 16 wave-3 functions unchanged",
    "hygiene": "PASS for both commits",
    "cleanup": "throwaway checkout trashed and pruned"
  }
}
```

# Todo 18 independent gate review, attempt 3

Date: 2026-11-05
Reviewer task: st_01a1ab8f
Reviewed commit: dc07ff16fe699b5c759ebf9c3f891a6244011c96
Branch: feat/agent-ux-ae654616-w3b
recommendation: REJECT

## Blockers

### T18-B4 - Medium: reopening the same draft before its saves finish overwrites its newer file list

- violatedCriterion: IS-6 / TODO-18-DRAFT. Unfinished creation must survive close/reopen, including selected file names and sizes. The assignment explicitly requires the same-draft-reopen transition, not only opening a different draft.
- evidencePointer: `web/app.js:4835-4838` (`openDraft`), `web/app.js:5055` (reconstructed editor), `web/app.js:4802-4803` (autosave payload); independent `DRAFT_MATRIX` outputs below.
- Observation: all three same-draft-reopen cells lose `second.txt`. The old draft GET is admitted while that draft's newer PUT is still queued. Editing the reopened form then sends the stale file list after the newer list, permanently replacing it.
- Required outcome: opening a draft must load the latest durable state for that draft, including saves still pending in this page. Coordinate reopening with its outstanding save lane, or otherwise preserve that latest state before constructing the editor. Test actual `openDraft` with an outstanding PUT and a subsequent unrelated form edit; do not supply an already-current draft object directly to `showAgentView`.

This is the only blocker. The original different-draft T18-B2 reproductions and T18-B3 now pass. B4 is a remaining same-draft integration defect, not a claim that the old cross-draft queue-drop implementation remains.

### Deterministic reproduction

Executed production `openDraft`, `showAgentView`, `closeAgents`, `saveDraft`, `commitEditor`, `queueNewAgentFiles`, `resetPreview`, and the real `createDraftSaver`. Requests went to the real isolated `AgentApi`, `AgentFileStore`, `Store`, and `Hub fixture. Only PUT delivery and the injectable timer scheduler were controlled. No browser tabs or production resources were used.

1. Persist draft `aaaaaaaaaaaa` with valid source and `files: [{name: "first.txt", size: 5}]`.
2. Open it through actual `openDraft`. Select `first.txt`, fire the quiet period, and hold its PUT before delivery.
3. Edit the role text and select `second.txt` (6 bytes). Test separately with its timer still pending, its timer expired behind the first PUT, and its state explicitly flushed behind that PUT.
4. Close the dialog, reopen the same id through actual `openDraft`, and keep the first PUT held. The GET returns the older persisted list containing only `first.txt`. The reconstructed editor has that list and no browser File objects.
5. Edit the reopened form's role text, without changing files. Fire its quiet period.
6. Deliver every PUT in its actual serialized order and await settlement. Read the stored draft through the real GET endpoint.

Each of the three branches sends these lists, in order:

```json
[
  {"id":"aaaaaaaaaaaa","files":[{"name":"first.txt","size":5}]},
  {"id":"aaaaaaaaaaaa","files":[{"name":"first.txt","size":5},{"name":"second.txt","size":6}]},
  {"id":"aaaaaaaaaaaa","files":[{"name":"first.txt","size":5}]}
]
```

Final observed results:

```json
{"scenario":"DRAFT_MATRIX","phase":"quiet","target":"reopen","files":["first.txt"],"body":"NEW EDIT","pass":false,"reopenedFiles":[{"name":"first.txt","size":5}]}
{"scenario":"DRAFT_MATRIX","phase":"expired","target":"reopen","files":["first.txt"],"body":"NEW EDIT","pass":false,"reopenedFiles":[{"name":"first.txt","size":5}]}
{"scenario":"DRAFT_MATRIX","phase":"flushed","target":"reopen","files":["first.txt"],"body":"NEW EDIT","pass":false,"reopenedFiles":[{"name":"first.txt","size":5}]}
```

Expected final metadata includes both files. All timers were removed, `pending` was false, and `settle(id)` had completed before the final GET. This is not an early observation before eventual saving: the correct list was written and then overwritten.

The lane implementation correctly preserves and orders all submitted states. The missing boundary is the read: `openDraft` reads before waiting for pending writes, and `showAgentView` only flushes without awaiting them. `saveDraft` subsequently uses the stale reopened `draftFiles`. The API's GET reads its persisted file and PUT replaces the full draft (`src/agent/api.ts:312-330`), so it faithfully stores the last stale payload.

The new factory test at `test/unit/agent-web.test.ts:1340-1341` calls a fabricated later state `a3` a reopened draft; it never performs the stale GET. The app test at `:1505-1507` reconstructs a draft from the last recorded PUT only after draining saves. Neither can expose this read/write race.

## Intent and outcome

originalIntent: Operators can choose knowledge files while creating an agent, recover unfinished creation without losing text or file metadata, and see capabilities for the current editor rather than another draft or agent.

desiredOutcome: Captured files upload only after their own successful creation; draft saves remain durable across dialog transitions; reopening restores the latest draft; disposable preview requests cannot replace a different editor or a completed save's authoritative fields.

userOutcomeReview: Separating persistence from preview cancellation repairs the previously demonstrated queue-drop and stale-permission cases. Creation ownership, create-before-upload ordering, failed-wire settlement, and preview ownership hold in independent probes. Same-draft reopening still allows silent metadata loss, so todo 18 and its touched draft workflow are not ready for approval. No new preview blocker was reproduced.

Intent comes from the assignment, plan IS-6/IS-7/IS-24, todos 11/12/18, and the common brief. No full original conversation transcript was supplied.

## Independent verification

Used the requested detached checkout `$TMPDIR/verify-t18c` at dc07ff16 with `node_modules` linked to the main checkout's existing dependencies. Worker implementation remained read-only. Runtime: Bun 1.4.2.

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/agent-api.test.ts
bunx tsc --noEmit -p .
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test test/contract/agent-api.contract.test.ts
```

| Required check | Observed result |
| --- | --- |
| Web/API/i18n units, including tour via the glob | 564 pass, 0 fail, 4179 expectations, 32 files; exit 0 |
| TypeScript | No diagnostics emitted; exit 0 |
| Agent HTTP contract | 12 pass, 0 fail, 109 expectations; exit 0 |
| Scoped diff whitespace | `git diff dc07ff16^ dc07ff16 --check`; exit 0 |

The initial background invocations returned handles but this child has no exposed monitor/bash_output tool, and no completion receipts arrived. One process inspection established they had exited. Each required command was repeated once in the foreground to recover complete observable results, not to retry a known failure. The initial background exits are not claimed.

### Full transition matrix

Each draft cell used real app view transitions and real persistence. The quiet case leaves the second edit's timer pending behind a held first PUT; expired fires it; flushed explicitly flushes it. In the same/reopened screen an additional body edit follows; a new draft selects its own distinct file; an existing agent receives no creation autosave.

| Factory / pending state | Same screen | Reopen same draft | New draft screen | Existing agent |
| --- | --- | --- | --- | --- |
| Draft / quiet timer | PASS | FAIL B4 | PASS | PASS |
| Draft / expired behind wire | PASS | FAIL B4 | PASS | PASS |
| Draft / flushed | PASS | FAIL B4 | PASS | PASS |
| Preview / quiet timer | PASS | PASS | PASS | PASS |
| Preview / expired behind wire | PASS | PASS | PASS | PASS |
| Preview / flushed | PASS | PASS | PASS | PASS |

Draft passing cells persist both original file names/sizes; another draft contains only its own `B-only.txt`. Existing-agent transitions do not create a draft for that agent. Preview cells use actual server-evaluated permissions, not invented answer fields. After draining, the displayed ready fields match the active screen, `aria-busy` is false, and no scheduler callback remains.

### Named regressions and lifecycle probes

| Case | Result |
| --- | --- |
| T18-B1 | CLOSED. Hold A's real creation request; close and open B; complete A. Actual multipart upload sends only `A-only.txt` with content `AAA` to A's returned id. B remains open with `B-only.txt` and content `BBBBB`. No upload precedes the successful create response. |
| T18-B2 original close-before-timer and timer-expired cross-draft variants | CLOSED. Both file records reach A despite B's edits. B's lane is independent. B4 describes the distinct same-id stale-reload failure. |
| T18-B3 A held, B flushed, close, open C | CLOSED. C's real web-disabled fields remain ready/idle. A's late answer is rejected and B's obsolete request never goes out. |
| Todo 11 R1, 25 expired edits behind a slow PUT | Final source is `LATEST 25`, serialized per id. However, 26 PUTs now occur, not the prior 2; see the non-blocking semantic note below. |
| Todo 11 R2, create with a due state | Two PUTs settle before POST. Created source contains `LATEST BEFORE CREATE`; active draft is absent afterward. |
| Todo 11 R3, another editor creates while a PUT and due state wait | Both late PUTs receive draft_closed. Current text `DUE SECOND EDITOR TEXT` remains, draftId becomes null, warning stays visible, and another PUT still returns 409. No draft resurrection. |
| Todo 12 D1 | A changed edit invalidates the held obsolete answer before the latest debounce. Busy remains true until the real current answer arrives. |
| Todo 12 D2 | Reject the current preview transport: failed/null fields/idle, one explanatory line rather than stale capability columns. |
| Owner token after existing-agent save answer | Real save response installs its web-enabled fields and invalidates the old owner. A held web-disabled answer and queued preview cannot overwrite it. |
| settle on rejected wire and rejected due request | Resolves after both failures; text remains editable; lane map and timers drain. |
| Resource cycles | 96 draft lanes, each with three states and first/last wire failures: 288 ordered sends, zero remaining lanes/timers. 96 preview discard/request cycles: 96 current requests, zero timers. Factories register no event listeners in inspected source. |

Lane pruning was observed by intercepting the Map constructor only during factory construction and immediately restoring the native constructor. This inspected the actual map without modifying production source. The real-app probes used the existing `appFunctions` test seam and minimal DOM sinks; they are not fresh browser E2E or heap-profiler evidence.

## Direct programming and remove-ai-slops review

Loaded `remove-ai-slops/SKILL.md`, `programming/SKILL.md`, and `programming/references/typescript/README.md` from `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/`. Applied their criteria directly to the complete scoped production/test diff and surrounding callers. The explicit report-only assignment overrides their editing/refactoring workflows.

| Criterion | Direct assessment |
| --- | --- |
| Excessive/useless tests | The matrix scenarios are useful, but many compressed multi-action cases share one test; several leave their final fake wire unresolved. They establish selected dispatch behavior, not resource quiescence. Independent drained probes supplied that evidence. |
| Deletion-only / removal checks | Existing source-absence assertions certify spellings, not behavior. No approval relies on those. The factory-name and exact-call pins are similarly wiring checks. |
| Tautology / false confidence | The app B2 test takes the reopened metadata directly from its own last recorded PUT. This checks reconstruction but does not independently prove actual reopening while saves are pending. B4 demonstrates the missing behavior. |
| Implementation mirroring | Exact source strings at `agent-web.test.ts:282-288,469` couple tests to chosen factory names and calls. The fabricated `a3` state in the reopen matrix assumes freshness instead of testing it. |
| Before/after evidence | The new B2/B3 matrix and app tests fail before the change primarily because the new factories do not exist. Those failures alone do not demonstrate the old user-visible race. Prior independent repros establish the earlier defects; this review independently rechecked their fixes. |
| Prose pins | Existing copied Korean status/capability sentences remain in touched tests. No new model-prompt prose assertions were introduced by this delta. Copy pins are maintenance notes, not another product blocker here. |
| Production extraction / parsing / normalization | Splitting durable persistence from disposable previews serves two genuinely different lifetimes and provides useful injectable scheduling seams. No parser, normalization layer, dependency, or speculative framework was added. |
| Async correctness | Owner invalidation and per-id serialization work. The incomplete read-after-write boundary, rather than the queue's dispatch order, causes B4. Promise rejection is consumed at the controller while UI callbacks own status reporting. |
| Types / module size | Large existing modules, permissive dynamic state, test casts and non-null assertions remain. No unrelated refactor is required by this gate. |
| Scope | An older file-row source-flag assertion was added to kill two sampled mutants outside this fix. Small test-only scope expansion, not a new production feature. |

R1 semantic NOTE: `createDraftSaver` now retains every state whose quiet period expired. The original coalescing probe produces 26 PUTs rather than 2. The test migration also removes the timer fire between D and E at `test/unit/agent-web.test.ts:323-325`, so that assertion no longer checks supersession of an already-due state. The current assignment explicitly describes durable due states, and the final user text remains correct, so this is documented as changed semantics and queue cost, not a separate blocker. The claim that all original R1 behavior was retained is too broad.

Peer-report coverage: the supplied prior gate reports explicitly cover both skills and the requested overfit/slop categories. No standalone current code-review report for dc07ff16 was supplied or found in the scoped evidence directories; worker `.omo/notepads` is absent. Current peer-report coverage cannot be confirmed. That input gap is not substituted for this direct pass or elevated into an unrequested product blocker.

## Evidence assessment and gaps

Read the executor's fix-2 after transcript; its unit/type results reproduce. Read the before transcript's header, initial failures and all matched failure lines; the oversized source dump was not treated as evidence. Inspected the mutation note, initial survivor records, and all entries of both final mutation JSONs: two recorded 24/24 samples from 457 candidates, no final survivors/exclusions. No fresh mutation campaign was run. Neither sample establishes same-draft reopen correctness.

Read historical `task-18-qa.txt` and the first 180 lines of `task-18-qa.json`. Viewed the actual desktop completed-upload and mobile created screenshots. They show usable file controls and completed rows without an overlapping file section. They predate this fix and do not prove current asynchronous behavior. Browser tabs were prohibited and none were opened or attached to.

Exact evidence gaps:

1. No full original conversation, current standalone peer code-review artifact, or dedicated notepad supplied/found.
2. No fresh browser/focus/assistive-technology or heap-profiler run. Behavioral probes use actual app functions and real API persistence with minimal DOM sinks.
3. No full test:all, lint, private-baseline scan, fresh mutation campaign, or plan-wide E2E. This is a scoped gate, not merge/deployment approval.
4. LSP reference lookup failed because workspace TypeScript 7.0.2 provides no tsserver.js. Literal caller search and direct source reads were used; the independent tsc check passed.
5. No JS eval/toolkit-status, todo, monitor, or bash_output tool is exposed here. The explicit report path was used rather than guessing currentAttemptDir. Initial background result limitations are disclosed above.
6. Reviewer probe corrections: the first command used the wrong dictionary export; a draft-matrix driver then awaited all lanes while releasing only one and hit its 30-second deadline. It was corrected to release each current batch before awaiting that batch. A creation driver initially lacked the real registry, then incorrectly propagated a deliberate 409 instead of delivering it to the held promise; both harness errors were corrected. These are not product failures. Final reported probes completed on explicit scheduler/transport signals without sleeps.

## Checked artifact paths

Roots:
- Owner: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`
- Worker: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-w3b`
- Pinned checkout during execution: `$TMPDIR/verify-t18c`

Checked inputs and source:
- Owner `.omo/plans/agent-ux-ae654616.md`: intent, guardrails, verification, todos 11/12/18, success table.
- Owner `.omo/ulw-execute/brief-common.md`.
- Owner `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-t18-attempt-2-gate-review.md`.
- Owner reviews `agent-ux-ae654616-t11-t12-attempt-2-gate-review.md`, `agent-ux-ae654616-task-12-attempt-4-gate-review.md` (findings/reproduction sections), and `agent-ux-ae654616-task-12-attempt-5-gate-review.md`.
- Commit metadata, eleven-path inventory, complete five-file production/test diff: `web/agents.js`, `web/agents.d.ts`, `web/app.js`, `test/unit/agent-web.test.ts`, `test/unit/agent-web.guards.ts`.
- Relevant surrounding app draft/view/create/preview/upload functions; complete two controller factories; `src/agent/api.ts:312-330`.
- Existing app-function seam `test/unit/settings-i18n-web.guards.ts:1-32` and real API fixture `test/unit/agent-api.guards.ts:1-125`.
- Pinned `.omo/evidence/agent-ux-ae654616/task-18-fix2-before.txt`, `task-18-fix2-after.txt`, `task-18-qa.txt`, `mutation-1723176833.txt`.
- Pinned `.omo/evidence/mutation/2026-11-05T115156.195Z-agent-web-seed1723176833.json` (survivor/metadata search), `2026-11-05T115218.944Z-agent-web-seed1723176833.json`, and `2026-11-05T115231.173Z-agent-web-seed1145785999.json`.
- Worker `.omo/evidence/agent-ux-ae654616/task-18-qa.json` (first 180 lines), `task-18-desktop-1440-created-done.png`, `task-18-mobile-390-created.png`.

## Adversarial coverage and cleanup

Stale state/cancel-resume/repeated interruptions were exercised by the full matrices and named regressions. Network failure and draft_closed were delivered through real callback paths. Required units/contracts cover malformed request and path boundaries. No new prompt/model path is introduced by this change; no prompt-injection run is claimed. Tests ran in a pinned detached checkout, not the dirty main workspace. Success prose and mutation counts were checked against concrete artifacts rather than accepted as proof.

Author and committer are owen-ever. Scoped commit/diff checks found zero Co-authored-by trailers and zero home-absolute-path matches. The private-baseline security gate was not run.

Before cleanup, the verification checkout showed only `?? node_modules`; the worker had no tracked changes. The timed-out reviewer fixture was identified by its creation time and exact A/first.txt draft payload, without opening its database. It and the detached checkout were moved to macOS Trash. `git worktree prune --verbose` removed the stale registration. Receipt:

```text
Removing worktrees/verify-t18c: gitdir file points to non-existent location
VERIFY_T18C_AND_TIMED_OUT_FIXTURE_TRASHED_AND_PRUNED
```

Other real-API fixtures closed their isolated stores and cleaned up through their existing finally blocks. No production DB, service, browser tab, branch, or commit was changed. No implementation or tests were edited. This report is the only authored file.

## AdversarialVerify

```json
{
  "type": "AdversarialVerify",
  "goalId": "agent-ux-ae654616",
  "todoId": 18,
  "attempt": 3,
  "commit": "dc07ff16fe699b5c759ebf9c3f891a6244011c96",
  "recommendation": "REJECT",
  "status": "needs-fix",
  "closedFindings": ["T18-B1", "T18-B2 original cross-draft variants", "T18-B3"],
  "blockers": [
    {
      "id": "T18-B4",
      "severity": "medium",
      "violatedCriterion": "IS-6 / TODO-18-DRAFT / same-draft-reopen matrix",
      "observation": "Reopening A while its newer PUT is pending loads stale file metadata; the next form edit overwrites A's correctly queued two-file list with the old one-file list.",
      "evidencePointer": "web/app.js:4835-4838,5055,4802-4803; this report DRAFT_MATRIX quiet/expired/flushed + reopen",
      "requiredAction": "Coordinate draft reopening with its pending save lane, then test actual openDraft plus a subsequent form edit while the original PUT is held."
    }
  ],
  "checks": {
    "unit": "564 pass, 0 fail, exit 0",
    "typecheck": "exit 0",
    "contract": "12 pass, 0 fail, exit 0",
    "cleanup": "throwaway checkout and timed-out fixture trashed; registration pruned"
  }
}
```

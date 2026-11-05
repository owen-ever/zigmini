# Todo 18 independent gate review, attempt 5 (final)

Date: 2026-11-05
Reviewer task: st_01a1abaa
Reviewed commit: f71588b5e474a88ae7045bb45cb85ec379d291a8
Branch: feat/agent-ux-ae654616-w3b
recommendation: REJECT

B5 and B6 are fixed in the independently reproduced scenarios. B1-B4 and the specified todo 11/12 regressions remain fixed. One additional, reproducible data-loss case blocks approval: a rejected pending autosave is treated as successful settlement, so reopening silently replaces newer local text and file metadata with the older server copy. This failure already existed in the preceding reopen design; it is not claimed to have been introduced by f71588b5.

## Blockers

### T18-B7 - High: a rejected pending save makes reopening discard the newer draft

- violatedCriterion: **IS-6** (recover unfinished creation without losing entered content), **IS-26** (failed saving preserves entered content and gives useful feedback), and todo 11's explicit failure behavior, "저장 실패는 상태 줄 경고(편집은 계속)." Todo 18 also requires the draft to preserve selected filenames and sizes.
- evidencePointer: `web/app.js:4797-4814` (`saveDraft` handles rejection without propagating success/failure), `web/app.js:4848-4855` (`openDraft` treats settlement as success and only considers local state after timeout), `web/agents.js:846-850,881-889` (settlement drains the request but does not establish successful persistence); independent `FAILED_PENDING_SAVE_REOPEN` reproduction below.
- Observation: with an older draft already stored, type new role text and choose a new file. Hold its autosave PUT, close the editor, and reopen that draft. Reject the held PUT as a network failure. Reopening completes with the old text and old file metadata, with no warning. The new text still exists only in the saver cache, with no recovery control. An ordinary subsequent edit replaces that cache and persists the old state plus the new edit, eliminating the newer text and metadata from both accessible editor state and storage.
- Required outcome: distinguish completed requests from successfully persisted state. A failed outstanding save must not authorize a stale GET to replace the newer local draft. Preserve the newer content and metadata and show the failed-save warning, without reviving B4's stale read or B5's navigation takeover. Add a behavioral regression for rejection during pending reopen, including a subsequent edit and real persisted-content assertion.

### Deterministic reproduction

Executed the production `openDraft`, `saveDraft`, `showAgentView`, `openAgents`, `closeAgents`, `commitEditor`, `queueNewAgentFiles`, and status functions through the repository's `appFunctions` seam. Used the real `createDraftSaver` and real isolated `AgentApi`, `AgentFileStore`, `Store`, and `Hub`. Only request delivery and scheduling were controlled. No browser tab was opened.

1. Persist draft `aaaaaaaaaaaa` with role body `Role\n` and `old.txt` (3 bytes).
2. Open it through actual `openDraft`.
3. Pick `new.txt` (8 bytes) and commit body `UNSAVED IMPORTANT TEXT\n`.
4. Flush the saver, holding its PUT before delivery. Close the dialog and reopen the actual list through `openAgents`.
5. Invoke actual `openDraft` for the same id. Reject the outstanding PUT with `Error("network disconnected")`.
6. Await reopen. The server still holds the original draft, correctly, because that PUT failed. The editor displays `Role\n`, `old.txt`, and an empty status rather than preserving the unsaved content.
7. Make an ordinary body edit appending `NEXT EDIT\n` to the displayed text. Allow saving, await settlement, and read the real persisted draft. Neither its source nor `draftAutosave.latest(id).body` contains `UNSAVED IMPORTANT TEXT`; the metadata is still `old.txt`.

Observed output, with unrelated request-log details omitted:

```json
{
  "scenario": "FAILED_PENDING_SAVE_REOPEN",
  "expectedBody": "UNSAVED IMPORTANT TEXT\n",
  "actualBody": "Role\n",
  "expectedFiles": [{"name":"new.txt","size":8}],
  "actualFiles": [{"name":"old.txt","size":3}],
  "status": "",
  "retainedLocalBody": "UNSAVED IMPORTANT TEXT\n",
  "afterNextEdit": {
    "source": "---\nname: Interviewer\ndescription: Practice\n---\nRole\nNEXT EDIT\n",
    "files": [{"name":"old.txt","size":3}],
    "latestLocalBody": "Role\nNEXT EDIT\n"
  },
  "lostText": true
}
```

This is not a request to guarantee persistence through a network outage. The unsaved data is available locally, and the application itself replaces it despite the failed save. The defect probe exited 0 because its assertions confirmed this bad state; that exit is reproduction evidence, not an acceptance pass.

## Original intent and user outcome

originalIntent: Operators can choose files while creating an agent, recover unfinished creation without losing text or file metadata, and see permissions belonging to the current editor. Outstanding operations from a previous screen must not consume or replace the next screen's work.

desiredOutcome: Uploads begin only after successful creation and belong to that creation. Draft reopening preserves the latest pending input, respects later navigation, and gives visible feedback when recovery must wait or saving fails. Capability previews reflect the current source and server interpretation.

userOutcomeReview: The requested navigation guard prevents A's delayed reopen from replacing C's unsaved text, and closing invalidates the reopen too. A held save now shows waiting feedback; firing the exact 10-second deadline opens the newest local body and both filenames/sizes with a warning, without a stale draft GET. Successful saves retain the earlier ownership and ordering fixes. Rejected saves still violate the preservation outcome, as T18-B7 proves. Approval is rejected for that data loss alone, not wording, architecture preference, or missing optional evidence.

Intent was reconstructed from the assignment, the plan's IS-6/IS-7/IS-24/IS-26 and todos 11/12/18, the common brief, and prior reviews. The full original conversation was not supplied.

## Independent checks

Created the requested detached checkout at `$TMPDIR/verify-t18e` from f71588b5 and linked its `node_modules` to the main checkout's existing dependencies. The worker checkout remained read-only.

```sh
git -C ~/Developer/zigmini-gateway worktree add --detach "$TMPDIR/verify-t18e" f71588b5
ln -s ~/Developer/zigmini-gateway/node_modules "$TMPDIR/verify-t18e/node_modules"
cd "$TMPDIR/verify-t18e"
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/agent-api.test.ts
bunx tsc --noEmit -p .
git diff f71588b5^ f71588b5 --check
```

| Check | Observed result |
| --- | --- |
| Required unit suite | **566 pass, 0 fail**, 4218 expectations, 32 files, 775 ms; explicit `REQUIRED_UNIT_EXIT=0` |
| TypeScript | No diagnostics; explicit `TYPECHECK_EXIT=0` |
| Diff whitespace | Explicit `DIFF_CHECK_EXIT=0` |
| Author and committer | Both `owen-ever <215776236+owen-ever@users.noreply.github.com>`; full commit message contains no Co-authored-by trailer |
| Home absolute paths / trailer scan | No matches in all 10 changed files, including evidence and mutation JSON |
| Pinned checkout before cleanup | Only the requested untracked `node_modules` symlink |
| Worker tracked status | Clean |

The required suite and typecheck each ran once. Additional probes were separate behavioral checks, not retries of failed unit tests. They ran as bounded `bun -e` processes in the isolated checkout with the same clean environment and `perl -e 'alarm shift; exec @ARGV'` deadlines of 30 or 45 seconds. App source was loaded for execution through the existing test seam, not reimplemented. No authored scratch source or test file was written. Explicit deferred-promise signals and injected schedulers controlled ordering; no sleeps or polling were used.

### Regression matrix

| Criterion / reproduction | Independent result |
| --- | --- |
| T18-B5: pending reopen A, open and edit existing agent C, then finish A's saves | PASS. C remains active with `UNSAVED C TEXT\n`; A's completed saves contain both files. C was created through the real API, including its conversation. |
| T18-B5: close during pending reopen | PASS. After A settles, dialog stays closed and editor stays null. |
| T18-B6: PUT held without settling, a second state due | PASS for the requested held-save case. Immediate waiting status; exact scheduled deadline is 10000 ms. On firing it, local `LATEST LOCAL BODY\n`, first.txt (5), second.txt (6), and `agents.draft.unsettled` warning appear. No extra draft GET. Held writes subsequently drain and persist both files. |
| T18-B4: quiet period still pending | PASS. Reopen waits for saves, reads both files, and a later body edit preserves them. |
| T18-B4: quiet period expired behind PUT | PASS, same persistence and reopen result. |
| T18-B4: state explicitly flushed behind PUT | PASS, same result. |
| T18-B2: A has a held PUT and due second file; close, open B, and save B | PASS with real persistence. A has first.txt (5) and second.txt (6); B has only B-only.txt (3). |
| T18-B1: A's create response held while another create screen B opens and picks a file | PASS. Actual upload runner sends only A-only.txt with bytes AAA to A's real returned id, after successful POST. Real multipart endpoint stores those bytes. B remains active with B-only.txt and its own file object. |
| Todo 11 R1: 25 expired edits behind a slow PUT | Correct latest state and per-draft serialization remain. **26 PUTs**, max in-flight real writes 1, final `LATEST 25\n`; historical two-PUT coalescing is not restored. This is the previously documented semantics, not a new finding. |
| Todo 11 R2: create while a save is held and another is due | PASS. Two PUTs precede POST; created source contains `LATEST BEFORE CREATE`; active draft list is empty. |
| Todo 11 R3: another API caller creates the draft before the delayed editor saves | PASS. Held, due, and separate later PUT receive 409; editor text remains `DUE SECOND EDITOR TEXT\n`, draftId becomes null, warning remains. The direct API adapter exposed `draft_closed` as its message; human translation is covered by the production error mapping and required unit suite, not claimed from this adapter. |
| T18-B3: A preview held, B queued, close, open C with web disabled | PASS. Only A's one preview request dispatches; its late answer does not replace C's ready/web-off fields. B never dispatches, nothing remains pending. |
| Todo 12 D1: edit invalidates outstanding preview | PASS. Old answer does not populate fields; current preview remains pending until its answer. Final complete fields equal a fresh real server evaluation of the current text, web false. |
| Todo 12 D2: current preview rejects | PASS. `status=failed`, `fields=null`, `pending=false`, rather than old permissions marked ready. |
| Earlier todo 12 YAML regressions | PASS in the required suite. Inspected the tests at `test/unit/agent-web.test.ts:517-617`: raw YAML edits, merge-key clearing, anchored reopening and flow-style defaults use real parsing/API fixtures; relevant saved fields equal preview fields. These were not separately reimplemented. |
| Failed save during reopen | **FAIL, T18-B7.** Newer text and file metadata are replaced by the old server version and then lost from the local cache after the next edit. |

Selected additional probe receipts:

```json
{"scenario":"B5_MOVE_TO_C","body":"UNSAVED C TEXT\n","activeAgent":"c6840f3b","pass":true}
{"scenario":"B5_CLOSE","open":false,"editor":null,"pass":true}
{"scenario":"B6_TIMEOUT","body":"LATEST LOCAL BODY\n","files":[{"name":"first.txt","size":5},{"name":"second.txt","size":6}],"status":"agents.draft.unsettled","gets":1,"pass":true}
{"scenario":"R1_SERIALIZED_EDITS","puts":26,"maxInflight":1,"finalBody":"LATEST 25\n","pass":true}
{"scenario":"R3_CLOSED_DRAFT","statuses":[409,409,409],"body":"DUE SECOND EDITOR TEXT\n","draftId":null,"warning":"draft_closed","pass":true}
{"scenario":"B3_PREVIEW_OWNERSHIP","requests":1,"web":false,"status":"ready","pending":false,"pass":true}
{"scenario":"D1_OBSOLETE_PREVIEW","ignoredOld":true,"web":false,"pending":false,"pass":true}
{"scenario":"D2_PREVIEW_REJECTED","status":"failed","fields":null,"pending":false,"pass":true}
```

## Notes, not blockers

1. **Recovery can erase its own load error.** An additional deterministic probe rejected the defaults GET after a successful draft GET. `showAgentView` caught the rejection and showed `network unavailable`, then `openDraft` at `web/app.js:4855` cleared that status. Result: no rendered editor, null editor state, and empty status. Observed `DEFAULTS_REJECTED` status events ended with `["agents.draft.waiting", "network unavailable", ""]`. This is a real feedback defect, but it did not lose stored content, show incorrect permissions, or leave a live promise hanging. Under this assignment's narrow blocker rule it is a NOTE, not a second blocker.
2. **The prior lane-retention conclusion no longer applies.** `web/agents.js:836,866,889` now retains each lane's complete last editor state indefinitely, including `pendingUploads` and its File objects after settlement. The attempt-4 claim that settled lanes retain no editor/File payloads was true of the previous code, not this candidate. `:841` still describes them as a handful of small objects. No demonstrated operational memory failure or stated budget makes this a blocker; no heap measurement is claimed.
3. **Copy is understandable and polite.** Both new keys have English/Korean entries in `web/i18n/agents.js:55,115`. Korean uses polite endings. "Saving goes on." and "저장 중인 내용을 기다리는 중입니다…" are somewhat stiff but communicate the behavior. Minor wording is non-blocking as requested; no new prose-pin test is needed.
4. **B6 scope:** the reproduced timeout is a stuck autosave with a responsive defaults endpoint. Reopening still needs the defaults request in `showAgentView`. A fully unresponsive gateway was not proven to produce an editable fallback; the waiting status remains visible. Do not describe the 10-second race as a timeout for every network request.

## Direct programming and remove-ai-slops review

Loaded `remove-ai-slops/SKILL.md`, `programming/SKILL.md`, and `programming/references/typescript/README.md` under `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/`. Applied their criteria directly to the complete six-file production/test delta and the surrounding save, reopen, navigation, upload, and preview paths. Their editing/refactoring procedures do not override this report-only assignment.

| Perspective / criterion | Direct assessment |
| --- | --- |
| Excessive or useless tests | The new 74-line two-scenario test at `test/unit/agent-web.test.ts:1581-1653` covers actual B5/B6 behavior and drains its held PUTs. Useful, but its two substantial outcomes in one narrative test mean an early failure hides later checks. |
| Deletion-only / requested-removal tests | None newly added in this delta. Older source-absence pins remain in adjacent tests; no approval depends on them. |
| Tautological or implementation-mirroring tests | The new fake store updates on delivery and actual app functions perform reopening, so the final body/file assertions are meaningful. Deadline equality against the same exported constant alone would not prove an appropriate bound; the direct probe separately observed 10000 ms. `latest()` guard assertions cover different sent/waiting/unknown states but are not enough to prove recovery after rejection. |
| False confidence from red/green evidence | The saved pre-fix failure stops at the missing waiting status. It does not independently establish the moved-on and timeout outcomes. The original attempt-4 evidence and this review's direct probes establish those instead. The current test omits save rejection during reopen, which is why T18-B7 survives a green suite. |
| Prose pins | New status assertions compare rendered text with the shipped translation function, rather than pinning new literal prose. Older literal copy and source-text assertions are maintenance notes. No new prompt/prose pin was added. |
| Unnecessary extraction / parsing / normalization | No new parser, normalizer, dependency, or helper layer. Reusing `composeSource` preserves the existing serialization contract. The fallback branches repeat the small metadata selection already used in saving; not a reason to demand another helper. |
| Root cause / async correctness | B5 fixes ownership across settlement and draft GET. B6 adds visible waiting and a deadline while preserving writes. However, request settlement is not successful persistence; the new fallback branches on elapsed time rather than save outcome. T18-B7 exposes that contract gap. The unconditional final status write also masks a child load error, noted above. |
| Resource cost | `last` provides necessary local recovery state but now retains full editor/File payloads after completion; prior small-lane equivalence is invalid. No resource refactor is demanded without a demonstrated criterion failure. |
| Type and boundary discipline | Declaration additions match runtime exports. The added test follows existing casts/non-null assertions and uses a broad mutable fixture. These weaken static evidence, but independent runtime checks and tsc passed. Existing large modules and boundary catches are not grounds for unrelated architecture work in this gate. |
| Scope / maintenance | Changes remain within draft reopening, saver access, translation, tests and evidence. No unrelated product capability or new infrastructure was introduced. |

Peer-report check: the inspected attempt-4 review explicitly includes both skill perspectives and all requested overfit/slop categories. No standalone current code-review report for f71588b5 was supplied or found in the owner or worker review directories. Its current coverage cannot be confirmed. That missing input is a NOTE, not a blocker; this direct pass does not rely on report coverage.

## Executor evidence and manual QA assessment

Read `task-18-fix4-before.txt`, `task-18-fix4-after.txt`, and `mutation-99321290.txt`. Reproduced the after-suite count and successful typecheck directly. The before transcript fails because no waiting line existed; later branches were not reached in that transcript.

Inspected the mutation JSON header, all 24 result ids/locations/verdicts through a structured text search, the first five full records, and empty survivors. It records 24 killed of 450 candidates, no exclusions. Only one selected mutant touches the saver (the flush boolean); none targets `openDraft`, `latest`, or the new timeout branch. The region list does not include `web/app.js` reopening. This sample is not evidence that the new race/error cases are mutation-covered. No fresh mutation campaign was run.

Read the historical `task-18-qa.txt` matrix and the first 100 lines of its JSON. Viewed the actual desktop completed-upload and mobile completed-upload PNGs. Those images show the completed rows and file lists without visible overlap in the displayed file section. They predate f71588b5 and cannot verify its new waiting/warning transition. No fresh browser, focus, accessibility, or layout run is claimed; the assignment prohibited browser tabs.

## Exact evidence gaps

- Full original conversation, a current standalone code-review report, and a dedicated notepad path were not supplied. The worker's `.omo/notepads` directory does not exist.
- No current screenshot of either new status line. Current dynamic evidence uses production functions with minimal DOM sinks and real isolated persistence, not a browser E2E.
- No full `test:all`, fresh mutation run, full contract suite, lint, private-baseline scan, or plan-wide E2E. This is the requested scoped gate, not merge or deployment approval.
- LSP reference lookup and diagnostics could not initialize: workspace TypeScript 7.0.2 provides no `tsserver.js`. Source reads and literal caller searches were used; the actual `bunx tsc --noEmit -p .` check passed.
- No JS eval, toolkit-status, todo, monitor, or bash-output tool is exposed in this child. Used the assignment's explicit report destination. Every verification process returned directly; there is no pending result.
- Adversarial scripts ran in memory; their outputs and reproduction steps are preserved here, not as separate authored script files, respecting the report-only write restriction.

## Checked artifact paths

Roots: owner `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`; worker `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-w3b`; candidate `$TMPDIR/verify-t18e` before cleanup.

- Owner `.omo/plans/agent-ux-ae654616.md`: intent/guardrails/verification and relevant todos and criteria.
- Owner `.omo/ulw-execute/brief-common.md` (complete).
- Owner `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-t18-attempt-4-gate-review.md` (complete).
- Owner `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-t11-t12-attempt-2-gate-review.md` (R1-R3 and skill-review sections searched).
- Candidate metadata and complete diff of `web/app.js`, `web/agents.js`, `web/agents.d.ts`, `web/i18n/agents.js`, `test/unit/agent-web.test.ts`, `test/unit/agent-web.guards.ts`.
- Candidate complete saver/requester functions and app reopen, save, navigation, creation and upload-runner functions; relevant callers and preview flow.
- Candidate `test/unit/settings-i18n-web.guards.ts:1-65`, `test/unit/agent-api.guards.ts:1-135`, and relevant app regression tests, including todo 12 real API/YAML tests.
- Candidate `.omo/evidence/agent-ux-ae654616/task-18-fix4-before.txt`, `task-18-fix4-after.txt`, `mutation-99321290.txt` (complete).
- Candidate `.omo/evidence/mutation/2026-11-05T122246.676Z-agent-web-seed99321290.json` (read/search scope stated above).
- Worker `.omo/evidence/agent-ux-ae654616/task-18-qa.txt`, `task-18-qa.json` (read scope stated above), `task-18-desktop-1440-created-done.png`, `task-18-mobile-390-created.png`.
- Owner and worker scoped review directory listings, and absent worker `.omo/notepads` lookup.

## Adversarial classes and cleanup

Stale state and cancel/resume: B1-B5 pass; rejected pending reopen loses data as B7. Hung transport: waiting/deadline/local fallback tested explicitly without elapsed-time guessing. Repeated interruptions/edits: close/reopen, cross-draft transitions, and 25 queued edits verified. Network failure: actual preview failure and draft-save rejection exercised. Malformed input/path handling: required API tests passed; this delta adds no new input parser. Prompt injection: not applicable to this async recovery change. Misleading success output: independently ran tests and persistence probes, inspected actual evidence, and did not accept mutation counts as race coverage. Dirty worktree: main's existing changes were left untouched; verification used the pinned detached checkout.

The disposable checkout was moved to macOS Trash and its stale worktree registration pruned:

```text
Removing worktrees/verify-t18e: gitdir file points to non-existent location
VERIFY_T18E_TRASHED_AND_PRUNED
```

Existing API fixture cleanup closed its isolated stores. No implementation/test file, production database/service, browser tab, branch, or commit was changed. This report is the only authored file.

## AdversarialVerify

```json
{
  "type": "AdversarialVerify",
  "goalId": "agent-ux-ae654616",
  "todoId": 18,
  "attempt": 5,
  "commit": "f71588b5e474a88ae7045bb45cb85ec379d291a8",
  "recommendation": "REJECT",
  "status": "needs-fix",
  "closedFindings": ["T18-B1", "T18-B2", "T18-B3", "T18-B4", "T18-B5", "T18-B6 held-save reproduction"],
  "blockers": [
    {
      "id": "T18-B7",
      "severity": "high",
      "violatedCriterion": "IS-6 / IS-26 / todo 11 failed-save input preservation",
      "observation": "Rejecting an outstanding autosave during reopen silently restores older text and file metadata; the next edit replaces the only retained newer local copy.",
      "evidencePointer": "web/app.js:4797-4814,4848-4855; web/agents.js:846-850,881-889; FAILED_PENDING_SAVE_REOPEN in this report",
      "requiredAction": "Preserve newer local content and show failure feedback when settlement includes a failed save; do not treat settlement as persistence success.",
      "introducedByReviewedCommit": false
    }
  ],
  "checks": {
    "unit": "566 pass, 0 fail, 4218 expectations, exit 0",
    "typecheck": "exit 0",
    "diffCheck": "exit 0",
    "identityAndPaths": "owen-ever author/committer; no Co-authored-by; no home absolute paths in 10 changed files",
    "cleanup": "verify-t18e trashed and registration pruned"
  },
  "report": ".omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-t18-attempt-5-gate-review.md"
}
```

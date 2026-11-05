# Todo 18 independent gate review, attempt 4

Date: 2026-11-05
Reviewer task: st_01a1ab9f
Reviewed commit: aca1cf23510f29767df459a26ed4fa128511221b
Branch: feat/agent-ux-ae654616-w3b
recommendation: REJECT

## Blockers

### T18-B5 - High: a delayed draft reopen replaces another editor and loses its unsaved text

- violatedCriterion: TODO-18-OWNERSHIP / cancellation and stale-state coverage in the common brief. The accepted T18-B1 outcome is that a screen replaced while an earlier operation is outstanding stays the active screen. The new reopen wait must preserve that ownership boundary too.
- evidencePointer: `web/app.js:4840-4844`, `web/app.js:5034-5039,5061`; independent `PENDING_REOPEN_THEN_EDIT_C` result below.
- Observation: start reopening draft A while its PUT is held, then open existing agent C and edit its role text. When A's saves complete, the old openDraft invocation calls showAgentView without checking whether the user moved away. It replaces C with A. C's unsaved role text is absent both from the editor and the stored C definition. Existing-agent edits are not autosaved, so this is actual input loss, not just a surprising navigation.
- Required outcome: a draft-open operation must own its navigation from the click, across settlement and GET. After another navigation or close, its completion must not replace the active editor or show its errors there. Preserve B4's save-before-read ordering. Add the held-save -> reopen A -> open/edit C -> release A regression, asserting that C and its unsaved text remain.

Deterministic reproduction used actual app functions, the real draft saver, and real isolated AgentApi persistence:

1. Persist A with valid source and first.txt metadata. Open A, pick first.txt, and hold its autosave PUT.
2. Pick second.txt and close the dialog, flushing A's newer state behind the held PUT.
3. From the list start actual openDraft(A). Verify no GET goes out before settlement.
4. Open an existing agent C through actual showAgentView, then commit body `UNSAVED C TEXT\n`. Verify C is the active editor.
5. Deliver A's first and second PUTs. Await the original openDraft invocation.
6. Inspect the editor and GET C's definition. The editor is A; neither location contains C's unsaved text.

Observed output:

```json
{"scenario":"PENDING_REOPEN_THEN_EDIT_C","expectedAgent":"534eec1d","actualAgent":null,"actualDraft":"aaaaaaaaaaaa","expectedBody":"UNSAVED C TEXT","actualBody":"ORIGINAL\n","pass":false}
```

The load guard inside showAgentView does not protect this: the obsolete invocation starts a *new* showAgentView after the wait, incrementing load and claiming the screen again.

### T18-B6 - Medium: reopening waits silently without a bound when a pending save never answers

- violatedCriterion: T18-REOPEN-LIVENESS, the assignment's explicit check: "can settle() hang forever if the gateway never answers ... is there a bound or visible state?" Also relevant to todo 11's usable draft recovery and failure feedback.
- evidencePointer: `web/app.js:4842`, `web/app.js:4866-4869`, `web/app.js:5185`, `web/agents.js:876-883`; independent `HUNG_REOPEN` result below.
- Observation: the list's load button invokes openDraft, which awaits settlement before producing any screen or status change. settle awaits the outstanding save promise without a deadline. agentApi supplies fetch no AbortSignal or application timeout. A request which neither resolves nor rejects therefore keeps reopening pending indefinitely. The earlier saving line belonged to the closed editor, not the draft list; it does not provide feedback here.
- Required outcome: make the pending reopen visible and recoverable, or bound the wait and show a useful failure while preserving the draft. Do not solve this by admitting the stale GET again or dropping queued saves. Exercise a nonsettling PUT explicitly, rather than only a rejecting PUT.

Observed output with A's first PUT held and its second state due:

```json
{"scenario":"HUNG_REOPEN","reopenResolved":false,"draftGETs":0,"visibleEffects":[],"remainingSchedulerTimers":0,"requestHasSignal":false,"saverPending":true,"view":"list"}
```

The probe observed the blocked state and then released both requests for cleanup. It did not wait an arbitrary duration and infer infinity. The absence of any application deadline, cancellation, or feedback follows from the inspected complete call chain. A rejected transport does settle; a transport that never answers is a different case.

## Original intent and user outcome

originalIntent: Operators should select files during agent creation, recover unfinished creation without losing text or file metadata, and see capabilities belonging to the current editor. Creating one agent must not consume another screen's files or replace that screen.

desiredOutcome: Files upload only after their owning agent is created; draft saves survive dialog transitions; reopening reads the latest pending state; disposable preview results cannot overwrite current permissions; waiting or failed recovery is understandable to the operator.

userOutcomeReview: B4 is fixed: all three pending-save variants now reopen with both file names and sizes, and a later body edit retains both. B1-B3 and the earlier draft/preview correctness regressions tested below remain fixed. However, delayed reopening now has a reproducible editor-ownership failure and no visible or bounded behavior for the explicitly requested hung-gateway case. These are the only blockers. Lane retention is a note, not a blocker.

Intent was reconstructed from the assignment, the plan's IS-6/IS-7/IS-24 rows and todos 11/12/18, the common brief, and prior gate artifacts. The full original conversation was not supplied.

## Independent verification

Created the requested detached checkout `$TMPDIR/verify-t18d` at aca1cf23, with node_modules linked to the main checkout's existing dependencies. Worker implementation remained read-only. Runtime: Bun 1.4.2.

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/agent-api.test.ts
bunx tsc --noEmit -p .
git diff aca1cf23^ aca1cf23 --check
```

| Check | Independently observed result |
| --- | --- |
| Required web/API/i18n suite | 565 pass, 0 fail, 4204 expectations, 32 files; exit 0 |
| TypeScript | No diagnostics; explicit exit 0 receipt |
| Scoped diff whitespace | Exit 0 |
| Author and committer | Both owen-ever; no Co-authored-by trailer |
| Home-absolute-path check | No matches in the four changed source/test files or twelve changed evidence files |

The first unit invocation used a background handle, but this child has no monitor/bash_output tool and received no completion receipt. The suite was run once more in the foreground solely to recover the complete outcome. Typecheck was repeated to obtain an explicit exit receipt. Neither was a retry of a known test failure.

### Behavioral regression results

The probes executed production app functions through the existing appFunctions seam, real controller factories with injected schedulers, and real AgentApi/AgentFileStore/Store/Hub fixtures. Only request delivery and scheduling were controlled. DOM sinks recorded effects; no browser tabs were used. Requests were routed to real isolated persistence, not merely copied into expected answers. Final probes completed on explicit signals, with process deadlines and no sleeps.

| Case | Result |
| --- | --- |
| B4: second quiet period pending | PASS. Reopen GET waits; final metadata is first.txt (5), second.txt (6); later body edit retains both. |
| B4: second quiet period expired behind PUT | PASS, same final metadata and ordering. |
| B4: second state explicitly flushed | PASS, same final metadata and ordering. |
| B2: another draft saves while A waits | PASS for persistence. A retains both files; B contains only B-only.txt (3). Existing original cross-draft tests also pass. This does not excuse B5's separate navigation defect. |
| B1: A creates while B becomes active | PASS. Real multipart upload sends only A-only.txt with bytes AAA to A's returned id. B stays active with B-only.txt and bytes BBBBB. No upload precedes successful creation. |
| B3: A preview held, B queued, close, open C | PASS. C remains ready with web disabled; A's response is ignored; B's request never dispatches; no preview timers remain. |
| Todo 11 R1: 25 expired edits behind a slow PUT | Final source LATEST 25, serialized. 26 PUTs, not the historical 2; this already documented semantic change remains, see note below. |
| Todo 11 R2: create with a due save | Two PUTs complete before POST. Created source is LATEST BEFORE CREATE; active draft list is empty. |
| Todo 11 R3: another editor creates first | Held and due saves both receive 409 draft_closed; another later PUT also receives 409. Current text remains, draftId becomes null, warning remains. |
| Todo 12 D1 | Obsolete preview answer is rejected after an edit; busy remains until the current answer; final fields match current text. |
| Todo 12 D2 | Rejected current preview gives failed/null fields/idle, not stale permissions presented as ready. |
| Earlier todo 12 YAML cases | Raw YAML edit, anchored draft reopening, merge-key override clearing, and flow-style defaults agree with real server fields. Where saved, complete preview fields equal the actual save response. |

Selected output:

```json
{"scenario":"R1_REAL_API","puts":26,"final":"LATEST 25","serialized":true,"pass":true}
{"scenario":"R2_REAL_API","putsBeforePost":2,"drafts":[],"sourceKept":true,"pass":true}
{"scenario":"R3_REAL_API","statuses":[409,409,409],"draftId":null,"text":"DUE SECOND EDITOR TEXT\n","status":"This draft was already created or discarded, so it is no longer saved. Your text stays here.","pass":true}
{"scenario":"B3_REAL_API","requests":1,"web":false,"status":"ready","pending":false,"pass":true}
{"scenario":"D1_REAL_API","obsoleteAnswerIgnored":true,"currentWeb":false,"pending":false,"pass":true}
{"scenario":"D2_REAL_APP","status":"failed","fields":null,"pending":false,"pass":true}
{"scenario":"TODO12_YAML","rawEdit":true,"anchoredReopen":true,"mergeKeyClear":true,"flowDefaults":true,"pass":true}
```

## Lane retention judgment

`web/agents.js:830-839` keeps one lane per touched draft id for the lifetime of the page. An independent probe constructed the real factory while temporarily intercepting Map construction, then restored native Map immediately. After settling 128 distinct drafts with large source and File-bearing states, all 128 lanes remained, but every latest/inflight/handle was null and every due array was empty:

```json
{"scenario":"LANE_RETENTION","lanes":128,"retainedStates":0,"retainedFileObjects":0,"pending":false}
```

This is O(distinct draft ids) retained small objects/keys, and flush/pending/idle scan those lanes. It is not retention of completed file contents or editor payloads. No stated page-lifetime budget or demonstrated operational memory failure makes this a blocker. The comment's "handful" is an assumption rather than a cap. The mutation note explicitly says pruning was removed after a housekeeping mutant survived; removing behavior to reduce the candidate set is not independent evidence of lifecycle correctness. Resource retention should be described accurately, not claimed equivalent in memory cost. No heap-profiler measurement is claimed.

R1 note: the 26-PUT behavior predates aca1cf23 and was already documented by attempt 3. Current final state remains correct. This review does not claim that historical coalescing counts were restored.

## Direct programming and remove-ai-slops pass

Loaded both skills and programming's TypeScript/JavaScript reference from `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/`. Applied them directly to the complete four-file source/test diff and the surrounding persistence, navigation, preview, and creation paths. The explicit report-only instruction overrides editing/refactoring workflows in those skills.

| Criterion | Direct assessment |
| --- | --- |
| Excessive/useless tests | The new three-branch B4 regression covers a real read-after-write defect and drains its writes. It is useful, although its long narrative title and single large test make failures harder to localize. Existing factory mega-tests leave some fake requests unresolved; they are not quiescence evidence. |
| Deletion-only tests / requested-removal pins | No new test merely certifies removal of lane pruning. Older source-absence assertions remain and are not relied upon for approval. |
| Tautology / false confidence | New B4 test uses a store that changes only on delivered PUT and tests actual openDraft, improving on the old test that fabricated current reopened metadata from its own last request. Independent real persistence reproduces its successful outcome. It does not cover user navigation during the wait or a nonsettling transport. |
| Implementation mirroring | The no-GET-before-settle assertion pins ordering but is backed by independent final metadata assertions. Existing factory-name/exact-call source pins are wiring checks, not proof of ownership. |
| Mutation-driven tests | Added initial-preview-state, filename-class, and savedName assertions exercise observable contracts. They are not deletion-only checks. The filename comment mentions NUL although the added array has no NUL case; do not claim that addition covers it. |
| Prose pins | No new natural-language prompt pin. Older status-sentence pins remain maintenance notes; no approval rests on their exact wording. |
| Production extraction/parsing/normalization | No new helper layer, parser, normalization or dependency in this delta. Reusing settle is appropriate for B4, but using it without navigation ownership and visible wait handling creates the two failures above. |
| Async correctness | Per-id serialization and preview ownership pass. Reopen has no ownership check across its awaits and no application wait bound. Consuming a rejected save promise is not equivalent to resolving a nonsettling one. |
| Type and module discipline | Existing large modules and casts/non-null assertions in test scaffolding remain. They are maintenance notes, not a demand for unrelated architectural refactoring. |
| Scope | Extra guard assertions cover existing upload behavior outside B4; small test-only expansion. Pruning removal changes resource cost and is assessed separately, not treated as proof that the mutation problem was solved behaviorally. |

Peer-report coverage: the inspected attempt-3 gate explicitly covers both skills and the requested overfit/slop categories. No standalone current code-review artifact for aca1cf23 was supplied or found in either scoped reviews directory. Current peer-report coverage cannot be confirmed; the direct pass above was performed regardless. This missing input is a NOTE, not a product blocker.

## Artifact assessment and evidence gaps

Read executor fix3 before/after transcripts. The new test's recorded failure before the fix is an early GET (2 instead of 1), consistent with B4; current tests and independent persistence reproduce its repaired outcome. Read the mutation note, checked all nine JSONs' sample/survivor records, and read the final seed630393425 JSON completely. The final sample is 24 killed of 450 candidates with no survivors/exclusions; four earlier samples have recorded survivors followed by clean records. No fresh mutation campaign was run. These samples do not cover openDraft's navigation wait.

Read the historical task-18 QA transcript and the first 60 lines of its JSON. Viewed the actual desktop completed-upload and mobile created screenshots. They show usable completed rows without overlap in the file section, but predate this fix and cannot establish the current asynchronous transitions. No browser tab was opened or attached to.

Exact gaps and limitations:

1. Full original conversation, current standalone peer code-review report, and dedicated notepad were not supplied. Worker `.omo/notepads` does not exist.
2. No fresh browser, keyboard/focus, assistive-technology, or heap-profiler run. The user prohibited browser tabs. Dynamic findings use real app functions and persistence with minimal DOM sinks, not full browser E2E.
3. No full test:all, lint, private-baseline scan, fresh mutation run, HTTP contract suite, or plan-wide E2E. This is the requested scoped gate, not merge/deployment approval.
4. LSP reference lookup failed because workspace TypeScript 7.0.2 provides no tsserver.js. Direct source reads and literal caller search were used; independent tsc passed.
5. No JS eval/toolkit-status, todo, monitor, or bash_output tool is exposed. Used the assignment's exact report destination rather than guessing currentAttemptDir. Background-result recovery is disclosed above.
6. First navigation probe created C directly through AgentFileStore without creating its conversation, so showAgentView could not load it. That harness assertion failure is not a product finding. The corrected probe creates C through the real POST endpoint; its confirmed data-loss result is B5. Fixtures closed through their finally blocks in both cases.

## Checked artifact paths

Roots: owner `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`; worker `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-w3b`; pinned checkout `$TMPDIR/verify-t18d` during validation.

- Owner `.omo/plans/agent-ux-ae654616.md`: intent, verification, relevant todos and success table.
- Owner `.omo/ulw-execute/brief-common.md`.
- Owner reviews `agent-ux-ae654616-t18-attempt-3-gate-review.md` (complete) and `agent-ux-ae654616-t11-t12-attempt-2-gate-review.md` (reproduction/criteria/skill sections searched).
- Candidate commit metadata, complete diff for `web/app.js`, `web/agents.js`, `test/unit/agent-web.test.ts`, `test/unit/agent-web.guards.ts`.
- Complete controller factories, app draft/navigation/create functions, relevant preview/upload callers, and `src/agent/api.ts:312-330`.
- `test/unit/settings-i18n-web.guards.ts:1-32` and `test/unit/agent-api.guards.ts:1-125` fixture seams.
- Pinned `.omo/evidence/agent-ux-ae654616/task-18-fix3-before.txt`, `task-18-fix3-after.txt`, `mutation-2003835063.txt`, `task-18-qa.txt`.
- Pinned `.omo/evidence/mutation/2026-11-05T120811.686Z-agent-web-seed2003835063.json`, `2026-11-05T120857.056Z-agent-web-seed2003835063.json`, `2026-11-05T120858.790Z-agent-web-seed1441147002.json`, `2026-11-05T120923.456Z-agent-web-seed1441147002.json`, `2026-11-05T120925.215Z-agent-web-seed308709225.json`, `2026-11-05T120954.118Z-agent-web-seed308709225.json`, `2026-11-05T120955.800Z-agent-web-seed293920913.json`, `2026-11-05T121020.997Z-agent-web-seed293920913.json`, `2026-11-05T121022.709Z-agent-web-seed630393425.json` (scope of reads stated above).
- Worker `.omo/evidence/agent-ux-ae654616/task-18-qa.json` (first 60 lines), `task-18-desktop-1440-created-done.png`, `task-18-mobile-390-created.png`.

## Adversarial coverage and cleanup

Stale state/cancel-resume: actual view transitions with held writes; B5 reproduced. Hung transport: B6 reproduced conditionally without sleeps. Repeated edits: R1, B4 variants, and cross-draft persistence. Network refusal: preview rejection and real draft_closed responses. Malformed/path boundaries: required API units and inspected upload guards; no new parsing boundary was introduced. Prompt injection: not applicable to this async-controller delta. Misleading success claims: checked concrete tests, mutation records and screenshots rather than treating counts as approval. Dirty worktree: all checks used the detached candidate, not the main checkout's pre-existing changes.

Before cleanup, the verification checkout had only the requested untracked node_modules symlink; worker tracked status was clean. The checkout was moved to macOS Trash and its stale registration pruned:

```text
Removing worktrees/verify-t18d: gitdir file points to non-existent location
VERIFY_T18D_TRASHED_AND_PRUNED
```

No implementation or test files were edited. This report is the only authored file. No production database, service, browser tab, branch or commit was changed.

## AdversarialVerify

```json
{
  "type": "AdversarialVerify",
  "goalId": "agent-ux-ae654616",
  "todoId": 18,
  "attempt": 4,
  "commit": "aca1cf23510f29767df459a26ed4fa128511221b",
  "recommendation": "REJECT",
  "status": "needs-fix",
  "closedFindings": ["T18-B1", "T18-B2 original cross-draft variants", "T18-B3", "T18-B4"],
  "blockers": [
    {
      "id": "T18-B5",
      "severity": "high",
      "violatedCriterion": "TODO-18-OWNERSHIP / cancellation and stale-state coverage",
      "observation": "A pending reopen of A completes after the user opens and edits C, replacing C and losing its unsaved text.",
      "evidencePointer": "web/app.js:4840-4844,5034-5039,5061; PENDING_REOPEN_THEN_EDIT_C in this report",
      "requiredAction": "Keep navigation ownership across settlement and GET; stale reopen completion must leave the current editor untouched."
    },
    {
      "id": "T18-B6",
      "severity": "medium",
      "violatedCriterion": "T18-REOPEN-LIVENESS / explicit hung-gateway review",
      "observation": "A nonsettling autosave blocks draft reopening with no loading state, application deadline or cancellation.",
      "evidencePointer": "web/app.js:4842,4869,5185; web/agents.js:876-883; HUNG_REOPEN in this report",
      "requiredAction": "Provide visible, recoverable waiting or a bounded failure without restoring stale reads or dropping saves."
    }
  ],
  "checks": {
    "unit": "565 pass, 0 fail, 4204 expectations, exit 0",
    "typecheck": "exit 0",
    "diffCheck": "exit 0",
    "cleanup": "verify-t18d trashed and registration pruned"
  },
  "notes": ["Settled lanes retain small per-id objects but no completed editor/File payloads; no demonstrated memory-budget failure.", "R1 retains attempt 3 semantics: 26 ordered PUTs, correct latest state, not historical 2-PUT coalescing."]
}
```

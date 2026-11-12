# Todo 18 attempt 2 and modifiedAt contract-fix gate review

Date: 2026-11-05
Reviewer task: st_01a1ab79
Reviewed head: 178389a97d636d6a2e854c5588e9c5c873fc0d9b
Reviewed commits: 93133fcbe6244d6248639485159d16bc92e79331, 178389a97d636d6a2e854c5588e9c5c873fc0d9b
recommendation: REJECT todo 18; APPROVE the contract fix.

## Blockers

### T18-B3 - High: stopped preview work survives and replaces another agent's permissions

- violatedCriterion: IS-24 / todo 12, the capability box must describe the current editor's settings. This is a regression in the shared controller changed by todo 18, not an unrelated request to redesign preview.
- evidencePointer: `web/agents.js:839-841,871-888`; `web/app.js:4691,4765-4779,5013,5028`; independent `STOP_REPLAYS_OTHER_DRAFT_PREVIEW` reproduction below.
- Observation: a preview queued by `flush()` survives `stop()`. After opening agent C, that obsolete request starts with C's current view generation, so its response is accepted. C has web disabled, but the settled, non-busy capability box displays draft B's web-enabled permissions.
- Required action: make cancellation discard obsolete preview work, including flushed work, without losing drafts that must be persisted on close. Test the actual shared controller with rapid view changes, a held first response, a flushed second preview and an existing third editor with different permissions.

Independent deterministic reproduction used the real API fixture and production `showAgentView`, `closeAgents`, `requestPreview`, `resetPreview`, `refreshCapabilities`, `renderCapabilities` and `createDraftAutosave`. API responses came from `AgentApi.handle`, not invented permission answers. Only response delivery and the timer scheduler were controlled; DOM nodes were minimal sinks.

1. Open valid draft A with web disabled. Its immediate preview reaches the real API; hold delivery of the response.
2. Open valid draft B with web enabled. `showAgentView` touches and flushes its preview behind A's request.
3. Close the dialog, reopen existing agent C with web disabled. Both close and show call `capabilityPreview.stop()`. C's real detail response initializes its box correctly with web disabled.
4. Release A. Its response is correctly discarded, but the controller now sends B from the newly added `flushed` array.
5. Release B's real response. The real renderer now presents B's fields as C's ready, idle box. No further request remains to correct it.

Observed output:

```json
{"scenario":"STOP_REPLAYS_OTHER_DRAFT_PREVIEW","activeEditor":"C","savedName":"C","savedWeb":false,"previewStatus":"ready","previewName":"B","previewWeb":true,"canWeb":true,"busy":"false","requests":[{"name":"A","web":false},{"name":"B","web":true}],"controllerPending":false}
```

The probe independently read C's real detail again and asserted `fields.tools.web === false`, while the actual preview fields and capability classification said true. It also asserted no scheduled timer remained. This is a persistent incorrect capability display, not merely a momentary busy state.

Root cause: `stop()` clears `handle`, `latest` and `queued`, but never clears `flushed`. `send()` prioritizes that array when the first request settles. `requestPreview()` captures `agentView.load` when the deferred request starts, rather than when B was queued; the normal obsolete-response check therefore cannot identify it as B's old work. The new array and dispatch priority are in commit 93133fcb. The caller at `web/app.js:4691` shares this controller with draft autosave.

### T18-B2 - Medium, still open in a timer-expired variant: closing can lose selected-file metadata

- violatedCriterion: TODO-18-DRAFT / IS-6. Todo 18 explicitly retains selected file names and sizes in drafts; IS-6 requires creation work to survive closing and reopening.
- evidencePointer: `web/agents.js:853-858,865-872`; `web/app.js:5012,5027,5525`; independent `B2_TIMER_EXPIRED_BEFORE_CLOSE` reproduction below.
- Observation: if the second selection's debounce expires while A's first PUT is held, closing cannot flush the already-queued state. Opening and editing B overwrites it. Reopening A remembers only the first file, omitting the second selected file.
- Required action: preserve the original draft's deferred state when closing, whether it still has a timer or is already queued behind a request. Add the timer-expired variant to the real-controller regression with different draft IDs and file names.

Independent reproduction used real `saveDraft`, `showAgentView`, `closeAgents`, `queueNewAgentFiles` and `createDraftAutosave`. The transport recorded actual serialized draft requests and held their completion. Its persisted-map model stored each delivered body unchanged. The scheduler was injected; no sleep or time-based race was used.

1. Open A, select `first.txt` (5 bytes), fire its debounce and hold the PUT.
2. Select `second.txt` (6 bytes), then fire its debounce while the first PUT is still pending. This leaves `queued=true`, `latest=A-with-both-files`, `handle=null`.
3. Close A and open B. `flush()` returns false because `handle` is null.
4. Select `B-only.txt` (3 bytes). `touch(B)` replaces `latest` and clears `queued`.
5. Settle A's first PUT, then fire and settle B's debounce. Reopen A from its last persisted payload.

Observed actual request/persistence output:

```json
{"scenario":"B2_TIMER_EXPIRED_BEFORE_CLOSE","puts":[{"screen":"A","files":[{"name":"first.txt","size":5}]},{"screen":"B","files":[{"name":"B-only.txt","size":3}]}],"persisted":[{"screen":"A","files":[{"name":"first.txt","size":5}]},{"screen":"B","files":[{"name":"B-only.txt","size":3}]}],"pending":false}
{"scenario":"REOPEN_A","timerExpired":true,"draftFiles":[{"name":"first.txt","size":5}],"pendingUploads":[]}
```

Expected A metadata includes both `first.txt` and `second.txt`. No PUT containing the second file was sent. The queue is drained, so this is not an assertion taken before eventual saving.

The original close-before-debounce variant now passes independently:

```json
{"scenario":"B2_ORIGINAL_CLOSE_BEFORE_TIMER","puts":[{"screen":"A","files":[{"name":"first.txt","size":5}]},{"screen":"A","files":[{"name":"first.txt","size":5},{"name":"second.txt","size":6}]},{"screen":"B","files":[{"name":"B-only.txt","size":3}]}],"persisted":[{"screen":"A","files":[{"name":"first.txt","size":5},{"name":"second.txt","size":6}]},{"screen":"B","files":[{"name":"B-only.txt","size":3}]}],"pending":false}
```

That passing branch is exactly the branch emphasized by the new regression. It does not establish the timer-expired branch.

## Original intent and user outcome

originalIntent: Operators should select files during agent creation, have only those files uploaded to the successfully created agent, retain recoverable metadata-only drafts across interruptions, and keep accurate current-setting capability information. The contract repair should recognize the intentional modification timestamp without weakening existing lifecycle checks.

desiredOutcome: Separate creations and drafts cannot consume or overwrite each other's work. Creation refusal sends no files and allows retry. Creation success feeds the captured files into the new agent's sequential uploader. Closed screens cannot later replace another editor's state. The API contract completes its entire existing lifecycle with validated modifiedAt metadata.

userOutcomeReview: Capturing pending uploads on editor state fixes the reproduced cross-agent file leak. Ordinary creation, retry, draft discard during a pending create and the original deferred-draft case pass independent probes. The broader draft interruption guarantee still fails after debounce expiry, and the controller change introduces incorrect capability information in another editor. The contract fix is sound within its requested scope and passes the required real HTTP lifecycle to completion.

The source of intent is the explicit assignment, the owner's plan and common brief, and both supplied prior reports. No full original conversation transcript was supplied. No alternative architecture or hypothetical future behavior is required by this verdict.

## Required verification

Created `$TMPDIR/verify-t18b` as the requested detached worktree at 178389a9 and linked its node_modules to the main checkout's existing dependencies. Worker files remained read-only. Bun reported version 1.4.2.

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/agent-api.test.ts test/unit/tour-web.test.ts
bunx tsc --noEmit -p .
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test test/contract/agent-api.contract.test.ts test/contract/agent-session.contract.test.ts test/contract/agent-control-native.contract.test.ts
```

| Check | Independently observed result |
| --- | --- |
| Web/API/i18n/tour units | 559 pass, 0 fail, 4116 expectations, 32 files, exit 0 |
| TypeScript | No diagnostics emitted, exit 0 |
| Required agent contracts | 28 pass, 0 fail, 237 expectations, 3 files, exit 0 |
| Scoped diff whitespace | `git diff 93133fcb^ 178389a9 --check`, exit 0 |

The first contract invocation was started in the background as required by session instructions. This exposed tool surface has no bash_output or monitor, and no completion receipt arrived. A single process inspection established that the command was no longer active. A foreground invocation then recovered the complete 28-pass result above in 5 seconds. The initial handle's complete outcome is not claimed. This repeat addressed missing execution evidence, not a failed test or retry-to-green.

One LSP reference lookup failed to initialize because the workspace's TypeScript 7.0.2 has no tsserver.js. Literal caller search then identified both production controller instances. The successful tsc result is independent of this unavailable language-server feature.

## Independent scenario matrix

| Scenario | Result |
| --- | --- |
| T18-B1: A POST held, close/reopen B, A completes | CLOSED. Real save/view/queue/runner functions send A-only.txt with content AAA to created-a; B retains B-only.txt with content BBBBB and stays the open editor. |
| Two create requests pending together | PASS. Both POSTs were held. A completed while B was pending, then B completed. The two uploader queues contain only their own done rows and destinations; no upload occurred before the matching successful create response. |
| Original T18-B2 close before debounce | PASS independently, including persisted names/sizes and reopen with no File objects. |
| T18-B2 debounce expires before close | FAIL as detailed above. |
| Discard draft while create is pending | The real discardDraft sends DELETE for A's draft. Its already-submitted create later uploads only captured A-only.txt; the open new screen B and its queue remain untouched. This verifies ownership, not cancellation: no per-file queued-removal or create-cancel control exists in the inspected workflow, and no such new control is required here. |
| Create failure then retry | PASS. Rejected POST leaves A's queued file and sends no upload. After selecting a second file, retry uploads A-only.txt and A-second.txt in order to created-a, leaving its editor open. |
| Shared controller cancellation across A/B/C | FAIL: B's stopped preview replaces C's real disabled-web state, T18-B3. |
| Existing regression suite | PASS, including per-agent upload switching, create refusal, partial upload/retry helper behavior, API path guards and preview D1/D2 tests. Passing narrower tests do not cover the two failing sequences above. |
| Contract modifiedAt repair | PASS; T12-E1 closed for the scoped contract fix. |

Create ownership probe output, abbreviated only to omit random draft IDs:

```json
{"scenario":"B1_TWO_PENDING_CREATES","sent":[{"path":"/api/agents/created-a/source","name":"A-only.txt","content":"AAA"},{"path":"/api/agents/created-b/source","name":"B-only.txt","content":"BBBBB"}],"open":true,"editor":"created-b","queues":[{"id":"created-a","files":[{"name":"A-only.txt","status":"done"}]},{"id":"created-b","files":[{"name":"B-only.txt","status":"done"}]}]}
{"scenario":"CREATE_FAILURE_RETRY","sent":[{"path":"/api/agents/created-a/source","name":"A-only.txt","content":"AAA"},{"path":"/api/agents/created-a/source","name":"A-second.txt","content":"A second"}],"open":true,"editor":"created-a"}
```

Probes were one-off bounded commands, not authored files. They executed pinned production function bodies through the repository's existing appFunctions seam. Their completion signals were explicit transport promises, controller promises and upload-runner completion, not sleeps. Minimal DOM sinks mean these are behavioral/integration probes, not new browser E2E claims.

## Contract change review

Inspected the complete change and surrounding lifecycle in `test/contract/agent-api.contract.test.ts:90-134`.

- The prior path/type/size/area assertions remain with the same values, now matched against the selected source row.
- Exact keys are checked, so switching from toContainEqual to toMatchObject does not silently permit arbitrary extra row fields.
- modifiedAt must be a string, round-trip as canonical ISO, and lie within the upload-to-now range with one-second endpoint tolerance. A directory's timestamp must be null.
- Clone identity, conversation identity, names, list shape, engine close, archive, visibility, restore and emitted-event checks remain. The contract now reaches all of them.
- No production timestamp was removed and no test was skipped or weakened to accept arbitrary timestamp content.

The timestamp is checked against a bounded real-time interval rather than exact filesystem stat equality. This is adequate for the requested repair, but not proof against every implementation that returns a plausible current instant. The non-null assertions and repeated Date parsing are maintenance notes, not reasons to reject the contract fix.

T12-E1 is closed. This does not approve todo 12's current overall behavior: T18-B3 is a new, separately reproduced regression caused by the shared-controller change.

## Direct programming and remove-ai-slops pass

Read the installed `programming/SKILL.md`, its `references/typescript/README.md`, and `remove-ai-slops/SKILL.md` under `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/`. Applied their criteria directly to the full scoped code diff, surrounding production paths and tests. The explicit report-only assignment overrides their cleanup/refactoring workflows.

| Criterion | Direct assessment |
| --- | --- |
| Excessive or useless tests | The two new lifecycle tests have useful controlled asynchronous behavior. Long titles/comments and repeated fixture setup add reading cost, but each targets a real failure. The extra duplicate `wire[6].resolve()` near the end of the extended guard has no additional effect and provides no coverage. |
| Deletion-only / requested-removal tests | `agent-web.test.ts:1304` asserts the old global variable spelling is absent. This certifies removal, not draft durability. It was not accepted as outcome evidence. |
| Implementation-mirroring | Source-text checks at `agent-web.test.ts:283,1147` pin the chosen state expression. B2's test ends with another exact-call pin at :1305. These pass despite the reproduced timer-expired loss. |
| Tautological / false-confidence tests | Actual independent File names, destinations and deferred promises make the behavioral assertions substantive. However, the recorded before-run B1/B2 tests fail first on absent new pendingUploads properties, before demonstrating the old wrong-upload or overwritten-metadata outcome. Those failures alone are not a clean behavioral red/green proof; the prior independent repros supply the old evidence. |
| Prose pins | The mutation additions pin the localized folder/size labels in the guard. This adds wording coupling to a file-area test. It is a note, not an additional product blocker. |
| Unnecessary extraction/parsing/normalization | No new parser, normalizer, dependency or production helper framework. Editor-state ownership is directly relevant to B1/B2. The new flushed queue is load-bearing behavior, but its flush/stop semantics are incomplete and affect both production callers. |
| Async correctness and shared seams | Read both draftAutosave and capabilityPreview callers. The controller mishandles already-queued close work and fails to cancel flushed work; these are the two concrete blockers. Error handling otherwise follows the existing patterns. |
| Type discipline and module size | New tests retain casts and non-null assertions; the dynamic editor property remains outside a stronger state model. Existing large modules remain large. These are maintenance observations, not grounds to demand an unrelated refactor. |
| Scope drift | Two sampled file-row mutation survivors caused additions to older area/archive guards, outside the ownership fix. No unrelated production feature or operational change was added. |

The supplied prior todo-18/todos-14-17 and todo-12-attempt-5 gate reports explicitly cover both skills and the overfit/slop categories. No separate current code-review report for 93133fcb/178389a9 was supplied or found in the scoped review directories/search. Current peer-report coverage therefore cannot be confirmed; the direct pass above does not pretend such a report exists.

Read the mutation note and inspected the referenced initial survivors plus every final replay result. Seed 436458976 sampled 24 of 437 candidates, first killed 22 and then killed all 24 after two guard additions. No exclusions were recorded. That sample contains no proof of the two shared-controller lifecycle sequences found here. No fresh mutation campaign was run.

## Evidence and visual review

The retained `task-18-qa.txt` and the inspected beginning of its JSON report describe ordinary creation, refusal, retry, names/sizes-only drafts and desktop/mobile presentation. The before/after fix evidence accurately records a green broad suite, independently reproduced here. Its assertion that a draft never loses its last picked names is contradicted by T18-B2's timer-expired case.

Viewed the actual worker PNGs `task-18-desktop-1440-created-done.png` and `task-18-mobile-390-created.png`. Desktop shows three completed uploads and their source rows; mobile shows the picker, completed row and file actions without a blank or overlapping file section. These captures predate this fix and are historical layout evidence only. No browser tab was opened, attached to, navigated or closed.

The executor's `task-17-contract-modifiedAt.txt` also discloses four failures in a broader, different contract sweep: three request-rules tests lacking an explicit candidate and one compaction writer-lock failure. I did not reproduce or investigate those out-of-scope failures. They do not invalidate the independently green three-file command requested here, but this review does not establish a green plan-wide contract suite.

## Provenance, checked artifacts and exact gaps

Path roots:
- owner: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`
- worker: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-w3b`
- pinned: `$TMPDIR/verify-t18b` before cleanup

Checked inputs:
- Owner `.omo/plans/agent-ux-ae654616.md`: intent, scope, IS rows, guardrails, verification, todos 16-18 and relevant success-row search.
- Owner `.omo/ulw-execute/brief-common.md`.
- Owner reviews `agent-ux-ae654616-t18-t14-17-attempt-2-gate-review.md` and `agent-ux-ae654616-task-12-attempt-5-gate-review.md` in `.omo/evidence/agent-ux-ae654616/reviews/`.
- Both target commit metadata, complete five-file code/test diff, eleven-path changed-file inventory and scoped whitespace/privacy checks.
- Pinned production `web/app.js` save/draft/view/preview/upload paths and `web/agents.js` full autosave controller.
- Pinned tests `test/unit/agent-web.test.ts`, `test/unit/agent-web.guards.ts` changed hunks and relevant fixtures; `test/unit/settings-i18n-web.guards.ts` appFunctions seam; `test/unit/agent-api.guards.ts` real API fixture; `test/contract/agent-api.contract.test.ts` lifecycle; `test/contract/agent-control-native.contract.test.ts`.
- Pinned `.omo/evidence/agent-ux-ae654616/task-18-fix-before.txt`, `task-18-fix-after.txt`, `task-17-contract-modifiedAt.txt`, `mutation-436458976.txt`, `task-18-qa.txt`.
- Pinned `.omo/evidence/mutation/2026-11-05T112333.910Z-agent-web-seed436458976.json` survivor/metadata records and complete `2026-11-05T112415.566Z-agent-web-seed436458976.json`.
- Worker `.omo/evidence/agent-ux-ae654616/task-18-qa.json` initial scenario records and the two PNGs named above.

Exact evidence gaps:
1. No full original transcript, current standalone peer code-review report or dedicated notepad was supplied. Worker `.omo/notepads` is absent; scoped filename search found no current task notepad/code-review artifact.
2. No fresh browser or assistive-technology run was performed, as browser tabs are prohibited. Retained screenshots do not prove current asynchronous behavior.
3. No final test:all, private-baseline security scan, lint run, fresh mutation campaign or plan-wide E2E was performed. This is a scoped gate, not merge or deployment approval.
4. The first background contract execution's complete output/exit status was unavailable. The independently observed complete repeat is explicitly identified above.
5. No JS eval/toolkit-status, todo or monitor tool is exposed in this child. The latest explicit report destination overrides the generic attempt-directory discovery instruction.
6. LSP initialization failed as reported; no successful LSP result is claimed. tsc passed.
7. Only the specified relevant portions of historical QA JSON and initial mutation metadata were inspected. Their success prose was not substituted for current execution.

## Adversarial classes

| Class | Result |
| --- | --- |
| Stale state | B1 closes; B2 timer-expired metadata loss and B3 stale preview independently reproduced. |
| Cancel/resume and repeated interruptions | Close/reopen during POST, discard draft, two pending creations, deferred autosave and three preview generations exercised. No nonexistent upload-cancel semantics assumed. |
| Malformed input / request failure | Required guards pass; independent rejected-create and retry preserve the queue and send no premature files. |
| Prompt injection | No new model/prompt execution in this delta. No fresh hostile-filename browser probe claimed; required API path/input guards ran. |
| Dirty worktree | Tests ran only in pinned detached checkout; worker remained read-only. |
| Hung/flaky commands | Probes had 30-second process deadlines and explicit scheduler/response signals. No sleeps or test retry-to-green. Background evidence limitation disclosed. |
| Misleading success output | Reproduced suite results, distinguished historical captures and sampled mutations, and rejected universal ownership claims disproved by direct probes. |

## Hygiene and cleanup

Both commits have author and committer `owen-ever <215776236+owen-ever@users.noreply.github.com>`. Literal scoped checks found zero Co-authored-by trailers, zero added home-absolute-path lines and zero commit-message home paths. `git diff --check` is clean. This does not replace the private-baseline security gate.

Before cleanup the pinned checkout showed only `?? node_modules`. Moved it to macOS Trash with `/usr/bin/trash`, then pruned its stale worktree registration:

```text
Removing worktrees/verify-t18b: gitdir file points to non-existent location
VERIFY_T18B_TRASHED_AND_PRUNED
```

The observed contract fixtures reported gateway/RPC/socket cleanup. The real API probe fixture closed its isolated store and removed its temporary home through its existing finally block. No production database/service, browser tab, branch or commit was changed. No implementation or test edits were made. This report is the only authored artifact.

## AdversarialVerify

```json
[
  {
    "type": "AdversarialVerify",
    "goalId": "agent-ux-ae654616",
    "todo": 18,
    "attempt": 2,
    "reviewedHead": "178389a9",
    "recommendation": "REJECT",
    "verdict": "needs-fix",
    "closedFindings": ["T18-B1"],
    "blockers": [
      {
        "id": "T18-B3",
        "severity": "high",
        "violatedCriterion": "IS-24 / todo 12 current-settings capability preview",
        "observation": "A flushed preview survives stop and permanently displays draft B's web-enabled permissions in agent C's web-disabled editor.",
        "evidencePointer": "web/agents.js:839-841,871-888; web/app.js:4765-4779; STOP_REPLAYS_OTHER_DRAFT_PREVIEW in this report"
      },
      {
        "id": "T18-B2",
        "severity": "medium",
        "violatedCriterion": "TODO-18-DRAFT / IS-6",
        "observation": "After A's second debounce expires behind its held PUT, close/reopen and a B edit discard A's second-file metadata.",
        "evidencePointer": "web/agents.js:853-858,865-872; web/app.js:5012; B2_TIMER_EXPIRED_BEFORE_CLOSE in this report"
      }
    ]
  },
  {
    "type": "AdversarialVerify",
    "goalId": "agent-ux-ae654616",
    "scope": "contract fix closing todo 12 attempt-5 T12-E1",
    "commit": "178389a9",
    "recommendation": "APPROVE",
    "verdict": "pass",
    "closedFindings": ["T12-E1"],
    "blockers": [],
    "evidencePointer": "test/contract/agent-api.contract.test.ts:93-134; required 28-pass contract run",
    "qualification": "Contract repair approved, not the current preview behavior; T18-B3 is a new shared-controller regression."
  }
]
```

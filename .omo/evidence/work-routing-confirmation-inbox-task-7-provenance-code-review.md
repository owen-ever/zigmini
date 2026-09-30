# Task7 partial correction - focused code review (ordinary-user provenance + harness cleanup)

Reviewer: omo-native-code-reviewer, task st_01a0f127, 2026-09-30. Read-only review.
Scope: parent's authorized partial Task7 correction. Not a Task7 completion or release review.

- codeQualityStatus: BLOCK
- recommendation: REQUEST_CHANGES

Report path: no JS-eval tool was available in this child, so `agentToolkit.status()` could not be read.
The only `.omo/evidence/ulw/` session present (`01a0d72f-...`) is not this parent session, so the
documented fallback `.omo/evidence/<goal>-code-review.md` was used.

## Evidence inspected (read directly, not taken from reports)

- `task-7/queued-steer-investigation/findings.md` (the original causal proof), read in full.
- `git diff` for src/hub.ts, src/store.ts, test/unit/hub.test.ts, test/unit/work.test.ts,
  test/contract/harness.ts, test/contract/harness-cleanup.contract.test.ts, test/fixtures/rpc-probe.ts.
- Untracked files: test/fixtures/owned-processes.py, the inbox-server.ts stop path, and the
  decision-routing.contract.test.ts late-queued scenario (lines 235-282, fixtureTurn at 35-39).
- Pinned runtime `~/.zigmini-gateway/omo/5.0.1/.../senpi/dist/core/agent-session.js:2825-2960`
  (prompt routing and dispositions) and `modes/rpc/connection-handler.js:907-925`.
- Logs: provenance-native-2.log (3 pass / 0 fail, trace includes `late-queued-input`
  priorRunCarried/explicitContinueCompleted), provenance-final-unit.log (265 pass / 0 fail, BUILD_PASS),
  user-settle-red.log (1 expected red failure at work.test.ts:739).
- provenance-final-contract.log is STILL RUNNING when this review was written: 63 lines, 0 `(fail)` so far,
  it reached `decision-routing.contract.test.ts`, and has no summary line. It is NOT counted as passed.

Skill-perspective check (`remove-ai-slops`, `programming`): skill loading was not available as a tool
in this child. Their documented criteria from the task prompt were applied manually (see MEDIUM/LOW).
No deletion-only, tautological, or constant-mirroring tests were found in the reviewed delta. The new
Hub tests assert behavior (consumption, completion, carry, no replay) through public events.

## CRITICAL

None.

## HIGH

### H1. Native-syntax user inputs that the model does run can never be consumed, so the conversation stays unfinished for good
`src/hub.ts:848-866` (prompt), `src/store.ts` `mainUserInput` / `mainConsumedSource`, `src/hub.ts:612-619` (settle), `src/hub.ts:909-912` (interrupt).

- `nativeCommand = body.startsWith("/") || body === "."` sends the input without the
  `ZGW_MAIN_INPUT` envelope and records `main.input` with no `input_id`/`wire_message`.
- `mainUserInput` only matches inputs that have `input_id` and exact `wire_message`. These inputs can
  never be marked consumed. Only the `disposition === "handled"` receipt (`main.input.handled`) takes one
  out of the turn.
- The pinned runtime shows `/skill:name ...` and `/template ...` get expanded into model text
  (agent-session.js "Expand skill commands ... and prompt templates") and return `started` or `queued`,
  not `handled`. An unknown `/...` text (for example a pasted Mac path such as `/Users/...`) is sent
  through as ordinary text. In every one of these cases the native user entry does not equal any stored
  wire text.
- What happens next: `mainConsumedSource` returns null (the turn has inputs but none are consumed), so
  `turn.started`/`turn.completed` are never emitted for that run. Every later completion carries the seq in
  `pending_input_seqs`, and `mainTurn` keeps carrying it with no end. `hasUnfinishedTurn` stays true, so
  `rotateSession` throws `turn_running` and `rotationReason` returns null. Size- and age-based rotation
  stop for the session, and it can grow until it overflows. `saveCursor` never runs again
  (`pendingInputs.length === 0` is never true). Every settle runs a full `get_entries` + `get_state`
  through `reconcileMainUsers`. The user has no way to clear this: `interrupt` returns early when
  `!rt.running`.
- Before this change the same inputs completed normally, because every user turn source completed on
  settle. The only native-command test (`hub.test.ts` "native commands keep their syntax ...") covers only
  `disposition: "handled"`.
- Legacy upgrade case, same root cause: a persisted in-flight user `main.input` written before this change
  has no `input_id` and gets stuck the same way after deploy (see M3).

Minimal correction (no runtime change, no replay):
1. For native-syntax inputs, treat the RPC receipt `disposition === "started"` as positive start/consumption
   evidence. The runtime only returns `started` when it started a run with that input. Call
   `consumeMainInput(input)` there, the same way `handled` already has a terminal event.
2. For `queued` native-syntax inputs, keep the current `user-input-queued` notice. Do not leave them
   carried with no end: give an explicit terminal path. Recommended: allow `interrupt` (or an explicit
   dismiss) on an idle conversation that has unconsumed carried inputs, completing with
   `completeTurn(conv, "interrupted")`. This never resends.
3. Add a Hub unit regression: `/skill:x` with receipt `{disposition:"started"}` → consumed → settle emits
   `turn.completed` without `pending_input_seqs`, and `rotateSession` succeeds afterwards. Add one for
   `queued` that proves an explicit user path clears it.

## MEDIUM

### M1. The consumed-user settle path skips the only in-session fallback that reconciles a pending work_update
`src/hub.ts:602-605`.
With `mainConsumedSource(conv)?.origin === "user"`, `reconcileWorkInput` is skipped completely. The red
test (user-settle-red.log → work.test.ts:719-745) correctly proves that user completion no longer
blocks on the history read. But the skip also means a work notification that was consumed in the same run,
without its live `message_end` custom event being seen, stays `rt.wake` + carried until a reconnect runs
recovery. While `rt.wake` is set, rotation (`rt.wake` guard) and later notifications are held back.
Minimal correction: complete the user turn first, as it does now, then still run
`reconcileWorkInput(wake.input, ...)` without blocking the completion (`void`, generation/session-guarded).

### M2. Harness evidence archive failure does not stop the root from being deleted
`test/contract/harness.ts` (stop, archive block, then `rmSync`).
When `ZGW_TEST_EVIDENCE_DIR` is set and `mkdirSync`/`cpSync` fails, the error is pushed but `rmSync(root)`
still runs when processes stopped. The sessions and fake-model log that were meant to be preserved are
deleted. Minimal correction: track `archived` and add it to the `rmSync` guard
(`ownedStopped && archived && ...`) when the env var is set. Related policy change:
harness-cleanup.contract.test.ts now asserts the root is REMOVED after an injected drain failure (it used to
assert retention). Without `ZGW_TEST_EVIDENCE_DIR`, only the in-memory `processLog()` survives a harness
failure. This is acceptable only if the contract scripts always set the env var. That was not verified in
this review.

### M3. No migration for persisted pre-envelope user inputs
`src/store.ts` `mainConsumedSource`. A turn made only of legacy user `main.input` rows (no `input_id`)
returns null forever (the same end state as H1). The legacy fallback applies only when `turn.inputs.length === 0`.
Minimal correction: fold this into the H1 terminal path. A legacy/unenveloped input must have a way to
reach interrupted/cleared state explicitly, never a resend.

### M4. The model and the session title see the machine envelope
`src/hub.ts:855-856`. Every ordinary user message now starts with `ZGW_MAIN_INPUT {"input_id":...}`. The
runtime default `sessionTitlePrompt` is the raw text, so native session titles and any model-facing echo
include the envelope. The design is acceptable (a unique exact wire identity is what findings.md
recommended), but set `sessionTitlePrompt` to the plain body, or confirm the title is unused.

## LOW

- L1. owned-processes.py macOS: a PID is found by `lsof`/`ps` and then registered with kqueue. Between the
  two steps the PID could be reused, so a reused PID could be signalled. The window is small and the root
  name prefix guard plus the cwd proof keep the risk low. The Linux pidfd branch opens the pidfd after the
  scan too, and it has NOT been executed (as the parent stated). Treat it as unverified.
- L2. `reconcileMainUsers` notice de-duplication scans `eventsAfter(conv, input.seq)` on every settle. This
  cost grows with history for long-carried inputs, which H1 makes permanent.
- L3. `recoverConversation` user branch (`src/hub.ts:1319-1343`): user turns now return before the
  auto-continue / interrupted-limit code, so that code is only reachable for turns without user inputs. The
  test was changed on purpose ("a legacy continuation with uncertain consumption is not dispatched again").
  This matches the no-replay policy but removes the old "cut off in omo too" automatic recovery. It is a
  deliberate behavior change the user should know about, not a hidden one.

## Verified as correct for this goal

- Ordinary-user provenance: a bootstrap or prior settle no longer completes an unconsumed user input
  (`settleMainTurn` requires `mainConsumedSource`). Unconsumed inputs are carried in `pending_input_seqs`.
  Consumption comes only from an exact `message_end`/history match of the unique wire, and is scoped by
  session path. Duplicate text and foreign-session echoes are rejected (hub.test.ts new tests). No `.` wake
  or payload resend exists in production. `.` is sent only when the user or the contract test types it
  (decision-routing.contract.test.ts:276-279, commented as explicit user continuation).
- Reconcile reads have a timeout and a generation/session/run guard. The double-completion race between
  the ACK-triggered and settle-triggered `reconcileMainUsers` is prevented by re-checking
  `mainInputConsumed` after the await.
- Contract late-queued scenario: it holds input through the real public input hook, waits for the
  `queued` disposition, carries the input in the prior completion, and asserts no further completion before
  the explicit `.`. `fixtureTurn` waits for the gateway `turn.completed` after the final. It is
  event-latched, with no fixed sleeps.
- The work.test.ts red test is deterministic: it holds an entries gate and makes a synchronous assertion
  before the gate is released.
- Cleanup ownership: only roots named `zgw-contract-`/`zgw-inbox-server-`, cwd-proven owners plus their
  descendants, the caller and parent PIDs excluded, exit subscriptions registered before signals, and a
  rescan after exit. Roots are deleted only after owned processes have stopped and pipes have drained. The
  inbox-server root is kept while its gateway is still live. The archive target is outside temp roots, and
  nothing in the worktree or evidence is deleted.

## Residual risks / assumptions

- provenance-final-contract.log had not finished. Its result must be read before any pass claim.
- Linux pidfd cleanup has not been executed.
- Native permission ID binding and atomic auto-wake remain open runtime-level blockers (unchanged, out of
  scope here). OMO stays at 5.0.1. 5.1.4 acceptance is deferred by the user.
- Decision-service code in the same diff (Store claim/replacement, decisions.ts) predates this correction
  and was not re-reviewed here beyond its call sites in Hub.

## Blockers

1. H1: native-syntax user inputs with `started`/`queued` dispositions (skills, prompt templates, pasted
   `/paths`) and legacy unenveloped inputs can never be consumed. The conversation stays unfinished for
   good (no completion, no rotation, no cursor save, no user-reachable clear). Fix per H1 and add the
   regression tests.

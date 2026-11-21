# Diagnosis: agent-collaboration contract failures under the 5.1.79 engine pin

Scope: test/contract/agent-collaboration-{flow,gaps-engine,gaps-race,notice,read-engine,stop}.contract.test.ts.
Trees: feature worktree `~/Developer/zigmini-gateway-wt/engine-5179-383c012a` (5.1.79), baseline
`~/Developer/zigmini-gateway-wt/engine-5179-383c012a-base` (5.1.51). Proof in scratch clones `$T/scratch/diag-collaboration-flow`
(with the fix) and `$T/scratch/diag-collaboration-flow-nofix` (without it), where `$T` is `$TMPDIR/zgw-engine-383c012a`.
Run logs: `$T/scratch/diag-collaboration-flow-runs/{feat,base,fix,nofix}-<file>.log`. The probe trace is
`$T/scratch/diag-collaboration-flow-runs/probe-q08-nofix.jsonl`.
Every run used the brief's single-file command (heavy slot, clean env).

## Summary

- Cause class: **(b) an upstream contract change the gateway must adapt to**. The same cause applies to every listed test.
- One-line cause: since senpi omo#11419 (5.1.79), the engine tells RPC clients `agent_settled` *before* the extension
  `agent_settled` handlers run. A person's next prompt also stops the engine waiting for those handlers; they keep running
  detached. The gateway binds the next collaboration input as soon as it hears `agent_settled`. The bridge's late
  `agent_settled` handler (`CollaborationControl.settle()`, which revoked unconditionally) then revokes that *new* binding.
  The new run's `zgw_agent_result` / `zgw_agent_request` calls fail with `binding_missing`. The request ends
  `interrupted` / `result_missing`, so the requester never consumes a reply, and the tests wait out their 120 s limits.
- Fix: the bridge now counts `agent_end` events. On `agent_settled` it revokes only a binding that was made before the latest
  `agent_end`, so the binding belongs to a run that has already ended. A binding made after the latest `agent_end` belongs
  to a run that has not ended, and stays bound.
  Files changed: `host/omo-bridge/agent-collaboration.ts`, `host/omo-bridge/agent-control.ts`, `host/omo-bridge/task-control.ts`.
  No engine patch and no test change.
- Result: all six files pass in the fixed scratch copy (14/14 tests). Unmodified code fails Q-06, Q-07, Q-08 and Q-13 in the nofix
  clone. The nofix outcomes for notice, read-engine and stop are NOT RUN (the run was stopped for low disk).

## Results per test

Outcome sources: "5.1.79" = feat log; "5.1.51" = base log; "fixed" = fix log (scratch with the fix); "nofix" = nofix log
(scratch clone, code identical to the feature worktree). "NOT RUN" = no finished log.

| File / test | 5.1.79 | 5.1.51 | fixed | nofix | Class |
|---|---|---|---|---|---|
| flow: Q-06 peer's owner question resumes once and the result reaches the requester | FAIL 125411 ms | PASS 7466 ms | PASS 6990 ms | FAIL 124803 ms | b |
| gaps-engine: Q-07 child request under an open owner question | FAIL 125964 ms | PASS 6716 ms | PASS 5991 ms | PASS 11559 ms (race; see note) | b |
| gaps-engine: Q-07 child request under a security-held artifact read | PASS 15436 ms in this run; FAIL 128960 ms in contract-1.log | PASS 9452 ms | PASS 7943 ms | FAIL 128350 ms | b |
| gaps-engine: Q-13 definition reload between handshake and bind | FAIL 126481 ms | PASS 6646 ms | PASS 6860 ms | FAIL 125766 ms | b |
| gaps-race: Q-08 B's reply before A settles plus independent B->A root | FAIL 5965 ms (`Expected "completed"`, `Received "interrupted"`) | PASS 5266 ms | PASS 5313 ms | FAIL 125674 ms | b |
| notice: Q-18 no phone notification beyond the setting | FAIL 125356 ms | PASS 6030 ms | PASS 6342 ms | NOT RUN (unfinished: only C-4 PASS logged before the stop) | b |
| read-engine: F3 peer's PDF text read held, allowed, delivered once | FAIL 128145 ms | PASS 6301 ms | PASS 7238 ms | NOT RUN | b |
| stop: F2-1 failed get_state RPC; A's input stays queued and A's next turn runs it | FAIL 125950 ms | PASS 4932 ms | PASS 6152 ms | NOT RUN | b |
| stop: F2-2 user stop of main reading a root reply; main takes the next reply | FAIL 125517 ms | PASS 6091 ms | PASS 9605 ms | NOT RUN | b |

Whole-file totals. 5.1.79: flow 0/1, gaps-engine 5/7, gaps-race 2/3, notice 2/3, read-engine 0/1, stop 1/3.
5.1.51: all pass (1/1, 7/7, 3/3, 3/3, 1/1, 3/3). Fixed: all pass (1/1, 7/7, 3/3, 3/3, 1/1, 3/3).
Nofix: flow 0/1, gaps-engine 5/7, gaps-race 2/3; notice, read-engine and stop NOT RUN.

Note on the Q-07 rows (CONFIRMED by the logs above): which of the two Q-07 tests fails varies between runs of the same code
(feature run versus nofix run versus contract-1.log). That fits a timing race between the detached settle handler and the
next bind. It does not fit a deterministic logic change.

## Code flow (where the engines diverge)

### Engine: the settle edge order changed upstream (CONFIRMED, code read)

- 5.1.51-zgw.8 `node_modules/@code-yeongyu/senpi/dist/core/agent-session.js:2259-2260` (stock 5.1.51: lines 2052-2053):
  ```js
  await this._extensionRunner.emit({ type: "agent_settled" });
  this._emit({ type: "agent_settled" });
  ```
  The extension handlers, including the gateway bridge's `settle()`, finish before any RPC client hears `agent_settled`.
- 5.1.79-zgw `.../agent-session.js:2438-2457` (stock 5.1.79: lines 2232-2236, the same code; so it is upstream, not a port patch):
  ```js
  // agent_settled is notification-only ... Waiting on extension handlers first let one slow handler hold every client's
  // settle edge (omo#11419); ...
  this._emit({ type: "agent_settled" });
  const handlers = this._extensionRunner.emit({ type: "agent_settled", ... });
  ...
  await Promise.race([handlers, settleYield.promise.then(() => (yielded = true))]);
  if (yielded) { handlers.catch(...) }   // the walk goes on detached
  ```
- 5.1.79-zgw `.../agent-session.js:4702-4706`: a person-origin prompt calls `_yieldSettledHandlers()` (defined at 4063-4071)
  while `_agentSettledDelivery.active`. This releases the wait, so the next turn starts while the remaining settle handlers are
  still running.
- 5.1.79-zgw `.../agent-session.js:2977`: `agent_end` extension handlers are awaited (`await this._emitExtensionEvent(event, ...)`)
  before the RPC `_emit` at line 3008 and before `_emitAgentSettled` at line 3334. So an extension sees `agent_end` before
  the gateway can hear the settle and bind again. The fix relies on this order.
- Changelog: `.omo/evidence/engine-5.1.79/changelog-review.md` row **[A13] (senpi 2026.10.31-1, omo 5.1.57)**: "Finished turn
  no longer stays Working while a slow agent_settled handler runs". It is listed against Check 23 and was not flagged for the
  bridge's settle handler.

### Gateway: the binding lifecycle that the old order protected (CONFIRMED, code read and probe)

1. `src/hub.ts:2796`: the collaboration admission claim refuses while `rt.running`. So the gateway binds a queued peer input only
   after the session settles, which it learns from the RPC `agent_settled` event. Then
   `lifecycle.bind` -> extension RPC `zgw.agent_collaboration_bind` -> `CollaborationControl.bind()` (`host/omo-bridge/agent-collaboration.ts` around 165-210)
   -> `prompt`.
2. The late extension handler runs: for an agent session `host/omo-bridge/agent-control.ts:470`
   (`pi.on("agent_settled", () => { collaboration?.settle(); })`); for the main session `host/omo-bridge/task-control.ts:174`
   (`agent_settled` -> `collaboration?.revoke()`).
3. `host/omo-bridge/agent-collaboration.ts:243` `settle(): void { this.revoke(); }` -> `revoke()` at line 239 clears `this.bound`.
   That is the binding for the input whose run has just started.
4. The new run's collaboration tool call -> `capture()` at `agent-collaboration.ts:267` -> `fail("binding_missing")`.
5. The run ends without a result -> `src/store.ts:1697` writes the request `interrupted` with `cancelReason: "result_missing"`.
   The requester gets a result-less final reply, so the waits "A consumed the reply", "independent root queued for A" and
   similar never become true until their 120 s limit.

### Probe evidence (CONFIRMED by a run)

The probe ran Q-08 in the nofix clone, with logging only and no behavior change; those edits were reverted afterwards.
It recorded these consecutive events for one agent session (time in ms from the first event):

```
2296 agent_end   bound=I2                       (B's request run, its result call succeeded at 2284)
2312 bind        bound=I4  afterEnd=true        (gateway binds the next input after hearing agent_settled)
2317 input       bound=I4                       (the new run has started)
2360 settle      bound=I4  boundAfterEnd=true   (the previous run's late agent_settled handler)
2360 revoke      bound=I4  (stack: settle)
2373 tool_fail   op=request error=binding_missing bound=null
```

The original symptoms match this. contract-1.log Q06_FAILURE shows the request `running -> interrupted`, final reply
`reason: result_missing`. The fake model was called for `zgw_agent_result` (answer ordinal 1), but no result was stored.
The feat-run GAPS_DIAG for Q-08 shows the B->A root request `interrupted` after A's request turn called its tool.

### Why not the other classes

- (a) port defect: CONFIRMED not. Stock 5.1.79 has the same order (lines 2232-2236), and none of the twelve
  `omo-5.1.79-*.patch` files touch `_emitAgentSettled`.
- (c) fixture or harness bound to the old build: CONFIRMED not. The failing step is a native `binding_missing` refusal inside
  the run, not a path or hash; the same tests pass unchanged with the bridge fix.
- (d) the test expectation must follow upstream: rejected. The gateway requirement (a bound collaboration input's run can
  submit its result once) is what breaks, and the tests correctly catch it.
- Changing the engine patch to restore the old order was rejected. It would revert omo#11419 (one slow handler holding every
  client's settle edge), which upstream changed on purpose.

## Fix

Proposed diff: `$T/lab/p2/diag-collaboration-flow.diff` (paths relative to the worktree root). It applies cleanly to an
unmodified copy (`patch --dry-run -p1`: three files patched).

- `host/omo-bridge/agent-collaboration.ts`: `CollaborationControl` gets `runEnds` (an `agent_end` count) and `boundAtRunEnds`
  (its value when the current binding was made, set in `bind()`). A new `runEnded()` increments the count. `settle()` becomes
  `if (!this.bound || this.boundAtRunEnds !== this.runEnds) this.revoke();`.
- `host/omo-bridge/agent-control.ts`: the existing `agent_end` handler calls `collaboration?.runEnded()`.
- `host/omo-bridge/task-control.ts`: the main session registers `agent_end` -> `runEnded()`, and `agent_settled` -> `settle()`
  instead of `revoke()`. The `on()` type admits `agent_end`. `session_abort` and `session_shutdown` still revoke unconditionally.

Why this removes the cause and not the symptom. The broken invariant is "the settle handler retires the binding of the run that
settled", and only the handler's timing broke it. `agent_end` handlers are still awaited before the gateway can hear the settle
(engine line 2977 before 3008/3334), so the count marks exactly which bindings existed when a run ended. A late settle handler,
or several of them when runs are short, can no longer reach a binding made after that run ended. The binding's own run still
retires it: that run's `agent_end` increments the count, and its settle then revokes the binding. Timeouts and test
expectations are unchanged.

A first attempt used one pending flag (one `agent_end` -> one settle). It still failed Q-08 (`fix` run 1: `Received
"interrupted"`), because A's short reply run left two settle handlers outstanding at once. The counter covers that case. This is
CONFIRMED by the final fixed run, where Q-08 passes.

Residual behavior change (GUESS, not exercised by a test): a settle that arrives without any `agent_end` after a binding was made
no longer revokes that binding. 5.1.51 did revoke it. Such a binding belongs to an input whose run never started. It is still
retired by the next `bind()` (which revokes first), by `session_abort` / `session_shutdown`, by the explicit
`zgw.agent_collaboration_revoke` RPC, or by the next run's `agent_end` plus settle.

## Before/after in the scratch copy

Fixed scratch (`fix-*.log`), all six files:

```
(pass) Q-06 a peer's required owner question holds only its request; the owner's inbox answer resumes it once and the result reaches the requester [6990.44ms]
(pass) Q-01 main stages a brief to A, A seals outputs/answer.txt with result DONE, and main reads the sealed bytes [7094.93ms]
(pass) Q-01 a peer's first call that reaches HTTP before the Hub handles its consumption frame is still admitted [5247.15ms]
(pass) Q-07 a child request under an open owner question stays blocked while an independent request runs, until the owner answers [5991.42ms]
(pass) Q-07 a child request under a security-held artifact read stays blocked while an independent request runs [7943.59ms]
(pass) Q-13 a definition reload between the applied-SHA handshake and bind dispatches nothing and records version_conflict; the applied SHA is kept afterwards [6860.24ms]
(pass) Q-13 a cold restore that reapplies a different definition never continues the waiting request and records version_conflict [5415.53ms]
(pass) Q-16 collaboration writes to MEMORY/notes are refused while outputs succeed; the owner's later write succeeds; a revoked allowlist refuses new peer admission [8007.20ms]
(pass) Q-08 real engine: B's reply before A settles and an independent B->A root each wake their own request without a slot deadlock [5312.67ms]
(pass) Q-11 real engine: an owner cancel racing B's recorded result wins once, aborts B's run and sends A only the result-less final reply [5174.33ms]
(pass) Q-11 real engine: a late cancel after an owner steer is refused and the steered user run completes without an abort [5222.72ms]
(pass) C-4 every collaboration message gets one fallback notice in its own conversation, live and stored, after the message [5968.79ms]
(pass) Q-18 collaboration turns add no phone notification beyond the setting and no agent message to the main chat [6342.31ms]
(pass) F4-2 a request that ends without a result gets one fallback notice in the requester's conversation, live and stored, after its final reply [5599.06ms]
(pass) F3 a peer's PDF text read is held, settles exactly, the owner allows it, and the resumed read is delivered once [7237.79ms]
(pass) F2-1 real engine: a failed get_state RPC in A's dispatch is logged and reported, A's input stays queued, and A's next turn runs it [6151.89ms]
(pass) F2-2 real engine: a user stop of A's collaboration run cancels its request once, main gets one final reply, and A takes later input with its delete gate open [7294.17ms]
(pass) F2-2 real engine: a user stop of main reading a root reply settles that reply once and main takes the next reply [9605.32ms]
```

Without the fix (`nofix-*.log`, code identical to the feature worktree):

```
(fail) Q-06 a peer's required owner question holds only its request; the owner's inbox answer resumes it once and the result reaches the requester [124803.10ms]
(fail) Q-07 a child request under a security-held artifact read stays blocked while an independent request runs [128349.98ms]
(fail) Q-13 a definition reload between the applied-SHA handshake and bind dispatches nothing and records version_conflict; the applied SHA is kept afterwards [125766.22ms]
(fail) Q-08 real engine: B's reply before A settles and an independent B->A root each wake their own request without a slot deadlock [125674.34ms]
notice, read-engine, stop: NOT RUN (stopped for low disk)
```

Other checks in the fixed scratch copy:

- `bun test test/unit/agent-collaboration-admission.test.ts`: 30 pass, 0 fail.
- `bun run typecheck`: no error in the changed files. The single remaining error is in
  `test/unit/engine-compaction-original-gaps.guards.ts:264`, unrelated to this change and present in the cloned worktree.
- `test/contract/agent-collaboration-api.contract.test.ts` and `agent-collaboration-extension.contract.test.ts` with the fix:
  NOT RUN (stopped for low disk). They exercise the same bridge file and should run before merge.

## Operator decision

None is needed for the diagnosis. Applying the diff to the feature branch is a gateway code change, so the worktree's AGENTS.md
rule (report cause, impact and scope and get operator confirmation before gateway code/test changes in OMO version work) applies.
The proposed change is limited to the three bridge files above.

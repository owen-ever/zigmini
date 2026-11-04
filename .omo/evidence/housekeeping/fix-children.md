# F3 F-1 fix: learn a work's child tasks from OMO at every bind (bug 282)

Branch feat/housekeeping-t19 (worktree ~/Developer/zigmini-gateway-wt/housekeeping-t19), base aa6f0f7a. Date 2026-11-04.

## Problem (F3 scenario 3, F-1)

After a gateway restart or reconnect the child-task count of every work is unknown (the watcher forgets its live
signals in `pause()`/`beginObserving()`). The count was set only by a later `omo.task.updated` event. An idle work
without sub-tasks never sends one, and the snapshot OMO sends at session start or re-attach arrives before the
open ACK, so the router drops it (src/work.ts `onEvent`, unbound session). With the bug-282 rule "unknown children ->
keep", D1/D2 closures and the A2/A3 confirms could never happen for an idle work after a restart.

## Step 1: feasibility (read-only)

The read exists in the OMO the gateway pins, without changing OMO:

- src/engine/compat.json: omo 5.1.51 / senpi 2026.10.27-1.
- OMO 5.1.38 changelog (installed 5.1.51, node_modules/omo-ai/plugin/CHANGELOG.md): "a new `omo.task.list` request
  answers the same payload for the parent session it names" (#10016, #10122).
- node_modules/omo-ai/plugin/extensions/omo-task.js: `e.rpc.handle("omo.task.list", ...)` takes
  `{ parent_session_id }`, answers `{ parent_session_id, tasks }` (the `omo.task.updated` payload), `{ kind:
  "not_found" }` for another session, `{ kind: "unavailable" }` without a parent session.
- senpi dist/modes/rpc/connection-handler.js:1593-1616: RPC command `extension_request { sessionId, name, data }`
  routes to the session's extension RPC handlers; an unknown name answers an error (`Unknown extension RPC request`).
- senpi dist/modes/rpc/rpc-session-state.js:70: `open_session`/`get_state` state carries `sessionId` (the durable id
  the extension compares with).
- The gateway already uses `extension_request` (src/work.ts:215 `zgw.work_identity`, src/hub.ts:1401).
- Wire probe on the real bridge + OMO 5.1.51 (scratch script, harness from test/contract/harness.ts):
  `omo.task.list` with `state.sessionId` -> `{"parent_session_id":"01a1a5f3-...","tasks":[]}`; with the routing id
  `rpc-1` -> `{"kind":"not_found",...}`; an unknown name -> OmoCommandError; `release_session { reason: "takeover",
  force: true }` from a second client -> the holder gets `session_closed { reason: "released" }`.
- The test-pinned OMO (~/.zigmini-gateway/omo/current -> 5.1.30-zgw, `omo 5.1.30 (engine: senpi 2026.10.11)`) has no
  `omo.task.list` and no `session_resumed` resend. Its version also differs from compat.json:
  `bun test test/contract/versions.contract.test.ts` fails on it here (installed 5.1.30, verified 5.1.51).

## Change

- src/work.ts: `ensure()` calls `learnChildren()` after a bind. It sends one
  `extension_request omo.task.list { parent_session_id: <state.sessionId> }`. A current answer with a task list goes to
  the new option `onChildTasks(workId, tasks)` and re-runs the T1 evaluation (`schedule`). An answer without a list,
  an answer for a binding that is gone, a refusal (OmoCommandError), or no answer leaves the count unknown. A
  non-OmoCommandError failure goes to `fail()` (logged, not swallowed). No timer.
- src/work-watch.ts: `childTasks(workId, tasks)` sets the count like `omo.task.updated` (shared `setChildren`) without
  counting as activity; ignored while not observing.
- src/main.ts: wires `onChildTasks` to `watcher.childTasks`.
- The classifier table and the "unknown -> keep" rule are unchanged. The early `omo.task.updated` drop needs no change:
  the bind-time answer is at least as new as any snapshot dropped before the open ACK.

## Tests

- test/unit/work.test.ts (real WorkWatcher wired as main.ts does; FakeOmo answers `omo.task.list`):
  - F-1 gateway-only restart, idle work without sub-tasks: children 0 at bind, A2 confirm, then a `released` session
    loss closes it failed/reconcile_session_closed. Fails before the fix (`children` Received null).
  - A running sub-task in the answer keeps the work open after the loss.
  - Refused (OMO without omo.task.list), not_found, and no answer: children stay unknown, the loss keeps the work, no
    error. (All 5 fail before the fix; the three keep cases fail at "OMO was asked".)
- test/contract/housekeeping.contract.test.ts scenario E (real bridge, OMO, gateway on the fake model): a work gets
  `fixture:mute` (new fake-model fixture: the work ends that turn and every later watcher status request without a
  report); with `ZGW_WATCH_REPORT_REQUEST_MS=1` the watcher's one status request (seq 3) is asked and also unanswered
  in gateway-1, so no later gateway sends another command. Gateway-only restart; gateway-2 must raise the A2 confirm on
  seq 3; then a second client `release_session`s the work session and the work must close as
  failed/reconcile_session_closed (audit `act`, row D2), with commands 1-3 accepted.
  The test asserts OMO >= 5.1.38 (has omo.task.list) with a message naming ZGW_OMO_BIN.
  - Why the status request is made in gateway-1: diagnostic runs showed gateway-2 marks the work omo_disconnected
    while connecting and its watcher then asks for a status at once (bug 108), racing the reconcile; the fake model
    completed that request. With the request already latest, the watcher never asks again (isStatusRequest branch).
- test/unit/reconcile-work.guards.ts: regions `this.learnChildren(...)` (1 line) and `private learnChildren(` (whole
  method), anchors resolve (133 candidates); 3 guard cases: f1-bind-asks-omo-for-child-tasks-by-durable-id-so-a-loss-
  close-closes, f1-no-list-a-refusal-a-stale-bind-or-no-durable-id-leave-children-unknown,
  f1-children-learned-after-the-restart-evaluation-re-run-it.
- New test cases: 5 unit + 1 contract + 3 mutation guards = 3/9 guards (33%).

## Runs (all in this worktree, isolated homes/ports, ZGW_OMO_BIN = an APFS clone of the pinned OMO 5.1.51-zgw.4 in a
temp root; never ~/.zigmini as a home, never port 8700)

| Check | Command | Result |
| --- | --- | --- |
| Unit, before fix | `env -i ... bun test test/unit/work.test.ts -t "F-1"` | 0 pass, 5 fail (children null; OMO not asked) |
| Contract E, before fix | HEAD export (`git archive HEAD`) + the final test and fake-model fixture, `bun host/heavy-slot.ts run test -- env -i ... ZGW_OMO_BIN=<clone> bun test test/contract/housekeeping.contract.test.ts -t "(E)"` | 1 fail: `step E confirm after restart: ... did not complete within 120000ms; audit []` (export had 0 `learnChildren`) |
| Unit, after fix | `env -i HOME PATH USER LOGNAME SHELL=/bin/zsh TMPDIR LANG=en_US.UTF-8 bun test test/unit/work*.test.ts test/unit/reconcile-*.test.ts test/unit/housekeeping-guards.test.ts` (12 files) | 334 pass, 0 fail |
| Typecheck | `bun run typecheck` | exit 0 |
| Contract, after fix | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i ... ZGW_OMO_BIN=<clone> bun test test/contract/housekeeping.contract.test.ts` | 3 pass (A-C, E 6.6 s, D), 0 fail, 61 expect() |
| Mutation suite | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- env -i ... ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/housekeeping bun run test:mutation reconcile-work` | seed 435498414, 20/20 killed (incl. work.ts:554 negation-removal), file 2026-11-04T101753.835Z-reconcile-work-seed435498414.json |
| All F-1 mutants | scratch `runMutant` over every mutant of src/work.ts:530-560 in a heavy mutation slot | 11/11 killed (lines 534, 551, 554 x5, 555, 556 x2, 559) |

Earlier contract runs of scenario E drafts (with temporary debug logs, since removed) failed on the watcher race above,
not on the fix: the logs showed `omo.task.list` answered `{"tasks":[]}` and `childTasks ... 0` in both gateways.

## Cleanup receipts

- `trash` of the three temp roots, exit 0, gone afterwards: `$TMPDIR/zgw-omo5151-nxJBIj` (OMO clone),
  `$TMPDIR/zgw-probe-children-ydsnSy` (probe and mutant scripts), `$TMPDIR/zgw-f1-before-KPUS8Q` (HEAD export).
- `ps`: no process matching zgw-omo5151, zgw-probe-children, zgw-f1-before or this worktree's src/main.ts. The contract
  harness removed its own roots; the heavy lock /tmp/zgw-heavy.lock is released.
- Privacy: no home path, user name or token pattern in any added line (`git diff -U0`).

## Not done / follow-ups

- The test-pinned OMO (~/.zigmini-gateway/omo/current -> 5.1.30-zgw) is older than compat.json (5.1.51). Scenario E (and
  versions.contract) need ZGW_OMO_BIN at 5.1.51 or the pin moved; `bun run test:all` with the old pin fails scenario E
  with its version message.
- `maintenance` re-observation (src/main.ts MaintenanceController: `beginObserving()` + `work.onStatus("ready")`) clears
  the watcher's live signals for works whose binding survives; those keep children unknown until the next bind or
  `omo.task.updated`. Not changed (operator decision covers binds).
- A terminal work's live signals are deleted (src/work-watch.ts evaluate); a later instruct on the same binding starts
  with children unknown until the next bind. Observed in gateway-1 of scenario E; not changed.

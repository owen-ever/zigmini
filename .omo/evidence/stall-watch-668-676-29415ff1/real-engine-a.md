# Real-engine reproductions A: bugs 668, 671, 672, 674, 675, 676 (work 29415ff1)

Branch `test/stall-watch-realengine-29415ff1`, base `4e9304c32` (src/ not changed). 2026-12-22.

## Summary

| Bug | Real-engine result on the base code | Scenario fails for the note's reason? |
|---|---|---|
| 668 | Not reproduced. Both the answered and the deleted cases give the work the full window. | No (passes on base) |
| 671 | Not reproduced. No status request before the receipt. | No (passes on base) |
| 672 | Not reproduced. No `stall_unconfirmed` alert on reconnect. | No (passes on base) |
| 674 R1 | Reproduced | Yes |
| 674 R2 | Reproduced | Yes |
| 674 R3 | Reproduced | Yes |
| 675 | Precondition not reached on the real engine. No scenario. | n/a |
| 676 | Reproduced (with a recheck as the operator's action, see below) | Yes |

- Engine: **5.1.79-zgw.21**, the contract engine the harness builds from `src/engine/compat.json` (omo 5.1.79) and
  `host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json` (revision 21) (`test/fixtures/contract-engine.ts:110-123`). The
  runs printed `CONTRACT_ENGINE <cache>/zgw-contract-engine/5.1.79-9898bd135e04acab/omo/5.1.79-zgw.21/...`, and the STEP 1 test
  logs `engine 5.1.79-zgw.21` from the path of the omo under test. Nothing under `~/.zigmini/omo` was used or changed.
- Model: the scripted model `test/fixtures/work-watch-retest-a-model.ts`. No paid or subscription model was called.
- Before-fix output: `.omo/evidence/stall-watch-668-676-29415ff1/real-engine-a-before-fix.txt` (whole file 9 pass / 4 fail in
  821.76 s; 676 rerun after a setup fix; existing `test/contract/work-broken-card.contract.test.ts` 1 pass; `bunx tsc --noEmit`
  exit 0 in the same slot).
- STEP 1 (bug 668's open question): `.omo/evidence/stall-watch-668-676-29415ff1/668-order.md`, commit `efdd95f8a`.

## STEP 1 answer (668)

On the real engine the answer goes as `live_response` (`extension_ui_response`). The engine's `question_resolved` and the card's
`delivered` reach the gateway about 120 ms before the work's next `agent_start` (confirmed, one run, raw lines in 668-order.md).
But the engine sends `session_lifecycle` frames before `question_resolved` (+4 ms in the same run). See 668 below for why the
watcher still did not judge the work broken.

## Files (not committed, as main instructed)

- `test/fixtures/inbox-server.ts` (changed): opt-in `rpcFaults` option and `faults` API on the fixture's RPC observer:
  `faults.add({ type | "*", match?, action: "hold" | "delay" | "drop" | "refuse", delayMs?, error?, errorData?, limit? })` returns
  `{ frames, frame(i), release() }`; `faults.sever(whileDown)` closes the gateway's links and holds new ones until `whileDown`
  resolves. Also `rpcWire` (both directions with receive times), `waitWire`, `rpcSessionId(sessionPath)`. Without `rpcFaults` every
  frame is forwarded unchanged; `faults` throws `inbox_rpc_faults_disabled`. Checked: `work-broken-card.contract.test.ts` passes
  with the change (before-fix file, run 1), and tsc exits 0.
- `test/fixtures/work-watch-retest-a-model.ts` (new): a copy of `test/fixtures/fake-model.ts` plus
  `fixture:ask-on-request:<id>` (silent first turn, then an optional question and a kind=question report on the watcher's status
  request) and `fixture:write-after:<gate>` (a gated `write`, which is a permission request of the read-only preset).
- `test/contract/work-watch-retest-a.contract.test.ts` (new): 13 tests. Longest scenario 189 s (674 R1), whole file 13.7 min.
  Set-time waits appear only where elapsed time is the condition (a question open longer than `reportResponseMs`, a link down that
  long, the 75 s engine stand-still of R3, the gateway's fixed 30 s ACK limit). Each wait is commented in the code. Everything else
  waits on a socket event, a wire frame or an engine event, with a bound.

## Per bug

### 668. Status request answered by a question; the question ends

- Scenarios:
  - `668 answered (real engine order): ...`: the work (`fixture:ask-on-request`) stops silently. The watcher's status request
    (`ZGW_WATCH_REPORT_REQUEST_MS=1`) is answered with an optional question and a kind=question report. The question stays open
    longer than `reportResponseMs` (15 s). The operator answers. Asserts: the work_broken card opens no earlier than
    `reportResponseMs` after the answer was delivered.
  - `668: ... answered card is deleted ...`: same setup, but the answer's `extension_ui_response` is held (only that frame), so
    the card goes to `needs_review`. Then the operator deletes it (`/dismiss`). Asserts the same from the deletion.
  - Control `668 control: a work that stays silent after the status request ...`: `fixture:mute`. Broken card at
    `reportResponseMs` after the status request. Passes.
- Result on base: both bug scenarios **pass**. Gaps: 15051 ms after the receipt, 15059 ms after the deletion
  (`reportResponseMs` 15000). The bug's early broken alert did not happen on the real engine.
- Why (estimated, not traced with verdict logs): the watcher's status-request branch (`src/work-watch.ts:696-698`, the note's line
  697) comes after the engine-activity check (`:689`, `:695`, `engineActive` `:416`). The real engine reports the work session
  active (`session_lifecycle`) before the receipt (668-order.md, +4 ms), and then starts a new turn. So at the receipt the verdict
  is not the unanswered status request, and the next stop restarts the window. 671's board line below shows this same
  `session_active` path while a question waits.
- What I tried: the answered case (route `live_response`) and the deleted case (receipt held, `needs_review`, `/dismiss`). The
  first deleted attempt held every `extension_ui_response`, including the deletion's cancel. That left the engine waiting, and no
  broken card came at all. The final scenario holds only the answer.
- For the parent: the fake-engine sequence (hunt-table case B) needs a watcher evaluation between the receipt and the engine's
  next lifecycle or `agent_start` frame. On 5.1.79-zgw.21 the lifecycle frame comes first. The cause line is still wrong by design
  5.2 principle 2, but this run gives no real-engine failure for it.

### 671. Restart while a question is open; answer before its receipt

- Scenario `671: after a gateway restart with a question open, the work gets no status request before the answer's receipt`:
  work `fixture:ask-later`, kind=question report, turn ends. `server.restart()`. After the work session is reopened, the test holds
  the receipt: the live answer's `extension_ui_response`, or a follow-up command's `prompt`. It answers, and checks for 15 s that
  no watcher status request goes (wire, then stored commands). Then it releases the hold and expects `delivered`.
- Result on base: **passes** (no status request).
- Diagnostics from the run (`[671]` line): before the answer, stored `unknown/omo_disconnected`, board `waiting_input`. Route
  `live_response` (the restarted gateway rebound the question live). During the held receipt, stored
  `unknown/omo_disconnected`, board `waiting (The engine still runs the work (a background wait))`.
- Why (confirmed for the verdict, estimated for the engine side): the board shows the `session_active` verdict
  (`src/work-watch.ts:695`), not the status-request path. The stored status is overwritten as the note says (`src/work.ts:1520`
  effect seen), but the engine's lifecycle for a session with an open question counts as active. So the watcher waits.
  Hunt-table case E set the lifecycle to `waiting_human` with no background, which the real engine did not report here.
- Note: on the real engine the answer after a restart is `live_response`, not a follow-up command (`src/decisions.ts:703-704`
  closes only on owner disconnect; the reopened session replays the question).

### 672. No-report command pending across a long outage

- Scenarios:
  - `672: a no-report instruct pending across an engine outage longer than reportResponseMs ...`: work `fixture:silent`. A short
    outage, then the engine's `open_session` of the work is refused (`session_path_in_use`, no retry). Main's no-report instruct
    (`no_report: true`) stays pending with that admission error. Then the refusal stops, the link is down 14 s
    (`reportResponseMs` 8 s), and the link comes back. Asserts: the command is sent (its `prompt` frame) and main has no
    `stall_unconfirmed` alert.
  - Control: the same with a 2 s outage. Passes.
- Result on base: the bug scenario **passes**. The command was sent and no `stall_unconfirmed` alert was recorded.
- First attempt: sending the instruct while the link is down is refused by the API (`503 omo_not_ready`). So the hunt's route (a
  refused open) is used.
- Why (estimated, not traced): the hunt (case D) judged before the deferred send. In the real process, the work router is ready
  only after main's recovery, and the watcher resumes after `works.onStatus("ready")` returns (`src/work-recovery.ts:40-51`). The
  recovery's read schedules the send (`src/work.ts:1208`, `:843-849`). Which runs first on the real event loop, and whether the
  stored reason was still `omo_disconnected` at that judgement (`src/work-watch.ts:710-711`, `:714-717`), was not checked.

### 674. Engine slower than 30 s during work recovery

All three use the fault injection on the real engine's frames after `faults.sever` (the gateway's engine link drops and comes back).

- **R1** `674 R1: a work whose first open_session is answered late, after the second open was refused (busy), is read and judged`:
  the first `open_session` of the work is held. The gateway's second open (after the 30 s read limit) is refused `busy`. Then the
  first is released and succeeds. Asserts: a status request follows within 120 s (a stopped, interrupted work without a report is
  asked at once once read).
  - Before-fix failure: `error: 674 R1: the late first open_session succeeded (released 2026-12-22T03:16:52.597Z) but the work was
    never read: no status request within 120 s; expected the late-opened session to be read and judged (design 8)`
  - Control `674 R1 control: with the second open refused as session_closing (retryable) ...`: passes.
  - Matches the note: the second open's refusal ends the waiters (`src/work.ts:1031-1035`), a permanent refusal gets no recheck
    (`:1220-1222`), and the late answer only binds (`:1000-1001`).
- **R2** `674 R2: every get_state of the work refused (busy) after 40 s still tells main the work is unreachable`: every
  `get_state` of the work session is refused `busy` 40 s after it is sent. Asserts a `reconcile_confirm_unreachable` alert within
  130 s.
  - Before-fix failure: `error: 674 R2: no reconcile_confirm_unreachable alert within 130 s although 2 get_state read(s) were
    refused (busy) after 40 s; expected a late refusal to count as reconcile evidence like an early one`
  - Control `674 R2 control: ... refused (busy) after 10 s ...`: the alert comes. Passes.
  - Matches the note: `recoverNow` waits 30 s (`src/work.ts:1209`); only a refusal inside that wait reaches `refuse`
    (`:1220`).
  - Detection note: a reconcile alert has no `details.reason`; its reason is only in its `sourceKey`
    (`src/work.ts:1742-1744`). The test reads it from there.
- **R3** `674 R3: a work waiting on a permission request raised while the link was down is not broken after the engine stood still
  for 75 s`: three works. Work 1's model is gated. While the link is down the gate opens, and work 1 calls `write`, a permission
  request (the test waits for the call in the work's session file). On reconnect, every frame after work 1's `open_session` is held
  for 75 s, then released in order. Asserts: no broken card and no `human_request_without_card` alert for work 1, and its
  permission card appears.
  - Before-fix failure: `error: 674 R3: the work waiting on its permission request was judged broken after the engine stood still
    (card human_request_without_card 2026-12-22T03:25:08.298Z, alerts 1); expected an input wait`
  - This is real end to end: the real hub, the real replay of the permission request, the real store. The hunt's report had
    simulated the screen side.

### 675. Recheck closes the last git guard card as expired

- No scenario. On the real engine the precondition was not reached: a git guard card still open after its tool call ended
  **without** the gateway's own deadline.
- What I tried (one full run): a work commits a baseline value from an eval cell (`timeout: 6` in the eval arguments), reports
  completed, and then the test rechecks the card. The wire record showed:
  - The eval's `timeout: 6` did not end the cell. The guard's `select` dialog kept the tool call waiting until the gateway's
    approval deadline (120 s in the test). The gateway then cancelled it (`extension_ui_response cancelled:true`), the binding
    became `expired`, and the card closed as `git_guard_expired` through the decision refresh (`src/decisions.ts:742-745`).
    After that the completion report was **accepted** (`ZGW_GUARD_REPORT ACCEPTED`), so the refused-report state never existed.
  - The gateway's other way to end a work's wait, releasing it for a newer instruction, applies only to `question` cards
    (`blockedQuestion`, `src/store.ts:447-450`; `releaseScopedQuestions`, `src/hub.ts:4409-4420`). The guard card is a `select`.
  - Not tried: a gateway restart or link drop while the guard dialog waits. Estimated from the 671 run (the reopened session
    replays a pending question and the card is bound live again): the replay would rebind the guard card live, so a recheck would
    reopen it rather than close it.
- For the parent: the fake-engine case (hunt-table F) used a guard card with `bindingState: "unknown"` and no live tool call. I
  found no real engine path to that state in this session. The code defect (`src/store.ts:4777-4778` closes without
  `endInputWait`) is as the note says (code read only).

### 676. Answer blocked behind an unconfirmed no-report command

- Scenario `676: an answer command blocked behind an unconfirmed no-report command wakes main within reportResponseMs`: work
  `fixture:ask-later`, question card, turn ends. Main's no-report instruct is sent and its `prompt` frame is dropped, so its receipt
  never comes. After the 30 s ACK limit the link drops: the optional question's wait closes. The operator then acts on the card.
  When the link is back, the test checks that the action waits as a pending work command behind the unknown notice. Asserts: an
  alert to main (watcher or reconcile) within `reportResponseMs` (10 s) + 30 s of the block.
  - Before-fix failure: `error: 676: no alert to main within reportResponseMs + 30 s after the answer command was blocked; notice
    unknown/omo_disconnected, answer command pending; expected main to be woken`
- Differences from the note's sequence (real behaviour, not choices):
  - The notice ended `unknown` with error `omo_disconnected`, not `ack_timeout`. It was still `sending` when the link dropped
    (`src/work.ts:1515` turns `sending` into `unknown`). Both are the note's "receipt unknown".
  - After a newer command (the notice), the closed question goes to review (`needs_review/context_changed`) and allows only
    **recheck**, not an answer or resume. The first run's `resume` got `409 decision_conflict`. So the operator's action is a
    recheck, which goes to the work as a new command (`decision_operation: "recheck"`, pending) like a resume answer would. The
    watcher judges it the same way (`src/work-watch.ts:369-371`, `:675`).
  - Main's no-report instruct stands in for a merge notice. The watcher and the router treat both as no-report commands
    (`src/work.ts:1607-1610`, `src/work-watch.ts:363-371`).

## Findings for the parent's notes (for CHANGELOG / patch notes; I did not edit them)

1. 668: the note's limitation can be answered. On 5.1.79-zgw.21 the receipt comes before `agent_start`, but a `session_lifecycle`
   frame comes before both. The real-engine scenario did not fail on the base code (see 668).
2. 671 and 672: not reproduced end to end on the real engine (diagnostics above). The cause lines are code-confirmed in the notes
   but the real-engine trigger was not found.
3. 674 R1, R2, R3: reproduced end to end on the real engine (R3 including the real hub replay).
4. 676: reproduced end to end. The operator's real action on the card is a recheck (context_changed), not a resume.
5. 675: precondition not reached on the real engine. The gateway's own deadline closes the guard card before the work can report.
6. Test-harness note: sending a work command while the engine link is down is refused (`503 omo_not_ready`), and the work router
   is not ready until main's recovery ends (`src/work-recovery.ts:40-49`). `get` during that time also returns 503.

## Cleanup

Each scenario stops its gateway, bridge, engine and fake model through `cleanupInbox` (in `finally`). The run logs and archives
were in a temp folder this work created (`$TMPDIR/zgw-29415ff1-runs`). That folder was moved to the Trash after this report was
written. No production service, port 8700, `~/.zigmini/data` or `~/.omo/agent/settings.json` was used.

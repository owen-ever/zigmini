# Todo 18 verify-attempt-3: manual QA matrix (independent adversarial verifier, last attempt)

Tree under test: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t18, HEAD 56046f7f plus the uncommitted todo-18 files. All 33
files of attempt-3/doneclaim.json `files` match their sha256 (0 mismatches).

Trees and engines (scratch root ~/Developer/zigmini-gateway-wt/.v18c-<id>, created by this verifier and removed at the end):
- POST: byte copy of every tracked and untracked worktree file except the task-18 evidence folder (14285 of 14285 byte-equal), a
  node_modules clone and a scratch git checkout.
- PRE ("attempt-2 logic"): POST with the t18 patch, the candidate manifest and web/i18n/gc.js at their attempt-2 bytes. The attempt-2 t18
  patch was rebuilt from the attempt-3 one by removing the attempt-3 engine edits (probes/a2-rebuild.py.txt): sha256 038619dd...cc156,
  equal to attempt-2's claim byte for byte; its manifest, recomputed by my script, is e98e235a...73af68 (attempt-2's). So the attempt-3
  engine change is exactly: `holdForUserStop()` (stamp + refreshLifecycle + clearQueue) called first in a whole-session interrupt,
  the stamp removed from `stopOwnedExecution`, and paused child tasks cancelled by the task source. Hub, work router, reconcile and
  store are byte-identical between attempts 2 and 3. The attempt-3 tests run unchanged on PRE.
- Engines: revision 3 (E2 base, 32b1b0dbccffd34e) and revision 7 (shipped, dc790eb1bead5e47) built by me from the read-only shared stock
  into my own ZGW_CONTRACT_ENGINE_CACHE; candidate clones of PRE and POST by buildEngineClone.
- Every heavy command: probes/heavy.sh.txt (df and fseventsd checks, clean `env -i`, `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy
  test|mutation -- perl alarm`, foreground).

## surfaceEvidence (judge item 1)

| id | criterion | surface | invocation | PRE (attempt-2 logic) | POST | artifactRefs |
|---|---|---|---|---|---|---|
| B1 | gc label for owned_running | unit | `bun test test/unit/gc-web.test.ts` (+ my D1 probe) | 3 fail | 19/0 (D1 probe unchanged: live paused keep owned_running, quiet closes, no lifecycle keeps) | L1 |
| B2 | work Stop with a detached eval cell: 0 turns while the Stop stands | real bridge harness | `bun test test/contract/work-stop-evidence.contract.test.ts` (T18-H now counts agent_start after the Stop) | FAIL: 1 turn after the Stop | PASS (0) | L2, L3 |
| B2' | same, my attempt-2 input (nothing sent after the Stop, 20 s) | real bridge harness | probe P3 "nothing sent afterwards" | eval-interrupted notice -> agent_start -> model call 'WSTOP_NOTED' after `session_paused` and after the close | 0 turns; `session_paused` now precedes the aborted agent_end | L4 |
| B2'' | status request + merge notice after a work Stop | same | probe P3 "later instruct" | 1 turn in the window | 0 turns, both held | L4 |
| B3 | owner steer sent before the Stop never reaches the model | real Hub, bridge, candidate engine | `bun test test/contract/agent-stop-evidence.contract.test.ts` case "(attempt 3)" | FAIL: steerCalls 1 | PASS: steerCalls 0, next message answered | L2, L3 |
| B3' | same, my attempt-2 input V18B-1 | gaps rig | probe P1 V18B-1 | (attempt 2: 1 turn after the Stop answered the steer) | 0 turns after the Stop, steer model calls 0, `paused` | L5 |
| R1 | input sent AFTER the Stop is never dropped: owner message racing the Stop | gaps rig | probe P1 V18C-5 (a) | - | answered once (1 turn), Stop lifted | L5 |
| R2 | owner message right after an awaited Stop while the stopped turn still ends | gaps rig | probe P1 V18C-5 (b) | - | answered once (1 turn) | L5 |
| R3 | main's instruct dispatched back to back with a work cancel | real bridge harness | probe P3 "back to back" | reached the model | reached the model (accepted, started) | L4 |

## adversarialCases (judge item 2 and new)

| id | class | expected | POST | artifactRefs |
|---|---|---|---|---|
| A1 | non-owner prompt / steer / follow_up to a held agent | refused | refused agent_session_stopped, 0 turns | L5 |
| A2 | forged well-formed human receipt; expectedTurnId inputs | refused | refused | L5 |
| A3 | idle owner Stop with shell + watch | both end, 0 turns, owner's next message 1 turn | as expected | L5 |
| A4 | agent with a detached eval cell | 0 turns | 0 turns | L5 |
| A5 | non-owner resume_session (F-RESUME, low, unchanged) | - | still lifts the engine hold | L5 |
| A6 | **cleared pre-Stop steer, then a peer request** | peer queued, told once, runs once after the owner | **REGRESSION (F-STRAND)**: Hub main turn stays open after the Stop; C never told; after the owner's next message the owner turn runs once but C's request stays `queued` (190 s window). Without and with a gateway restart. PRE: told 1, runs once after the owner | L6 |

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| L1 | log | gc-web + D1 probe PRE/POST | logs/light-pre.log, logs/light-post.log |
| L2 | log | t18 contracts PRE (7 pass / 2 fail) | logs/pre-t18.log |
| L3 | log | t18 contracts POST 9/0 | logs/post-t18.log |
| L4 | log | work probes PRE/POST | logs/pre-work.log, logs/post-work.log |
| L5 | json | bypass probes POST | out/bypass1-post.json .. out/bypass5-post.json, logs/post-bypass.log |
| L6 | json | cleared-steer probes | out/bypass6-post.json, out/bypass6-pre.json, out/bypass7-post.json |
| P1 | probe | Hub probes V18B-1..4, V18C-5..7 | probes/v18b-bypass.contract.test.ts.txt |
| P3 | probe | work probes | probes/v18b-work-turns.contract.test.ts.txt |

## Judge items 2 and 3

All of attempt 2 still holds on the final bytes (verify-attempt-3.json `item2_still_holds`): q1 attacks, bypass refusals, idle Stop, F-ABORT
on both engines, F-D1, T17 restore (0.05 claims/s, x10 10/0), T17 F1/F6/F7, child-task receipt, main/ungoverned sessions, ownership x3,
task-16 probes. Every gate below ran on the final bytes (the executor's caveat does not apply here).

## Gates (run by this verifier on POST, final bytes)

| gate | result | artifact |
|---|---|---|
| tsc | exit 0 | logs/tsc-post.log |
| call-path units (213 files, every web/i18n, gc, housekeeping and reconcile unit file included) | 3923 / 0; decision-reconcile alone 9/0 | logs/units-post.log, logs/units-decision.log |
| call-path contracts (62 files) | 51/0, 93/0, 30/0; alone 2/0, 2/0, 13/0, 2/0; agent-code-tools not run (env) | logs/contracts-a*.log, logs/ts-*.log |
| F-ABORT | revision 7 6/0, candidate 6/0 | logs/post-abort-rev7.log, logs/post-abort-cand.log |
| plan QA (home scratch copy) | 169/0 | logs/plan-qa.log |
| known failures | 11/19, same 19 names | logs/known-post.log, logs/known-names-*.txt |
| ownership x3 | 48/0 | logs/ownership-x3.log |
| T17 restore | 0.05 claims/s; x10 10/0 | out/restore-spin-post.json, logs/post-restore-x10.log |
| mutation (fresh seeds, full sets) | t18 174/174, t17 30/30, reconcile-work 182/182; 0 survivors; new order guard kills every mutant of the hold call site | logs/mut-*.log, mutation-runs/ |
| manifest re-derive | 78/78, sha256 3a2edc58... equal | logs/manifest-post-rederive.json |
| scan | see verify-attempt-3.json scan | logs/scan-tracked.log |

## Finding F-STRAND (new, high)

Code flow: Hub.dispatchCollaboration returns before the owner-Stop notice while `store.mainTurn(conv)` is non-null (src/hub.ts available()).
The cleared steer's `main.input` is never consumed nor queued in the engine any more, so the Hub's reconciliation calls it
"consumption unknown" and carries it in the open turn until UNCONSUMED_INPUT_RELEASE_TURNS (2) (src/hub.ts 2134-2172). Observed: the turn
stays open after the Stop (agent idle, paused), C is never told, and after the owner's next message C's request is never dispatched
(190 s), with or without a gateway restart; on the attempt-2 bytes the same flow tells C once and runs the request once after the owner.
Fix direction: make the engine's Stop report the client inputs it cancelled and let the Hub mark those main inputs handled.

## Cleanup

Scratch root removed (221109 files, 4.7 GiB); 0 processes left; engine builds and the shared engine hashed before and after.

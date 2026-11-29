# Todo 18 verify-attempt-2: manual QA matrix (independent adversarial verifier)

Tree under test: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t18, HEAD 56046f7f plus the uncommitted todo-18 and t17-restore
files. All 32 files of attempt-2/doneclaim.json `candidateSource.files` match their sha256 (0 mismatches).

Trees and engines (scratch root ~/Developer/zigmini-gateway-wt/.v18b-<id>, created by this verifier and removed at the end):
- POST: byte copy of every tracked and untracked worktree file except the task-18 evidence folder (14285 of 14285 byte-equal) plus a
  node_modules clone, with a scratch git checkout (some unit files need one).
- PRE (fail-first, "attempt-1 logic"): POST with src/hub.ts and src/work.ts rebuilt to their attempt-1 bytes (sha256 c51af861... and
  82fdcf9b..., equal to the attempt-1 doneclaim), src/housekeeping/reconcile/work.ts and the t17 patch at HEAD, and the t18 patch without
  the q1 engine change. Its candidate manifest, recomputed by my script from the patches, has sha256 8a9d5e9e...2e54996, the attempt-1
  manifest byte for byte, so the PRE engine's patched files are exactly attempt-1's. The attempt-2 tests run unchanged on PRE.
  Rebuild script: probes/a1-rebuild.py.txt, manifest script probes/manifest.ts.txt.
- Engines: revision 3 (E2 base, 32b1b0dbccffd34e) and revision 7 (shipped, dc790eb1bead5e47) built by me from the read-only shared stock
  into my own ZGW_CONTRACT_ENGINE_CACHE; candidate clones of PRE and POST built by buildEngineClone for ZGW_OMO_BIN runs.
- Every heavy command: probes/heavy.sh.txt (df and fseventsd checks, `env -i ...` clean env, `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy
  test|mutation -- perl alarm`, foreground).

## surfaceEvidence (judge item 1: the three q1 attacks through the real Hub and bridge)

| id | criterion | surface | invocation | PRE (attempt-1 logic) | POST | artifactRefs |
|---|---|---|---|---|---|---|
| Q1-1 | (A): owner Stop, then the stopped shell/watch exit notices: 0 turns before the owner, 1 after | real Hub, bridge, candidate engine (gaps rig) | `bun test test/contract/agent-stop-evidence.contract.test.ts` case "T18-A (q1)" | FAIL: lifecycle `done`, turnsBeforeOwner 1 | PASS: lifecycle `paused`, 0 turns before, 1 turn after (resume_session: resumed true, turnStarted false, deliveredNotices 0) | L1, L2 |
| Q1-2 | (A): owner Stop, then peer C asks B: queued, told once, runs once after the owner | same | same, case "T18-F/A owner Stop before..." | FAIL: request `completed`, B ran a turn, told 0 | PASS: queued, told 1, 0 prompts to B; after the owner: prompts ["owner","collaboration"], completed | L1, L2 |
| Q1-3 | (A): work Stop, then main's next instruct runs | real bridge harness, Store, WorkRouter, WorkWatcher | `bun test test/contract/work-stop-evidence.contract.test.ts` case "later instruct" | FAIL: instruct accepted, never reached the model (signal timeout) | PASS: instruct reached the model, accepted | L1, L2 |
| Q1-2b | queued peer request across a gateway restart | gaps rig `crash()` + `rebuild()` + `connect()` | probe P1 V18B-1 | n/a (PRE runs the request at once) | PASS: after restart still `queued`, told still 1 (no duplicate), 0 prompts, 0 turns, Stop still stands; after the owner: owner then collaboration, completed once, statuses queued:target_owner_stopped -> running -> result_preparing -> completed (no interrupted/cancelled), lifted 1 | L3 |
| Q1-1b | idle owner Stop of an agent with a background shell and watch | gaps rig | probe P1 V18B-2 | shell and watch stay alive (the Hub returned early for an idle agent) | shell and watch dead, 0 turns in 10 s, `paused`; owner speaks: 1 turn, its only model call answered the owner's message (no separate notice turn) | L3, L4 |
| Q1-1c | owner Stop of an agent while its turn waits and a detached eval cell runs | gaps rig, SENPI_CODEMODE_FOREGROUND_SECONDS=1 | probe P1 V18B-4 | 0 turns | 0 turns in 20 s, sleep child dead, `paused` | L5 |

## adversarialCases (judge item 2: release bypasses)

| id | adversarial class | expected | PRE | POST | artifactRefs |
|---|---|---|---|---|---|
| B1 | prompt / steer / follow_up from a non-owner engine client (the gateway's own client: no interactive_user) to a held agent | refused, no turn | prompt started a turn; steer and follow_up queued | PASS: all three refused `agent_session_stopped`; 0 turns in 10 s; `paused` | L3 |
| B2 | forged well-formed human original-input receipt on a non-owner prompt | refused | n/a | PASS: refused `agent_session_stopped` (the engine refusal does not look at the receipt) | L6 |
| B3 | `expectedTurnId` (the one input the engine refusal skips) on steer, follow_up and a steer-mode prompt | refused or no turn | n/a | PASS: each refused "No turn is running"; 0 turns | L6 |
| B4 | gateway restart / reconnect with a queued peer request | stays queued, told once, runs once | n/a | PASS (Q1-2b) | L3 |
| B5 | recovery replay / auto-continue of an owner message written before the Stop | never lifts | code: reference <= revision never lifts (src/hub.ts liftOwnerStop); a replay meeting the held engine is refused | not run end to end | - |
| B6 | thread tool | cannot release | engine thread tools: thread_answer/archive/close/create/handoff/interrupt/read/rename/send/set_model/set_reasoning, none resumes; inputs from them are non-interactive and refused (B1) | - | - |
| B7 | artifact-read input | stays queued | same Hub gate as peer input (dispatchCollaboration checks before both nextAgentInput and nextArtifactReadInput) | code only | - |
| B8 | merge notice and watcher status request to a stopped work | no release, no turn | held as notices (disposition `handled`) | held as notices, no release; but a turn ran in the same window, see F-WORKWAKE | L7 |
| B9 | `resume_session {mode:"release"}` from a non-owner engine client | (A) says only the owner releases | not paused, nothing to release | RELEASED: resumed true; a non-owner prompt then started a turn while the Hub still says the Stop stands (finding F-RESUME, low) | L4 |
| B10 | owner message sent as a steer while B's turn runs, then Stop (a queued steer) | Stop cancels unstarted input; 0 turns until the owner's next message | 1 turn after the Stop answered the steer | SAME: 1 turn after the Stop answered the queued steer (finding F-STEER) | L3 |
| B11 | work Stop with a running detached eval cell, nothing sent afterwards | 0 turns until main's next instruct | 1 turn | SAME: the cell's "Detached eval cell ... failed. Eval interrupted" notice started a turn and a model call after `session_paused` and after the work was stored `cancelled` (finding F-WORKWAKE) | L8 |

## Judge item 3: the executor's release-turn risk

Not reproduced: agent (contract Q1-1: 1 turn; P1 V18B-2: the only model call after the owner's message answered it), work (P3: one turn
after main's instruct, one model call, mode `again`). What did reproduce is worse and different: B11 (a notice turn while the Stop stands).
Judgement: a short turn that starts only because the owner spoke is not a defect against the plan line "사용자 Stop은 미시작 효과를 취소하고 소유
실행을 종료" or against (A) "the Stop stands until the owner's next input": the Stop ended at that input. It would deviate from the reviewed
design (arch review: held notices go into the owner's own turn), so if it is ever observed it is low severity.

## Judge item 4: attempt-1 findings

- F-ABORT: fixed at the cause and the tests are stronger, not weaker (they now also require one aborted turn of the stopped session and
  receipt failed []). New assertions fail on attempt-1 logic: F2-2 got two stops on A's session (double stop) on revision 7 and on the
  candidate; POST gaps-race (all 3) + collaboration-stop (3) 6/0 on revision 7 and 6/0 on the candidate (L9).
- F-D1: fixed at the cause with my U1 inputs: PRE close (live owned execution under `paused`), POST keep `owned_running`; a quiet paused
  read still closes; a read without a lifecycle now keeps (`no_row`) instead of closing (L10). But the new keep reason has no web label:
  finding F-GCWEB.
- T17 restore loop (attempt-1 F-RESTORE, my Question 4 measurement repeated, 30 s unbound window): PRE 595 firing/ events = 9.91 claims/s,
  host CPU up to 44.9 %; POST 3 events = 0.05 claims/s (one claim plus two 15 s retries), job never seen in firing/ (0 of 1044 samples),
  1 wake after the bind (L11). T17-H/A restore --rerun-each 10: 10/0, 6.56-6.69 s each (bind delivers at once) (L12).
- todo-17 F1/F6/F7: agent-goal-wake (incl. F6) and agent-goal-wake-hub (T17-A, F7) pass in the contract sweep (L13).
- T17-A contract change: only the peer's timing changed to the decision (queued, told 1, prompts to B [] while stopped, then
  ["owner","collaboration"]); the stop marker count, the stopped wake refusal, releaseAfterPeer 0, peerWake refused and releaseAfterOwner 1
  are kept. Matches the operator decision only.

## Mutation coverage checks

- The 3 Hub lines left out of the regions, each mutated by me in a separate tree and run against agent-stop-evidence + agent-goal-wake-hub:
  queue gate disabled: 2 of 4 cases fail; requester notice removed: 2 of 4 fail; lift call removed: 4 of 4 fail. All killed (L14).
- The 4 EQUIVALENT entries: checked by code flow, all valid (the instruct being sent is never a cancel nor accepted; the transmit loop picks
  a non-cancel only with no earlier pending/sending/unknown command, so a pending cancel always goes first; the only command with
  seq == stop.seq is the cancel itself; event seqs are unique).

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| L1 | log | PRE q1 contracts 5 pass / 3 fail: exactly the three q1 attack cases fail | logs/pre-q1.log |
| L2 | log | POST q1 contracts 8/8 with T18_HUB_EVIDENCE / T18_WAKE_EVIDENCE | logs/post-q1.log |
| L3 | json | P1 V18B-1/2 bypass probe POST and PRE | out/bypass2-post.json, out/bypass2-pre.json |
| L4 | json | P1 V18B-2 (idle Stop, non-owner resume_session) | out/bypass2-post.json `idle` |
| L5 | json | P1 V18B-4 detached eval cell, agent | out/bypass4-post.json, out/bypass4-pre.json |
| L6 | json | P1 V18B-3 forged receipt, expectedTurnId | out/bypass3-post.json |
| L7 | log | P3 work status request + merge notice + later instruct, POST and PRE | logs/post-work-turns2.log, logs/pre-work-turns2.log |
| L8 | log | P3 work Stop, nothing sent afterwards, POST and PRE | logs/post-work-quiet.log, logs/pre-work-quiet.log |
| L9 | log | F-ABORT PRE/POST x revision 7/candidate | logs/pre-abort-rev7.log, logs/pre-abort-cand.log, logs/post-abort-rev7.log, logs/post-abort-cand.log |
| L10 | json | D1 unit probe PRE/POST | out/units-pre.json, out/units-post.json |
| L11 | json | restore re-claim probe PRE/POST, 30 s | out/restore-spin-pre.json, out/restore-spin-post.json |
| L12 | log | T17-H/A restore x10 POST | logs/post-restore-x10.log |
| L13 | log | contract sweep | logs/contracts-aa.log, contracts-ab.log, contracts-ac.log, ts-*.log |
| L14 | log | Hub-line mutants | logs/mut-M1-gate.log, mut-M2-notice.log, mut-M3-lift.log |
| P1 | probe | Hub bypass probe | probes/v18b-bypass.contract.test.ts.txt |
| P2 | probe | D1 unit probe | probes/v18b-units.test.ts.txt |
| P3 | probe | work turn probes | probes/v18b-work-turns.contract.test.ts.txt |
| P4 | probe | revision-7 later instruct | probes/v18b-work-rev7.contract.test.ts.txt (logs/rev7-work.log) |
| P5 | probe | restore re-claim probe (attempt 1) | probes/v18-restore-spin.contract.test.ts.txt |

## Gates (run by this verifier on POST)

| gate | result | artifact |
|---|---|---|
| tsc | exit 0 | logs/tsc-post.log |
| call-path units (168 files) | 3166 / 3: all gc-web (F-GCWEB; PRE 19/0, POST 16/3); decision-reconcile alone 9/0 | logs/units-post.log, logs/units-decision.log |
| call-path contracts (62 files) | 55/0, 91/1, 30/0; alone 2/0, 2/0, 13/0, 2/0; the 1 = provider-process :250 (F-PROVIDER) | logs/contracts-a*.log, logs/ts-*.log, logs/*provider*.log |
| plan QA (home scratch copy) | 169/0 | logs/plan-qa.log |
| known failures | 11/19, same 19 names | logs/known-post.log, logs/known-names-*.txt |
| ownership x3 | 48/0 | logs/ownership-x3.log |
| mutation (fresh seeds, full sets) | t18 176/176, t17 30/30, reconcile-work 182/182, 0 survivors | logs/mut-agent-isolation-t18.log, mut-agent-isolation-t17.log, mut-reconcile-work.log, mutation-runs/ |
| manifest re-derive | 78/78, sha256 e98e235a... equal | (script probes/manifest.ts.txt) |
| scan | see verify-attempt-2.json scan | - |

## Cleanup

Scratch root removed (236574 files); 0 processes left; engine builds and the shared engine hashed before and after (logs/engine-hash-*.txt).

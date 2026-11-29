# Todo 18 verify-attempt-1: manual QA matrix (independent adversarial verifier)

Tree under test: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t18, branch feat/agent-isolation-8a5b5044-w3-t18, HEAD 56046f7f
(merge of origin/dev 54101fd7 into todo 17 4375088c) plus the uncommitted todo 18 files. All 23 files listed in doneclaim.json
`candidateSource.files` match their sha256 in the worktree (0 mismatches), and every modified or untracked product/test file is in that list.

Trees (scratch root ~/Developer/zigmini-gateway-wt/.v18-<id>, created by this verifier, removed at the end, see cleanup):
- POST: byte copy of every tracked and untracked worktree file except the task-18 evidence folder (14285 of 14285 files byte-equal, cmp)
  plus a clone of node_modules.
- PRE (fail-first): `git archive 56046f7f` (todo 17 + the same dev merge, without todo 18) plus node_modules, with only the two new
  t18 contract files and their two fixtures (work-stop-model.ts, t18-failing-source.ts) and my probes placed in it.
- Engines: built by me from the read-only shared stock (5.1.79) into my own ZGW_CONTRACT_ENGINE_CACHE: revision 3 (patches of
  5a774c7f, key 4bd5aba13b689e01, the E2 baseline every candidate world clones) and revision 7 (this tree's shipped manifest, key
  a08207ad32a97e5e, the default contract engine). Candidate worlds apply t02..t18 (POST) or t02..t17 (PRE) per world.
- Every heavy command: probes/heavy.sh.txt (df and fseventsd checks before, every 120 s during and after; `env -i HOME PATH USER
  LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 ... env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test|mutation -- perl alarm`, foreground).

## surfaceEvidence

| id | criterion | surface | exact invocation | PRE | POST | artifactRefs |
|---|---|---|---|---|---|---|
| H1 | QA-T18-H: Stop of a running work, one terminal transition after every owned receipt | real bridge harness (test/contract/harness.ts) + real Store, WorkRouter, WorkWatcher | `bun test test/contract/work-stop-evidence.contract.test.ts test/contract/agent-stop-evidence.contract.test.ts` | FAIL: no receipt, run went on, never closed (signal timeout) | PASS: receipt stopped [bash bash_1, terminal bash_2], failed []; exactly 1 `cancelled` transition with bg/mon/block all dead; 1 `cancel-stopped:`; other work's shell+watch alive | L1, L2 |
| H2 | QA-T18-H child task | same | same | FAIL: child kept running, no receipt | PASS: receipt includes task st_..., closed once after all jobs dead | L1, L2 |
| H3 | QA-T18-H registered agent, owner Stop (real Hub) | real Hub + bridge + candidate engine (gaps rig) | same (agent-stop-evidence) | FAIL: hubSawStart false, stopCommands [], B finished normally | PASS: one `interrupt {background:"session"}` to B, B aborted, A untouched (no command named A) | L1, L2 |
| H4 | QA-T18-H on a managed agent session: background shell + command watch stopped by the session Stop; placement | real engine host started like the bridge (agent-terminal-engine fixture, agent-control loaded) | `bun test test/contract/v18-agent-stop.contract.test.ts` (probe P1) | engine refuses `background must be "stop".`; shell and watch stay alive | PASS: receipt stopped [terminal env_1, terminal env_2]; s1 shell and watch dead (pid listing); s2 (same agent, other session) and s3 (ordinary) shells alive; terminal, eval, task and browser sources of s1 registered in the process that answers RPC | L3, L4, L5, P1 |
| H5 | QA-T18-H running-turn path of the same Stop | same | probe P1 test 2 | n/a (refused) | PASS: interrupted true, shell dead at the answer | L4, P1 |

## adversarialCases

| id | criterion | adversarial class | expected | PRE | POST | artifactRefs |
|---|---|---|---|---|---|---|
| F1 | QA-T18-F failed termination | injected stop failure (fixture source on the real engine path) | broken, never cancelled | FAIL (no receipt; PRE log shows f-block stored cancelled/cancel_stopped) | PASS: failed [fixture fixture-holdout], verdict broken/cancel_stop_failed, 1 alert, 0 closes | L1, L2 |
| F2 | QA-T18-F lost ACK | answer dropped after the engine ran the Stop | watcher never closes without receipt | FAIL | PASS: 0 receipts, 0 `cancel-stopped:`; housekeeping D1 closed it only after all jobs were dead (see finding F-D1 for the case where something survives) | L1, L2 |
| F3 | QA-T18-F child unknown | no child list, no lifecycle | unknown, never closes | unit guard (pass both) | unit guard + U3: a quiet read 1 ms before the receipt stays `cancel_unconfirmed`; at/after it closes | L6 |
| F4 | QA-T18-F duplicate Stop | second interrupt cancel after close | no 2nd transition/close | n/a | PASS (H1: 1 transition, 1 close after the 2nd Stop) | L2 |
| F5 | QA-T18-F late result | `completed` on the cancel command after close | stays cancelled | n/a | PASS (H1) | L2 |
| F6 | QA-T18-F stop on an engine without the session Stop (shipped revision 7) | engine capability gap | never cancelled from the answer | n/a | PASS for safety, see finding F-REV7: on rev 7 every interrupt cancel of a work ends `cancel_stop_failed` (broken + alert) and stays open with its executions live | L7, L6 |
| A1 | QA-T18-A elapsed time | time only | no close on time | FAIL: cancelled at ~60 s with bg and mon alive | PASS: closes only after receipt + quiet read; 10-day unit guard stays unknown | L1, L2 |
| A2 | QA-T18-A other work's process | cross-work cleanup | untouched | n/a | PASS (H1 other work alive, waiting_background) | L2 |
| A3 | QA-T18-A other agent's turn / other session's process | cross-agent / cross-session cleanup | untouched | FAIL (no Stop at all) | PASS: H3 (A untouched), H4 (s2, s3 shells alive) | L2, L4 |
| A4 | QA-T18-A browser tabs of other agents, borrowed tabs | cross-owner browser cleanup | owned only | not run on a real Aside (needs a signed-in Aside and the operator's browser; out of bounds) | unit guard passes; placement of the browser source in the RPC process proven by P1 | L4, L6 |
| A5 | Plan acceptance: no new run after a Stop (Q3) | engine wake after Stop | operator decision | PRE also wakes (monitor ticks/exit) | see finding F-WAKE: every owner Stop of a registered agent that owned a shell or watch is followed within ~1 s by an automatic model turn fed by the exit notice | L4 |

## Question 3 (peer request after an owner Stop; exit-notice wake) - evidence only, no decision

- Hub contract (POST, L2 T18_HUB_EVIDENCE): after the owner's Stop of B, C's later request to B ran a turn and completed (`peerRequest.state: completed, bRanATurn: true, bLifecycle: done`).
- P1 (POST, runs post3/post4/post5, L4): managed agent, idle, owning a background shell and a command watch: the session Stop answers with both receipts, then the engine appends `custom_message senpi-monitor:notification` "Monitor event(v18 watch): watcher killed (exit code 1)" and starts a turn (agent_start) that calls the model once (the fixture model answered "ACK"). Running-turn variant: agent_start, agent_end aborted=true, then agent_start again from `senpi-terminal:notification` "Background terminal session env_1 finished: killed (exit code 1).", 1 model call after the Stop. Observed: idle case 3 of 3 runs with a silent watch (post4-post6; 6 of 6 overall, the first 3 used a watch that printed ticks, which wake on their own), running-turn case 4 of 4 runs (post2-post4, post6).
- Ordinary (unmanaged, work/main-like) session, same `interrupt {background:"session"}` with a background shell (P1 test 3, out/agent-stop-post6.json): shell dead at the answer, lifecycle `paused` with a `session_hold`, no agent_start and 0 model calls in a 60 s window. The asymmetry is the engine's `hasExternalPermissionAuthority` branch in stopOwnedExecution: registered agents are not held.
- Risk: with a real model and granted tools, that turn can act on "killed" (for example restart the job); the owner sees the agent running right after pressing Stop. Works and main are held by the engine (stopOwnedExecution stamps the hold only when `!hasExternalPermissionAuthority`).

## Question 4 (T17-H/A restore failed 1 of 4) - cause

Probe P2 (L8): the T17-H/A restore scenario with the reopened agent session left unbound for a measured window. Confirmed by
reproduction and by code flow: todo 17's live-delivery `deliver()` answers a not-yet-bound agent's due job with
`{ ok: false, sessionHeld: true }`; `fireOne` then `restorePending()` (link firing -> pending, rm firing); the live-delivery
`fs.watch(pending)` fires on that link and `replanFor()` starts a new `runDueJobs` pass at once, which claims the job again
(rename pending -> firing). `DEFERRED_RETRY_MS` (15 s) only arms the timer; the watcher bypasses it. Measured: 401 firing/ events in
20.0 s (10.0 claims/s; designed <= 1 claim per 15 s), engine host CPU 12-39 % (ps %cpu samples) while unbound; the job was seen in
`firing/` in 30 of 704 folder samples (4.3 %), which is exactly the before-bind snapshot the test makes. After the bind: 1 wake.
Verdict: real defect (busy re-claim loop, file-system and CPU churn for as long as an agent session stays unbound), and the test
failure is its symptom. Owner: todo 17 engine code (schedule live delivery); todo 18 does not touch it.

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| L1 | log | PRE fail-first run of both t18 contracts (0/6) | logs/pre-t18-contracts.log |
| L2 | log | POST run of both t18 contracts (6/6) with T18_CONTRACT_EVIDENCE / T18_HUB_EVIDENCE | logs/post-t18-contracts.log |
| L3 | json | P1 on PRE (engine refuses, nothing stopped) | out/agent-stop-pre.json |
| L4 | json | P1 on POST (placement, receipts, other sessions, wake) | out/agent-stop-post*.json |
| L5 | log | P1 logs | logs/post-probes*.log, logs/post-agent-stop*.log, logs/pre-agent-stop.log |
| L6 | json | U1-U3 unit probe on the real modules and engine reducer | out/units-post.json |
| L7 | log | work Stop on the shipped revision-7 engine (a-time) | logs/rev7-work-probe.log |
| L8 | json | P2 restore re-claim loop (6 s and 20 s windows) | out/restore-spin-post.json, out/restore-spin-post2.json |
| P1 | probe | managed-agent Stop probe | probes/v18-agent-stop.contract.test.ts.txt |
| P2 | probe | restore re-claim probe | probes/v18-restore-spin.contract.test.ts.txt |
| P3 | probe | unit probe | probes/v18-units.test.ts.txt |
| P4 | probe | rev-7 variant of the work contract | probes/v18-work-rev7.contract.test.ts.txt |

## Gates (run by this verifier)

| gate | invocation | result | artifact |
|---|---|---|---|
| tsc | `bunx tsc --noEmit -p .` on POST (+ my probes) | exit 0 | logs/tsc-post.log |
| t18 contracts PRE / POST | see H1 | 0/6 / 6/6 | logs/pre-t18-contracts.log, logs/post-t18-contracts.log |
| call-path units | 167 files (union of the executor's 112 and `grep` of importers of the changed modules) + decision-reconcile alone | 3032 pass / 11 fail; the 11 are environment-only (no-real-trash needs a git checkout, compaction-original-package needs a cache path named zgw-contract-engine) and pass 13/0 after git-init of the scratch and the rename; decision-reconcile 9/0 | logs/units-post.log, logs/units-rerun.log, logs/units-decision-reconcile.log |
| call-path contracts | 60 files: the executor's A+B plus every contract that imports or starts hub/work/work-watch/agent-control/owned-execution (logs/contracts-all.txt), 3 parts + 3 timing-sensitive alone | aa 47/4, ab 89/2, ac 34/0, reopened-rotation 2/0, update-restart-continuity 2/0, work-routing 13/0. Failures: agent-code-tools T10 x3 (env T10_AST_GREP_SG / t10 probe missing; same on PRE), agent-research x2 (module export error only inside the 19-file batch; 2/0 alone on PRE and POST), **gaps-race Q-11 (fails on POST, passes on PRE: finding F-ABORT)** | logs/contracts-aa.log, contracts-ab.log, contracts-ac.log, ts-*.log, pre-gaps-race-codetools.log, pre/post-agent-research.log |
| candidate engine | `ZGW_OMO_BIN=<candidate t02..t18 clone> bun test agent-collaboration-stop + gaps-race` | 4/2: F2-2 and Q-11 fail (both pin the `abort` wire command) | logs/post-candidate-stop-race.log |
| plan QA | `bun test test/unit/work-watch.test.ts test/unit/work.test.ts test/contract/agent-collaboration-stop.contract.test.ts` on the home scratch copy (rev-7 default engine) | 169/0 | logs/plan-qa.log |
| known failures | 6 files | 11 pass / 19 fail, the same 19 names as task-16 verify-attempt-5 known-names.txt (0 new, 0 gone) | logs/known-post.log, logs/known-names-post.txt, logs/known-names-ref.txt |
| ownership x3 | `bun test --rerun-each 3 test/contract/agent-thread-ownership.contract.test.ts` | 48/0 | logs/ownership-x3.log |
| todo-17 restore | `bun test --rerun-each 10 test/contract/agent-goal-wake.contract.test.ts -t "T17-H/A restore"` | 4/6: 1 x job seen `firing` (the reported failure), 5 x job in neither folder (the two-folder snapshot during the re-claim loop) | logs/t17-restore-x10.log |
| mutation | `ZGW_MUTATION_COUNT=200 bun test test/mutation/agent-isolation-t18.test.ts`, fresh seed 671436176 | 112/112 killed (92 gateway, 20 engine; full candidate set, so the seed does not change the sample), 0 survivors, 0 equivalent; wiring guards killed 15; 4 engine mutants "killed" by patch_context_mismatch (the mutant patch did not apply) | logs/mutation-t18.log, mutation-runs/ |
| candidate manifest | re-derive on my revision-3 build and candidate clone | 14 patches, 77 files, original 77/77, patched 77/77, 0 mismatches; manifest sha256 8a9d5e9e...2e54996, t18 patch 86687143...cb83a7a; shipped manifest and compat.json equal dev and HEAD | logs/rederive.json |
| merge 56046f7f | `git merge-tree --write-tree 4375088c 54101fd7` vs `56046f7f^{tree}` | only CHANGELOG.md differs: the 3 conflict-marker lines removed, both sides kept; nothing else added | (command output in report) |
| scan | temp index (copy of the worktree index + intent-to-add of every untracked file) `zigmini scan <worktree> --scope tracked` | exit 0, 14322 files (46 untracked incl. this evidence, 0 left), status complete, revision 6, total 0; real index unchanged | logs/scan-tracked.log |

## Cleanup

Scratch root removed after this evidence was copied (189381 files); processes left 0; my engine builds hashed before and after (revision 3
unchanged; revision 7 gained only OMO's first-launch preparation stamp); shared engine fe02032d9c0e04aa before and after (read only).
Nothing of mine left in $TMPDIR; older zgw-t13* folders and entries another concurrent run may own were not touched.

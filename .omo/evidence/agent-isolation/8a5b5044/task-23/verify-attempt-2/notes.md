# Todo 23 verify attempt 2: notes (summary in ../verify-attempt-2.json)

## Bytes, trees, environment
- Worktree HEAD 39973947, 17 changed files (14 modified, 3 untracked). sha256 of all 17 equal to attempt-2/doneclaim.json sourceSha256 (one by one,
  0 mismatch). `final` and the git-backed `finalg` copies: diff -rq against the worktree (without .git, node_modules, .omo) empty.
- Attempt-1 bytes were recovered, not rebuilt: the 15 files of the attempt-1 task-23/doneclaim.json were found among the unreachable blobs of the shared
  object store (the attempt-1 scans wrote them through their temporary index), each matching its attempt-1 sha256 (probes/recover-a1.ts.txt, read-only
  `git cat-file`). tool-permissions.ts and main.ts were HEAD bytes in attempt 1. Tree `a1` = pristine 39973947 + those 15 files.
- Trees (scratch under ~/Developer/zigmini-gateway-wt/t23-verify2-root/trees): head (git archive 39973947), a1, final; finalg/headg (git clones at
  39973947, finalg + the 17 files) for every git-dependent gate; qag (finalg copy + todo-16 verify-attempt-5 probes + scratch/rederive.ts); a1p/finp/headp
  (= a1/final/head + my probes; headp also carries the final test/ folder so the probe can load the t23 guard helpers); mutA/mutB (finp with one Hub line
  mutated by hand, see "manual mutants").
- node_modules: APFS clone (`cp -c -R`) of ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-int/node_modules; bun.lock and package.json sha256
  equal to the worktree's; symlinked into each tree. tsc 7.0.2; negative control (one injected type error) exits 1 (logs/g-tsc-negative-control.log).
- Engines built from the read-only shared stock through the slot launcher: rev-3 E2 source key ec3638df7001773e (patches of a508da9b, manifest text =
  test/fixtures/agent-isolation-baseline.manifest.json), rev-7 contract engine key a08207ad32a97e5e (final host/omo-check/patches). Own caches.
  Shared engine digest (path, size, mtime of 70291 entries) before and after: 32ef3df833a50de8 both (logs/shared-engine-digest.txt).
- All heavy commands ran through the dev slot launcher in the foreground of my chain scripts, clean env, perl alarm (probes/heavy.sh.txt). Min free disk
  73 GiB; fseventsd RSS max 71 MB; post-run CPU waits at most 9 s. No run was stopped by a guard.
- Void runs (kept in logs/void): the first chain try (engine cache folders did not exist); a whole-unit run stopped after 1 minute to split the chain
  under the 2-hour session limit; a whole-unit run on the archive tree without .git (6210/5 + private-strings 26/2: the 6 extra failures are
  `git ls-files`/`rev-parse` in a tree without .git; the counted run is on finalg). The email-shaped fixture literal in the unit logs is replaced by
  `<email-shaped-fixture-literal>` in the copies here.

## Attempt-1 findings, fail-first on attempt-1 bytes, pass on final
- F9 (T22-A binding_missing): the existing T22 block on the real engine. a1: 2/2 FAIL, T22-A results[3..5] = binding_missing (t22-a1-1, -2).
  final: 3/3 PASS (t22-final-1..3) and a 4th time in the todo 17-19/22 gate (76/0). Manual mutant mutB (Hub settle retires unfiltered,
  `retire(conv)` at hub.ts:3546): T22-A FAILS with collaboration_http_403 (m-hub-retire-t22) - the committed T22-A kills that mutant.
  My deterministic attempt E6 (owner writes while the stage continuation's model call is parked) passes on a1, final and mutB: there the owner input
  joins and is consumed inside the stage turn, so it does not reach the F9 window (owner bound after the last model step, before agent_settled). E6 is
  kept as a regression row only, not as fail-first.
- F1 (revoke-all while parked): unit U4c a1 FAIL (waiting_owner, 0 replies) -> final interrupted, 1 reply. Engine E7 a1: R waiting_owner forever, main
  never told -> final: R interrupted, one final_reply for main. U4 (revoke + reopen before allow): a1 R waiting_owner -> final interrupted at the revoke,
  a late allow answers decision_conflict, nothing queued.
- F7 (revoke-all, not parked, pre-existing): U4b a1 and HEAD FAIL (waiting_owner, 0 replies) -> final interrupted, 1 reply. Engine E8 a1 same hang -> final
  ended once. E10 (revoke-all while B's asking run is still open, parked in the model right after the card): a1 R waiting_owner, main never told ->
  final R interrupted at the revoke, one final reply, no permission turn.
- F2 (guard-refused owner-turn stage continuation): engine E5 a1 FAIL (main's later request to A stays queued 90 s, nextStage true, blocked x2) ->
  final: later request completed, nextStage false, stage.rejected 1, blocked once. Manual mutant mutA (the Hub catch line hub.ts:3070 removed): E5
  FAILS exactly like a1 (m-hub-stage-catch-E5). No committed test stages a guard-refused body (grep of test/contract and test/unit: only the t23 unit
  guard, which calls Store.rejectStageInput directly) - see new finding F11.
- F3 (deny before the owner's message): U1 a1 FAIL (after the owner input R stays waiting_owner and the queued deny is admitted) -> final: R interrupted
  at the owner input, 1 reply, the deny continuation rejected+quiesced, its admission refused (activation_revision_conflict).
- F4 (Stop while parked): N1 (Hub.interrupt) a1 FAIL (R stays waiting_owner, later resumed) -> final interrupted, 1 reply, later allow and owner input
  resume nothing. Engine E3 a1: R waiting_owner, allow queues the continuation -> final: R interrupted, exactly one final_reply, permission turns 0.
  But see F10: the requester's reply is not delivered to its model.
- F5: U6-with a1 FAIL (X admitted with R's stage continuation id and committed R's staged file into another request) -> final refused
  input_source_mismatch, nothing sent. Control without the field unchanged (stage invalidated, send refused transfer_scope_changed). The
  collaboration_stage case still requires the binding to name that stage's own continuation (store.ts admitAgentInput).
- F6: early return removed; AgentArtifacts.stage (src/agent/artifacts.ts:65) returns the sealed stage. E4 final: identical replay right after the allow
  200 same artifact, late replay 200 same artifact, other submission 409, 1 intent, 1 stage input, 1 stage turn, 1 request from A, exports unchanged.
- F8 (no fix by decision): confirmed by code flow. Allocators are called only at hub.ts:845-846 (finalize at the asking run's settle), hub.ts:983
  (DecisionService answer listener) and collaboration.ts:434 (after the stage answer). No startup or reconnect sweep.

## Attempt-1 confirmations re-run on final
- E1 allow during the owner's parked turn + second owner message: owner turns ONE, TWO, then one permission turn; R completed; main told once.
- E2 deny while parked: R interrupted, main told once (reply turn ran), card closed, a later request to B consumed.
- U2 ACK loss: unknown, unresolved_delivery, nothing re-queued, replay adds nothing. U3 rotation: permission_outcome_conflict, ended once. U5 duplicate
  deny: decision_conflict, one end. U7 cancel parked: ended once. D1/D3 guards, Q07-T12 and security-check inventory: those test files are byte-equal to
  attempt 1 (sha256 in both doneclaims), so the attempt-1 strictness judgement stands; all pass in the whole unit run.

## New adversarial cases
- N2 Stop twice then deny: 1 reply. N4 deny queued (agent idle) then Stop: queued deny rejected, 1 reply. N5 revoke-then-Stop and Stop-then-revoke: 1 reply
  each. N6 revoke-all twice: 1 reply. N7 allow queued while parked then Stop: allow rejected+quiesced, never admitted, 1 reply. N8 the new Store Stop step
  on an executing request (not held): ends 0, nothing changes. N9 revoke-all while R executes with no card: R untouched. In U1, U4, N1 and N8 (the rows
  that record it) the independent request and R's child keep their state: one denied, revoked or stopped request never marks the collaboration terminal.
- N3/E9 Stop while R waits on its card with NO owner input (held, not parked): final ends R at the Stop (1 final reply). HEAD keeps R held; an allow then
  queues the continuation behind the Stop and R ends only at the owner's next message, leaving that continuation queued. So the Stop change
  covers "held on its own card", not only "parked" - consistent with the operator text, noted as F13. Todo-18 Stop for executing requests is unchanged
  (N8; todo-18 QA command 169/0; agent-stop-evidence and work-stop-evidence 76/0 gate; collab batch 2 incl. agent-collaboration-stop 20/0).

## F10 (new, blocking): after the owner's Stop ends R, its requester's reply is held behind R's still-pending card
- endHeldOnOwnerStop (store.ts:2474) ends R but leaves R's 294 card pending. nextAgentInput skips a reply whose request still has a pending linked
  decision (store.ts:1108 -> agentRequestBlocked, store.ts:1649), so main's reply activation stays `queued`.
- D-stop (final): final_reply(owner_stop) and one UI notice reach main at once, but the reply activation stays queued; no prompt to main, no main model
  call. D-stop-card: still queued after a second wakeCollaborationReplies, and still queued 60 s after the owner then answers the card (deny 200 ->
  request_blocked on B; nothing wakes main). In E3/E9 main's reply turn ran only after B's later owner message happened to wake replies.
- Contrast on the same rig: D-deny (card answered) -> main's reply turn runs at once, consumed and quiesced; todo-18 Stop of an executing request ->
  main's reply turn runs (GAPS_OBSERVATIONS in g-t18-stop.log / g-collab-2.log). The operator text says Stop ends R and C is told; with an agent
  requester C its model is not told until an unrelated later wake, and the dead card stays in the inbox (an allow on it answers 200).
- HEAD had the same hold for a request ended by an owner input while its card was pending (D-stop on headp: reply queued); Q1 removed that path, and the
  new Stop path reintroduces the state. Suggested fix: close R's pending linked cards when the Stop ends R (as revokeAll does) and wake replies after
  every terminal refusal on the dispatcher path.

## F11 (new, blocking): two load-bearing attempt-2 lines are pinned by no committed test
- Hub F2 catch (hub.ts:3070, rejectStageInput on a definite refusal): mutA shows it is the whole F2 fix on the real path; no committed unit or contract
  reaches it. The executor's statement "covered by real-engine contracts" is wrong for this line (it is right for the settle filter, see mutB).
- F1 route wake (tool-permissions.ts:1581 deps.accessRevoked, main.ts:500 wiring): grep finds no test; E7b (same as E7 without the wake) shows no notice
  and no reply bookkeeping within 30 s, so the line is load-bearing.
- The plan's mutation ratio is met (51 of 54 new cases are mutation sentinels), but its TDD rule pins each failing case before the fix; F2's real failing
  input (E5) and F1's requester notification on the route were scratch probes that were removed.

## F12 (observation, non-blocking, pre-existing): under revoke-all the requester's reply turn is refused
- D-revoke final: R ends, final_reply(agent_access_blocked) + notice once, then the reply activation is rejected at admission
  (agent.collaboration.rejected + blocked on main); main's model gets no reply turn. HEAD does the same to a reply queued before a revoke-all
  (D-revoke on headp). The requester is told once through the final_reply/notice; whether a result-less reply should pass a revoked target's gate is
  outside todo 23.

## Executor claims
- Mutation: confirmed on fresh seeds 751438506 and 6210145: 226/226 killed each, 0 survivors, EQUIVALENT empty; 51 guards, all in the mutation guard
  sets, of 54 new cases (94%).
- agent-tool-engine: 8 failure names on final, the identical 8 on pristine HEAD in the same environment (the executor saw 9 on both; the extra T06-A
  cleanup row failed on both trees in their run).
- T12: fails only inside the full shared unit run (6214/1 on final, same row as verifier 1's HEAD run 6163/1); passes alone on final and on HEAD.
- Hub settle filter covered by the real-engine T22-A: confirmed (mutB killed). Hub stage-refusal catch covered: not confirmed (F11).

## Not verified
- D10 peer code read (test/contract/agent-code-tools.contract.test.ts T22-A): not runnable in this environment on either tree (t10.registry extension
  missing with the rev-3 source, engine_hash_mismatch with rev-7, T10_AST_GREP_SG unset); HEAD control fails identically. D10 peer scan
  (agent-skill-workspace T22-A) passes in the todo 17-19/22 gate.

# Todo 23 verify attempt 3: notes (summary in ../verify-attempt-3.json)

## Run history
- Part 1 (15:45-16:09Z): engines, unit probes, engine probes on final and attempt-2 bytes. Stopped by the binding fseventsd guard (RSS
  1.3-1.95 GB sustained, CPU ~100% with no heavy slot of mine running; logs/fseventsd-watch.txt, logs/STOP-1-transient.txt,
  logs/STOP-2-sustained.txt). An earlier single 613 MB sample was transient (fell to 146 MB within a minute); after that I stopped only on a
  sustained level (12 samples over 60 s), the rule the orchestrator then confirmed.
- The operator restarted fseventsd (new pid, 4 MB). Resumed on the orchestrator's order at 16:22Z with one change: `env -i` also passes
  PI_SESSION_FILE (probes/heavy.sh.txt). Part 2 = chainB (logs/chainB-part1.out) and chainC (logs/chainC.out). The background session has a
  2-hour cap, so I ended chainB after collaboration batch 1 with a planned STOP flag (logs/STOP-3-planned-split.txt; the remaining steps logged
  SKIPPED and were rerun in chainC). One launch was killed by the tool's own 36 s timeout (my timeout was read as ms); its partial e-diag-finp log
  is in logs/void, and I removed that run's temp folder. fseventsd stayed at 6-12 MB RSS for all of part 2; minimum free disk 61 GiB (part 1),
  72 GiB (part 2).
- The heavy-dev folder (~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/heavy-dev) is not a git checkout, so I could not print its commit; I used it
  as given.

## Bytes, trees, environment
- Worktree: 17/17 files equal to attempt-3/doneclaim.json sourceSha256 (0 mismatch). src/main.ts equals HEAD. trees/finalg and trees/qag (git
  clones --shared at 39973947 + the 17 files): `diff -rq` against the worktree (excluding .git, node_modules, .omo) empty.
- Attempt-2 bytes: recovered read-only from the unreachable blobs of the shared object store (`git fsck --unreachable --no-reflogs`, 1975 blobs,
  probes/recover.ts.txt): 17/17 attempt-2 files found by sha256 (incl. the attempt-2 src/main.ts route wake). a2g = HEAD + those files; a2p = a2 +
  probes; a2t = a2 src + the final test/ folder.
- Mutants by hand on copies of the final bytes: mutA (hub.ts F2 catch line removed), mutW (Hub hook back to publish-only), mutC (Store
  card-close line removed); tscneg (one injected type error). Exact diffs are in the step logs' trees; one line each.
- node_modules: APFS clone (`cp -c -R`) of ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-int/node_modules, symlinked into each tree;
  bun.lock and package.json sha256 equal to the worktree's.
- Engines (own caches, built through the slot launcher from the read-only shared stock): rev-3 E2 source key 4bd5aba13b689e01 (5a774c7f patch
  set) - used. ec3638df7001773e is the same patch set keyed by test/fixtures/agent-isolation-baseline.manifest.json (= the 5a774c7f manifest plus
  one "about" field); same revision-3 engine, different cache key. rev-7 contract engine a08207ad32a97e5e from the tree's patches.
- Shared engine digest (path, size, mtime of every entry): 32ef3df833a50de8 / 70291 before, after part 1 and after part 2.

## F10 (Stop leaves R's 294 card pending; requester's reply held) - fixed
Unit probes (real Store, Hub, DecisionService, 294 ledger; requester head = Store.nextAgentInput("main")): final 16/0, attempt-2 10/6, HEAD 10/6.
| path | final | attempt 2 | HEAD |
| --- | --- | --- | --- |
| F10-1 Stop parked | card closed (collaboration_request_ended), reply is main's head, 1 reply, later allow 409, 0 continuations | card pending, head null, later allow 200 | same as a2 |
| F10-2 Stop held, no owner input | closed, head | pending, head null | R stays waiting_owner (old rule) |
| F10-3/4 allow queued (parked / idle), then Stop | interrupted, head, continuation rejected; the allow already closed the card | same | owner input ended R / Stop does not end R |
| F10-5 deny, F10-8 rotation, F10-9 card cancelled | head, 1 reply | same | same |
| F10-6 owner cancels the held R | cancelled, card closed, head | card pending, head null | same as a2 (pre-existing hold, now fixed) |
| F10-7 revoke-all parked | closed, head, finalRepliesQueued true | closed, head | closed, head |
Engine (real engine, gapsRig as T23-S): D-stop final: card closed, reply consumed, main's reply turns 1, permission turns 0; attempt 2: card pending,
reply queued, 0 turns. D-stop-card final: closed at once, deny afterwards 409, 1 reply turn; attempt 2: pending, second wake nothing, deny 200, reply
still queued, 0 turns. Committed tests on attempt-2 source with the final tests (a2t): t23 guards 50/4 (the changed Stop guard, both F10
card-close guards, the F11 signal guard), T23-S FAIL (reply queued), T23-R FAIL (reply queued).
Card-close rule attacks:
- Scope (S1): owner cancel of R while another request R2 on the same agent and an owner-turn card are pending: only R's card closes; R2's card and
  the owner card stay pending (decision and tool request). The SQL filter is collaboration_request_id only.
- S2: Stop while R and R2 are both held on their own cards ends both and closes both; the owner-turn card stays pending (F13 behaviour).
- S3 close twice: Stop closes the card (revision 2, collaboration_request_ended); revoke-all, reopen, revoke-all leave it identical; 1 reply, 1 final
  reply event. closePendingRequests selects only 'pending' tool requests and updates only pending/needs_review decisions.
- "Allow after Stop -> 409" fits Q1: nothing resumes (F10-1 continuations 0; engine E3 and O-stop-twice allow 409, permission turns 0).
- Executor's estimate (other linked decisions): confirmed for owner QUESTIONS (new finding F14 below). Security-hold kinds not probed.

## F11
- (a) hub.ts F2 catch: removed by hand (mutA) -> committed T23-G FAILS (main's later request to A stays queued, blocked
  collaboration_security_review_required). On final T23-G passes (plan QA 13/0, batch 1).
- (b) main.ts equals HEAD; accessRevoked exists in neither HEAD nor the final bytes (attempt-2 only), so no other caller lost it.
  T23-R FAILS with the Hub hook reverted (mutW) and on attempt-2 source (a2t); passes on final. Engine RV-parked / RV-held / RV-asking on final
  with NO manual wake: R ends, card closed, exactly one final reply and one end notice, reply activation taken up (then rejected = F12); on
  attempt-2 bytes RV-parked and RV-held leave the reply queued 60 s with no end notice.
- Notices: every flow has one earlier "Sent a collaboration request" notice (diagnostic N-stop/N-revoke/N-deny, logs/e-diag-finp.log); each end
  adds exactly one "ended without a result" notice. My first engine assertions counted the request notice too, so 8 cases there fail only on that
  probe expectation (all product fields match; logs/e-probe-finp-table.txt).
- Design (code read, final bytes): every result-less final reply is queued by replyWithoutResult (store.ts:1254) after writeAgentRequest queued a
  status event (store.ts:1212), so onCollaborationEvents runs one microtask later (store.ts:1230-1237). The hook (hub.ts:681) wakes only when
  finalRepliesQueued (store.ts:1266). Synchronous wakes (hub.ts:726, 1010, 1033, 3063, 3135) drain the outbox first (hub.ts:866), so the microtask
  then only publishes. One end notice per final reply in every engine row; no storm. While omoStatus is not ready the wake returns before draining
  (hub.ts:865), so the outbox persists (pre-existing behaviour).
- Mutation note: neither operator (relational flip, statement deletion) generates a mutant for hub.ts:681 or store.ts:1214, so the fresh-seed runs do
  not reach them; the hand removals above (mutW -> T23-R; mutC -> 3 unit guards + T23-S) are what pins those two lines. The wake's inbox refresh
  (hub.ts:863) is in the sample and killed.

## F12 (pre-existing, confirmed by code flow; final not worse)
hub.ts:2996 admitAgentInput -> store.ts:1167 claimAgentActivation -> store.ts:1594-1595 checkAgentAccess on target B -> store.ts:1069 gate.assertAccess
(the admission gate checks only an agent sender, collaboration-admission.ts:21-38; main has none) -> store.ts:1073-1075 B is 'blocked' -> throws
agent_access_blocked -> hub.ts:3061-3062 rejectQueuedAgentInput (store.ts:1116). HEAD: same chain (store.ts:1063, 1555-1556; hub.ts:3007). The
executor's first location (store.ts:1075) is the one that fires. Engine RV-* rows show exactly this, and main is told once through the final reply
and notice.

## F14 (new, medium, non-blocking, pre-existing)
An ended collaboration request with a still-pending linked owner QUESTION keeps holding its requester's reply (Store.agentRequestBlocked):
Q1 owner cancel, Q2 owner input, Q4 Stop on a request holding both its card and a question -> R ends, the question stays pending, the requester's
head is null. Identical on final, attempt 2 and HEAD. Q3: Stop does not end a request held only on a question. Not introduced by todo 23; final not
worse. Same class as F10: candidate follow-up (decide whether ending a request closes or detaches its linked questions).

## Confirmed again on final (attempts 1-2)
E1 (allow during the owner's turn: owner inputs first, R resumes once, 1 permission turn), E2 (deny parked), E3, F9 (T22 block 3/3 on exact signals
+ T22-A in the 17-19/22 gate), D1/D3/F1/F3/F4/F5/F6 through the t23 guards 54/0, T23-P/H/B/G in plan QA, orders (deny-Stop, Stop twice, Stop-revoke,
allow-in-turn-Stop) one reply each. Q2 resume once: T23-H passes; E4/E6 stage replays were not re-run in this attempt (T23-H/T23-B and T22 3/3
cover the resume-once path; attempt-2 E4 evidence stands for the unchanged stage code).

## Scan
- `zigmini scan <copy> --scope tracked` with a temporary GIT_INDEX_FILE (17 changed files + all task-23 evidence force-added; 292 staged).
  First run: 1 credential-assignment finding in my own evidence copy logs/g-att-engine.log:40, the attachment-engine fixture prompt dump with
  the SDK fixture value `session_id` = "prompt". I replaced that literal (and the fixture PNG base64 on the same line, while locating it) with
  placeholders in my evidence copy only; no rule, allowlist, baseline or test changed. Rerun: exit 0, didScan true, total 0, real index unchanged.
  The unit log's email-shaped fixture literal is likewise replaced by <email-shaped-fixture-literal>.

# Todo 23 attempt 3 - progress (resume point)
Scope: F10 (Stop leaves R's 294 card pending -> requester reply held), F11 (committed tests for hub.ts:3070 F2 catch and the revoke-all
route wake tool-permissions.ts:1581 / main.ts:500, plus a test for F10), record F12/F13. Then full gates once, reports. No commit.
Inputs: verify-attempt-2.json, verify-attempt-2/ (probes zz-v23b-*.txt: D-stop, D-stop-card, E5, E7b).
Worktree bytes at start = attempt-2 final bytes: 17/17 files equal to attempt-2 doneclaim sha256 (mismatch: []).
Run root ~/Developer/zigmini-gateway-wt/.t23-root (scripts/heavy.sh = dev slot launcher at 93896538, logs/).
Engines: rev-3 E2 source from the 5a774c7f patch set (as attempt 1/2, key ec3638df7001773e expected); rev-7 contract engine from this tree.
- Engines rebuilt: rev-3 E2 source from the 5a774c7f patch set -> key 4bd5aba13b689e01 (same key task 22 documents for this set; attempt-1/2 folder name ec3638df came from a patch dir I can no longer trace, both revision 3); rev-7 a08207ad32a97e5e. Shared engine digest before: 6aa52164013ba773 63344

## F10 fail-first (attempt-2 bytes, verifier probe D-stop/D-stop-card, log a3-ff-dstop)
- D-stop: R interrupted, main's reply activation reply:queued:false, mainModelCalls [], promptsToMain 0 (final_reply + notice only).
- D-stop-card: card pending after Stop; second wake -> still queued; deny 200 -> card closed (collaboration_request_ended) but no wake,
  reply still queued after 60 s, mainReplyCalls 0. Reproduced = FAIL as the verifier saw.

## F10 cause (confirmed by code flow + fail-first)
- endHeldOnOwnerStop (store.ts:2474-2490) makes R final through refuseAgentRequest -> replyWithoutResult queues main's reply activation, but R's
  294 card stays pending (no path closes it). nextAgentInput (store.ts:1108) skips main's reply while agentRequestBlocked(R) (store.ts:1649-1654)
  finds that pending linked decision. Only revoke-all closes 294 cards (tool-permissions.ts:1124-1130); owner cancel (cancelAgentRequestTree,
  store.ts:1856-1896) leaves them too, so a cancelled held R has the same hold (code flow; estimated, not probed).
- Answering the card after R ended closes it (store.ts:4244-4262 collaboration:ended) but nothing wakes the reply (D-stop-card).
## Design (one rule each)
- F10: a collaboration request that becomes final closes its pending 294 cards, the same way revoke-all closes them (tool request cancelled,
  decision closed). One helper in tool-permissions shared by revoke-all and the new closeCollaborationCards; called from Store.writeAgentRequest on a
  final state, so Stop, refusals, owner cancel and every later final path share it. The Hub's wake refreshes the decisions so pages see the card closed.
- F11 route wake: the route-level wake (tool-permissions.ts:1581 deps.accessRevoked + main.ts:500 wiring) is wiring no test can reach without a
  real main.ts process. Replace it with one Hub rule: when a Store transaction queued a result-less final reply, the Hub's existing
  onCollaborationEvents hook (hub.ts:679, one microtask after the transaction) wakes the replies. Revoke-all (and any other final-reply path) then
  tells the requester without per-route wiring; deps.accessRevoked and the main.ts line are removed (no parallel copy).
- F11 F2 catch (hub.ts:3070): committed real-engine contract case (verifier E5 input) via t22World with an optional MessageGuard.
- Code: F10 rule + Hub final-reply wake applied; route accessRevoked + main.ts wiring removed (main.ts back to HEAD). Guards t23 53/0 (2 new F10 guards, Stop guard: later allow now 409). New contract cases T23-S, T23-R (tool-permission file, shared heldOnCard helper, T23-P moved onto it), T23-G (read-engine file, t22World guard option). tsc 0.
- a3-c-tp: T23-P/S/R pass on fixed bytes.
- a3-c-re: F3, T23-H, T23-B, T23-G pass on fixed bytes (T23-G row rejected 1, stageTurns 0, nextStage false, later completed).
- Fail-first on attempt-2 bytes + new tests (a3-ff-a2-unit, a3-ff-a2-tp): unit F10 guards x2 + changed Stop guard FAIL; T23-S FAIL (reply:queued:false, 60 s), T23-R FAIL (reply:queued:false).
- Removal proofs (final bytes with one line removed by hand): hub.ts F2 catch removed (mutA) -> T23-G FAIL (a3-rm-catch); Hub final-reply wake
  reverted to publish-only (mutW) -> T23-R FAIL (a3-rm-wake); Store card-close line removed (mutC) -> F10 unit guards x2 + Stop guard FAIL
  (a3-rm-close-unit) and T23-S FAIL (a3-rm-close-tp). Copies removed after.

## F12 (record only, not fixed)
- Symptom (verifier D-revoke, confirmed there): after revoke-all ends R, main gets final_reply(agent_access_blocked) and one notice, then its reply
  activation is refused at admission (agent.collaboration.rejected / blocked on main). HEAD does the same for a reply queued before a revoke-all.
- Where (estimated by code read, not probed by me): Hub dispatch -> Store.admitAgentInput (store.ts:1133-1183) runs the access gate for the
  reply's request; the authority branch of checkAgentAccess (store.ts:1066-1078, line 1075) or the admission gate (src/agent/collaboration-admission.ts:31-34)
  throws agent_access_blocked because the request's target agent B is 'blocked' after revoke-all; the Hub then rejects the queued input
  (hub.ts:3057-3059 rejectQueuedAgentInput). Decision needed: whether a result-less reply should pass a revoked target's gate.
## F13 (accepted, kept)
- Stop also ends a request waiting on its own card with no owner message (endHeldOnOwnerStop, store.ts:2474+): matches the operator's option
  text ("R을 멈추려면 카드에서 거부하거나 Stop을 누르면 됩니다"); HEAD kept it held until the owner's next message. Kept as is.
- a3-mutation-pre (seed 459279042): 229/232, survivors: finalRepliesQueued >/>= and deletion, Hub wake refresh deletion. Guards added (inbox action.resolved after Stop; finalRepliesQueued signal). t23 54/0.
- a3-mutation-pre2 (seed 450237044): 232/232, 0 survivors. Candidate final bytes. Next: verifier probe re-check on a scratch copy, then gates.
- Verifier probe re-check on the candidate bytes (scratch copy chk, removed): unit probes zz-v23b 19/0 (a3-chk-unit-probes); engine E3 pass
  (allow after Stop now 409, card closed), D-stop reply:consumed:true (was queued), D-deny consumed, D-revoke reply:rejected (F12, same as
  attempt-2 and HEAD); E7 fails only on mainReplyStarts 0 = F12, identical to the verifier's attempt-2 final and HEAD rows (e-probe-final/head).
- GATES on final bytes (17 files). a3-g-tsc exit 0, 0 lines; a3-g-units 6217/1 (T12 generate_image, known pre-existing).
- a3-g-t23 54/0; a3-g-collab-1 20/4 (the 4 known Q-10; +T23-S/R/G); a3-g-collab-2 20/0.
- a3-g-t17-19-22 76/0 (T22-A passes); a3-g-t18-stop 169/0; a3-g-att-api 35/0; a3-g-att-engine 27/0.
- a3-g-rev7 2/0; a3-g-ownership-x3 48/0; a3-g-known-19 9/19, exactly the 19 known names.
- a3-g-affected 20/0; agent-tool-engine final 9 failures = pristine HEAD 9 failures, identical names (a3-g-tool-engine-final/head).
- a3-g-planqa-23 13/0 (fresh copy, identical bytes); a3-g-t16 16/0; a3-g-rederive 16 patches, 83 files, 0 unlisted, manifest 06dbcc48...
- a3-g-mutation-1 MUTATION_RESULT seed=1650821956 killed=232/232 ms=157704; a3-g-mutation-2 MUTATION_RESULT seed=732512104 killed=232/232 ms=156649; 0 survivors. ALL GATES DONE (scan last).
- Cleanup done (scratch removed, shared engine digest 6aa52164013ba773/63344 before = after, no TMPDIR leftovers, no process). Reports next, then scan x2.
- a3-scan-1: exit 0, didScan true, total 0, real index unchanged. doneclaim.json written. Final scan 2 next; nothing written after it.

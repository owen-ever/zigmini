# Todo 26 independent verification, attempt 2 (gateway work 8a5b5044)

Verifier: senpi-task st_01a24369, Claude Opus 5.5. This attempt only verified. No product or test file in the worktree was edited, and nothing was committed or pushed. The machine-readable verdict is ../verify-attempt-2.json; the QA matrix is task-26-manual-qa.md.

## Bytes and trees

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t26, HEAD 474dcca5, uncommitted. All 24 files match `../attempt-2/doneclaim.json` sourceSha256 (24/24), and the changed and untracked set outside .omo equals the doneclaim list.
- Own scratch: ~/Developer/zigmini-gateway-wt/t26-verify2-root, outside $TMPDIR. It holds:
  - `headg`: a git clone at 474dcca5;
  - `finalg`: headg plus the 24 files (`diff -rq` against the worktree is empty);
  - node_modules: an APFS clone of the int worktree's (package.json and bun.lock sha256 are equal in all three);
  - `a1reg`: final with the attempt-1 regions and order assertion;
  - `handmut`: final, for hand mutants (restored, `diff -rq` equal afterwards);
  - `racemut`: final without the newest-read check;
  - `headfix`: pristine plus only the three tree-list fixes.
- Engines are my own, built offline from the shared read-only stock 5.1.79 with the previous verifier's scripts: contract engine 5.1.79-zgw.10 (key 5.1.79-3be88f96dda4a94a) and E2 revision 3 (patches of 5a774c7f). The shared stock digest was 0c69e1e443220248 before and after (logs/engine-build.log). My engine digests were unchanged across every heavy run (pre/post lines in each log).

### The attempt-1 bytes are gone

The task asks for fail-first on the attempt-1 bytes. The attempt-2 executor removed its attempt-1 snapshot (`.t26-root/a1`, ../attempt-2/cleanup.md). I could not recover those bytes:
- the 21 attempt-1 sha256 values (../doneclaim.json) match none of the 2047 unreachable blobs;
- they match no `web/agents.js` under ~/Developer, $TMPDIR, /tmp or ~/.zigmini-gateway;
- there are no local APFS snapshots.

So every "fail-first on attempt 1" below is one of:
- (a) the previous verifier's real-surface record on the hash-verified attempt-1 bytes (../verify-attempt-1);
- (b) my own run on a copy that carries the exact attempt-1 test-side change, reconstructed from (a)'s logs (regions, order assertion), where the product code involved did not change between attempt 1 and attempt 2 (tool-catalog.ts, tool-permissions.ts and store.ts hashes are equal in both doneclaims);
- (c) my own run on pristine 474dcca5 for the UI, which lacks every attempt-2 behaviour just as attempt 1 did.

Each item names which one it uses.

## Judgements

1. N1 (H-G02): fixed for the reported case, but a new honesty gap remains (F2), and the create screen regressed (F1).
   - Final: the editor reads GET /api/agents/:id/runtime once per open. Saved alpha+beta with applied alpha shows "In the / menu now (1): alpha" (CAN) and "Saved, not in the open session yet (1): beta" (CANNOT). The real `/` menu is [skill:alpha].
   - No session, not_ready, unknown (malformed report) and a failed read (network error) are each honest: no-session tip in CAN; "hasn't loaded" and "couldn't confirm" in CANNOT.
   - Only the newest read counts. An old not_ready answer held in the page and released after the newer applied read does not repaint. A late read of S does not touch B's box. The same scenario on a hand mutant without `if (agentView.runtime.seq !== seq) return;` shows the old answer winning, so the scenario discriminates.
   - Fail-first (c, and a: ../verify-attempt-1/qa/qa.json "H-G02 skills in the editor"): "2 allowed skills: alpha, beta" with the menu tip and 0 runtime reads.
   - F2: hub.ts `appliedSkills` puts `ready` and `missing_resource` skills in the `/` menu, but web `skillsRuntime` counts only `ready`. With beta missing_resource, the real menu lists skill:beta while the box says "In the / menu now (1): alpha" and "Saved, not in the open session yet (1): beta". That is the H-G02 mismatch in the other direction.
2. N2: fixed.
   - The search mark is the grant row's state: "Applying" while the activate is held or refused, "Saved" with no session, "Allowed" only after the applied ACK.
   - The add note is "{tool} was added. Its chip in the list shows when the open sessions apply it." Fail-first (c): "Allowed" plus "applies at once".
3. N3: fixed. Read and history are CANNOT with "Allowed, but the open sessions haven't applied it yet" while the activate is pending, refused or there is no session. They are CAN after the applied ACK. Fail-first (c): CAN from the definition.
4. N4: fixed.
   - The agentToolKey regions use `lines: 9` and yield 9 mutants on lines 421-426: the same rule and the same 9 mutants as the pristine anchor (lines 407-412).
   - Candidates: todo-26 159, agent-tool-request 48 raw / 47 after its 1 EQUIVALENT exclusion, the same as pristine.
   - Fail-first (b): the new test "every region yields at least one mutant" fails on the attempt-1 regions and lists the same 4 empty regions (OWNER_GRANT_TOOLS, both agentToolKey, the owner catalog list). It passes on final.
   - Removing the two data regions is justified. Neither has a token any fixture operator can change: the previous verifier's region log shows 0 mutants for both. The exact-list guards pin them, and the use sites are covered: 8 of 9 hand mutants of the list and its use sites are killed (logs/n4-owner-hand-mutants.log).
   - The survivor is the outcome-unknown card title in store.ts:4107. That card needs an agent_tool_requests row, and agents cannot request thread tools, so the mutant is unreachable (info I1).
   - Pre-existing, not todo 26: the agent-tool-request `ownerGrant(` region yields 0 mutants on pristine and on final, the same brace-balance cause as N4 (I2).
5. N5: fixed.
   - Final contract x10: 10 pass / 0 fail. Every run shows not_owned x2, self_refused x2, and the own thread archived and closed, with the grant order varying.
   - Fail-first (b): the attempt-1 order assertion fails 4 of 10. No engine or host file changed.
   - Ownership contract x3: see the gates.
6. V1: fixed. The disabled Revoke all is rgb(56,58,64), opacity 0.5, cursor default (also on hover); a forced click sends nothing. Fail-first (c): danger fill, opacity 1, pointer.
   V2: fixed. Revision 0 reads "No tool permission has been saved yet."
7. B-t26-1: fixed.
   - Pristine: all four web mutation runs die at control with `Cannot find module './agent-model-lanes.js'` (logs/m0).
   - Final: all run (m1, m4).
   - B-t26-3 is confirmed pre-existing. On pristine with only the tree-list fix (headfix), every candidate leaves the same 4 survivor ids as final: agent-web 603/607 and 114/118 on pristine; 628/632 and 114/118 on final; web/agents.js:742/758 on pristine = :765/:781 on final (logs/b-t26-3-survivors.txt).
   - It blocks the final `bun run test:mutation`. One default run fails when the 24-of-632 whole-module sample or the 12-of-118 model-select sample draws a survivor: P = 1 - 0.8562 x 0.6474 = 44.6% per run from this spec alone. My first fresh-seed gate run on final failed this way (m1: model-select 11/12, survivor :781 equality-flip).
   - Owner: todo 30. Its QA command is the `test:mutation` gate, and the plan compares the 348 contract at integration. The code is improvement 348's model-lane code, so the guard is written with or by 348's owner if that work is still open. Todo 26 does not own it.
8. Attempt-1 confirmations still hold on final (qa/final/qa.json): the 9-tool API, the excluded 4 refused, AGENT_TOOLS 7, thread ownership, the 51st grant, block-all with an empty and a pending-only list, stale cursor, session expiry, gateway-down Retry, the other agent's cursor 400, double click 1 POST, the late old card 409, no automatic replay, and the concurrent change 409 with no resend.

## New findings

- F1 (high, blocking, todo 26): the create screen's can/cannot box never renders.
  - `editorToolAccess()` (web/app.js:5703) returns `{ mode, blocked, granted, baseline }` for a new agent, without `waiting`.
  - `capabilities()` calls `holds(access.waiting)` (web/agents.js:685), which throws `TypeError: undefined is not an object (evaluating 'list.some')` (logs/p-newagent-capabilities.log).
  - On the real surface the box stays "Checking what this agent can do…" with aria-busy true 30 s after POST /api/agents/preview answered 200, and again after a second answered preview. Pristine shows CAN/CANNOT at once (qa/newagent-*).
  - No test covers the new-agent input of capabilities(). Fix: give the new-agent object `waiting: []` (or read `access.waiting ?? []`), and add a guard or unit case for the new-agent box.
- F2 (medium, blocking, todo 26, H-G02): `skillsRuntime` must count the skills the `/` menu shows, `ready` and `missing_resource` (hub.ts `appliedSkills`). Otherwise the box claims a skill is not in the menu while it is. Name the missing_resource state honestly if wanted.
- I1 (info): the store.ts outcome-card label mutant is unreachable for thread tools (see N4).
- I2 (info, pre-existing): the agent-tool-request `ownerGrant(` region yields 0 mutants (brace balance on the signature line); its body is covered by the todo-26 region `const known = agentToolKey(input.toolName, OWNER_GRANT_TOOLS);`.

## Gates on the final bytes (logs/)

See ../verify-attempt-2.json "gates" for the table; each log has the command, the disk and fseventsd readings before and after, and the exit code.

# Todo 26 attempt 2 progress (gateway work 8a5b5044)

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t26 (base 474dcca5, uncommitted). Model: Claude Opus 5.5.
Input: verifier st_01a2411e needs-fix (../verify-attempt-1.json, ../verify-attempt-1/). Scope from the orchestrator: N1-N5, V1, V2, B-t26-1 only. N6, N7, V3 and B-t26-2 are out of scope.
Attempt-1 bytes: the 21 files of ../doneclaim.json (hashes checked equal before any edit); snapshot tree ~/Developer/zigmini-gateway-wt/.t26-root/a1 (git archive 474dcca5 + those files).
Own scratch: ~/Developer/zigmini-gateway-wt/.t26-root (engines E2 rev-3 and zgw.10 rebuilt offline from the read-only shared stock; scripts from ../*.txt).

## Resume point

- [x] Step 1: findings read; scratch root, engines, node_modules clone and attempt-1 snapshot made.
- [x] Step 2: fail-first on the attempt-1 bytes, same inputs: fail-first-unit.log (worktree, product bytes = attempt 1: 10 new or updated tests fail - N1 x2, N2 x2, N3, V1, V2, toolAccess shape, region check at the new web anchors, agent-web wiring); fail-first-regions-a1.log (snapshot with its own regions: 4 empty regions - OWNER_GRANT_TOOLS, both agentToolKey regions, the owner catalog list); fail-first-contract-x10-a1.log (attempt-1 contract: 8/2, grant order); fail-first-webspecs-a1.log (control killed on ./agent-model-lanes.js in all 4 runs).
- [x] Step 3: fixes (see the summary in the report). Dev: dev-tsc-2 exit 0; dev-check-3 270/0; dev-contract-x10 10/0; dev-mutation-full 155/159 (4 real guard gaps closed) -> dev-mutation-full-2 159/159; dev-mutation-web-request: request 20/20, names 24/24, web 24/24, agent-web 23/24 (my skill line: agent-web guard case added) + model-select 10/12 (pre-existing code, comparison run on the snapshot in progress).
- [x] Step 4: real-surface QA: qa-run-1.log exit 0 (H.md, F.md, A.md).
- [x] Step 5: gate list once on the final bytes (gates/, gates/gate-bytes.json = doneclaim.json sourceSha256). Results in doneclaim.json "gates".
- [x] Step 6: H/F/A/mutation/cleanup, doneclaim.json written; scan.log.

Resume point: done, not committed. Report to the orchestrator.

## Bugs found (for todo 29; patch notes not edited)

- B-t26-3 (confirmed on the attempt-1 snapshot and the final bytes with every candidate): agent-web mutation spec, 4 survivors in improvement 348's model-lane code (web/agents.js:765 logical flip; :781 logical flip and two equality flips). Hidden until B-t26-1 was fixed. Not todo-26 code; not fixed. Owner: improvement 348 / integration.
- Existing manual QA fixture test/fixtures/agent-tool-request-web-qa.ts (no test imports it) still expects "허용됨" on a searched tool after an add; with this change the mark is the grant row's state. Not run by any gate; not changed.

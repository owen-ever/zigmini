# T2 execution ownership repair - attempt 4

- command10; checkpoint 2026-11-05T15:21:16.654Z unchanged.
- Observed runtime: chatgpt-subscription / gpt-6-astra. No API, reset, delegation or Git write.
- Baseline HEAD: 2ee7792c3480abfc0bbfb033ee36734f94f212f1. Existing dirty T2 source/tests/docs and attempts 1-3 are preserved.
- Author scope: existing T2 Store/direct tests, this evidence directory, current DoneClaim/receipts, CHANGELOG Unreleased, improvement292 and task-2/docs.md.

## Invariant and investigation

An activation's requestId is immutable delivery correlation. Request/owner_answer executes that request. A reply executes the correlated child's parent, or no collaboration request for a parentless result notification. Artifact grant ownership is a third identity and does not authorize the current execution to bypass cancellation or questions.

| Existing consumer | Required identity |
| --- | --- |
| newAgentActivation, agentActivations, claim revision/epoch, result/provenance | Correlation and exact activation/input/binding remain unchanged |
| acceptAgentRequest | Logical parent/root; parentless reply cannot start a root |
| begin/assert/claim/sealAgentStage, transfer decision | Logical origin plus exact source binding and epoch |
| recordAgentActivationEvidence | Correlation delivery evidence; only current logical execution state may resume/become unresolved |
| linkAgentDecision, permission outcome | Logical request and exact blocked activation/input |
| prepare/commitAgentResult | Exact logical producer; no read-only context or unrelated parent |
| cancelAgentRequest | Owned logical activations, readers and stages, not merely correlated child rows |
| begin/raw-release/read hold | Grant stays on completed producer; executing request owns cancel/question fence |
| hold review/resume/dispatch/release | Original logical read dependency survives the one allowed read-only binding transition |
| settle/delivery receipts, grant revoke, Trash | Exact original receipts/resource references; no result/child rewriting |

Hypotheses: (1) correlation/execution conflation causes B3/B4/B5; (2) the same conflation affects unknown and reads/holds; (3) stale bindings or incomplete fixture settlement, rather than ownership, could explain apparent failures. Use real Store transitions and exact errors/rows to distinguish these. No SQL state injection.

## Planned gates and artifacts

- Red: direct Store guards matching B3/B4/B5 and ownership regressions; actual failures before product edits.
- Green: entire test/unit/agent-collaboration-store.test.ts, including existing B1/B2 and writer races.
- Types: bun run typecheck. LSP reference lookup failed because installed TypeScript 7.0.2 has no tsserver.js; no installation or suppression.
- Mutation: existing agent-collaboration-store runner, fresh seed, bounded actual source mutations, zero survivors, distinct killedBy guards >=20% of all cases and >=20% of new cases.
- Clean env HOME/PATH/USER/LOGNAME/SHELL/TMPDIR/LANG; isolated caches/runtime homes; shared heavy slots; unit/type 300 seconds, mutation 600 seconds with completion subscriptions.
- Preserve unchanged 242 legacy boundary regression proofs from attempt2; do not rerun external products.
- New test files own continuation setup, execution operations and read/hold behavior separately. No generic workflow or schema addition.
- Owned runtime root: /tmp/zgw-t2-a4.EoNlGT (created before tests). Bun 1.4.2; disk available 109 GiB; fseventsd PID56958 RSS9392 KiB. Close DBs/processes, inspect exact owned root/open handles, move the whole root to Trash. Existing mutation supervisor cleanup remains unchanged.
- Update truthful DoneClaim and the three docs only after proof.

## Observed failures and verification adjustment

- First ownership red: 0 pass / 8 fail. B3 prematurely returned cancelled with a consumed, unquiesced reply; B4 linked and reopened the child; B5 rejected normal stage with transfer_scope_changed. See red-ownership-excerpts.log (explicit excerpts).
- Read red: 0 pass / 7 fail. Six actual ownership failures and one fixture setup error (scope main instead of conv:main). The fixture was corrected; that seventh setup failure is not a product red proof. Full sanitized output: red-reads.log.
- Initial green: 59 pass / 0 fail. After separating review metadata from actual resume/release fences and adding parent permission coverage: 60 pass / 0 fail; typecheck exit0.
- Fresh mutation seed2415313341 failed with one observed survivor at its fifth mandatory check. The first driver stopped at this assertion, so remaining mutants were not run. Its log is preserved, not counted as a pass.
- Source/seed-order analysis: the intended cancel-misses-steered-read anchor matched the earlier agentRequestBlocked hold condition. This mutated the real allowed/queued hold dependency, not cancellation. It is not equivalent and is not excluded. Add the exact queued-hold stage regression for this original mutation; keep it as queued-hold-no-longer-blocks, and separately scope cancel-misses-steered-read to cancelAgentRequest. Emit each mandatory mutant before asserting, so a failure identifies its actual before/after and detecting guard.
- The added case is required by that actual survivor, not a new feature. Recheck the recorded seed after the correction, then use a fresh seed for the current gate. No product change or timeout increase is needed.
- Final exact-binding review found that linkAgentDecision checked the binding event but not the conversation's current session path. A real setThread transition reproduced Missing expected exception in red-session.log. Added the same current-session check to decision linking and logical consumed/unknown updates; historical delivery evidence remains recordable. This is a same-owner stale-session fence, not a new operation.
- The first same-seed recheck killed the original queued-hold survivor, then exposed cancelled-release surviving the old B1 guard: the new execution fence independently rejects that same cancelled request, masking removal of the grant fence. Preserve mutation-recheck-failed-2415313341.log. Keep the old B1 regression unchanged and add new-owner reads (activationId null) for both cancel_requested and cancelled grants; those distinguish resource ownership from execution ownership and independently guard both original B1 conditions. No mutant exclusion or product weakening.

## Final observed outcome

- Current direct Store: 64 pass / 0 fail, followed by tsc --noEmit, combined exit0 (green.log).
- Preserved seed2415313341: 38 killed / survivors0 / exclusions0 (mutation-recheck-2415313341.log).
- Fresh seed3905212148: 38 killed / survivors0 / exclusions0; control551ms, no timeout/crash kills. Distinct actual watchers31/65, new watchers19/23 (mutation.json).
- The five other product blobs and the old B1/B2 fixture remain unchanged. Store blob c16b2c5cd29b8c0cf6ab5fb5a932d2207cbd768a is the tested source.
- All command monitors completed. Exact owned root inode333617287 had no open handles; recorded28 PIDs were absent. Finder moved the whole root to ~/.Trash/zgw-t2-a4.EoNlGT, with tool status completed. Previous roots were untouched.
- Current DoneClaim/state/mutation/cleanup and the three assigned docs now record attempt4. Historical current receipts exactly matched the preserved attempt3 copies before replacement.
- Final git diff --check passed. HEAD and branch remained unchanged. No commit, merge, push, API/provider/production operation or recursive delegation occurred.

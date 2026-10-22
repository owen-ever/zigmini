confirmed

# Task 3 correction: independent delta verification

Inspection date: 2026-10-21. B1 and the two parent concerns (physical-model fit/identity and non-idle Cursor dispatch) are closed at the inspected unit boundary. No correction-introduced defect was found. This supersedes the B1 disposition in `task-3-initial-independent-verification.md`; it does not re-review that report's unrelated confirmed criteria.

All relative paths are within `~/Developer/zigmini-gateway-compaction-784504a7-preservation`. `V/` means `.omo/evidence/gateway-provider-compaction/`. `C/` means reconstructed `@code-yeongyu/senpi/dist/core/`; `K/` means `C/extensions/builtin/compaction/`. Reconstructed line references include model, refusal, then preservation patches.

## Exact source binding

- HEAD: `343d045ad430a0b3ac3c60ff1d577dc807596dad`.
- HEAD tree: `314d657f58f0ad13f9f5bc17368d789574aa89f6`.
- Parent/delta base: `264bfc1e00ebbfaa400108d4de4347c3c6a8ff93`.
- Independently ran `git status --short`: empty before writing this report.
- Independently ran `git rev-parse HEAD HEAD^{tree} HEAD^`: the three values above.
- Independently ran `git diff --check HEAD^ HEAD`: exit 0, no output.
- Preservation patch SHA-256 independently computed from the inspected file: `c1b0c9c41e9387bab3ec1224f2be080d59d9b0c05c231e05104691416a700b9e`.

I read the archived initial verification, updated DoneClaim, final follow-up, provenance and result artifacts. I inspected the source/test delta from the parent to HEAD. I also applied both the parent's preservation patch and HEAD's preservation patch to the same reconstructed model/refusal input in memory. Exactly four module outputs differ: `K/index.js`, `C/agent-session.js`, and `K/rejected-recovery.js` / `.d.ts`. The large patch-format delta does not represent additional production changes.

All 71 fixture-window hashes across 63 source entries verified after their declared whitespace restoration. The existing exact repository applier accepted the full patch chain. All 16 complete output files match final provenance hashes. `C/agent-session.js` and `C/extensions/types.d.ts` are sparse fixtures; their concatenated hashes are not whole-file hashes. Their window hashes and exact patch applications verified. I did not reconstruct a separate full pristine installation or claim an independently computed whole-file AgentSession hash.

The model/refusal patch hashes independently match final provenance. Attempt-03 and attempt-04 record identical output hashes, including all four changed modules, although their preservation-patch hashes differ. The three complete changed modules also match those hashes independently. The fourth, AgentSession, has the sparse-source limitation above. Thus the normalization receipt is consistent with the inspected exact patch application; I do not substitute a sparse hash for its recorded full-file hash.

## B1: checked pending union is the installed pending union

`C/agent-session.js:6414-6466` now has this order:

1. Capture `fitModel` from `_limitsModel()` and await the existing candidate fit check.
2. Check cancellation, current physical-model identity, revision, original message-prefix identities, and the allowed pending/diagnostic suffix.
3. Read current agent messages and form the existing identity-deduplicated, agent-ordered pending union.
4. Synchronously call `wouldCompactionOverflow` with the candidate, physical model, settings and that union.
5. Only on success, append the compaction, build the saved projection, and install that same `preservedPendingMessages` array after the projection.
6. Estimate `this.agent.state.messages`, including installed pending input.

The union is built after the asynchronous fit/stale barrier, so permitted late pending arrivals participate. There is no intervening await on the successful path from the final union check through installation. The awaited rejection return is exclusively on the failure branch. The union is neither rebuilt nor replaced between its check and installation.

`K/rejected-recovery.js:9,24-34` takes `pendingMessages = []`, appends it before context-exclusion filtering and token summation, then compares against the model window minus the effective reserve. The matching declaration at `K/rejected-recovery.d.ts:6` makes the sixth argument optional with the existing message-array type. Five-argument callers retain their prior behavior. The existing asynchronous AgentSession wrapper still checks the persisted candidate; the added synchronous call checks the final pending-aware candidate.

The final machine evidence in `V/attempt-04/task-3-preserved.json`, rows 1-2, covers large pending input before fit and during the awaited fit. Both reject with `context_budget`, retain the old projection and source records, and retain exactly one copy of pending input. Both have zero saved compactions, success events, checkpoints, invalidations and continuations. `test/unit/engine-compaction-preservation.guards.ts:6-16,40-45` asserts the original prefix, each source record, the complete pending projection and those success counters independently.

This closes the original acceptance of 393019 tokens above the 183616 ceiling. Those original numbers remain the archived reproduction, not a new measurement. The three normal manual/threshold/overflow guards also assert the installed estimate is within that ceiling; the code now reports the full installed-context estimate rather than the persisted projection alone.

## Parent model/provider concerns

| Concern | Source and actual recorded boundary result |
| --- | --- |
| Physical model differs while selector stays unchanged | `C/agent-session.js:6414-6416` uses `_limitsModel()` for fit. Final preserved row 3 uses a routed physical window of 100 and rejects with `context_budget`; source records and old projection remain intact, with zero success effects. |
| Physical route changes during the await | `C/agent-session.js:6420-6424` compares `_limitsModel()` with the captured fit model after the await. Final preserved row 4 changes only the routed model during fit and rejects with `stale`, without saving or installing the candidate. |
| Busy Cursor dispatch | `K/index.js:242-247` rejects both `cursor` and `cursor-cli-oauth` when non-idle before claiming warm work, awaiting a job or dispatching a summary. Final preserved rows 5-6 have text dispatch 0, remote dispatch 0, retry 0, no requests and zero success effects. They preserve the old projection and source records. The failure kind is `provider`; the synthetic context-abort counter is 1, not a dispatched provider call or a signalled compaction cancellation. |

The fixture delta does not replace the fit result. Its wrapper awaits the extracted real `_wouldCompactionOverflow` method, then injects the pending arrival or route change before returning to common apply. Its `_limitsModel` boundary resolves the synthetic routed model before the selector. This is actual-method unit evidence with synthetic routing/persistence/network boundaries, not a real resident-provider claim.

## Changed-input checks and mutation evidence

I parsed the full JSON artifacts, including every mutation result, rather than relying on the request summary. Existing suites were not rerun.

- `V/attempt-04/task-3-fit-followup.md` records six pre-fix failures, combined target checks 223 passed, final preservation checks 78 passed, genuine `tsc --noEmit` exit 0, and the fixed staged-file/history/package security gate 3 passed. These are parent execution receipts, not fresh executions by this verifier. The final representation's 78-test pass is recorded separately in that receipt.
- Final machine artifacts contain 9 accepted and 67 rejected/cancelled observations. Together with the two context-handoff guards that do not emit rows, they agree with 78 behavior checks.
- `V/attempt-02/task-3-mutation-seed306305378.json` retains the real 7/8 failure. Its survivor changes the response-validation disjunction so a non-assistant normal-stop response can pass.
- The test delta adds `response: { role: "user" }` at the actual producer/common-apply boundary. The production response validator is unchanged from the parent; no production condition or assertion was weakened. Its final row rejects with `incomplete`, preserves original/pending input, and has zero success effects.
- `V/attempt-03/replay/task-3-mutation-seed306305378.json` kills all 8 mutants. The previously surviving mutant is killed by the new non-assistant guard.
- `V/attempt-03/task-3-mutation-seed170095284.json` kills 8/8, including physical-model identity and busy-Cursor mutations.
- `V/attempt-04/task-3-mutation-seed1705184655.json` kills 8/8 after normalization, including the non-assistant, busy-Cursor and post-await route-identity mutations. All final results are assertion kills; survivors and timeout kills are zero.
- The new-seed value is `170095284`, as stored in the artifact. The adjacent `8/8` result is not part of that seed.
- The driver preserves bounded actual-code mutation execution and adds a maximum-eight sample guard. The existing refusal-first transient-flag equivalence exclusion remains unchanged; it does not exclude the real non-assistant survivor.

No focused behavioral probe was needed: the source ordering and the seven changed boundary observations answer the scoped concerns. I did not repeat unchanged suites, call providers or broaden this into final gate review.

## Cleanup and disposition

The final follow-up records process completion, removal of the owned parent scratch root, home/tmp/cache and local lock. I independently checked that the named parent scratch root and `.omo/task3-temp` are absent. A process-table check found zero matching task3 test, mutation, typecheck or parent-scratch processes.

Two read-only Git inspection command chains encountered an interactive pager and were interrupted. A pager-disabled diff inspection completed with exit 0, and the separate required whitespace check completed with exit 0. All inspection commands settled. No test, provider call, monitor, server, browser, delegated task or temporary source file was started by this verifier.

Only this report was written. No source edits, commits, merges or installation changes were made.

**Task3 correction confirmed.** B1 no longer blocks task4 from starting. **Task4 itself remains open**, including its durable-intent implementation and independent evidence. Task6 candidate/manifest/package gates, task7 actual gateway/RPC/provider/UI/Android gates, and task8 integrated checks, final review and dev integration/push remain open. This report grants none of those later approvals.

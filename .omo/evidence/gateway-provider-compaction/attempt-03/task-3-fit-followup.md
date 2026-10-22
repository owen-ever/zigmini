# Task 3 pending-aware final-fit correction

The independent unit verifier reproduced acceptance of an active estimate of 393019 against a ceiling of 183616 because pending messages were installed after the persisted-candidate fit check. Task4 remained blocked and made no edits. The producer explicitly relinquished all files and reported no active resources; the parent owns this correction.

## Reproduction and change

Six new actual-common-apply scenarios failed before the correction: large pending input before fit and during the asynchronous fit, a smaller routed physical model with an unchanged selector, a routed model change during fit, and both existing Cursor provider IDs while non-idle. The first four wrongly accepted. The busy-provider cases reached the synthetic provider failure rather than standing down before dispatch.

The correction:

- Uses `_limitsModel()` for the final active-model budget and post-await identity check.
- Builds the existing identity-deduplicated, agent-ordered pending union after the asynchronous check.
- Checks that union with the simulated candidate before appending a compaction entry. The final check and installation have no intervening await, and installation uses that same union.
- Rejects an oversized union with `context_budget`, preserving the old working prefix, original records and new pending messages. Routed-model changes during the await reject as `stale`.
- Includes pending messages in the reported installed-context estimate.
- Restores the existing non-idle Cursor dispatch stand-down as a safe failed result.

The existing fit helper has an optional pending-message argument; old callers retain their behavior. The matching declaration and hash-checked pristine fixture are included. The parent generated the four affected file sections from exact baseline/result source copies with the repository patch mechanism, then applied each section in memory and checked exact output equality and syntax. Prior model/refusal patches and installed engines were not modified.

## Changed-input verification

- Six new boundary cases before the production correction: zero passed, six failed, exit 1.
- Combined preservation/model/refusal/request-rule target command: 223 passed, zero failed, exit 0.
- Final preservation suite after the additional malformed-role guard: 78 passed, zero failed, exit 0. Its machine artifacts contain nine accepted rows and 67 rejected/cancelled rows. The two context-handoff guards also passed; they do not emit rows in that artifact writer.
- Genuine final `tsc --noEmit`: exit 0. TypeScript's missing language server remains disclosed.
- First fresh mutation seed `306305378`: seven of eight killed. The surviving changed boolean expression allowed a non-assistant result with a normal stop to bypass validation. This was a missing negative guard, not an equivalent mutant.
- Added a `role: user` result case at the actual producer/common-apply boundary. No production condition or assertion was weakened.
- Replayed seed `306305378` under `attempt-03/replay`: eight of eight killed, zero survivors.
- New seed `170095284`: eight of eight killed, zero survivors. Existing refusal-first transient-flag equivalence remains documented in the artifact; no new equivalence exclusion was added.
- All 78 behavior tests are mutation guards. Including the driver, the ratio is 78/79. The driver also refuses a sampler result above eight before running any mutant.

The prior failed artifact remains in `attempt-02`. Final patch and file hashes are in this directory's `task-3-provenance.json`. The new pending cases record one copy of pending input, no accepted event, no compaction entry, and zero success checkpoint/invalidation/continuation effects.

## Execution boundary and resources

Exact check targets were:

```sh
bun test test/unit/engine-compaction-preservation.test.ts test/unit/engine-compaction-model.test.ts test/unit/engine-compaction-refusal.test.ts test/unit/engine-request-rules.test.ts
ZGW_COMPACTION_EVIDENCE_DIR=.omo/evidence/gateway-provider-compaction/attempt-03 bun test test/unit/engine-compaction-preservation.test.ts
bun run --silent typecheck
ZGW_MUTATION_SEED=306305378 bun run test:mutation engine-compaction-preservation
bun run test:mutation engine-compaction-preservation
```

Tests used isolated home/tmp/cache values and removed production gateway/RPC controls. Full mutation runs use the shared mutation slot, a task-local lock, 150-second per-file/total execution limits after acquisition, and a separate queue deadline. No retired global lock, scanner override, credential copy or live provider was used.

The parent scratch root is `/tmp/zgw-compaction-fit-parent-gZnD36`. It holds only owned baseline/result text copies, home/tmp/cache and the mutation lock. Before heavy work, available disk space was 44 GiB; fseventsd used about 9 MiB and the largest observed shared Bun RSS was about 1.9 GiB.

Final fixed security, source commit, scratch cleanup and independent delta confirmation remain open. Candidate packaging and all actual gateway/RPC/provider/UI/Android gates remain tasks 6-8.

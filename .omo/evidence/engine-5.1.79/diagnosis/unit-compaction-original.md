# Phase 2: compaction-original unit family on the 5.1.79 pin

Worktree: ~/Developer/zigmini-gateway-wt/engine-5179-383c012a (branch feat/engine-5.1.79-383c012a). Pin read from src/engine/compat.json: omo 5.1.79. Manifest: omo-5.1.79-gateway-port.manifest.json (revision 1, build id 5.1.79-zgw). Contract engine cache: $TMPDIR/zgw-contract-engine/5.1.79-6e34c7be860efb93.

## Result

- `bun test test/unit/engine-compaction-original*.test.ts` (clean env): **59 pass, 0 fail** across 7 files.
- `bun run heavy mutation -- bun run test:mutation engine-compaction-original`: **6/6 pass, 0 survivors** (seeds below).
- Open engine divergences: **none**. No behavior expectation was changed.

## Files changed

- test/fixtures/engine/compaction-original/lab.ts: new export `PIN` (`contractEngineInputs(repo).version`, i.e. compat.json). `PATCH`, `PAYLOAD_PATCH` and `MANIFEST` are now `omo-${PIN}-...`, and `engineRoots()` takes the stock tree from `join(dirname(candidate), PIN)`. Doc comment updated.
- test/fixtures/engine/compaction-original/summary.ts: the scripted model runtime gains `sessionSlotAuth: async () => undefined`. The 5.1.79 compaction-port patch calls `runtime.prepareRequest(model, { signal }, await runtime.sessionSlotAuth(model, sessionId))` (omo-5.1.79-compaction-port.patch:2255). The real ModelRuntime (5.1.79 dist core/model-runtime.js:578) returns undefined for a provider without a credential pool. This change fixes the stub shape. No expectation changed.
- test/unit/engine-compaction-original.guards.ts: the fake session of the get_state guard gains `extensionRunner: { getFlagValues: () => new Map() }`. In 5.1.79, rpc-session-state.js:47 spreads `permissionModeOf(session)`, which reads `session.extensionRunner.getFlagValues()` (core/permission-mode.js:28; this is upstream code, not a gateway patch). The assertion on originalInputProtectionVersion is unchanged.
- test/unit/engine-compaction-original-gaps.guards.ts:
  - The held-receipt guard calls `appendCustomMessageEntry(..., undefined, { originalInputs: [frozen] })`. Upstream 5.1.79 turned the fifth parameter into an options object `{ recoveryOwner }`. The port puts `originalInputs` there; this is the documented port decision in .omo/evidence/engine-5.1.79/port/12-compaction-original.md (items 3 and 57/64), and patched session-manager.js:2147-2155 implements it. The asserted plain-copy behavior is unchanged.
  - The mutation region anchor moved to the ported line `...(options?.originalInputs === undefined ? {} : ...)` (omo-5.1.79-compaction-original.patch:1951).
- test/unit/engine-compaction-original-package.guards.ts: rewritten for the pinned manifest, with the same intent.
  - There is ONE table, `PINNED`: version, revision, the sha256 of each of the 10 chain patches, and `chainFilesSha256`, which is the sha256 of the 74 chain file entries with patchedSha256 recomputed by a chain-only replay from stock. A patch change updates only this table.
  - The guard asserts `PIN === PINNED.version`, so a later pin move fails with "update PINNED".
  - The build id comes from `engineBuildId(PIN, revision)`. Sparse-home folders, manifest name and the thinking-scope name all derive from the pin.
  - The chain/new-file split is computed from the manifest. All 7 refusal scenarios are kept: wrong order ×2, wrong patched hash, wrong pristine hash, unlisted file, missing stock file, missing payload patch. Each is still refused before any candidate folder exists.
- test/mutation/engine-compaction-original.test.ts and engine-compaction-original-gaps.test.ts: the EQUIVALENT keys are now built from `PATCH` (lab) instead of the 5.1.51 literal. Both excluded lines exist unchanged in the 5.1.79 patch, and the runs show `excluded=1` matched.
- Comment-only: `omo-5.1.51-compaction-original` became `omo-<pin>-compaction-original` in state.ts, gaps.ts, payload.ts, claude.ts, persistence.ts and the claude/summary/gaps/payload/fallback/core guards headers.

Not changed: test/fixtures/compaction-live-candidate.ts. `bindOriginalCandidate` is used only by the live provider runner (test/runtime/compaction-provider.live.ts), which this phase must not run (it uses real models). It binds a historical build receipt (.omo/evidence/compaction-intent357/candidate.json, target 5.1.51-zgw.8, manifest sha c636fa0e...). Pointing it at the pin would refuse anyway: no 5.1.79 receipt exists, and the binding exists to tie the live run to that receipt. A 5.1.79 live run needs a new build receipt first, then the constants (manifest sha 6e34c7be860efb9344384f64b7c2c6710acef4beac993ec67b10826c7bf43612, revision 1, target 5.1.79-zgw) can be bound. That is left to the phase that runs live checks.

## Before / after

Before (same command, clean env):
```
compaction_original_lab_stock_missing (lab engineRoots joined "5.1.51")
 0 pass
 8 fail
 9 errors
Ran 8 tests across 7 files.
```
Intermediate, after only the lab change: 43 pass, 8 fail. The failures were the three stub-shape causes above: sessionSlotAuth ×6, get_state getFlagValues ×1, appendCustomMessageEntry options ×1.

After:
```
 59 pass
 0 fail
Ran 59 tests across 7 files. [3.91s]
```
The package file alone gives 8 pass, 0 fail.

## Patches are needed (stock 5.1.79 run)

The variant was a temporary APFS clone of the worktree in $TMPDIR, without .git or .omo. It has since been deleted with /usr/bin/trash. Its lab.ts was edited to apply only the 10 chain patches, not the two compaction-original patches, and to place every manifest .js file with its chain-only text, so no 357 bytes come from the candidate tree. Then the 6 behavior files ran:
```
 0 pass
 51 fail
Ran 51 tests across 6 files.
```
Typical failure reasons:
- `intent.protectedOriginalFor / resolveProtectedOriginal / captureOriginalInput / escapeProtectedOriginalDelimiters is not a function` (task-intent helpers missing).
- `resume.protectResumeSlicePlan`, `convert.protectedOriginalExpectation` and `convert.remoteCheckpointInput` missing.
- `SummaryGenerationError: Compaction changed protected task intent` ×2. This is the bug 385 behavior of the unpatched chain.
- `Compaction summary body is empty`, plus assertion failures on receipts and validation.

The package guard is not a behavior guard and was not part of the stock run.

## Mutation run (fresh random seeds, heavy slot, clean env)

Full log: $TMPDIR/zgw-engine-383c012a/lab/p2/mutation-compaction-original.log. Evidence JSON: .omo/evidence/mutation/2026-11-20T2001*-engine-compaction-original*-seed*.json.

| run | seed | sample / candidates | excluded | killed |
|---|---|---|---|---|
| engine-compaction-original-claude | 14183829 | 15/15 | 0 | 15/15 |
| engine-compaction-original-fallback | 1075825373 | 34/34 | 0 | 34/34 |
| engine-compaction-original-gaps | 110716473 | 37/37 | 1 | 37/37 |
| engine-compaction-original-payload | 1591112641 | 28/28 | 0 | 28/28 |
| engine-compaction-original-summary | 1118679146 | 13/13 | 0 | 13/13 |
| engine-compaction-original | 695794095 | 40/83 | 1 | 40/40 |

Survivors: 0. Replay with ZGW_MUTATION_SEED=<seed>.

20% rule: this phase added no new test cases; all changes adapt existing cases. So 0 new cases need 0 new sentinels. The existing sentinels run against the 5.1.79 patches, as shown above.

## Open engine divergences

None. Every failure came from a test stub that did not match a 5.1.79 upstream or port API (listed above with file:line). No behavior guard showed an engine difference.

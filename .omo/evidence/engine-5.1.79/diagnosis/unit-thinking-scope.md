# unit-thinking-scope report

## Files changed
- test/unit/engine-5151-thinking-scope.guards.ts only. New exported PIN is read from src/engine/compat.json; PATCH and MANIFEST are now built from PIN (omo-<pin>-thinking-scope.patch, omo-<pin>-gateway-port.manifest.json); the stock folder is join(dirname(candidate), PIN) instead of "5.1.51". One comment about "revision 8" was made version neutral.
- The .test.ts files and the mutation test were not changed (the mutation test imports PATCH and MANIFEST, so it follows the pin).
- No guard assertion needed adaptation: the 5.1.79 patch hunks (settings-manager.js, agent-session.js, sdk.js) apply and the behavior is the same.

## Before / after
- Before: test/unit/engine-5151-thinking-scope.test.ts failed to load (stock folder 5.1.51 and omo-5.1.51-* names did not exist under the 5.1.79 pin).
- After: "5 pass, 0 fail, Ran 5 tests across 1 file" (bun test test/unit/engine-5151-thinking-scope.test.ts, clean env).

## Stock 5.1.79 proof (temporary variant, deleted after the run)
Same guards, but the thinking-scope patch was not applied (stock settings-manager.js and agent-session.js after the earlier manifest patches). Result: 1 pass, 4 fail.
- (fail) a session-scoped engine neither reads nor writes the shared per-model memory but still reads the configured default
- (fail) a scoped model switch keeps the session's own level over session, shared and model memory
- (fail) a scoped switch to a model without the level applies a supported one and keeps the requested level
- (fail) a scoped explicit level becomes the session level; a level without a selection does not
- (pass) without the scope (terminal OMO) the shared per-model memory is read and written as before (expected: stock behavior)

## Mutation run (bun run heavy mutation -- bun run test:mutation engine-5151-thinking-scope)
- settings-manager.js: seed=1179664531, killed 8/8, candidates 8 (evidence file in .omo/evidence/mutation)
- agent-session.js: seed=494467078, killed 8/8, candidates 8
- MUTATION_RUN files=1 passed=1 failed=0 timedOut=0 notRun=0; 2 pass, 0 fail. No surviving mutant.
- The first attempt of this run was killed by the 300 s eval budget (no result); the second completed.

## New test cases
No new test cases were added (existing 5 guards and 2 sentinels follow the pin), so the 20% rule adds nothing here.

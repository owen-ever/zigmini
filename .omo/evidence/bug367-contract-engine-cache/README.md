# Bug 367 evidence (work 95285872)

Date: 2026-11-19 KST.

## Reproduction (before the fix)

- Shared cache: `$TMPDIR/zgw-contract-engine/5.1.51-9599397d70814c79/omo`.
- `5.1.51-zgw.6`: folder tree only, `find -type f | wc -l` = 0, size 0B. All 75 manifest files missing.
- `5.1.51` (stock): all 75 files match `originalSha256`.
- The origin/dev fixture against this cache: `error: engine_hash_mismatch:node_modules/@code-yeongyu/senpi/dist/core/agent-session.d.ts` at `src/engine/install.ts:95` (existing-candidate branch of `buildPatched`).
- A fresh build with the same cache key in an owned folder: CONTRACT_ENGINE ok, 0 hash mismatches. So dependency drift and patch targets are not the cause.

## After the fix

- Owned copy of the damaged tree (folders only, stock cloned): `CONTRACT_ENGINE stale cache rebuilt ...` then the engine path; the second run reuses the cache with no rebuild.
- `bun test test/unit/contract-engine.test.ts`: before 4 pass 3 fail (`staleContractEngine is not a function`), after 7 pass 0 fail.

## Gate runs (branch fix/contract-engine-hash, base origin/dev ffd751c7)

- Mutation: `bun run heavy mutation -- bun test test/mutation/contract-engine.test.ts`, seed 1325107131, 21/21 killed, 0 survivors, 0 excluded. Result JSON: `contract-engine-seed1325107131.json` in this folder. New tests: 3 guards, all of them mutation watched (100%).
- `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all`: tsc ok; unit 5119 pass, 1 fail. The failure is known bug 339 (`attachment-api.test.ts` "real WS hello reports the host-file capability...", `omo_requester_unavailable`, unit stage runs without ZGW_OMO_BIN; operator decision 2026-11-13: harness not fixed). Not related to this change. test:all stops at that failure, so the contract stage did not run inside it.
- Contract stage run alone with the same slot: `bun run heavy test -- bun scripts/test-split.ts contract`, default shared cache, no ZGW_OMO_BIN. Output: `CONTRACT_ENGINE stale cache rebuilt $TMPDIR/zgw-contract-engine/5.1.51-9599397d70814c79`, then all contract groups 0 fail, exit 0.

## Failure table and dev merge

| Test | Result | Decision |
|---|---|---|
| `test/unit/attachment-api.test.ts` "real WS hello reports the host-file capability only when declared and available" (bug 339) | fail, `omo_requester_unavailable` | Known failure. Operator decision 2026-11-19 (inbox 23942d38, "367 머지 + 339 새 작업"): merge bug 367 with this one exception; bug 339 is fixed by a separate new work. |
| All other unit tests | 5119 pass | - |
| Contract stage (shared cache, no ZGW_OMO_BIN) | 0 fail, exit 0 | - |

Before the merge, origin/dev was re-fetched: still ffd751c7, the base of the gate runs. No new failure besides bug 339.

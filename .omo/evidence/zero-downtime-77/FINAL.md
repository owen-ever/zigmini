# Improvement 77 - final checks before the dev merge (2026-10-18)

Branch `feat/zero-downtime-77`, merged with origin/dev `e071c84` in `0be48cf`.

| Check | Tree | Result | Evidence |
| --- | --- | --- | --- |
| `bun run test:all` (ZGW_*/ZIGMINI_* unset, bug 97) | 0be48cf | unit 1620/0, contract 102/0, exit 0 | `test-all-0be48cf.log` |
| `bun run test:mutation`, fresh random seeds | 0be48cf | 63 seeded runs in 63 suites; 62 pass; 1 survivor in cli-migrate (`src/cli/migrate.ts:250` regex `[1-9]`->`[2-9]`) | `test-mutation-0be48cf.log` |
| Fix for that survivor (test only) | 852e030 + 39e10bf | cli-migrate unit 28/0; hand-applied mutants `[2-9]` and `[0-9]` both fail the guards | session log |
| `test/mutation/cli-migrate.test.ts`, fresh seed | 39e10bf | seed 1678562373 killed 20/20 | `../mutation/2026-10-18T122510.145Z-cli-migrate-seed1678562373.json` |
| Improvement 77 suites x8, fresh seeds | bc00db2 | 24/24 runs, 0 survivors | `mutation-sweep-bc00db2.log` |
| Isolated launchd rehearsal | e057ba9 | success case run 3 passed; failure case rolls back untouched | `rehearsal/RESULT.md` |
| Two-generation contract test | a9daba4 and later | pass (in test:all) | `test/contract/generation-handoff.contract.test.ts` |

Between 0be48cf and 39e10bf only `test/unit/cli-migrate.guards.ts` changed, so test:all was not rerun; the affected unit file and its mutation suite were.
Measurement conditions: production OMO 1.2-3.9 GB, swap 4.2-7.2 GB used, memory pressure level 1; heavy commands ran one at a time under /tmp/zgw-heavy.lock.

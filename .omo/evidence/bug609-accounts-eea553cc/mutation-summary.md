# Bug 609 (work eea553cc): mutation runs

All runs are local, outside CI, each with a fresh random seed. Raw records are in `.omo/evidence/mutation/`.

## Server (`bun run test:mutation`, tree 722e6ac2)

The run selected 346 files, because the merged branches of works c9818246 and 63902443 (the shared mutation fixture) were not yet on origin/dev. It was stopped after every file that watches `src/accounts/service.ts` had finished; those results are kept.

| File | Seed | Result |
| --- | --- | --- |
| accounts-service | 600399371 | 232 mutants, 0 survived; region `attention` 25/25 killed, including the new lines of `accountNeedsUser`, `accountServes`, `needsAttention` |
| accounts-change-notice | 1956540287 | 18/18 killed |
| accounts-api | 1410768648 | 132 mutants, 0 survived |
| accounts-attention | 83489711 | 12/12 killed |
| accounts-rpc | 1336377256 | 26 mutants, 0 survived |

## Android (`./android/build.sh mutation`)

| Run | Seed | Result | Action |
| --- | --- | --- | --- |
| all suites, tree 722e6ac2 | accounts 13266676397330 | accounts: 1 survivor `accountProviderState@ICONST_0#4:0to1` (the empty-list shortcut of the inlined `any`, unreachable: an empty list returns at the `none` line before) | `accountProviderState` rewritten as plain loops; no exclusion |
| accounts, sample 40 | 13532030128660 | 1 survivor `accountsNoticeText@ICONST_0#1:0to-1` | bytecode (javap): `iconst_0` at offset 84 is the `limit` placeholder of `joinToString$default`, mask `bipush 30` sets the limit bit, so the default replaces it; added to `ACCOUNTS_EQUIVALENT` (same case as EnrollmentGuardTest `provisionalGatewayId`) |
| accounts, every candidate | 18195675990493 | 2 survivors: `accountProviderState@ICONST_1#0:1to2` (a flag only tested against zero), `accountsNoticeText@BIPUSH#0:30to31` (the mask gains only the separator bit; the default separator equals the passed ", ") | flag removed (two loops, no constants); mask flip added to `ACCOUNTS_EQUIVALENT` with that reason |
| accounts, every candidate | 18491999184503 | 175/175 killed, 0 survived; both new exclusions matched | done |

`accountsNoticeText` predates this work and is unchanged by it; its two exclusions are proven equivalent from the compiled code, not chosen by name to pass the run.

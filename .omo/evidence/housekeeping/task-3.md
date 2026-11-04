# Task 3 - Port the six existing kinds to collectors

Plan: .omo/plans/housekeeping.md todo 3 (IS-1, GAP-1, GAP-6). Branch feat/housekeeping-t3 (contains todos 1, 2, 8, 9, 10).

## Change
- `src/housekeeping/collectors/shared.ts` (new): the kind list, retention values, `GcDeps`/`GcRoots`/`GcCandidate` types, `inside`, `guarded` (root check + PROTECTED_SEGMENTS `.omo/evidence`, `secrets`), `linkTarget`, `sized`, `toCandidate`, and `gcCollector(rule)`, which turns one kind's rule into a `Collector<GcContext>`:
  - `find`: the rule's candidates now, npm-only kinds empty on a checkout, every path filtered by `guarded(root)`, then sized.
  - `judge`: re-runs the rule; `act` only if the same id is still found (evidence: rule, reason, ageMs, pids), else `keep` `no_longer_a_candidate`.
  - `act`: rpc-daemon -> SIGTERM to each pid (`method: "sigterm"`); every other kind -> `deps.remove`, whose trash result names the method (`trash`, or `deleted` for the checkout db-backup case).
- `src/housekeeping/collectors/{db-backup,omo-version,update-file,temp-dir,agent-trash,rpc-daemon}.ts` (new): each kind's rule moved verbatim from src/gc.ts (`backupCandidates`, `omoCandidates`, `updateCandidates`, `tempCandidates`, `agentTrashCandidates`, `daemonCandidates`; `parseRpcUnits` goes to rpc-daemon.ts) plus its collector. Confirmation `operator`/reversibility `trash` for the five path kinds; rpc-daemon is `auto`/`process_none`. Triggers start, update_end, web_open, doctor.
- `src/housekeeping/registry.ts`: `GC_COLLECTORS` (old /api/gc order: db-backup, agent-trash, omo-version, update-file, temp-dir, rpc-daemon); `registry({ gc: { roots, deps } })` binds them.
- `src/gc.ts`: re-exports the moved rules, types and constants; `findCandidates`, `report`, `parseSelection`, `clean` are built on `GC_COLLECTORS` (`listed` + `act`), with no rule logic left in gc.ts. `report()` never acts; automatic SIGTERM happens only in `engine.scan` (auto collector). `systemGcDeps` keeps the injectable `trash` (todo 2); `remove` now also returns the trash result.
- Mutation anchors: `test/unit/gc.guards.ts` `MUTATION_REGIONS` now point at the collector files (shared.ts, db-backup.ts, ...; findCandidates/report/parseSelection/clean stay in src/gc.ts). `test/mutation/gc.test.ts` EQUIVALENT id -> `src/housekeeping/collectors/rpc-daemon.ts#statement-deletion#0#return null;` (same reason). `test/unit/settings-text.guards.ts` had one more `src/gc.ts` anchor (`daemonCandidates`), moved to rpc-daemon.ts. Guard test cases unchanged.
- Tests: new `test/unit/housekeeping-ported.test.ts` (8 cases). `test/unit/housekeeping-engine.test.ts` "registry is empty in this step" became "registry holds the six ported gc kinds" (the registry now takes deps).

## TDD
Command (clean env): `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL=/bin/zsh TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test <files>`
- Before (test file added, no collectors, empty registry): `bun test test/unit/housekeeping-ported.test.ts` -> exit 1, 0 pass 8 fail (registry `[]`, no SIGTERM at scan, no candidates).
- First run after: 99 pass 1 fail. The failing case was a test mistake: `scan("web_open")` correctly auto-stopped the fixture rpc daemon, so the audit also had its `sigterm` line. The assertion now filters `actor === "operator"`.
- After: `bun test test/unit/gc.test.ts test/unit/housekeeping-*.test.ts test/unit/cli-doctor.test.ts test/unit/rpc-host-gc.test.ts` -> exit 0, 100 pass, 0 fail, 183 expect() calls, 6 files.
- `bun run typecheck` (tsc --noEmit) -> exit 0. The LSP tool cannot start (TypeScript 7.0.2 has no tsserver.js), so tsc stands in for it.

## Anchor check (no mutation run, per task)
A scratch script imported `MUTATION_REGIONS` of gc.guards.ts and settings-text.guards.ts and counted the lines of each target file that contain the anchor: `anchors 26 bad 0` (every anchor occurs exactly once). `enumerateMutants(gc regions, [RELATIONAL_FLIP, NUMBER_SHIFT])` -> 151 mutants, and the new EQUIVALENT id is among them (`equivalent-present true`). The script was removed afterwards. `bun run test:mutation` was not run (task rule; todo 15 owns mutation runs).

## QA scenarios
- happy: the collectors give the same 7 candidates (id, kind, target, bytes) as `gc.findCandidates` for a fixture npm home; rpc-daemon gets SIGTERM on `scan("start")` without selection and one audit line (`auto`, `sigterm`); db-backup is listed, never acted on at scan.
- failure: an unreadable current link -> omo-version lists nothing; a daemon whose verdict changed to live-client -> judge `keep`, no signal; a backup id no longer found -> judge `keep`.

## Risks / not done
- `GcDeps.remove` may now return a `TrashResult` (void still allowed); only systemGcDeps and the test fakes implement it.
- Registry order follows the old /api/gc order, not the plan table's row order (the table is not an order contract); todo 5 builds the /api/gc adapter on it.
- `registry()` now takes `{ gc }` deps; lanes 4, 6, 7 and 11 add their deps to `RegistryDeps` when they merge.
- No new mutation guard cases here (the plan says guard cases stay unchanged; todo 15 adds the housekeeping guards and the 20% share).

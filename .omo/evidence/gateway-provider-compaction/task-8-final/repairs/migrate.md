# migrate repair: finishedOutcome done/outcome conjunction (existing bug 135)

Status: test-only repair present. Named check passed. Mutation seed 4081065684 was NOT run here (parent runs it after all lanes join).

## Source evidence
- Worktree ~/Developer/zigmini-gateway-compaction-784504a7, branch feat/gateway-provider-compaction, HEAD 1e8d7c4d3b0c358dbeeaa28c0804e22dd2b78299.
- Contract: `src/cli/migrate.ts:430-438` `finishedOutcome(home)`; line 433 returns `state.outcome` only when `state.done === true && typeof state.outcome === "string"`, else null (also null on missing/unreadable file).
- Writer: `finish` (migrate.ts:475) writes `done` and `outcome` together, so a real run never leaves one without the other. The guard covers hand-edited/partial state files, which the reader explicitly handles.
- Existing record: `docs/patch-notes-next.md` bug 135 (line 336, ff.), same mutant (`&&` -> `||` at the line 433 condition) and proposed fix (a state file with `outcome` but no `done` returns null). No new bug record created.
- Original failing evidence: `.omo/evidence/gateway-provider-compaction/task-8-final/mutation/*-cli-migrate-seed4081065684.json`.

## Why the mutant is non-equivalent
With `||`: `{outcome:"rolled_back"}` returns "rolled_back" instead of null; `{done:true}` returns undefined instead of null; `{done:true,outcome:1}` returns 1 instead of null. Each differs observably from the original, so each new assertion kills it. The old tests only used `done:true` with a valid outcome (identical under `&&`/`||`) and a nonexistent home (catch path).

## Changed lines
`test/unit/cli-migrate.guards.ts`, inside the existing "bug 102 ..." guard, directly after the existing `finishedOutcome("/nonexistent-qa-home")` assertion (all existing assertions kept). Added a `withBox` block (temp home, same helper as neighboring guards) writing `migrate-state.json` and asserting:
- `{done:true, outcome:"migrated"}` -> "migrated" (unchanged normal success)
- `{outcome:"rolled_back"}` -> null (typed outcome, no done)
- `{done:false, outcome:"rolled_back"}` -> null
- `{done:"true", outcome:"migrated"}` -> null (strict `=== true`)
- `{done:true}` -> null (done without typed outcome)
- `{done:true, outcome:1}` -> null (non-string outcome)

No sleeps, no timers, no product code, no expected-value, exclusion, sample-size or engine changes.

## Checks
1. `env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT bun test test/unit/cli-migrate.test.ts` (run once, no shared slot needed): 28 pass, 0 fail, 13 expect() calls, 608 ms.
2. LSP diagnostics on the edited file reported only an environment error (workspace TypeScript 7.0.2 has no tsserver.js); no code diagnostics were produced. Not a result of this change.
3. Not run: mutation seed 4081065684 (parent-owned), typecheck.

## Cleanup
Tests use temp homes created and removed by `withBox`. No background processes, no heavy runs, no files outside the writable scope other than this report. No commit, push, merge or package install.

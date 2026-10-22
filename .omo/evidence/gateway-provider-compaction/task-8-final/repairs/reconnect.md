# Repair: work-reconnect mutation anchor (command 23, lane 2)

Status: DONE (test-only). Component: `test/unit/work-reconnect.guards.ts`. Source HEAD `1e8d7c4d3b0c358dbeeaa28c0804e22dd2b78299`, branch `feat/gateway-provider-compaction`. No mutation was executed.

## Cause (confirmed)
- The original run (seed 4081065684) listed `work-reconnect.test.ts` under `missingMutationAnchor` (`.omo/evidence/gateway-provider-compaction/task-8-final/mutation-summary.json`).
- Commit 1ec79a7 ("feat: add shared app notification levels") replaced the comment `// Finished sessions are opened on demand by owner(), reconcile() or dispatch().` with a new comment and added one condition line. Before it (`1ec79a7^:src/work.ts:728-730`) the filter was:
  `if (["completed","failed","cancelled"].includes(work.status) && !listWorkCommands(...).some(delivery in pending|sending|unknown)) continue;`
- `region()` in `test/fixtures/mutation.ts` finds the anchor with `line.includes(anchor)` and throws `mutation_anchor_missing` when absent.

## Contract
`WorkRouter.onStatus("ready")` in `src/work.ts` (the loop at lines ~748-757) skips reconnect reconciliation of finished works unless an undelivered command exists. The new condition `replies?.settings().mode !== "all-replies"` is part of the same `if` statement. The existing guard "reconnect skips fifty finished works..." and "finished work with any undelivered command is still reconciled" assert this behavior. Their sample (50 finished works) and assertions are unchanged.

## Change
`test/unit/work-reconnect.guards.ts` line 15 only:
- before: `{ file: "src/work.ts", anchor: "// Finished sessions are opened on demand", lines: 4 },`
- after: `{ file: "src/work.ts", anchor: 'if (["completed", "failed", "cancelled"].includes(work.status) &&', lines: 3 },`

The anchor is code, not a comment. It is the first line of the same filter. The span of 3 lines covers the whole `if` statement. The old span of 4 included the comment line and a non-mutable `try {` line; the old mutable lines were the two statement lines. The second region and all guards are unchanged. The sample count is unchanged (it lives in the caller, not edited).

Candidate-scope note: the filter now has one more physical line (`replies?...!== "all-replies" &&`, source line 754). Its mutants are included because it is part of the same filter. This adds two candidates (equality-flip, logical-flip) compared with the old region.

## Checks
1. `enumerateMutants(MUTATION_REGIONS)` (candidates only, no execution): total 11, region 0 = 6, all within `src/work.ts` lines 753-755:
   - 753 logical-flip (`&&` to `||`)
   - 754 equality-flip (`!==` to `===`)
   - 754 logical-flip
   - 755 negation-removal (`!` removed)
   - 755 literal-swap `"pending"` to `"needs_review"`
   - 755 literal-swap `"unknown"` to `"live"`
   The range includes the original finished-work recovery logic (753 and 755 are the original two lines).
2. `env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT bun test test/unit/work-reconnect.test.ts`, run once: 9 pass, 0 fail (`RECONNECT_SAMPLE finished=50 opens=1`).
3. `git diff` shows only line 15 of the guards file changed.

## Not verified
Whether each of the 6 mutants is killed was not run, by instruction. The parent runs the exact seed and the full fresh seed after all lanes join. Expected kill reasoning, from the guards:
- 753 `||`, 754 `===`, 755 negation removal: the fifty-finished-works guard would reopen finished sessions (`opened()` would not equal one path).
- 755 swaps of `"pending"` or `"unknown"`: the "any undelivered command" guard would miss a finished work with that delivery state.
- 754 `&&` to `||` (with `replies` undefined in the rig): `undefined !== "all-replies"` is true, so the result matches the original; it is killed only if this line's `||` changes the skip result. With `||`, the first operand true short-circuits to skip as before. Its equivalence is NOT proven here. If the parent run shows it surviving, it needs an `all-replies` setting in a guard (the rig has no `replies` option), which this lane did not add. Report as a possible blocker; do not exclude without a ruling.

## Cleanup
Temporary enumeration script `/tmp/zgw-enum-reconnect.ts` was deleted. No processes, DB, services, commits or installs.

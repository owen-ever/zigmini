# Work b2521145: bug 631 evidence (empty main reopen resets the thinking level)

All runs: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- sh -c '...'` in the owned worktree, with a freshly built contract engine (`test/fixtures/contract-engine.ts`), running `test/unit/empty-main-model.test.ts` and `test/contract/empty-session-model-restore.test.ts`.

| File | Source | Result |
|---|---|---|
| `before-fix-without-scope-env.txt` | before the fix, first test draft | Unit guards: 2 new fail. Contract bug 631 cases passed: without `ZGW_THINKING_SCOPE=session` the engine's shared per-model level memory reopened the file at the level set before close. The contract test now sets the bridge's environment. |
| `before-fix.txt` | before the fix (`src/hub.ts` as on origin/dev 2441827f) | 3 fail: 2 unit guards (no `set_thinking_level`), contract bug 631 both cases (first turn effort `high`, live `high`, file `high`; expected `low`). |
| `after-fix.txt` | after the fix | `tsc --noEmit` OK, 7 pass, 0 fail (contract: effort `low`, live `low`, file `low`). |

Home and temp paths in the outputs are written as `~` and `$TMPDIR`.

## After merging origin/dev 2e565c34 (bug 633 fix by work e8d27219)

| File | Result |
|---|---|
| `forced-takeover-*.txt`, `test-all-final-1.txt` | Earlier final test on 189359e2: one failure in `forced-takeover`, also seen on untouched origin/dev (bug 633, fixed later by work e8d27219). |
| `mutation-anchors-after-dev-merge.txt` | Anchor check on the merged tree: 3289 checked, 0 missing. |
| `test-all-final-2.txt` | Final test:all on 6dc8449a with `--clean-env`: unit shared=432 alone=5, contract shared=154 alone=3, no failure, tree check clean, exit 0. |
| `mutation-after-dev-merge.txt` | empty-main-model on the merged tree, new seed 528197451: 12/12 killed. |

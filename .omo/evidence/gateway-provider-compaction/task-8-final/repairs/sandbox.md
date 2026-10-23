# Mutation sandbox repository dependencies

## Scope and original evidence

- Worktree: `~/Developer/zigmini-gateway-compaction-784504a7`.
- Branch: `feat/gateway-provider-compaction`.
- Source HEAD: `1e8d7c4d3b0c358dbeeaa28c0804e22dd2b78299`.
- Authorization: `.omo/ulw-execute/final-test-repair-command23.md`, shared sandbox lane.
- Original receipt: `.omo/evidence/gateway-provider-compaction/task-8-final/mutation-summary.json`, seed `4081065684`: 99 bundles, 82 passed, 17 failed, no timeout or omitted bundle.
- The receipt identifies 11 controls missing `secret-rules.ts`: blocked-main-question, decision-reconcile, forced-rotation, inbox-chat-question, main-question-release, question-deadlock, question-rebind, replacement-question-ids, rotation-ownership, rotation-recovery, and work-question-handoff. The mutation-runner control additionally lacks `private-strings.ts`.
- Original receipts remain unchanged. These are unmutated-control load failures, not killed or surviving product mutants. There is no observed mutant ID or equivalence decision for these 12 control failures; do not count their import failures as mutation kills. The other lanes own the observed surviving mutants.

## Source contract and exact dependency list

1. `test/unit/blocked-main-question.guards.ts:274-276` loads `src/decisions.ts` from the copied source tree. `src/decisions.ts:3` imports `src/security-check.ts`.
2. `src/security-check.ts:1-4` imports `scripts/secret-rules.ts`, `scripts/secret-scan.rules.json`, `scripts/secret-scan.allow.json`, and `src/voice-setting.ts`. The existing `src` copy already includes the last file. `scripts/secret-rules.ts` has no imports. The two JSON files are repository rule and allow data, not an operational private list.
3. `test/fixtures/mutation.ts:4` imports `tildeHome` from `scripts/private-strings.ts`. That module's imports at `scripts/private-strings.ts:11-20` require only Node builtins and the same three repository security files.
4. `scripts/private-strings.ts:22-23` compiles repository rules at import time. The hash filename at line 26 is only a path constant; `loadPrivateSet` at line 229 reads it only when called. The runner uses `tildeHome`, not `loadPrivateSet` or `listFile`. Neither `private-strings.hashes.json` nor any operational list/home is needed or added.
5. `scripts/mutation-run.ts:16-17` imports the fixture runner and its existing safety module. The nested runner therefore needs `private-strings.ts` and its three imported repository files too.

The shared source-tree dependency additions are exactly:

```text
scripts/secret-rules.ts
scripts/secret-scan.rules.json
scripts/secret-scan.allow.json
```

The nested runner's existing `COPY` additionally includes:

```text
scripts/private-strings.ts
```

## Changed lines and preserved behavior

- `test/fixtures/mutation.ts:264-270`: retain the existing default `["src"]` and explicit copy entries, then append the three fixed repository dependencies only when the copy source is this runner's repository root and the selected paths include `src`. This covers both default-source bundles and rotation bundles with explicit `["src", "host/omo-bridge"]` lists.
- The root condition is necessary: the runner guards supply synthetic `spec.root` trees with only `src/spin.ts`. Those fixtures must not acquire a requirement to contain repository security files. No recursive import discovery, optional-missing-file behavior, or broad directory copy was introduced.
- `test/unit/mutation-runner.guards.ts:48-50`: extend the existing nested `COPY` with the four files above. Its throwaway spin fixtures and all assertions remain unchanged. No companion unit file needed a change.
- `test/fixtures/mutation-child.ts:30-35` still records module-load failures as a non-null `killedBy`. `test/fixtures/mutation.ts:299` still rejects every non-null control result with `mutation_control_killed`. No control failure was converted into success.
- No product source, expected values, exclusions, sample limits, engine code, or shared report was changed.

## Exact checks and results

Executed from the named worktree:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_HEAVY_SLOT bun test test/unit/mutation-runner.test.ts --test-name-pattern "killed-and-survived-verdicts|load-failure-kills|slow-control-fails|limit-follows-env"
git diff --check
git diff --numstat -- test/fixtures/mutation.ts test/unit/mutation-runner.guards.ts
git diff -- test/fixtures/mutation.ts test/unit/mutation-runner.guards.ts
```

- The light unit command completed through a monitor: exit 0, 4 passed, 0 failed, 1 file, 1305 ms. The existing fast unmutated synthetic control passed (`MUTATION_CONTROL ms=36 limit=10000`).
- Existing checks retained and passed: killed/survived verdicts, load-failure verdict and missing-guard rejection, slow-control rejection, broken-control rejection, and limit precedence/boundary behavior. No test case or assertion was added, removed, or weakened.
- `git diff --check` passed. Owned-file diff: 5 additions/1 deletion in `mutation.ts`, 2 additions/1 deletion in `mutation-runner.guards.ts`.
- Automatic LSP diagnostics could not initialize: the installed TypeScript 7.0.2 package has no `tsserver.js`. No package was installed or changed. Typecheck remains with the combined verifier.
- No heavy command or mutation sweep was run. The parent owns successful controls for all affected repository bundles, exact-seed replay `4081065684`, and the full fresh-seed run after all producers finish. These repaired repository controls are not claimed as passed by this lane.

## Cleanup

The light guards use existing `within`/`finally` cleanup for throwaway source trees and reap their children. The monitor exited normally. This lane created no persistent test process, service, credential, operational-home copy, or package installation. No commit, merge, push, reset, production database access, or provider request occurred.

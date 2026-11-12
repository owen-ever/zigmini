# Work d918eedc gates (2026-11-11 KST)

Branch `fix/preexisting-failures-d918eedc-v2`, one commit 2b977572 on origin/dev 7c8a480b.
The earlier branch `fix/preexisting-failures-d918eedc` (same final tree) is kept local and unpushed: one of its commits carried the operator's name in the patch notes; v2 rebuilt the change as one commit without it.

All runs used `bun run heavy <kind>` in fresh worktrees of the branch, with the work session's own environment minus `ZIGMINI_HOME` and `ZGW_HOME` (so `ZGW_RUNTIME_SLOT=b` and the other installed-gateway variables were present). No `ZGW_OMO_BIN`, no baseline override.

## Results - CONFIRMED

| Gate | Command | Result |
|---|---|---|
| test:all | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` | exit 0. Unit 4263 pass + 4 alone files pass; contract 233 pass, 1 skip + 3 alone files pass. The contract engine was built by `test/fixtures/contract-engine.ts` (omo 5.1.51-zgw.5). |
| test:mutation, first half (98 files) | `bun run heavy mutation -- bun run test:mutation <files>` | `MUTATION_RUN files=98 passed=98 failed=0 timedOut=0 notRun=0 seconds=1071` |
| test:mutation, second half (98 files) | same | `MUTATION_RUN files=98 passed=98 failed=0 timedOut=0 notRun=0 seconds=863` |
| new-test watchers | in the halves above | mutation-closure seed 1563848616: 12/12 killed; contract-engine seed 1055105496: 8/8 killed |
| security check | `zigmini scan <worktree> --scope all` | exit 0, 0 findings |

The suite runs in two halves by the operator's decision for bug 312 ("상한 올리고, 나눠서 실행"); the whole-run limit is now 3600 s.

## New tests

17 new guard cases (unit and contract-engine/mutation-closure guards). Every one is a mutation watcher: the same guard modules run against mutated copies in `test/mutation`. Ratio 100% (rule: at least 20%).

## Failure causes - CONFIRMED

| Bug | Cause | Fix |
|---|---|---|
| 306, 309 | the work session inherits the installed gateway's launchd variables (`ZGW_RUNTIME_SLOT=b` and others); test bridges started as slot b and exited 0 | `test/fixtures/production-env.ts`, used by the test preload, `scripts/test-split.ts`, `scripts/mutation-run.ts` and the contract harness |
| 310 | contract tests required `ZGW_OMO_BIN` | `scripts/test-split.ts contract` builds the CI engine when it is unset; Bun.spawn now gets an explicit env |
| 308 | hand-written mutant copy lists missed new imports | `importClosure` in `test/fixtures/mutation.ts`; test-split copies its imports; security-web sets its own i18n to Korean |
| 311 | (1) the old OMO host could still take the held model answer; (2) the test's "last main call" could be OMO's memory extractor call | wait for the held call's connection to close; select only main session calls (they offer `zgw_work_start`) |
| 312 | the suite reached the 1800 s whole-run limit | limit 3600 s |
| 299, 307, 314, 318 | missing watchers | new guard cases |
| 303, 316, 317 and three more | equivalent mutants | recorded in EQUIVALENT with the reason |
| 315 | not a failure: the `(fail) surveillance` lines are killed mutants' output; same seed passes on origin/dev 51eb628e | none |

Equivalent mutants added (each with its reason in the test file): security-allow `at < 1` (303/317), security-check `this.alarms.clear()` and `this.alarms.delete(id)`, update-helper `untouched: false`, release-pack `privateList` flip (316).

One limit change: the security-scan-cli mutation spec now sets a 30 s per-mutant limit. Its unmutated control child takes about 1.1 s (bun start and imports), over a tenth of the 10 s default, so `runControl` refused every run (also on origin/dev). The runner's rule is a limit of at least ten times the control.

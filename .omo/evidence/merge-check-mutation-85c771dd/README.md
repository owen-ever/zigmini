# Work 85c771dd evidence: merge-check version values and mutation file selection (improvement 605)

Operator instruction 2026-12-11 KST: before/after table items 3, 6 and 7 "수정해"; improvement 514 not touched.

## merge-check and the merge turn (`merge-check/`)

- `before.txt`: the new guards against the unchanged code: version-only `package.json` (case a), version plus docs (b) and `versionCode`/`versionName` only (d) exit 1 instead of 0. 8 pass, 18 fail, 1 error.
- `after.txt`: the same files after the change: 45 pass, 0 fail. Cases c (version plus another `package.json` field) and e (version plus a code file) stay exit 1; a nested `"version"` key is code; the merge turn's `docsOnly` comes from the same `classifyChanges`.
- `work-test.txt`: `test/unit/work.test.ts` 134 pass. `tsc.txt`: exit 0.

## Mutation file selection and anchor check (`mutation-select/`)

- `unit-before.txt`: `test/unit/mutation-select.test.ts` in a tree of origin/dev `6a154108` (the runner before the change): fails, the runner has no selection module.
- `unit-after.txt`: the same file and `test/unit/mutation-runner.test.ts` after the change: 30 pass, 0 fail (before the anchor report was grouped by region; the final run is the dev merge gate `test:all`).
- `real-591.txt`, `real-591-selection.json`: the fixed runner on a shared clone at the bug 591 commit, `--list --base e2ccad82^` (no mutants). 18 changed files select 88 of 305 mutation files, among them `blocked-main-question`, `work-question-release` and `git-guard-allow`. The anchor check finds exactly the 3 broken regions of bug 599 and exits 1. The 591 branch had run only `git-guard-recheck` (`.omo/evidence/bugs-591-568-ef581051/bug591-mutation.txt`).
- `run-unit.txt`: free disk and fseventsd memory around each heavy command.

## Exhaustive mutation runs (`mutation-select/exhaustive-runs.txt`)

The first auto-selected run on ab6a0fae (result files `.omo/evidence/mutation/2026-12-10T1714*` to `T1724*`) passed 20 of 22 files; merge-check and mutation-select left survivors. Exhaustive runs found every gap:

- merge-check (95 candidates): seed 1 left 10 survivors in `src/merge/classify.ts`. New guards (added or deleted Gradle files of version lines only, a `package.json` array, invalid JSON) kill 4. The other 6 no input can observe; they are EQUIVALENT with the reason. Seed 2 in three slices: 89 of 89 killed.
- mutation-select: seed 1 left 150 of 417. The reader dropped forms that no mutation file in the repository uses (the real repository gives the same targets and anchors before and after) and got table guards. Seeds 2 and 3 ended at the 540 s budget part way (42 and 19 survivors). Seed 4 in three slices left 8; one slice reached the test limit because mutants that loop each used the 120 s per-mutant limit, so the limit is now 20 s (control about 1.9 s). Seed 5 in three slices: 408 of 409 killed; the last one differs only on source that tsc rejects. There are 25 EQUIVALENT entries with reasons, and the test fails when an EQUIVALENT id matches no candidate.

## Final gate on 31f99fef

- `final-mutation-31f99fef.txt`: `bun run test:mutation --base ab6a0fae`, so it covers every file changed after the first auto-selected run. It selects `merge-check.test.ts` and `mutation-select.test.ts`: seed 3769894704 killed 32 of 32, seed 887740927 killed 16 of 16. Anchor check: 3006 checked, 0 missing, 44 files unchecked. Result files: `.omo/evidence/mutation/2026-12-10T2018*` to `T2020*`.
- `test-all-final-31f99fef.txt`: unit shared 404 + alone 5, contract shared 143 + alone 3, failed none, tree check clean, no new entry under `~/.zigmini`. `test-all-summary.txt` is the earlier run on ab6a0fae.
- Mutation share of the new tests: every new or changed guard case runs in its unit test and inside its mutation test (merge-check 25 guards, mutation-select 14 guard tables, merge-turn, mutation-runner and ci-workflow guards), so the share is 100% (rule: at least 20%).

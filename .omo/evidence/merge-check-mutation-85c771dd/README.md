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

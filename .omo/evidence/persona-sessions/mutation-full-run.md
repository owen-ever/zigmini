# Persona sessions: full mutation run (2026-10-31 KST)

Command: `.omo/ulw-execute/cleanrun.sh mutation <worktree> bun run test:mutation` (clean env, heavy mutation slot, fresh random seeds per file).

Result: `MUTATION_RUN files=129 passed=125 failed=4 timedOut=0 notRun=0 seconds=832`

Failed files:
- persona-definition.test.ts (seed 2109366851): 1 survivor, logical-flip in mergePersonaDefinition. Fixed by commit 172b45e8 (guards non-keys-fields-keep-object-values-whole, non-object-frontmatter-rejected-as-frontmatter). Re-runs: seed 2109366851 17/17 killed; seed 536976716 17/17 killed; orchestrator fresh run below.
- cli-setup.test.ts (seed 1552682430): 1 survivor in src/cli/setup.ts (not this work). Recorded as bug 232 in docs/patch-notes-next.md.
- harness-mcp-isolation.test.ts: control run failed; existing bug 228.
- version.test.ts: control run killed; existing bug 229.

Orchestrator fresh re-run of persona-definition after the fix:
```
MUTATION_SEED seed=137583080
"killed":17,"survived":0
1 pass
0 fail
```

All persona-* mutation entries in the full run (seed, killed/sample):
```
(pass) Android persona guards kill a seeded sample of real ChatState code mutants [22761.50ms]
(pass) persona API guards kill a fresh seeded sample of boundary mutants [3463.93ms]
(pass) persona compaction watchers kill fresh-seed startup and lock branch mutations [2938.34ms]
(pass) persona control watchers kill bounded fresh-seed path cap lock and allowlist mutations [1493.54ms]
(pass) persona file guards kill a fresh seeded sample of storage mutants [1022.77ms]
(pass) persona history watchers kill bounded fresh-seed scope limit and research-rule mutations [2465.95ms]
(pass) persona list guard tests kill a seeded sample of code mutants of the main persona list [345.39ms]
(pass) persona maintenance guards kill a fresh seeded sample [1429.94ms]
(pass) persona session guards kill a fresh seeded sample [3064.70ms]
(pass) persona store column watchers kill seeded code mutations [1566.85ms]
(pass) persona web guard tests kill a seeded sample of code mutants of web/personas.js and the hub's persona command filter [1568.87ms]
```

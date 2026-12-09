# Task 9 attempt 3: mutation

`bun run test:mutation agent-isolation-t09` in the mutation slot with a fresh random seed, ZGW_MUTATION_EVIDENCE_DIR=attempt-3/mutation-runs (logs/mutation-1.log).

- Engine seed 387831512: 14/14 killed (126 candidates, 0 excluded). Always-run call sites: baseline-dropped at the runner (line 301, killed by the runner guard) and the runtime wrapper (line 227, killed by the SDK-runtime guard), foreground-model-substitution, runtime-scope-removal. New-helper mutants killed: controlLeaves logical-flip (E3), plainOf logical-flip, claudeSdkControlChange negation-removal and both leaf-compare equality-flips.
- Lanes seed 1345271372: 10/10 killed.
- Survivors 0; EQUIVALENT empty.
- Every new helper mutant (37) was hand-checked against the guards before the run. A survivor found that way (an accessor on a hookable key) got a guard case before the run.

New test cases in attempt 3: 1 (the E3 guard, a mutation-driven ENGINE_GUARD). Extended: runner, name-form and SDK-runtime guards, the process contract, QA-T09-E2, and the mutation file (operator). Cumulative todo 9: 26 new cases, 16 mutation-driven guards (61%); 2 of 26 are test/mutation cases.

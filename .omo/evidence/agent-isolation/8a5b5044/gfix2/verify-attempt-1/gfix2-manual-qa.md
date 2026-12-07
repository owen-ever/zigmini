# gfix2 manual QA matrix (verifier attempt 1)

Surfaces are CLI and data-shaped: bun test, the mutation runner, guard probes and git. Every heavy invocation ran through the dev heavy slot in a clean `env -i` (probes/heavy.sh.txt). Paths are relative to gfix2/verify-attempt-1/.

## surfaceEvidence

| Scenario | Criterion | Surface | Exact invocation | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 bytes | final bytes = doneclaim; only 3 test files changed | git + shasum | `shasum -a 256` on the 3 files; `GIT_MASTER=1 git -C <worktree> status --short` / `diff --stat` | PASS | A1 |
| S2 clonefile | t11 engine clone is one clonefile(2), equal to cp -cR | guard probe + tree compare | `heavy.sh <final> test 1200 clone-check "sh probes/clone-check.sh"` | PASS | A2 |
| S3 git wrapper | same git, exec path, templates; no leak | git CLI | `probes/git-wrapper.sh <scratch>` | PASS (I-GITENV noted) | A3 |
| S4 alone | each t11 guard passes alone | guard probe | `bun probes/guards.ts <tree> -1 <i>` for i = 0..8, both trees | PASS | A4 |
| S5 shuffled | reuse adds no order dependency | guard probe | `bun probes/guards.ts <tree> -1 <order>` for 6 orders, both trees | PASS (pre-existing I-ORDER, the same on pristine) | A4, A5 |
| S6 kill matrix | per-guard kills equal pristine | guard probe | `sh probes/matrix-batch.sh` (suite order: 17 rows per tree; alone guards 0/3/5/6: 68 rows per tree) + `bun probes/matrix-compare.ts` | PASS | A6 |
| S7 control time | t11 control well under 24000 ms, no limit raised | mutation runner | `ZGW_MUTATION_SEED=<s> ZGW_MUTATION_COUNT=1 bun scripts/mutation-run.ts agent-isolation-t11`, 6 interleaved pairs | PASS (max 16469 ms over 9 final runs) | A7 |
| S8 t11 exhaustive + fresh | 0 survivors | mutation runner | `ZGW_MUTATION_SEED=1111 ZGW_MUTATION_COUNT=99 ...agent-isolation-t11`; 2 runs with runner seeds | PASS | A8 |
| S9 t01 fail-first | new guard kills each former survivor and tests the real rule | bun test | `bun probes/mkmut.ts <tree> <mutant>`; `bun test test/unit/agent-tool-catalog.test.ts` | PASS | A9 |
| S10 t01 exhaustive + fresh | final 163/163; pristine shows the 4 survivors | mutation runner | `ZGW_MUTATION_SEED=3333 ZGW_MUTATION_SLICE=k/10 bun scripts/mutation-run.ts agent-isolation-t01` for k = 1..10, both trees; 2 runs with runner seeds | PASS | A10 |
| S11 gates | tsc, t01/t11 files, facts+background, ownership x3, known 19 = pristine, units | tsc / bun test / test-split | as in notes.md §3-4 | PASS | A11 |
| S12 scan | didScan true, total 0 | zigmini CLI | `GIT_INDEX_FILE=<tmp index> ~/.bun/bin/zigmini scan <clone> --scope tracked` | PASS (scan-1 total 0; scan-2 in A12) | A12 |

## adversarialCases

| Scenario | Criterion | Adversarial class | Expected behavior | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| X1 | t11 reuse | order dependency / hidden side effect | the reusing guards pass alone and in shuffled orders without the seeder, and kill the same mutants alone | PASS | A4, A6 |
| X2 | t11 power | mutation-power regression | identical failing-guard set per mutant on final and pristine (suite order and alone) | PASS | A6 |
| X3 | timeouts | weakening (limit, timeout or assertion change) | no limit, timeout or assertion changed in the diff | PASS | A1 |
| X4 | clonefile | silent fallback (the speedup claim is false) | with a failing `cp`, final still builds (clonefile) and pristine fails | PASS | A2 |
| X5 | clone fidelity | copy divergence | names, modes, sizes, link targets and content hashes are identical | PASS | A2 |
| X6 | git wrapper | behavior change / environment drift | same version, exec path, templates and commit id; env differs only by 4 xcrun variables, with no consumer | PASS with low finding I-GITENV | A3 |
| X7 | git wrapper | leak outside the test world | the script is under world.temp; only the engine child's PATH is changed; no own temp folder is left | PASS | A3, A13 |
| X8 | control | load sensitivity | 9 final controls across exclusive-slot runs, max 68.6% of the ceiling | PASS | A7, A8 |
| X9 | t01 guard | copy of the rule instead of the real rule | a mutation of the real adapters file fails the guard | PASS | A9 |
| X10 | t01 guard | weak oracle | 2 extra non-runner mutants (dropped destination, loosened type check) are killed | PASS | A9 |
| X11 | privacy | home path / user name / address literals in evidence | grep is clean after redaction; zigmini scan total 0 | PASS (see A12) | A12 |
| X12 | concurrency / race | not_applicable | the change adds no concurrent code path; the guards run sequentially in one engine | not_applicable | - |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| A1 | notes | bytes, scope and diff read | notes.md §0, §1.1 |
| A2 | log | clonefile path and equality | logs/clone-check.log |
| A3 | log | git wrapper comparison | logs/git-wrapper.log |
| A4 | log | guards alone and shuffled, both trees | logs/order-batch.log, logs/order-batch-summary.txt |
| A5 | log | guard 5 order cause, both trees | logs/order5.log |
| A6 | log | kill matrix and comparison | logs/matrix-batch.log, logs/matrix-compare.txt |
| A7 | log | control pairs | logs/m-control-pairs.log, mutation/control/ |
| A8 | log | t11 exhaustive and fresh seeds | logs/m-t11-exhaustive.log, logs/m-t11-fresh-1.log, logs/m-t11-fresh-2.log, mutation/t11-exh/, mutation/t11-fresh/ |
| A9 | log | t01 hand mutants | logs/t01-handmut.log, logs/t01-handmut-make.log, logs/t01-relocation-mutants.txt |
| A10 | log | t01 exhaustive and fresh | logs/m-t01-exhaustive-final.log, logs/m-t01-exhaustive-pristine.log, logs/m-t01-fresh-1.log, logs/m-t01-fresh-2.log, mutation/t01-*/ |
| A11 | log | gates | logs/g-tsc.log, logs/g-t01-t11.log, logs/g-facts-background.log, logs/g-ownership-x3.log, logs/g-known.log, logs/g-known.fails.txt, logs/g-units-git.log, logs/g-preexisting-final.log, logs/g-preexisting-pristine.log |
| A12 | log | privacy scans | logs/scan-1.log, logs/scan-2.log |
| A13 | notes | cleanup | notes.md §8 |

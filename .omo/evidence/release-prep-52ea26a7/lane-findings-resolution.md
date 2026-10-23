# Preparation lane findings resolved by the lead

The original `lane-review.md` FAIL report remains unchanged.

- I-1: moved bug167 to fixed/awaiting deployment, alongside178.
- I-2: replaced the initial-only working-tree claim with an explicit
  uncommitted-preparation statement.
- I-3: actual `git diff --name-only origin/main..HEAD --
  'host/omo-check/patches/*.patch'` lists seven new patches, not eight.
- I-4: retained both exit128 missing-object results. A separate successful
  full `git rev-list HEAD` traversal returns 1,239 commits and contains
  neither excluded diagnostic SHA.
- Also corrected the package manifest delta: it adds the shared scanner module
  and two JSON files, not a benchmark script.
- Setup168 remains unresolved at its reported Mac; only diagnostic hints
  improved. Setup171/172 are fixed and await deployment.
- D-5: documentation.md now records the observed diff-check and lead review.
- D-6: the lead read all ten paired user documents. README examples and
  operator engine-selection guidance were updated in both languages.
- The lead also corrected security hold/send and manual-versus-idle compaction
  wording in both release notes. No product code or evidence predicate changed.

`git diff --check` after the corrections returned exit0. Final fixed security
checks and a final independent preparation review remain separate evidence.

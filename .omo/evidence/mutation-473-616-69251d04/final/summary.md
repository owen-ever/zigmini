# Final verification (work 69251d04)

Tree: branch fix/mutation-survivors-473-616-69251d04 at aab1356b (origin/dev f85989f6 already merged; no delta).

## test:all
Command: env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun run test:all
Result: exit 0 (TEST_SPLIT result shared=150 alone=3 failed=none).

## Mutation (fresh random seeds, files that watch changed files)
Command: env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation --clean-env -- env ZGW_MUTATION_EVIDENCE_DIR=<this folder> bun run test:mutation
Selection: base f85989f6, changed=22, selected=8. Result: files=8 passed=8 failed=0, exit 0. Survivors: none.

| File | Seed | Killed |
| --- | --- | --- |
| accounts-api (web-onboarding-login-task-4) | 1047828393 | 132 mutants, 0 survived |
| consent | 1974139121 | 16/16 |
| decision-recheck-answer | 1807978491 | 16/16 |
| engine-request-rules | 18842412 | 7/7 |
| engine-turn-stats | 1893212187 | 16/16 |
| question-deadlock | 956901671 | 12/12 |
| security-baseline | 297710182 | 20/20 |
| security-scan-cli | 869939672 | 32/32 |

## Same-seed checks before and after the fix
See ../before and ../after: security-scan-cli 1361590222 31/32 -> 32/32, consent 1421751757 15/16 -> 16/16,
decision-recheck-answer 2016534399 15/16 -> 16/16, question-deadlock 2010836041 11/12 -> 12/12.
Bug 616: without ZGW_MUTATION_EVIDENCE_DIR, before the fix two untracked files appeared under test/fixtures
(kept in ../before/repro-in-repo-files); after the fix none did, and the results went to .omo/evidence/mutation
(kept in ../after/default-evidence-files).

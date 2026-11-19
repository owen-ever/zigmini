# test:all on the tree merged with origin/dev 7db10067 (work d554746c)

Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` (worktree root). Raw logs are kept outside git
(.omo/artifacts/compaction-intent357/logs/) because test output carries session identifiers that the repository scan flags.

| Run | Tree | Result |
| --- | --- | --- |
| 1 | 084113f3 | tsc pass; unit TEST_SPLIT shared=325 alone=4 failed=none; contract shared=95 (293 pass, 5 fail) alone=3 failed=shared. The 5 failures were caused by the 357 fallback contract (bug 224 rotation tests and agent retirement used an eligible failure; registry geometry relied on a model-written intent). |
| 2 | 084113f3 + adapted contract tests (commit f7570d3d) | exit 0; tsc pass; unit shared=325 alone=4 failed=none; contract shared=95 (301 tests) alone=3 failed=none; 0 "(fail)" lines. |

~/.zigmini top-level listing identical before and after both runs.

# test:all on d0cde04e (2026-12-19 22:48 - 2026-12-20 00:06 KST)

- Exit 1. Every test passed: unit `TEST_SPLIT result shared=436 alone=5 failed=none`, contract `TEST_SPLIT result shared=155 alone=3 failed=none`, 8029 (pass), 0 (fail).
- The failure is the tree check only: `TREE_CHECK changed .omo/evidence/rule15-0b7186e6/test-all-d0cde04e.raw.txt`, `TREE_CHECK result changed=1`.
- Cause (confirmed by the log line): this work wrote the test:all output file inside the worktree, so the file changed while the run was going. scripts/tree-check.ts fails a run when the tree changes during it.
- Fix: the rerun writes its output outside the worktree (~/Documents/zigmini-output/tmp/rule15-0b7186e6/) and copies it into this folder after the run ends.

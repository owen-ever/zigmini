# Final test:all (work 5e0ea718)

- Tested commit: d7afec4e (feature branch merged with origin/dev b3e995b3).
- Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun run test:all`
- The full log stays outside the repository: it holds test fixture strings that the Git security check flags.
- Result lines from the log:

```
TREE_CHECK before rows=0
TEST_SPLIT contract engine $TMPDIR_ROOT/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/C/zgw-contract-engine/5.1.79-820acd332a79d313/omo/5.1.79-zgw.6/node_modules/.bin/omo
TEST_SPLIT result shared=349 alone=5 failed=none
TEST_SPLIT contract engine $TMPDIR_ROOT/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/C/zgw-contract-engine/5.1.79-820acd332a79d313/omo/5.1.79-zgw.6/node_modules/.bin/omo
TEST_SPLIT result shared=105 alone=3 failed=none
TREE_CHECK result clean
TESTALL_EXIT=0
```

The first run on 3c6356a3 passed every unit and contract test (unit shared 349, alone 5; contract shared 105, alone 3; no failures)
but ended with TREE_CHECK changed=3, because this work edited two guard files and a parallel mutation run wrote its evidence into the
worktree while the run was active. This run kept every output outside the worktree.

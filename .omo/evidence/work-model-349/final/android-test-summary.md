# Android test on the merged tree (work 5e0ea718)

- Tree: d7afec4e plus the evidence-only commit a05ffd07 (no Android change after d7afec4e).
- Command: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun run heavy android -- ./android/build.sh test`
  (`:core:test :app:testDebugUnitTest :app:assembleDebug`). Result: BUILD SUCCESSFUL in 4m 50s, exit 0.
- JUnit results:

```
core/build/test-results/test tests 192 skipped 1 failures 0 errors 0
app/build/test-results/testDebugUnitTest tests 592 skipped 0 failures 0 errors 0
       1
```

Earlier attempts ended without running: the command was `bun run heavy android -- env -i ... ./android/build.sh test`. `env -i` removed
`ZGW_HEAVY_SLOT`, so the nested `heavy-slot` call in `android/build.sh` waited for the slot its own parent held until the time limit
(exit 142 = SIGALRM). The clean environment now wraps `bun run heavy` instead.

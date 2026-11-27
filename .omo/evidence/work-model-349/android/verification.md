# Improvement 349: Android verification

Tests ran one at a time from the Android worktree in a clean environment. The final suite started with 56,604,528 KiB free; the final mutation run started with 56,919,260 KiB free.

## Android suite

`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test`

- `:core:test`: 191 passed, 0 failed. The existing opt-in `GatewayLiveTest` was skipped by the standard suite.
- `:app:testDebugUnitTest`: 592 passed, 0 failed.
- `:app:assembleDebug`: passed. Gradle exit 0, `BUILD SUCCESSFUL in 5m 13s`.
- The first suite run caught a 320dp detail that blocked a long press on the opposite card. The bubble now leaves the opposite card's center clear. The unchanged regression test passed on the final run.

## Kotlin mutation guards

`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- ./android/build.sh mutation '' dev.zigmini.app.WorkModelMutationTest`

The build script uses the mutation slot for this subcommand. Using an outer Android slot first caused nested slot contention before tests started; both owned processes were stopped before starting the correct command.

Gradle exit 0: 3 guards passed, all 12 mutants killed, zero survivors.

| Guard | Seed | Killed |
| --- | --- | --- |
| Current model | 1241543542342621 | 5 |
| Change reasons | 1241543311693287 | 5 |
| History response | 1241543590196704 | 2 |

The earlier seed 1240975603316695 exposed a surviving key mutation on the nullable branch. The parser now reads the key once, and the guard covers both a string and explicit null. Earlier and final per-mutant logs are retained beside this file.

## Robolectric captures

Five 1170 × 2532 PNGs at 390dp: `work-model-349-cards.png`, `work-model-349-history.png`, `work-model-349-empty-ko.png`, `work-model-349-loading.png`, and `work-model-349-error.png`. All five were opened and visually checked. Long model IDs can be shortened in cards; the detail shows the full ID. These are test fixtures, not a live gateway or device session.

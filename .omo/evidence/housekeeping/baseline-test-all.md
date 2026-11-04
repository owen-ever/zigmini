# Baseline test:all (base f879c958 = origin/dev)

Command: env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all (worktree housekeeping-base, detached f879c958)
Result: 3465 pass, 3 fail, 3468 tests, 211 files, exit 1 (2026-11-04 KST)

Baseline failures (pre-existing, used to judge "zero new failures"):

- (fail) bridge without a pinned omo stops with the cause and never runs the omo on PATH
- (fail) bug 141: a test process killed with SIGKILL leaves no build.sh, fake docker or sandbox behind
- (fail) doctor.sh shows the three voice rows as off by setting and does not count them as problems

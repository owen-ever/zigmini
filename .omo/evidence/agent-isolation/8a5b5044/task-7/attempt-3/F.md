# Task 7 attempt 3: fail-first and failure cases

## D2 fork-and-exit chain
- Fail first (attempt-2 executor, new tests): bun test test/unit/agent-tool-execution.test.ts -t "keeps forking|kqueue\(\) fails" -> exit 1, 1 pass / 1 fail: the fork-chain guard fails with agent_exec_processes_left after 149 ms (logs/failfirst-unit.log). The attempt-2 executor is kept as attempt-2-agent-execution.ts.txt.
- After the fix: unit file 33/0 (logs/green-unit-1.log); the guard passes in 89 ms; in the plan QA run it passes again (74 ms) and the new contract case passes (264 ms) (logs/qa.log).
- Stress (repro/probe-chain.ts through the real createRestrictedExecutor with its default stop and the system trash; logs/probe-fork-chain-fixed.log): 30 trials, 0 failures, release 113-129 ms.
  - 20 tight chains (one new session, then fork; parent exits): 2-3 members running at release (pgid/stat listing), release resolved every time, stopped 2-5, 0 left after release, root absent, 0 cleanup kills.
  - 10 chains that start a new session in every generation: release resolved, stopped 2-4, root absent, 0 cleanup kills. The detector (ps -axco, perl* session leaders adopted by launchd) saw 0 members before release, so "0 left" is NOT validated for this variant.
  - Note: ps -axo command= misses a tight chain member (it dies between ps's pid listing and its argument read); the guard and the probe use pgid/stat, which needs no argument read.
- Verifier repro comparison: probe-runaway.ts on the attempt-2 code failed 3 of 4 cases in 91-101 ms (verify-attempt-2/logs/probe-runaway.log); the same chain shape (tight) never failed here.

## E1 kqueue failure
- Guard "T07 stop: when kqueue() fails (descriptor table full), awaitExits throws agent_exec_kqueue instead of reporting a live process as exited, and leaves no descriptor": a child lowers RLIMIT_NOFILE to its highest open descriptor + 9, fills the rest with dup(2), checks that a probe kqueue() returns -1, calls awaitExits([live sleep], 0), frees the table, restores the limit, checks that the open descriptors equal those before, and that the sleep is still pending (1). Expected [-1, "Error: agent_exec_kqueue", true, 1]. No sleeps: the child's exit and awaitExits' kqueue are the only waits.
- Real code: passes (logs/failfirst-unit.log, logs/green-unit-1.log, logs/qa.log).
- Deletion mutant of line 376: through the repo runner (runControl + runMutant, only = this guard): control passes in 81 ms, mutant killed: "Expected values to be strictly deep-equal" (it returns 0 instead of throwing) (logs/failfirst-e1-runner.log, repro/e1-mutant.ts).

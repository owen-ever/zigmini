# Improvement 514 E (todo 6, steps 1 to 4): calibrated mutant limits and the runner's mutation slot

Worktree branch `feat/heavy-slots-514-t6`, base 481993b38. Home paths are written as `~`. Raw outputs sit beside this file
(`task-6-*.txt`). Every command below ran in the clean environment of bug 97 (`env -i HOME PATH USER LOGNAME SHELL TMPDIR
LANG=en_US.UTF-8`) unless it names the heavy-slot launcher.

## 1. Red: deterministic timing tests on the unchanged runner

Command: `bun test test/unit/mutation-timing.test.ts` (guards `TIMING_GUARDS` in test/unit/mutation-runner.guards.ts).
Result: 0 pass, 7 fail (`task-6-timing-red.txt`). Each fails for the intended reason:

| Case | Red output on 481993b38 |
| --- | --- |
| (a) control base/10 + 1 ms | `mutation_control_slow: 1001 ms is over a tenth of the 10000 ms mutant limit` |
| (b) 3 x wall inflation, constant work (injected clock) | `mutation_control_slow: 2700 ms ...` |
| (c) control over 4 x base / 10 still slow; 4 x base / 10 passes | `mutation_control_slow: 4000 ms ...` (the edge case) |
| (d) fast control keeps the base limit and budget | `overBudget is not a function` |
| (e) ZGW_MUTATION_MUTANT_MS fixed, no adaptation | `overBudget is not a function` |
| (f) real child: mutant ending between base (600 ms) and calibrated limit (2400 ms) | `mutation_control_slow: 240 ms is over a tenth of the 600 ms mutant limit` |
| (g) real child: spinning mutant killed at the calibrated limit | same as (f) |

## 2. Green: the adaptive limit (test/fixtures/mutation.ts)

`runControl` runs the control under the base limit, then stores `calibratedLimitMs = max(base, min(10 x control, 4 x base))`
by spec content (`limitKey`: module, guards, only, timeoutMs, childProcess), so a suite that passes the same SPEC object, or
a spread copy, to `runGuardsInChild`/`runMutant` gets the calibrated limit through `mutantLimitMs`. A control over a tenth of
4 x base still throws `mutation_control_slow`; `ZGW_MUTATION_MUTANT_MS` (> 0) stays a fixed limit. `overBudget(started,
budgetMs)` scales a suite budget by the last calibration factor (1 with the fixed limit). The leaf path (`runLeafChild`) gets
its limit from `mutantLimitMs` too, so mutation-safe.ts needed no change. No base limit, FILE_S or TOTAL_S changed.

Command as in 1. Result: 7 pass, 0 fail (`task-6-timing-green.txt`); (f) survived after 1124 ms (real verdict past the 600 ms
base), (g) `timeout: no verdict in 2400 ms` after 2510 ms. Hand review of the 16 mutation candidates of the new regions
found three that the first cases could not kill (`> 0` to `>= 0` and `> 1` in the fixed-limit test, `>` to `>=` in
overBudget) and a control check without a killed control; cases for ZGW_MUTATION_MUTANT_MS=0 and =1, an unbounded budget
and a killed control were added and the file passed again (7 pass).

## 3. The runner's slot (scripts/mutation-run.ts, bug 446)

The /tmp/zgw-heavy.lock code is gone (LOCK, ancestors, lockOwner, acquireLock, releaseLock, ZGW_HEAVY_LOCK,
ZGW_HEAVY_LOCK_POLL_MS). After planRun, when `needsSlot(env, "mutation")`, the script runs itself once through
`runHeavy("mutation", [bun, ...execArgv, script, ...args])` with the planned files in ZGW_MUTATION_PLANNED; the slot run removes
that variable before any file starts, runs the files and writes the outcomes to a temp file that the planning process
adds to its selection record (written once). Signal handlers are installed only in the process that runs files; the slot
run also ends like SIGHUP when its parent changes (Bun's `process.ppid` is live: probe showed 24539 then 1 after the
parent exited), so a SIGKILLed run still ends its file tree and temp dirs (bug 133 guard passes).

The trap the review named, proven red first (runScript passed the caller's environment through, as before):
- `ZGW_HEAVY_SLOT=test bun test test/unit/mutation-runner.test.ts -t "improvement 514"`: 0 pass, 1 fail, the runner exited 2 with
  the bug 608 refusal (`task-6-trap-red.txt`).
- Second half, in a scratch home only: `ZIGMINI_HOME=<scratch>/home bun scripts/mutation-run.ts --all` outside a slot left
  `.end-<start>-<pid>.json` in the heavy-slots folder of that scratch runtime home (`task-6-trap-second-half.txt`), so a guard without its own home
  claims in the caller's runtime home, which is ~/.zigmini in the gate. The real folder was not used for this.
Fix: `runnerEnv` gives each runner child a temp ZIGMINI_HOME/ZGW_HOME and removes ZGW_HEAVY_SLOT, CI and ZGW_HEAVY_SLOTS.
Green: same command, 1 pass (`task-6-trap-green.txt`). The test compares the real slot folder's names before and after
(read only) and fails on any new name that belongs to the run's pid; other works add entries to that shared folder at any
time, so names of other pids are not counted.

Lock guards replaced by slot guards: mutation slot taken and released with an end record (kind mutation, exit 1);
`--list` and a name without files take no slot; SIGTERM during the run ends the file, exits 143 and leaves an end record
with SIGTERM; SIGTERM during the slot wait exits 143 without running a file and leaves the holder's slot alone; inside a
test slot exit 2 (bug 608), inside a mutation slot it runs at once without a slot. The bug 133, 228 and 510 guards keep
their assertions and now run through the slot (510 relies on the re-run keeping `--preload` via execArgv).

### Heavy run 1 (test slot, known-good launcher)

`env -u ZIGMINI_HOME -u ZGW_HOME bun ~/Developer/zigmini-gateway-wt/heavy-known-good-a094f6da/host/heavy-slot.ts run test --clean-env
--limit 20 -- bun test test/unit/mutation-runner.test.ts test/unit/mutation-safe.test.ts test/unit/mutation-timing.test.ts`
Result: 38 pass, 1 fail, 32.7 s after the slot was free (`task-6-heavy-run1.txt`). The failure was the new guard's own
expectation: the wait line lists every pid in the slot folder, and an exclusive kind claims `exclusive-wait` under its own
pid before it waits, so the line was `사용 중: <holder>, <run>`, not only the holder (host/heavy-slot.ts holders()/waitLine).
The guard now expects both pids, sorted; alone it passes (`task-6-wait-guard-green.txt`). The improvement 514 test in that
run passed inside the test slot (ZGW_HEAVY_SLOT=test), so the real slot folder got no entry of its run.
No new name appeared at the top of ~/.zigmini between before and after this run (`ls -A` diff empty).

### Heavy run 2 (after the guard fix)

Same command (log `task-6-heavy-run2.txt`): 39 pass, 0 fail, 38.0 s after the slot was free, launcher exit 0. This is the
passing run of record for test/unit/mutation-runner.test.ts, mutation-safe.test.ts and mutation-timing.test.ts inside a
test slot. No check waits for a slot.

## Other checks

- `bunx tsc --noEmit`: exit 0. The repository tsconfig covers src, test and host only, so scripts/mutation-run.ts and the two
  evidence scripts were checked with the same options and `--ignoreConfig`: exit 0.
- `git grep -n zgw-heavy.lock scripts docs`: hits only in docs/patch-notes-next.md (bug 446's own record and one risk line),
  which this todo may not edit; scripts and docs/operator*.md have none.
- `bun scripts/mutation-run.ts --list` (evidence dir outside the repo): exit 0, anchors checked=3409 missing=0, every
  file parses and lists its regions. `--all --list` is refused by the runner's own argument rule (exit 2, "--list shows a
  selection; --all selects every file"), so `--list` is the full anchor check.

## 4. Codemod (second commit): suite budgets follow the calibrated limit

Command (repeatable on a newer tree; the second run changes nothing):
`bun .omo/evidence/heavy-slots-514/task-6-codemod.ts . test/mutation/engine-5179-cli-login-url.test.ts test/mutation/engine-5179-extra-usage-release.test.ts`
It rewrites every `performance.now() - <start> >|>= <budget>)` on a line that names a budget in test/mutation/*.test.ts to
`overBudget(<start>, <budget>))` and adds `overBudget` to the file's import from ../fixtures/mutation.ts. ast-grep is not
installed on this Mac, so the rewrite is this script. Before it, every one of the 272 hits in test/mutation was a suite budget
(each throws a budget error): 167 `started > budgetMs` and 105 other forms (BUDGET_MS, suite.budgetMs, literal numbers,
regionStarted, `>=`). `>=` became `>`; the two differ only when the clock reads the budget to the fraction of a millisecond.
Run 1: files=268 checks=272 missingImport=none (`task-6-codemod-run1.txt`); run 2: files=0 checks=0 (`task-6-codemod-run2.txt`).
The two named engine-5179 files were skipped and have no budget check on this base; convert them after their work merges.
Checks after the codemod: `git grep -n "performance.now() - started > budgetMs" test/mutation` empty; the wider grep
`performance\.now\(\) - [A-Za-z_.]+ >=? ` over test/mutation empty; `bunx tsc --noEmit` exit 0; `bun scripts/mutation-run.ts
--list` exit 0 with anchors missing=0. Not converted (outside the allowed files): the suite budget in
test/fixtures/engine/compaction-original/mutation.ts:39 (`performance.now() - started > 230_000`).

## Adversarial classes

- Hung or long commands: a spinning mutant is still killed at the calibrated limit (g); the cap 4 x base bounds every limit;
  slot runs carry the mutation time limit and end record; the slot run ends when its parent dies.
- Repeated interruptions: SIGTERM during the run and during the slot wait are both guarded; SIGKILL of the runner is guarded
  (bug 133); a signal before planning ends at once (default action, nothing held).
- Flaky tests: the timing cases use injected controls with no wall time; the two real-child cases keep wide margins (1000 ms
  work vs 2400 ms limit; 2400 ms kill checked against a 6000 ms bound); no fixed sleeps besides the existing SLOW guard delay.
- Misleading success output: a control that never ran cannot calibrate (runControl only stores after a survived control);
  a killed control still throws; with a fixed limit nothing adapts; the slot run's outcome file is read only when it exists.
- Stale state: each runControl first drops the spec's old calibration; ZGW_MUTATION_PLANNED is removed before any file runs.
- Ruled out: concurrency inside one suite (suites run mutants one after another), Android and web surfaces (not touched).

## Not done here

Steps 5 and 6 (overlapped runs in an exclusive mutation slot) belong to the orchestrator; the script is
`task-6-overlap.ts` (start commands in its header). Known risk for step 6: a suite budget scaled by overBudget can pass
the suite's own bun test timeout and FILE_S (300 s), which do not scale (for example heavy-slot.test.ts: 240 s x 70/45).

## Merge with todo 7 (root, 2026-12-22)

Todo 7 made needsSlot() false inside a slot of any kind, so in the merged tree `bun run test:mutation` inside a `test` slot ran at once instead of being refused (bug 608). Neither branch shows this alone.

- RED in the merged tree before the fix: runner started with ZGW_HEAVY_SLOT=test, exit 0, one file run; guard `run-script-refuses-inside-another-slot-and-runs-at-once-inside-a-mutation-slot`: 0 pass, 1 fail.
- Fix: scripts/mutation-run.ts also asks nestedExclusive().
- GREEN: exit 2 with the bug 608 refusal, no file run. test/unit/mutation-runner.test.ts:  23 pass |  0 fail | Ran 23 tests across 1 file. [34.76s]. With mutation-timing, mutation-safe and heavy-slot tests: 117 pass and only this guard red because of its language, then fixed by naming the language in the test. tsc exit 0.
- The codemod ran again for the 8 suites that todos 3 to 12 added: 8 checks, no unconverted check left in test/mutation.

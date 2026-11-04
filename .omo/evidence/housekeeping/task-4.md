# Task 4 - Orphan test process collector

Plan: .omo/plans/housekeeping.md todo 4 (collector table row `orphan-test-process`). Worktree ~/Developer/zigmini-gateway-wt/housekeeping-t4, branch feat/housekeeping-t4, base 597b438d.

## Changed files
- src/housekeeping/collectors/orphan-test-process.ts - collector `orphanTestProcess` (role gc, triggers start/update_end/web_open/doctor, confirmation auto, reversibility process_none), `systemOrphanDeps({home, kind, ...})`, `parseProcesses`, `parseLaunchctlPid`, `tempPaths`.
- test/unit/housekeeping-orphan.test.ts - 19 cases.
- Not touched: src/housekeeping/registry.ts, src/gc.ts, src/main.ts (registration is todo 5).

## TDD
Command: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL=/bin/zsh TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/housekeeping-orphan.test.ts`

Red (test written first):
```
error: Cannot find module '../../src/housekeeping/collectors/orphan-test-process.ts' from '~/Developer/zigmini-gateway-wt/housekeeping-t4/test/unit/housekeeping-orphan.test.ts'
 0 pass
 1 fail
 1 error
EXIT=1
```

Green:
```
 19 pass
 0 fail
 39 expect() calls
Ran 19 tests across 1 file. [16.00ms]
EXIT=0
```

Typecheck: `bun run typecheck` (tsc --noEmit) exit 0. The editor LSP cannot start (workspace TypeScript 7.0.2 has no tsserver.js), so tsc is the diagnostics source.

No real process is signalled: every test injects a fake `terminate`; the system factory test injects a fake `run` for ps/launchctl.

## Acceptance criteria -> test case
| Criterion | Test |
| --- | --- |
| ppid 1 + missing zgw temp path -> act | ppid 1 + missing zgw temp path -> act; a missing zigmini- temp path also counts |
| ppid != 1 -> keep | ppid != 1 -> keep |
| path exists -> keep | path exists -> keep; any referenced temp path still present -> keep |
| protected pid -> keep | protected pid -> keep; unreadable protected pids -> keep |
| ps null -> no candidates | ps null -> no candidates |

QA scenarios: happy - "QA: engine scan SIGTERMs the fake orphan ..." runs the collector through `createHousekeeping().scan("start")`: the fake orphan gets one `terminate` (SIGTERM) and one audit line (`sigterm`, ok, actor auto). Failure - in the same case the process whose temp folder `zgw-live` still exists is not signalled, and a `work_event` scan (not a trigger) signals nothing.

## Decisions taken from context
- find lists every current-user process (pid > 1) whose args name a `<TMPDIR>/zgw-*` or `<TMPDIR>/zigmini-*` folder (also the `/private` form of `/var/...` and `/tmp/...`); judge applies the rules, so a live test runner shows up as `keep`. The top-level temp folder is what is stat'ed.
- Every named temp folder must be gone (ENOENT) for act; one present or one unreadable (`stat_failed`) -> keep. More conservative than "a path that no longer exists".
- judge re-reads ps: a pid that is gone, or whose args changed (pid reuse), is kept; user is checked again.
- Owner check compares the ps `user` column with `os.userInfo().username`.
- Protected pids: this process, the `"PID"` of `launchctl list com.zigmini.gateway` / `com.zigmini.bridge` (non-zero exit = job not loaded, no pid), and every process whose args contain `<home>/omo/current/` or the folder `omo/current` points to. A ps or launchctl spawn failure -> null -> every candidate kept.
- Checkout installs: find returns nothing and judge keeps (`not_npm_install`).
- act sends SIGTERM once through `terminate`; a throw (e.g. ESRCH) -> `{ok:false, method:"sigterm", error}`. No SIGKILL anywhere.
- ageMs and bytes are null (no etime/rss read).

## Not done here
Registration and main.ts wiring (todo 5), mutation guards (todo 15), test:all / test:mutation (orchestrator).

# Task 7, attempt 2: F (failure paths) and the fail-first runs

HEAD 6f449242eebaec3592f6ec6bb36d8ee80e4301e8. Same env prefix as H.md. Status: PARTIAL, paused: disk.

## Fail first (pre-change code = attempt-1 tree with the new tests added)
| Run | Exit | Result | Log |
|---|---|---|---|
| `bun test test/unit/agent-tool-execution.test.ts` | 1 | 24 pass / 5 fail: every new attempt-2 case failed for the intended reason (below) | logs/failfirst-unit-2.log (logs/failfirst-unit.log: first try, a `$$` lost in the test text, fixed in the test, not in product code) |
| `bun test ./test/contract/agent-tool-restricted-exec.contract.inproc.ts` | 1 | 9 pass / 1 fail: the new escaped-descendant case, `expect(event.stopped).toBeGreaterThanOrEqual(1)` got 0 | logs/failfirst-contract.log |

Fail reasons (failfirst-unit-2.log):
1. Identity guard: `ownedProcesses(a.root)` returned [host process with cwd in the root] instead of [escaped pid]: the cwd scan found the wrong process and missed the escaped one.
2. Profile guard: the launch's `rm -rf "$HOME"` removed its own root (the later host rename got ENOENT).
3. Execution host guard: `installExecutionHost` did not exist.
4. awaitExits guard: `awaitExits` did not exist.
5. Home guard (finding A): a permissive `sandbox-exec` started under the guard exited 0 (`{"exitCode":0,"signal":null}`).

## QA-T07-F after the fix (logs/green-contract-1.log, logs/qa.log)
- New contract case "T07-F: a descendant that leaves its session, its working folder and its parents is stopped at release and counted; its root is gone and the launch cannot make it again". The managed agent's granted bash runs perl fork, then setsid, then fork. The grandchild writes its pid, moves to /, closes stdio and becomes a `sh` loop that keeps running `mkdir -p $HOME; echo again > $HOME/again.txt`; its parents exit. Result: release event `stopped >= 1`; after release the escaped pid is not running (ps state empty or Z), the root does not exist, and `again.txt` does not exist. Evidence row `QA-T07-F/escaped-descendant {stopped, escapedRunning: 0, rootLeft: 0}`.
- Unit guard "T07 stop: a launch's processes are found by its sandbox ...":
  - Launch a has an escaped descendant, launch b has a running sleep, and a host process has its cwd in a's root.
  - `ownedProcesses(a)` = [escaped] and `ownedProcesses(b)` = [b's sleep].
  - `stopOwnedProcesses(a)` = 1. After it, escaped is not running and b's sleep and the host process are still running. A second stop returns 0.
  - Release: a reports `stopped` 0 and b reports 1. Afterwards both roots are gone and nothing is running.
- Unit guard "T07 profile: ...": inside the launch, writing contents works. `rm -rf $HOME`, `mv $HOME` and `chmod 000 $HOME` are denied. After the host moves the root away, `mkdir $HOME` is denied and the root path does not exist.
- Unit guard "T07 stop: awaitExits ...": two live processes with a 0 s wait give 2. Once one is killed and has exited, it is not waited for, and an unknown pid is not waited for either, so the result is 1. With both exited the result is 0.
- STOP_ROUNDS guard, extended: a wait that reports a process left throws `agent_exec_processes_left` after exactly one wait.
- Kept from attempt 1, still green: timeout (sleep 37.25 stopped, root trashed), nohup descendant, failed copy (spawn 0), aborted launch (creates 0, prepares 0), refused publication without write grant.

## Verifier repro D, re-run on the fixed executor (logs/check-d-rerun.log)
The verifier's `verify-attempt-1/repro/check-d-descendant-probe.ts` was run unchanged except that its import path had the home expanded (a temp copy):
- Method perl-setsid. At release the descendant was alive with ppid 1, a new session and cwd `/`.
- Release `stopped: 2` (the escaped bash loop and its `sleep` child).
- `afterRelease.descAlive: false`, `rootExists: false`. `later.rootRecreated: false`, `outsideWritten: false`, `listenerHits: 0`, `killedByProbe: false`.

Attempt 1's result on the same probe was `stopped: 0`, the descendant survived and the root was recreated.

## Adversarial classes
- cancel/resume, hung or long commands: the timeout case and the escaped long-running loop are both stopped at release.
- repeated interruptions: the release is memoized, so two releases give one stop, one publish and one trash (attempt-1 guard, still green).
- stale state: a recreated root is impossible (profile), and after release no process of the launch exists.
- misleading success output: release reports `stopped` from the real kill set and waits for real exit events, and a process that does not exit throws.
- malformed input / prompt injection: the execution host accepts only the exact argv shape and validated roots, and refuses anything else (fixture only).
- dirty worktree: changes stay uncommitted on the named branch; HEAD was checked before editing.
- flaky tests: the new guards wait on exact signals (a pid file the escaped process writes, a `waiting` line, kqueue exit events), with no fixed sleep.

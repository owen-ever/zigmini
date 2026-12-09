# Task 7, attempt 2: H (happy path) and the fixes for findings A and D

Status: PARTIAL, paused: disk. Free space fell to 14.9 GiB (df -k 15618812 KiB) before the regression sweep. The heavy guard refused to start it. The regression sweep and the fresh-seed mutation run are not done yet (see doneclaim-attempt-2.json `remaining`).

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07
- Branch: feat/agent-isolation-8a5b5044-w2-t07 (checked). HEAD: 6f449242eebaec3592f6ec6bb36d8ee80e4301e8 (checked). The change is uncommitted.
- Engine: E1 ~/.zigmini/omo/5.1.51-zgw.8 plus candidates t02, t03, t05 and t07. The candidate manifest sha256 is 5621581800ba0b6d65ca1a78c82fceb435abf2329e7916c42f28df6cc253e3fe and the t07 patch sha256 is 6dd4ab7dcc8d4e25b3b97ae73918b6045a8a216c5678852bdf03e0d23eb2a20f. Both are unchanged from attempt 1, because attempt 2 changed no engine patch.
- Env of every run: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- ...`. The disk was checked before each run, and the logs are in `attempt-2/logs/`.

## What changed in attempt 2

### A: the fixture home guard is strict again
- `test/fixtures/agent-tool-engine.ts` `homeGuardProfile` matches HEAD 6f449242 line for line. The `no-sandbox` exemptions for /usr/bin/sandbox-exec and /usr/bin/trash are gone, and only the HEAD `/bin/ps` exemption remains.
- New `test/fixtures/agent-exec-host.py`. The fixture starts its `serve` before the guard, the same way it starts the reaper. It runs only two things:
  - The executor's exact bash launch: `/usr/bin/sandbox-exec -f <the repo's agent-execution.sb, compared by content>` with WORK_ROOT a realpath `zgw-agent-exec-*` folder directly under `realpath(tmpdir())` and never under the real home, then INTERPRETER /bin/bash, INTERPRETER_DIR /bin and `/bin/bash -c <cmd>`. It uses only the four launch constants and runs on the relay's own stdio, passed by SCM_RIGHTS.
  - `/usr/bin/trash` of such a root.

  Anything else gets `agent_exec_host_refused`. When the relay ends, the host kills the launch's process group. When the fixture closes stdin, the host kills what is left, and the fixture adds that count to its `processes` receipt.
- Production seam: `host/omo-bridge/agent-execution.ts` `executionHost()` and `installExecutionHost()` hold a process-wide `Symbol.for("zgw.agentExecutionHost")`, the same pattern as the engine's executor registry. The default is `/usr/bin/sandbox-exec` plus `moveToTrash`. `createRestrictedExecutor` reads it for `launchArgs({ sandboxExec })` and for its default trash. The fixture registers two relay scripts in its temp root, and only on the registered path.
- Why this does not weaken the guard: the guarded test process can only ask for a launch under the repo's default-deny profile, with a root outside the home. That profile denies home file data and writes, the network and Apple Events. So no code under test gets past the guard (A.md has the repro).

### D: release stops every process of the launch, by launch identity
- `ownedProcesses(root)` now lists every pid (`proc_listallpids`). It keeps the pids whose sandbox may read file data in the root (`sandbox_check(pid, "file-read-data", root) == 0`) and may not read in the root's parent folder:
  - The sandbox is inherited and cannot be left, so this matches every process started inside the launch, whatever its session, cwd or parent.
  - It does not match the bridge or other host processes (they read both), another launch (it reads neither) or a zombie or unknown pid (every check is denied).
  - Measured: 649 pids in about 10 ms.
- `stopOwnedProcesses` SIGKILLs the members and waits for their exit with `awaitExits` (kqueue EVFILT_PROC NOTE_EXIT, at most EXIT_WAIT_SECONDS=10, reported as left after that). It then scans again until a scan finds none, at most STOP_ROUNDS=8 rounds. Once a scan finds nothing, no member is left to start another process.
- `host/omo-bridge/agent-execution.sb` gains `(deny file-write* (literal (param "WORK_ROOT")))`:
  - The launch can still change everything inside its root, but it cannot remove, rename, chmod, chflags, touch or recreate the root itself (probed, and covered by a unit guard).
  - So the root exists during every check (only the release moves it), and a recreated root cannot happen even in theory.
- Platform: the FFI form of the variadic `sandbox_check` is written for darwin-arm64 (five padding register arguments put the path on the first stack slot). Other platforms throw `agent_exec_identity_unavailable:<platform>-<arch>`, so the executor fails closed (see risks).

## H results (green, final tree)
| Check | Command | Exit | Result | Log |
|---|---|---|---|---|
| t07 unit (incl. new guards) | `bun test test/unit/agent-tool-execution.test.ts` | 0 | 29/0 | logs/green-unit-2.log |
| restricted-exec contract under the unmodified guard | `bun test ./test/contract/agent-tool-restricted-exec.contract.inproc.ts` | 0 | 10/0, receipt all 0 | logs/green-contract-1.log |
| plan QA + todo-6 QA | `bun test test/unit/agent-tool-execution.test.ts test/contract/agent-tool-isolation.contract.test.ts test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts` | 0 | outer 40/0; inner engine 22/0, authority boundary 9/0, restricted exec 10/0; all 9 receipts `{"servers":0,"processes":0,"external":0,"engineChanged":0,"temp":0}` | logs/qa.log |
| t03/t04/t05 units | `bun test test/unit/agent-isolation-t03.test.ts test/unit/agent-isolation-t04.test.ts test/unit/agent-isolation-t05.test.ts` | 0 | 68/0 | logs/units-t03-t05.log |
| typecheck | `bunx tsc --noEmit --extendedDiagnostics` | 0 | 1724 files, no error | logs/tsc.log |
| regression sweep | attempt 1's list | not started | paused: disk (14 GiB) | none |
| fresh-seed mutation | `bun run heavy mutation -- bun run test:mutation test/mutation/agent-isolation-t07.test.ts` | not started | paused: disk | none |

H scenarios that are still met (QA-T07-H bash, raw RPC, monitor, eval): the same contract cases now run their sandbox-exec through the execution host, under the unmodified guard (logs/green-contract-1.log).

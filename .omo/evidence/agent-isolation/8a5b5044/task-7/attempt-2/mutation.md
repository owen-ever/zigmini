# Task 7, attempt 2: mutation (final fresh-seed run seed 353148415: 24/24 killed, 0 survivors; see the end)

The fresh-seed run `env -i ... bun run heavy mutation -- bun run test:mutation test/mutation/agent-isolation-t07.test.ts` was not started: free disk was 14.9 GiB (< 15 GiB) when it was due.

## Prepared for the run
- `MUTATION_REGIONS` (test/unit/agent-isolation-t07.guards.ts) now also covers the attempt-2 code:
  - `function mayRead(`, `export async function ownedProcesses(`, `export function awaitExits(` and `export async function stopOwnedProcesses(` (rewritten)
  - `export function executionHost(` and `export function installExecutionHost(`
  - plus attempt 1's `launchArgs`, `createRestrictedExecutor`, `outputFiles`, `publishOutputs` and `installRestrictedExecution`
- Guards that kill them (all in GUARDS, so each is a mutation sentinel):
  - identity guard: escaped descendant, other launch, host process in the root
  - profile guard
  - execution host guard
  - awaitExits guard: live, exited and unknown pids, 0 s and 10 s waits
  - extended STOP_ROUNDS guard: a wait that reports a process left throws after one wait
- Left out of the regions on purpose: `allPids` (the buffer-doubling loop of `proc_listallpids`). It is an ABI buffer-size loop with no observable decision. A larger first buffer, or `<` vs `<=` at the exact-full boundary, gives the same pid list, so its number-shift and relational-flip mutants would be equivalent. The FFI constants are hex or named constants outside the regions, so the number-shift operator does not apply to them.
- EQUIVALENT: still empty. A survivor gets a concrete reason or a code or test fix, never an unexplained exclusion.

## Case count over both attempts
- Attempt 1: 24 new cases, 14 sentinels.
- Attempt 2: 5 new cases (profile guard, execution host guard, awaitExits guard, home-guard fixture guard, escaped-descendant contract case). Attempt 1's cwd stop guard was replaced by the identity guard (still one sentinel).
- Total: 29 cases, 17 sentinels (>= ceil(29 x 0.20) = 6).


## Fresh-seed run (continuation, 2026-11-21): FAILED, 1 survivor
Command (foreground, clean env, mutation slot): `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" ZGW_MUTATION_EVIDENCE_DIR=<task-7/attempt-2/mutation-runs> env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation agent-isolation-t07` (free disk before: 96.6 GiB)

| run | seed | mutants | killed | survivors | log |
|---|---|---|---|---|---|
| 1 queued only | - | - | - | - | logs/mutation-run1-queue-alarm.log (my 2400 s perl alarm fired while it waited for the slot held by the engine-5179 full suite; exit 142, nothing ran) |
| 2 filter miss | - | 0 | - | - | logs/mutation-run2-filter-miss.log (the DoneClaim's command passed `test/mutation/agent-isolation-t07.test.ts`; the runner filters file names by substring, so nothing matched; exit 1. Attempt 1's filter `agent-isolation-t07` was used for run 3) |
| 3 fresh seed | 524230885 | 24 (gateway 14 of 68 candidates, engine 10 of 19) | 23 | 1 | logs/mutation-run3-fresh.log, mutation-runs/2026-11-21T084804.130Z-agent-isolation-t07-seed524230885.json |

Survivor (not fixed; reported per the brief):
- `host/omo-bridge/agent-execution.ts` line 376, relational-flip, in `awaitExits`: `if (queue < 0) throw new Error("agent_exec_kqueue");` -> `if (queue <= 0) ...`. id `host/omo-bridge/agent-execution.ts#relational-flip#0#if (queue < 0) throw new Error("agent_exec_kqueue");`
- Why no guard kills it: `kqueue()` returns -1 on failure or the lowest free descriptor. In the test (and bridge) process, fd 0 is always open, so a real queue is never 0 and the mutant behaves the same. It differs only when fd 0 is closed: then the mutant throws agent_exec_kqueue on a valid queue (and leaks it, because the throw comes before the try/finally close).
- Not equivalent in the strict sense (reachable when stdin is closed), so it cannot go into EQUIVALENT without a decision. Options for the owner: (a) EQUIVALENT entry with that reason, (b) a guard that runs awaitExits in a child with fd 0 closed, (c) a code change. EQUIVALENT is still empty. No code or test was changed in this continuation.
- All 13 other gateway mutants and all 10 engine mutants were killed (one, line 391 `arrived <= 0` -> `< 0`, by the 30 s timeout).


## Survivor closed by a new guard (continuation 3, orchestrator decision: no EQUIVALENT entry, no product change)
- New guard (in GUARDS, so a mutation sentinel): "T07 stop: with descriptor 0 closed, kqueue() returns 0 and awaitExits still waits on that queue and closes it" (test/unit/agent-isolation-t07.guards.ts). Modules now also carries `root` (load() returns it), so the guard's child imports the same, possibly mutated, agent-execution.ts.
- How fd 0 is closed: Bun reopens a closed descriptor 0 at startup, so `sh -c 'exec 0<&-; exec bun ...'` alone leaves fd 0 open inside bun (logs/fd0-probe.log). The child therefore starts a /bin/sleep, closes fd 0 itself with libSystem close(0), and records: fstat(0) -> EBADF (not vacuous); a probe kqueue() -> 0 (closed again); awaitExits([sleep], 0) -> 1 and fstat(0) -> EBADF (it waited on queue 0 and closed it); SIGKILL; awaitExits([sleep], 10) -> 0 and fstat(0) -> EBADF. The parent expects exactly ["EBADF", 0, 1, "EBADF", 0, "EBADF"]. The wait is the kqueue exit event and the child's own `exited`; no sleeps, no limit changes.
- Fail first: through the repo's runner (runControl + runMutant, only = the new guard): control passes and the 'queue <= 0' mutant is killed by the new guard (logs/failfirst-fd0-runner.log). Directly against a scratch copy with the mutant: the child returns ['EBADF', 0, 'Error: agent_exec_kqueue'], so the guard fails for that reason; on the real code it passes (logs/failfirst-fd0-direct.log).
- Touched tests: `bun run heavy mutation -- /bin/sh -c 'bun test test/unit/agent-tool-execution.test.ts; bunx tsc --noEmit'` (clean env) -> unit 30 pass / 0 fail, tsc exit 0 (logs/unit-fd0.log).

| run | seed | mutants | killed | survivors | log |
|---|---|---|---|---|---|
| 4 fresh seed (filter agent-isolation-t07) | 353148415 | 24 (gateway 14 of 68, engine 10 of 19) | 24 | 0 | logs/mutation-run4-fresh.log, mutation-runs/2026-11-21T085338.596Z-agent-isolation-t07-seed353148415.json |

The sample included line 376 number-shift ('queue < 1', the same condition as 'queue <= 0'), killed by the new guard. EQUIVALENT is still empty.

## Case count over both attempts (updated)
- 30 new cases (29 + the descriptor-0 guard), 18 sentinels (17 + the descriptor-0 guard) >= ceil(30 x 0.20) = 6.

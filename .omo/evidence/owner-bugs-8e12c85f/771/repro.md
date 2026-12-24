# Bug 771: a command started by the monitor tool lacks the session values bash gives

Engine: senpi v2026.12.23-4 / OMO 5.1.188 with every senpi patch of `host/omo-check/source/series.json`.
Line numbers are of that source before `monitor-session-env` (path prefix
`packages/coding-agent/src/core/extensions/builtin/terminal/`).

## Reproduction (before.txt)

`test/engine-source/monitor-session-env.guards.ts`, `CHANGE_GUARDS`, run on the engine without the new patch: 3 of 3 fail.

1. The same session starts `env` once with bash (`run_in_background`) and once with monitor. The two sets are compared as a whole
   (only the watch's own `SENPI_MONITOR_*` names are left out). The watch lacks 11 values; see the list below.
2. A persistent watch comes back in the next engine (`session_shutdown` with `handoff`, then a new engine of the same session restores
   it). It gets `PI_MODEL=old-model` and `PI_SESSION_FILE=/stale/old-session.jsonl`: the values the engine process itself still carries,
   not those of the session it belongs to now.
3. A heavy command writes its record with the gateway's own `slotInfo` (src/heavy-slots.ts) from its environment, in a temp slot
   folder. The gateway's own `cancelHeavy` (src/heavy-cancel.ts) is called by sessions A, B and C (C is a sub-task of A). Started by
   bash: A may cancel A's, A and C may cancel C's, B gets 4. Started by monitor: every caller gets 4, also the session that started it.

before.txt ran the guards while they still waited with a folder watch; the final guards wait on a named pipe (mutation.txt, run B).
Their assertions are the same.

Claims of the handover note, checked against the code: all correct. The owner check reads `PI_SESSION_FILE` (src/heavy-slots.ts:138-147,
src/heavy-cancel.ts:99). Bash gives the session values through `sessionEnvOverrides`, and monitor gives only its id and state folder
(tools/monitor.ts:68). One more fact: a watch that comes back after an update or a restart has the same gap
(durable-command.ts:117-121, :155). It is fixed in the same patch.

## Values bash gives that monitor lacked (whole-set comparison of guard 1)

Bash: `spawnReportingStall` starts with `sessionSpawnContext(ctx)` (tools/bash.ts:154) and passes `sessionEnvOverrides(ctx, execCtx)`
(tools/bash.ts:326 foreground, :481 background). Both go over `ctx.getEnv()` in `spawnCommandSession` (tools/spawn.ts:91).

| Value | Source line (tools/bash.ts) |
|---|---|
| the session's caller env (`sessionEnv`, here `OMOCAT_LANE`) | 194 |
| `PI_SESSION_ID` | 195 |
| `PI_SESSION_CWD` (and an inherited one is removed, 183) | 196 |
| `PI_GOAL_STORE_FILE` (and an inherited one is removed, 184) | 197 |
| `PI_SESSION_FILE` | 199 |
| `PI_PROVIDER`, `PI_MODEL` | 201, 202 |
| `PI_REASONING_LEVEL` | 204 |
| `OMO_BROWSER_ENGINE` (and an inherited one is removed, 185) | 205 |
| `PAGER=cat`, `GIT_PAGER=cat` when the host has none | 180, 181 |

Monitor started with `spawnCommandSession(ctx, …)` and `{ SENPI_MONITOR_ID }` only (tools/monitor.ts:68, :73). Its restore started with
`spawn(deps.ctx, …)` and the watch's own ids only (durable-command.ts:117-121, :155). So a watch got none of the above, and any
`PI_*` value of the engine process passed through unchanged.

## Fix: senpi patch `monitor-session-env` (last senpi patch of series.json)

- tools/bash.ts: `sessionSpawnContext` and the type `SessionEnvSource` are exported. Nothing else changes in bash.
- tools/monitor.ts: the watch starts with `sessionSpawnContext(ctx)` and `{ ...sessionEnvOverrides(ctx, execCtx), SENPI_MONITOR_ID }`.
  `execCtx` now has the type bash uses (it is the same object the runner passes to bash).
- durable-command.ts: the restored watch starts with `sessionSpawnContext(deps.ctx)` and `sessionEnvOverrides(deps.ctx)` before its own ids.

The patch reuses bash's two functions. It adds no second list.

## (3) A watch that comes back gets the values of the session it belongs to now

The manifest stores no environment. `restoreEnvironment` reads `sessionEnvOverrides(deps.ctx)`. `deps.ctx.getSessionContext()` is the
`session_start` context of the engine that restores the watch now (extension-state.ts:301). So the values are read at that moment:
the current session file, model and level. The engine process's own `PI_*` values are overridden or removed, as for bash. This holds
for every way a watch comes back:

- restart and update: the next engine restores the manifest (restore-session.ts) through `createRestartableCommandHandler`.
- update-background: a session handed over is opened in the next engine, which restores its watches the same way.
- command-keeper: only bash commands go to the keeper (`keep: request.kind === "bash"`, tools/spawn.ts). A watch is never kept; it is
  always started again by the restore above. A kept bash command keeps the process, and with it the environment it started with,
  as before.
- state-dir-removal and monitor-wake-pause do not touch the environment.

Check: guard 2 (`a watch that comes back in the next engine gets the values of the session it belongs to now …`). Its first engine runs
model `m-before`, the next one `m-now`, and the host carries stale `PI_*` values. The restored watch has `SENPI_MONITOR_RESTORED=1`,
`PI_MODEL=m-now` and the current `PI_SESSION_FILE`, and it equals the bash environment of the new engine as a whole. The command-keeper,
monitor-wake-pause and state-dir-removal guards still pass (after.txt).

## (4) No session can cancel another session's command

Guard 3 runs the gateway's real `cancelHeavy` on a temp slot folder (never `~/.zigmini/heavy-slots`). It gives the same table for bash
and for monitor:

| Command of | cancel by A | by B (another session) | by C (sub-task of A) |
|---|---|---|---|
| A | 1 (taken back, see below) | 4 | 4 |
| C | 1 | 4 | 1 |

`waitMs: 0` makes an owner's request be written and taken back at once (status 1, "older copy"). So no command is stopped, and
the guard checks that no cancel file is left. A refusal (4) writes no file. The rule is unchanged (src/heavy-cancel.ts:76-79). Only the
record of a watch now names its session and root. `test/unit/heavy-cancel.guards.ts:118` already covers "another session exits 4" on
fixed records, so no new unit test was added.

## (5) The gateway's git guard

`hookSessionFile(env)` is `env.PI_SESSION_FILE || null` (src/security/git-guard.ts:187-189). `runHook` uses it for the denial record and
its card, for `consumeApproval(key, sessionFile)` and for `recordPassed` (git-guard.ts:1002-1025).

- Before: git run inside a watch had no `PI_SESSION_FILE`, so it counted as the engine's own git (null). The other case was a stale
  file the engine process carried, so it counted as an old session's git. Its refusal card went to the wrong place, and it could use
  an approval given to null or to that old session.
- Now: it counts as git of the session that started the watch, as bash does. The card goes to that session. Only an approval given
  to that session (for the same content key) applies, and its pass is recorded.
- Nothing blocked before is let through now. The scan (`runGuardScan`) and `hasPass(key)` do not depend on the session. The only
  session-dependent allowance is a one-time approval the operator gave to that same session, which bash of that session already uses.
  An approval of null (engine git) or of another session no longer applies to it. The hooks setting itself reaches a watch through
  `ctx.getEnv()` as before (unchanged; git-guard-env guards pass).

## (6) No secret in an environment that did not have it

Added to a watch's environment: the session id, session file path, session cwd, goal store path, provider and model name, thinking
level, browser engine name, `PAGER=cat`, `GIT_PAGER=cat`, and the session's caller env. The caller env holds only names the host allows
(`SENPI_RPC_CALLER_ENV_NAMES`, default `OMOCAT_LANE`, at most 16 entries; modes/rpc/session-caller-env.ts:22-27). The gateway sets no
such name and sends no `env` with `open_session` (src/work.ts:1116-1123). These are the values bash of the same session already gets.
None is a token, key or password. Removed from a watch's environment: inherited `PI_SESSION_CWD`, `PI_GOAL_STORE_FILE`,
`OMO_BROWSER_ENGINE` of the engine process. A registered agent's command (restricted executor) still gets only its launch environment
(tools/spawn.ts:182), as bash does.

## Different from the task text

- The cancel rule needed no new unit test (see (4)); the cross-session check lives in the engine guard, on the real cancel code.
- The restore takes the session values from the session context and not from a tool call: a restore has no tool call. That is the
  same source bash uses when it has no `execCtx`.

## Not checked

- A built engine file and a real update with a live gateway (the coordinator builds; contract tests not run here).
- Git inside a watch through the real hooks: (5) is from the code and from the environment equality of guard 1.

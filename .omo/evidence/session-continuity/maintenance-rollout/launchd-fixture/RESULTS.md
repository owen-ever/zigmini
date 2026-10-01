# Runtime results

Historical Python-model evidence. The maintained actual-runtime harness is now
`test/runtime/continuity-cutover/`; run `bun test/runtime/continuity-cutover/run.ts`
from the repository root. Final production-parity Node evidence is
`../reusable-node-final/report.json`. Historical results below are unchanged.

Date: 2026-10-01

Host: macOS Darwin arm64, user launchd domain `gui/501`

Scope: labels beginning `com.zigmini.continuity-fixture-`, random per-run
tokens, dynamic loopback/Unix endpoints, and `/tmp/zgw-continuity-fixture-*`
runtime roots only. No production label, endpoint, socket, database, secret,
Goal, session, controller command, source, process, or service was read or
mutated by the fixture.

## Installed manual facts

`man launchctl` states:

- `submit` is a simple configuration-free submission mechanism and tells
  launchd to keep the program alive on failure.
- `remove` removes a job by label and returns immediately without waiting for
  the job to stop.

`man launchd.plist` states:

- launchd stop sends SIGTERM and later SIGKILL after a bounded timeout;
- `ExitTimeOut=0` means infinity and should not be used;
- `AbandonProcessGroup=true` disables launchd's default cleanup of remaining
  processes in the job's process group.

The fixture additionally required the effective loaded topology to contain:

```text
type = Submitted
properties = keepalive | inferred program
```

## Commands

Run from this directory:

```sh
uvx ruff check .
uvx basedpyright .
uv run run_fixture.py pid-only
uv run run_fixture.py term-cont
uv run run_fixture.py candidate
uv run run_fixture.py partial-failure
uv run run_fixture.py all
```

Diagnostics:

```text
ruff: All checks passed!
basedpyright: 0 errors, 0 warnings, 0 notes
```

The four individual commands passed, followed by complete reproducibility runs.
The final post-refactor matrix result was:

```json
[
  {
    "cleanup": {
      "actions": ["launchctl-remove-finally"],
      "job_absent": true,
      "processes_absent": true,
      "runtime_absent": true
    },
    "old_manager_pid": 52315,
    "old_native_pid": 52316,
    "pid_only_retirement_failed": true,
    "respawn_manager_pid": 52331,
    "scenario": "pid-only",
    "submitted_job_remained_registered": true
  },
  {
    "cleanup": {
      "actions": ["launchctl-remove-finally"],
      "job_absent": true,
      "processes_absent": true,
      "runtime_absent": true
    },
    "manager_callback_ran_while_stopped": false,
    "manager_exit_reason": "term",
    "native_exit_note_before_manager_continue": true,
    "native_reaping_observation": "pid-absent:waitpid-reaped-before-manager-user-callback",
    "native_running_after_socket_absent": true,
    "registered_job_respawned": true,
    "respawn_manager_pid": 52364,
    "scenario": "term-cont",
    "socket_absent_event": "socket_absent",
    "socket_path_absent": true,
    "term_cont_without_removal_is_safe": false
  },
  {
    "candidate_supported": true,
    "child_callback_restart_observed": false,
    "cleanup": {
      "actions": ["launchctl-remove"],
      "job_absent": true,
      "processes_absent": true,
      "runtime_absent": true
    },
    "job_absent_after_exit": true,
    "manager_callback_ran_while_stopped": false,
    "manager_exit_observed": true,
    "manager_exit_reason": "term",
    "manager_required_sigkill": false,
    "native_exit_note_before_manager_continue": true,
    "native_reaping_observation": "pid-absent:waitpid-reaped-before-manager-user-callback",
    "native_running_after_socket_absent": true,
    "ordering": "native NOTE_EXIT -> launchctl remove -> exact SIGTERM -> exact SIGCONT",
    "owned_processes_absent_after_exit": true,
    "scenario": "candidate",
    "socket_absent_event": "socket_absent",
    "socket_path_absent": true
  },
  {
    "cleanup": {
      "actions": ["launchctl-remove-finally"],
      "job_absent": true,
      "processes_absent": true,
      "runtime_absent": true
    },
    "injected_failure_observed": true,
    "scenario": "partial-failure"
  }
]
```

## Determination

The fixture supports this sequence for a Submitted KeepAlive bridge manager:

1. Subscribe to the exact native and bridge PID incarnations with
   `EVFILT_PROC/NOTE_EXIT` before any lifecycle signal.
2. Freeze the exact bridge manager.
3. Request native drain and treat socket absence only as a drain-stage latch.
4. Release the native exit latch and wait for its kernel `NOTE_EXIT`.
5. Remove the exact owned Submitted job by label.
6. Queue SIGTERM to the still-matching bridge incarnation.
7. Send SIGCONT to that same incarnation.
8. Require the bridge's graceful TERM exit event and kernel `NOTE_EXIT`.
9. Require the exact job to be absent, no child-callback restart event, and no
   token-bearing bridge/native process.

The candidate did not require SIGKILL. Therefore this fixture does **not**
establish a need for a frozen-manager force-kill production policy.

## Failure mechanisms proved

- Killing only the bridge PID while the Submitted KeepAlive job remains
  registered creates a distinct bridge generation.
- TERM then CONT after native exit still creates a distinct bridge generation
  when the Submitted KeepAlive job remains registered.
- Socket absence precedes native exit and is not exit proof.
- On this Darwin host, the native PID was already absent while the manager
  remained stopped: the manager's blocked `waitpid` was satisfied/reaped in
  kernel before its stopped user-space callback could run. The decisive
  distinction is therefore kernel native-exit evidence plus manager stop state
  plus absence of callback events, not an assumed visible zombie.

## Unsupported claims and remaining design decisions

- This is isolated launchd evidence, not authorization to execute or edit
  `cutover.ts`, deploy, stop, start, or signal production.
- The fixture models the relevant bridge-manager child-exit restart callback;
  it does not claim byte-for-byte equivalence to vendor/native internals.
- `launchctl remove` remains asynchronous. Safety comes from removal preceding
  continuation plus positive post-exit checks, not from treating command
  return as process-stop acknowledgement.
- No quiet interval proves absence. The result instead binds process exits to
  kernel events and proves the supervisory job and all token-bearing
  generations are absent.
- Production code still needs an explicit choice to implement this ordering
  and its identity/event gates. No force-policy choice is required by this
  fixture result.

## Cleanup

Every successful scenario and the injected post-submit failure returned:

```json
{
  "job_absent": true,
  "processes_absent": true,
  "runtime_absent": true
}
```

The first development run exposed a cleanup race after a process exited between
identity scan and signal. The harness was corrected to treat only
`ProcessLookupError` as an already-exited owned process, and the one exact
orphaned temporary directory from that failed development run was removed only
after confirming no process referenced it. The final matrix then reproduced
cleanly.

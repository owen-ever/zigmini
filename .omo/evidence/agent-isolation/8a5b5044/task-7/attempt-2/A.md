# Task 7, attempt 2: A (adversarial) and finding A re-checked

HEAD 6f449242eebaec3592f6ec6bb36d8ee80e4301e8. Same env prefix as H.md. Status: PARTIAL, paused: disk.

## Finding A: the verifier's repro, re-run (logs/check-a-rerun.log)
The verifier's `verify-attempt-1/repro/check-a-guarded.ts` and `check-a-driver.sh` were run unchanged, except that the import path had the home expanded, in a temp copy over a scratch fake home under my temp root. The "t07" variant is the current worktree `homeGuardProfile`, and the "head" variant is the same profile with the verifier's filter, which finds nothing to remove now:

| variant | direct write | permissive sandbox-exec | /usr/bin/trash of a guarded file |
|---|---|---|---|
| head | SIGKILL, no file | exit 71 `sandbox_apply: Operation not permitted`, no file | SIGKILL, secret kept |
| t07 (attempt 2) | SIGKILL, no file | exit 71 `sandbox_apply: Operation not permitted`, no file | SIGKILL, secret kept |

Attempt 1 gave: t07 sandbox-exec exit 0 and wrote into the guarded home, and trash exit 0 and moved the guarded file out. A permanent unit guard now covers this too: "T07 home guard: sandbox-exec and the trash tool started under the guard do not get past it" (fail first on attempt 1's fixture, green now).

## Acceptance items kept (checked green on the final tree, logs/qa.log and logs/green-contract-1.log)
- Network, socket, Apple Events and ptrace denied (`agent-execution.sb` deny network*, appleevent-send, mach-priv-task-port). The contract's QA-T07-A shell case shows tcp-denied and curl-denied.
- Home and settings file data denied: home-denied and knowledge-denied (outside the copy). The isolation contract's t07-launch case shows `Operation not permitted`.
- Publication through the file adapter: a planted link is refused (`outputs/leak`), and without the write grant `agent_exec_write_not_granted` is reported.
- Pre-abort spawn 0, `isolate:false` refused (`agent_eval_isolate_required`), the QuickJS caps (no `allocated-4` at SENPI_CODEMODE_SANDBOX_MEMORY_MB=4096), and a managed session without an executor refuses every launch (`agent_exec_restricted_unavailable`, spawned 0).
- Only the four constant variables reach the launch. The execution host builds the same four values itself and ignores the relay's environment.

## New attack surface of attempt 2, probed
- The execution host (fixture only):
  - It accepts only the 11-element argv of the executor's bash launch, and the given profile must have the same bytes as the repo's agent-execution.sb (the host then runs the repo path).
  - WORK_ROOT must be a realpath `zgw-agent-exec-*` folder directly under realpath($TMPDIR), never under the real home, and it must exist.
  - Anything else gets `agent_exec_host_refused` and exit 126.
  - The host runs no other program than /usr/bin/sandbox-exec and /usr/bin/trash.
- The identity check cannot be faked by the launch:
  - A launch cannot leave or change its sandbox, and it cannot apply another one (sandbox_apply is denied in a sandboxed process).
  - It cannot delete or rename its root, which would make every check fail, because the profile now denies writes to the root itself (unit guard).
  - It cannot write in the parent folder, so it cannot plant a lookalike.
- An unsandboxed process whose cwd is in the root is not counted as the launch's, by design (unit guard). Before this change such a process was killed by cwd alone.

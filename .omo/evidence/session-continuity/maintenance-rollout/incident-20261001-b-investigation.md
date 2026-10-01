# Cutover run 20261001-b: read-only investigation

Status: failed operation; no retry authorized by this evidence.

## Preserved work

The original session is
`/Users/janos/.zigmini-gateway/omo-agent/sessions/zgw-main-20260930T115358Z.jsonl`,
with durable ID `01a0f25b-cbd7-7f75-b3ba-f236d81bf905`.
Its original 34-item ledger at `2026-09-30T23:35:34.400Z` records all
32 inbox tasks completed and one of the two continuity tasks completed.
The remaining task is the work-aware replacement policy's operational
application. Report this as **32/32 + 1/2**, not a new investigation count.

The original Goal store still exists at
`/Users/janos/.zigmini-gateway/omo-agent/sessions/extensions/goal/01a0f25b-cbd7-7f75-b3ba-f236d81bf905.json`.
Goal `c21191e6-68c4-458f-9c17-fc5273bda440` is paused.
Preserved files do not establish that execution continued on that parent.
The replacement session's todo was restored from the original ledger;
the old session and Goal files were not edited.

## Observed failure

`cutover-run-20261001-b/journal.jsonl` records:

| UTC | Stage |
| --- | --- |
| 02:05:06.722 | backed-up |
| 02:05:09.101 | gateway-stop-attempted |
| 02:05:11.435 | native-drain-attempted |
| 02:05:12.284 | bridge-stop-attempted |
| 02:05:12.678 | start-attempted |

`HOLD.json` records `new_bridge_exited`, exit code 1, at
`start-attempted`. `bridge-error.log` records `EADDRINUSE` while starting
the verified bundle on port 18990.

Read-only `launchctl print gui/501/com.zigmini.omo-bridge` reports a
Submitted job with `properties = keepalive | inferred program`, two
runs, and live PID 36602. Its command is the old root-checkout
`host/omo-bridge/bridge.ts`. `lsof` independently identifies PID 36602
as the listener on `127.0.0.1:18990`.

The stopped `com.zigmini.continuity-cutover` job still references run b
and reports exit code 2. It was not removed or restarted.

## Gaps in the controller and prior evidence

- `cutover.ts:35` tracks the gateway and checker service labels, not the
  bridge's launchd owner. `processes()` verifies process/socket identity
  but does not bind the service's respawn policy.
- `cutover.ts:617-624` terminates the old bridge PID and observes the old
  PIDs disappearing. That does not establish that launchd cannot start a
  replacement old bridge.
- `cutover.ts:635-645` requires the new bridge listener before calling
  `start.sh`. A new-bridge failure therefore leaves the earlier gateway
  stop without a gateway restart.
- The catch path only records HOLD. Its recovery guidance explicitly
  forbids an automatic legacy deploy after uncertain bootstrap.
  An independent terminal was available as a manual recovery channel,
  not a proved autonomous recovery mechanism.
- `CUTOVER.md` explicitly limits the tests: they do not exercise Docker
  replacement, launchd registration, or the complete cutover. Earlier
  unit-test counts and isolated native bootstrap evidence did not prove
  this production service topology.

The operational report supplied by the recovery session attributes the
respawn to launchd. The service inspection and listener ownership support
that report. No new reproduction has been run during this investigation.

## Current read-only observations

Container inspection reports:

- Container:
  `eb5bda37ca784786826db03e9d495c203efb17ea084bca82a809117f6e0b5a96`.
- Start time: `2026-10-01T02:39:52.076418462Z`.
- Compose project: `zigmini-gateway`.
- Compose working directory:
  `/Users/janos/Developer/zigmini-gateway-wt/session-continuity-protection`.
- HTTP health: status 200, `ok:true`, `omo:"ready"`, `busy:true`.

A read-only SQLite query executed **inside the running container** finds
that conversation `main` now points to
`/Users/janos/.zigmini-gateway/omo-agent/sessions/zgw-main-20261001T023850Z.jsonl`.
This differs from the controller's pinned original parent.
No host-side connection to the live SQLite database was opened.
The controller's old binding and review digest must not be bypassed or
silently retargeted. The old-parent cutover plan is not currently applicable.

## Required before any production attempt

1. Complete the independent service-lifecycle assessment.
2. Reproduce the failure with an owned, uniquely named Submitted
   KeepAlive job, isolated paths, and a nonproduction port.
3. Prove native drain completion and service-owner retirement ordering,
   including the frozen bridge's child-exit callback.
4. Verify startup failure and the reviewed recovery path in isolation.
   Do not add blind rollback after uncertain ownership or resume.
5. Run the focused regression tests, diagnostics, build, real isolated
   scenario, and independent review against the revised code.
6. Resolve the changed live-parent precondition explicitly, then produce
   a fresh reviewed plan. A passing local suite does not override a
   changed production identity.

No production process signal, launchd mutation, deployment, configuration
change, Goal command, session rebinding, or cutover retry was performed
in this investigation. No test runtime resources were started by the
parent investigator. Code corrections and fresh test results remain pending.

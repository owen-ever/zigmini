# Pre-operation gate evidence

Production remains untouched. This gate reviews the corrected one-time controller
and reusable isolated harness, not a claim of successful live deployment.

| Scenario | Evidence | Result |
| --- | --- | --- |
| Native and bridge normal exit before replacement, Submitted owner removed | reusable-node-final/report.json: retirement | PASS |
| EADDRINUSE orphan inventory, drain and same-parent recovery | reusable-node-final/report.json: eaddrinuse | PASS |
| Same UUID/Goal/todo/history/model/high/compaction; one todo effect and reply; reconnect no replay | reusable-node-final/report.json: replacement | PASS |
| Replacement survives external operator exit and stopped-job removal | reusable-node-final/report.json: eaddrinuse + replacement | PASS |
| Production runtime parity: bridge Bun 1.4.2, native Node v26.9.0, OMO 5.0.1 | report provenance + native executable lsof assertions | PASS |
| Reusable CLI/config, strict types, process identity and controller refusals | verification-receipts.json: 73 tests / 120 assertions, strict compilers, Python checks | PASS |
| Owned cleanup, durable reports/logs | report cleanup audits + 31 logs; zero fixture launchd labels or roots after run | PASS |

Exact command: `/opt/homebrew/bin/bun test/runtime/continuity-cutover/run.ts --output .omo/evidence/session-continuity/maintenance-rollout/reusable-node-final` (exit 0).

Known earlier failures were fixed before this capture: socket disappearance was
not exit; KeepAlive manager could respawn the old bridge; native tool display was
not authoritative todo; Node process.title hid argv; canonical TMPDIR exceeded
Darwin Unix socket length; version probes needed per-run homes. Earlier failure
records remain preserved. No force/replay or native/vendor modification was added.

Remaining gates: independent APPROVE, fresh matching live plan and safe external
operator prerequisites, actual same-current-parent live continuation after rollout.

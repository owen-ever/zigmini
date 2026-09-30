# Canonical todo status correction

The B1/SC3 counterexample was reproduced in both maintenance and feature trees:
each new focused suite exited 1 with two failures for array-valued statuses.
The parent removed `String(task.status)` in both implementations. Only the
literal primitive values `"completed"` and `"abandoned"` permit completion.

Validation:

- Maintenance focused: 11 pass, zero failures.
- Maintenance full unit: 115 pass, zero failures; typecheck passed.
- Installed native ownership contract: 1 pass, zero failures.
- Feature focused: 11 pass; full unit: 313 pass; typecheck passed.
- Maintenance monitor `mon_SR69R8WDB2ZKGBN8` exited 0.
- Feature monitor `mon_G2176JMGQ8TY4DRF` exited 0.

The parent also imported the installed 5.0.1 native `todo-storage.js` reducer
and the actual corrected maintenance extension into the evaluation kernel.
With a prior `in_progress` entry and a newer carrier:

| Latest status | Canonical native status | Actual readiness |
| --- | --- | --- |
| `["completed"]` | `in_progress` | unknown / unfinished_todo |
| `["abandoned"]` | `in_progress` | unknown / unfinished_todo |
| `"completed"` | `completed` | ready |
| `"abandoned"` | `abandoned` | ready |

No native file or runtime was modified. Missing-payload and explicit-clear
regressions remain in both test suites. Previously verified UI/retirement/
same-parent restart behavior was not changed by this two-line semantic delta.
Final independent B1 reapproval is still required before cutover.

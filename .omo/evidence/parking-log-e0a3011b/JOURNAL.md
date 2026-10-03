# Gateway parking log increment

Work e0a3011b, command sequences 1 and 2.

## Boundary

- Feature branch `feat/parking-log-e0a3011b`, base
  `683c0fc71258529e6dd008e0ddf595c98523e99f`.
- Main and dev initially share product tree
  `3ba2acf4821f99e1adc88f338c21df94a7a199c3`.
- No production endpoint, socket, DB, Docker, launchd, deployment or native
  upgrade is in scope. Native package prefixes remain read-only.
- All authored source/evidence changes use the apply_patch tool.

## Investigation

The required OBSERVER-GAP.md and REPORT.md were read in the preparation
worktree, without changing it. Native workers deliver session_parked only to
their owning requester. OmoClient receives the exact frame before main.ts
dispatch, WorkRouter unbind, and Hub's main unbind. Existing operational
logging uses console.log/stdout.

The lifecycle record will whitelist identifiers, hash the exact session path,
and bind receipt to an OmoClient instance, connection generation, bridge epoch,
and native instance/generation from the existing handshake. No extra RPC
request or routing operation is needed. Unknown identity must not produce
verified observation. A sequence number supports dropped-record detection.

## Owned resources

- Feature worktree above: retained deliverable.
- Dependency symlink to the existing project node_modules: local only.
- All test fixtures: disposable synthetic HOME/native/gateway/provider,
  stopped by existing harness finally blocks; raw archives retained here.
- External log consumer: test-owned subprocess, no target-session monitor;
  stdin closed or process terminated and awaited in every finally block.
- Review worktree: create only after QA; remove after reviewer exits.
- Read-only Git pager bash_1: exited 0 after explicit q; no remaining process.

## Tool limits and failed probes

- LSP initialization fails because the installed TypeScript 7.0.2 has no
  tsserver.js. Compiler checks are mandatory; shared tooling is not modified.
- Initial discovery tried a nonexistent TypeScript reference path and glob
  tool. Correct paths and grep were then used.
- bash workdir is not honored by this tool surface. Subsequent commands use
  explicit absolute paths or cd. The failed relative evidence listing edited
  nothing.

## Verification ledger

- RED: `regression-red.log`, unmodified OmoClient dispatches all frames but
  produces zero lifecycle records; detecting test exits 1.
- GREEN: `logging-check.log`, same test passes (9 assertions), compiler exits 0.
- Related checks: `related-build.log`, 179 tests / 884 assertions / zero failures
  across native-lifecycle, WorkRouter, Hub and decision cleanup. Bun gateway
  build succeeds (22 modules).
- `rehearsal-typecheck.log`: full project compiler exits 0 after real stdout
  adapter and preservation rehearsal are added.
- Initial read-only shared-auth prefix file inventory:
  `c30622442e9734b42a2e0d838a9dcc3d0bdc585820ba9a3978e095502d56dc23`.
  Command and raw output are retained as `package-before.log`.
- Command 2 final preparation HEAD/tree confirmed:
  `8dd14d7e148e4e7ff8cda48557f6e67b48d51b65` /
  `f215beb35cddd40408f55952d27a44e8e46e849b`.
  Both reviews were read. Raw observer stdout parses into five complete
  initial rows, refs 2; only rpc-1 observed, rpc-2..5 missing. The lossy
  summary field is not used.

- Final consumer checks: 15 pass / 67 assertions / zero failures.
- Real log-route rehearsal: 2 pass / 135 assertions / zero failures in one
  151.20-second run. All five exact stdout receipts, ordinary preserved
  recovery, provider count 2 -> 2 and real owning UI/event checks pass.
- Final package inventory equals the initial digest above. Two fixture
  cleanup receipts have no remaining processes; exact roots/PIDs and consumer
  temp directories are absent. REPORT.md and OBSERVED.json retain the details.
- `git diff --cached --check` reports one final blank line in the unmodified
  raw `related-build.log`. This generated evidence is intentionally preserved
  byte-for-byte, rather than silently trimming the captured build output.
- Read-only Git pager bash_23 was explicitly quit and the command ended;
  no pager is left running.

- Independent reviewer `st_01a0feb5`: APPROVE, high confidence, no blockers;
  reviewed source commit `5950679af04a1b9bb3ac94ff1d074e766a31d5ef`,
  tree `dc23e50b80874586a2d9ac0e965f71b204c88d3d`.
- The test-only node_modules symlink was removed without changing its shared
  target. The feature worktree was clean before review report persistence.
- REVIEW.md preserves the returned read-only review. Final handoff records
  the descendant evidence-only commit and exact tree; product/tests are
  unchanged from the reviewed source.
- The reviewer exited with no owned processes. Its locked dedicated worktree
  was unlocked and removed normally (exit 0); the feature/source/evidence
  worktree remains as the deliverable.

## Evidence semantics

Only stdout from the gateway process feeds the new external consumer. The
existing fixture RPC proxy remains a secondary oracle for command silence and
UI delivery, never the parking success route. Normal owning recovery RPCs are
required; model request count, not RPC count, must remain unchanged in recovery.
Intentional UI checks follow preservation acceptance and do not prove
report-drained cutover readiness. The 36-minute proposal remains separate from
any later native swap.

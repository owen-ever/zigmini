# Runtime-selection correction after first gate snapshot

The read-only preflight found that the original controller PATH would select
`/opt/homebrew/bin/node` v26.8.2, not the current native executable
`/Users/janos/.hermes/node/bin/node` v26.9.0. No production operation was run.
The first independent reviewer still owns the earlier frozen review snapshot;
its verdict cannot approve this later delta.

The controller now preserves the current executable with an explicit Node
choice and its directory first on PATH. Both future service definitions retain
that selection. Planning verifies Node v26.9.0 and bridge Bun 1.4.2; native
socket/parent ownership additionally requires the expected executable. Binary
hashes join protectedConfig, are rechecked before teardown/startup, and the
replacement native executable is checked before recording preservation.

The service-environment regression failed before the correction. Afterward,
74 tests / 126 assertions pass; strict fixture and controller compilers pass;
the public plan entry point exits 0 with both future services selecting the
current Node. The default fixture manifest is compared against the controller
runtime and an actual env-node invocation in a regression test.

`reusable-node-runtime-preserved/report.json` records the complete rerun:
retirement, EADDRINUSE recovery and same-parent replacement all PASS with
zero cleanup errors. No fixture jobs or roots remain. Controller and runner
builds exit 0; exact output hashes and raw checks are in
`runtime-selection-verification.json`. Earlier receipts remain historical.

Still pending: independent review of this delta, final live preflight and a
proven independent recovery channel before any production operation.

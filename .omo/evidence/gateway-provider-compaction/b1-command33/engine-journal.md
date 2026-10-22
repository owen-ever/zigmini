# B1 engine source journal

Baseline: `745e1205878fe3a4e8476b34aa5e9af40b7b1381`.
Runtime: Bun, actual preserved `5.1.35-zgw.6` dist bodies.
No debugger, server, live provider, installed engine or operational DB is used.

## Investigation

1. Idle apply drops caller origin: distinguish actual start/end fields.
2. Gateway suppresses correct nonblocking fields: distinguish actual Hub persistence/transmission.
3. Fixture executes stale source: distinguish full .6 module hashes and producer bodies.

Read the TypeScript reference, Bun skill, Node debugging runtime and setup,
investigation and fix references. The actual call chain is index armIdleApply,
speculative applyGeneratedCompaction, AgentSession applyCompaction and common
execution/rejection, then existing Hub onEvent and Store.

## Owned resources planned before creation

- Task-owned `node_modules` symlink to `~/Developer/zigmini-gateway/node_modules`;
  remove only the link after checks.
- Existing heavy test wrapper and bounded scrubbed child processes; release on exit.
- Hub fixture temporary stores use mkdtemp and finally removal.
- Existing fixture sources remain evidence; old .6 candidate stays read-only.
- New fixture async subscriptions have bounded rejection and finally timer cleanup.

## Planned checks

Red: the new real idle producer guard against explicit .6 modules before product patch.
Green: the same guard in the four requested test files and `bun run typecheck`.
No full suite, mutation run, packaging or actual .7 runtime is claimed.

## Findings and cleanup

Red ran before the new implementation patch existed: exit1, one failing guard,
two actual producer frames, four stored and four transmitted records.
The failed assertion was `idle producer must not transmit waiting notices`.
The immediate receipt is `red-revision6.json`.

The same source producer scenario with the additional patch is green:
266 tests passed, zero failed, typecheck exit0. Idle success/stale/abort/exception
each produced two nonblocking frames and zero stored/transmitted notices.
Manual and warm-summary-consuming blocking requests each retained four
stored/transmitted records, including duplicate-delivery suppression.

The patch preflight initially rejected two hand-entered AgentSession hunk offsets.
The exact .6 lines were 6195 and 6208, not 6194 and 6207. Correcting only the
hunk headers made both sparse and full actual .6 application succeed.
This was patch-loading validation, not a failing test rerun.

Mutation enumeration found an unrelated unchanged `willRetry:false` line in a
new region's span. Narrowed that new span before handoff; no old region, guard
or assertion was removed. Final enumeration is 45 candidates, six in the new
patch. No actual mutation campaign ran.

- Completed test monitor: `mon_HFV5FTB0D6325R6G`, exit1 (expected red).
- Completed test monitor: `mon_9E05WJH379FVWC0P`, exit0 (green and typecheck).
- Removed the owned dependency symlink with `unlink node_modules`, after
  checking that its target was `~/Developer/zigmini-gateway/node_modules`.
- Removed only `/tmp/zgw-b1-command33-engine` with its isolated child home/tmp.
- All Hub stores close and remove their mkdtemp roots in fixture finally blocks.
- No service, port, standalone engine, installed-engine edit or external hold
  was created. Shared dependency target and preserved candidate remain untouched.

# Session thinking preservation

Work: 0adaf4d0-08e8-400d-a475-b641d68bfd27, command_seq 1.
Base: e74ac923199c76950baaa0f4d649ea7abf7ade8e.
Own branch: fix/preserve-session-thinking-20261002.

## Boundaries

No production RPC, signals, SQLite, settings/auth/pin writes, deployment, children,
or changes to the shared integration worktree. Production session and goal files
are read-only audit sources. Test process cleanup applies only to owned fixtures.

## Hypotheses

1. Gateway repeats same-model selection; native restores modelThinkingLevels before
   considering session thinking. Confirmed by exact high-to-xhigh source-toggle
   reproduction on real isolated native RPC.
2. Native open_session itself loses explicit thinking. Refuted for persisted
   sessions: reopened state is high explicit before zgw.set_model.
3. Profile startup hook overrides reasoning. Refuted for this reproduction:
   isolated fake-provider startup preserves high until zgw.set_model.

## Owned artifacts

- This worktree and branch: retained deliverable.
- .omo/evidence/thinking-preservation/: retained audit and test evidence.
- test/contract/model-thinking.contract.test.ts: retained regression.
- host/omo-bridge/model-control.ts: intended minimal fix.
- Same-model guard temporarily removed for exact high/xhigh red proof, then restored.
- test/contract/harness.ts: optional fake-model thinking map set before startup.
- Temporary node_modules symlink to integration dependencies: removed after checks.
- Native harness zgw-contract-* temporary roots and their processes: harness.stop()
  in finally, including failures; evidence archive before cleanup.
- Compiler/build outputs under .omo/evidence/thinking-preservation/: retained evidence.

## Environment and source

Bun 1.4.2; OMO 5.0.1 task7 candidate read-only.
Native agent-session.js: setSessionModel -> _setModel(false) ->
_switchActiveModel -> _getThinkingForModelSwitch -> remembered model preference.
The false argument suppresses global default writes, not remembered preference reads.
LSP initialization fails because repository TypeScript 7.0.2 has no tsserver.js;
repository compiler validation succeeds instead. No LSP configuration was changed.

## Intermediate evidence

- Initial empty-session fixture had no persisted session file; corrected by
  awaiting a fake provider assistant response before cold close/reopen.
- Durable regression on original source: expected high, received low after
  zgw.set_model, while reopened state before that call was high explicit.
- With same-model guard: 11 native contracts passed, 0 failed.
- Compiler initially found an untyped get_entries expectation; typed both
  command results. Compiler then passed, as did 108 caller tests and bridge build.
- An attempted post-start fake-model capability edit was too late for the
  native model registry; xhigh clamped to high before reattach. Moved capability
  setup to the harness before native startup, leaving default fixtures unchanged.

## Exact red proof

Run with the same-model guard removed and the final deterministic fixture:

```sh
ZGW_OMO_BIN=/Users/janos/Developer/zigmini-gateway-artifacts/confirmation-inbox-integration/.omo/runtime/omo-5.0.1-task7/node_modules/.bin/omo \
ZGW_TEST_EVIDENCE_DIR="$PWD/.omo/evidence/thinking-preservation/red-xhigh" \
bun test test/contract/model-thinking.contract.test.ts --test-name-pattern xhigh
```

```text
expect(preserved.thinkingLevel).toBe("high");
Expected: "high"
Received: "xhigh"
0 pass
1 filtered out
1 fail
4 expect() calls
Ran 1 test across 1 file. [9.16s]
```

The earlier assertions prove the reopened session was high explicit and the
remembered model preference was xhigh. Only zgw.set_model intervened before the
failed assertion. The fake provider avoids production credentials and model calls;
the native runtime, extension, bridge, WebSocket client, disk session, and RPC
commands are real.

## Fix and contract

`host/omo-bridge/model-control.ts` now treats a matching provider and model ID as
an idempotent selection after validating the requested available model.
The context model is a native getter, not a snapshot, so subsequent intentional
switches compare against the actual current model. Different-model switches still
run native model selection, including remembered reasoning. Explicit reasoning
changes still use native set_thinking_level. No restore-after-switch operation,
new persisted setting, native package patch, or public RPC option is needed.

The test uses two different remembered preferences, low and xhigh, against
explicit session high. It checks cold reopen, unchanged history during reattach,
explicit medium changes, switching away and back with remembered preference
restored, and unchanged canonical settings/auth after these session-only actions.
All waits subscribe to exact native events before prompting; no fixed sleeps.

## Final validation and cleanup

All final commands ran from this owned worktree and exited 0:

```sh
bun run typecheck
bun test test/unit/hub.test.ts test/unit/work.test.ts
ZGW_OMO_BIN=/Users/janos/Developer/zigmini-gateway-artifacts/confirmation-inbox-integration/.omo/runtime/omo-5.0.1-task7/node_modules/.bin/omo \
ZGW_TEST_EVIDENCE_DIR="$PWD/.omo/evidence/thinking-preservation/verified" \
bun test test/contract/model-thinking.contract.test.ts test/contract/omo-plugin.contract.test.ts
bun build host/omo-bridge/bridge.ts --target=bun --outdir .omo/evidence/thinking-preservation/build
bun build host/omo-bridge/model-control.ts --target=bun --outdir .omo/evidence/thinking-preservation/build
git diff --check
```

- Compiler: clean.
- Related caller tests: 108 pass, 0 fail, 620 expectations.
- Final real-native contracts: 12 pass, 0 fail, 57 expectations, 31.30 seconds.
  Both remembered low and remembered xhigh preserve explicit high; deliberate
  reasoning/model changes pass in the same run.
- Bridge bundle: 3 modules, 26.19 KB. Extension bundle: 2 modules, 5.75 KB.
- LSP diagnostics were attempted for all touched TypeScript files; unavailable
  because TypeScript 7.0.2 supplies no tsserver.js. This existing tooling issue
  was not suppressed or changed.
- Reviewed source diff and final test: model-control owns model selection, no
  new abstraction or error suppression; fixture setup remains isolated. No
  skipped tests, fixed sleeps, debug instrumentation, or TODO placeholders.
- All 14 native harness instances across successful and failed attempts completed
  owned teardown. Every archived process.log has an owned-cleanup receipt with
  `"remaining": []`; test finally blocks await fixture removal.
- No owned test process or watcher remains. Temporary dependency symlink removed.
  Raw fake-session/process archives and build outputs remain under this evidence
  directory as uncommitted local evidence; only the two small reports are committed.
  They contain no production credentials or copied production transcript.

## Rollout required, not performed

Integrate this branch into the operator's integration tree. The change is a host
extension, not a container-only change: the already-running native session retains
its loaded old handler. The operator must arrange its approved, preservation-checked
extension/native activation; merely restarting the gateway does not prove activation.
Preserve the same main session path, UUID, explicit high, history, blocked Goal,
and todo, and re-run the protected-state comparison after activation and reattach.
Use the repository's approved deployment path if a container rollout is included.
No runtime pin, auth, shared/global settings, or task7 package changes are needed.

This work does not deploy, resume main, or mark the original app/UI/admin goal
complete. The independent file audit is in `PRESERVATION.md`.

# Final protection correction

Parent corrected the independent gate's SC-4 blocker after reproducing the
failure with monitor `mon_T8SQ2GP70MYGKQC3` (exit 1).

Canonical `compaction_end` now reports failure for an explicit rejection,
an error message, or absence of both accepted=true and a result object.
Cancellation stays distinct. Rejection cause is retained in the machine event.
Successful accepted/result events still complete normally. The parent/session
identity and input are not closed, replaced or replayed for any outcome.

The regression uses actual canonical Hub event names, covering aborted, error,
missing result, rejected hook, accepted success and result-bearing success.
No status is inferred merely from the absence of error text.

The parent also corrected two verification weaknesses:

- The fake-model hold latch applies only before its tool result. The normal
  final model round no longer re-enters an already released/deleted gate.
- The real restart test now requires the restarted gateway client to receive
  successful turn completion, an actual successful read result and a final
  assistant answer without an error. Native idle alone is not success.
- The baseline harness now reuses the independently proven Task14
  `test/fixtures/owned-processes.py` helper to stop fixture-cwd descendants
  before removing their root. Process exit subscriptions precede signals.

## Final sequential run

Monitor `mon_HEWXVYY4BYD46V0Z` exited 0:

```text
bun run typecheck
bun test test/unit
ZGW_OMO_BIN=/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/.bin/omo bun test test/runtime/session-continuity-protection.test.ts
ZGW_OMO_BIN=/Users/janos/.zigmini-gateway/omo/5.0.1/node_modules/.bin/omo bun test test/contract
```

- Unit: 101 pass, zero failures.
- Installed-runtime restart: 1 pass, zero failures.
- Installed-runtime contracts: 25 pass, zero failures.
- Restart receipt: native session `01a0f334-2333-72d8-b38b-ffb9fbea5731`,
  unchanged file path, one accepted input, one read, one successful read
  result, a final answer, and completion observed by the restarted client.
- Every harness stop runs owned-descendant cleanup and rejects cleanup errors;
  successful command exit includes those cleanup gates.

The final delta still needs independent approval. Existing production remains
on the applied age/size threshold protection; this patch has not been deployed.

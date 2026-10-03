# Gateway recovery receipt increment

Work09740f57, commands33-35. Base:
aff9e949c34f6c85a53b8119bface537a2e634ce. This is local verification, not
production deployment or operating clearance.

## Scope

Product changes are `src/omo/client.ts`, `src/omo/recovery-receipt.ts` and the
stdout callback in `src/main.ts`. No additional RPC/provider/open calls,
binding reuse, Store schema, Hub/WorkRouter, bridge, native distribution,
model-selection or close behavior changes were introduced. The parking
prefix/schema is unchanged.

`zgw.recovery_receipt ` carries only bounded transport/request/ACK metadata.
Requester and paths are SHA256 values. Actual correlation, routing handle,
durable UUID, attached result, source/connection generation, explicit null versus
missing previousFailure and terminal refusal/incomplete outcomes are retained.
No prompt, answer, token or arbitrary error text is emitted.

The supplemental comparator is a source-preserving copy of the approved
a425319 stage-one comparator. Its only exception is an independently bound,
fully joined same-requester refs1->2 chain. Default comparison still rejects
attachment drift. The proof is joined back to native identity, capture interval,
durable path and routing handle in the actual snapshots; raw counts are never
rewritten. Every other existing frozen/ledger/history/Goal test remains intact.
Native refs1/drain acceptance is a separate, unchanged contract.

## Evidence

| Case | Evidence | Result |
|---|---|---|
| Original missing telemetry | RED.log | Retained worker RED |
| Missing/malformed ACK discriminants | ack-ambiguity-red.log | 0 pass, 2 fail before correction |
| Stale null-frame behavior | stale-null-red.log | 0 pass, 1 fail before restoring stale discard |
| Focused receipt plus existing preservation cases | final-verification.log | 82 pass, 0 fail, 135 assertions |
| Actual legacy first deployment and private effect | final-verification.log; runs/green4/recovery-first-deployment.json | 1 pass, 0 fail, 83 assertions |
| Compiler and actual gateway build | final-verification.log | tsc0;23 modules bundled; final exit0 |
| Warning signal without pinning prose | log-contract-final.log | 3 pass, 0 fail |

The real fixture starts exact old d6f7ed9 without new receipts against actual
5.0.1/senpi2026.9.27 and unchanged bridge. It stops only its synthetic gateway,
completes VACUUM INTO, reads that cold copy read-only, then starts new source.
One real handshake and five request/ACK pairs bind the same requester hash,
native instance/generation and bridge/native process lifetimes. Five native
handles/durable paths remain; counts are raw1->2. Full get_state, Goal files,
history prefixes, full input ledger and protected files are unchanged through
the comparison. No extra prompt/provider request occurs in that interval.

The actual supplemental checker rejects the same raw pair without proof and
returns `referenceAcceptance: same-requester-recovery` with the real proof.
After closing the interval, one private worker permission is delivered and
answered through device HTTP. There is one native permission effect and one
UI response; the anonymous native observer receives no private worker UI.

## Failures retained, not reclassified

- `first-deployment-red1.log` and its source copy: an active worker pending UI
  caused real main work-update records during disconnect/recovery. The full-state
  freeze correctly failed. It is not a receipt-absence RED and is not relaxed.
- `first-deployment-red2.log`: the corrected idle comparison reached the absent
  receipt check, which failed as intended.49 expect calls includes that failure.
- `first-deployment-green1.log`: valid real receipts/preservation, then a fixture
  wrapper mismatch for GET decision data. An unjoined idle promise interrupted
  cleanup. The original failure remains; Promise.all and the actual response
  shape fixed the fixture. Exact recovery cleanup is in `verification.json`.
- `targeted-final.log`: a new test's missing generic return type caused TS2769;
  it was corrected before tests, not suppressed.
- The old d6f7ed9 COMPARE_FAIL (refs plus settings drift), prior raw snapshots,
  and the combined suite's two historical closed-Store failures remain as they
  were. No full suite was rerun or made green by this increment.

LSP initialization is unavailable with installed TypeScript7's missing
tsserver.js; Biome is absent. Actual compiler and runtime checks were used.
No new dependency or diagnostic suppression was introduced.

## Ownership and cleanup

All six run histories and generated evidence are retained under `runs/`.
Normal fixture cleanup logged empty owned process sets and removed its roots.
For green1, all four recorded bridge/native/gateway PIDs were already absent;
the existing cwd-based cleanup tool independently found no remaining processes.
Its session/provider artifacts were recovered, then only its two exact roots
were removed. No foreign process, container, cache or live SQLite was touched.

The build reservation was returned by command34 and MAIN activated app's
temporary ownership in35. No Docker was used for this increment. The baseline
and final review worktrees are local QA resources, not production services.

The implementation worker performed an extra internal review despite the
single existing-reviewer boundary. It was already terminal when noticed; no
further reviewer was allowed there. It is not the acceptance verdict. Required
final acceptance belongs only to the existing reviewer st_01a1002f.

## Bounded integration plan

1. Commit this verified feature/evidence snapshot; obtain the same reviewer's
   exact increment verdict. Resolve only criterion-backed findings.
2. Report its product/evidence hashes, raw results, cleanup and verdict to MAIN.
3. Re-read actual dev/main and preserved WIP. Integrate this feature into actual
   dev once, with no app B or native5.1.12 source import. Stop on an unexpected
   source/publication conflict rather than shipping an app feature.
4. Verify the resulting tree with compiler and affected checks, compare all
   source-bound inputs, and update the existing job/source hashes. Do not repeat
   unrelated full-suite or candidate review work.
5. Publish the exact resulting gateway tree through MAIN for app combined-source
   QA. All preflight samples remain historical. Fresh writer confirmation,
   final full baselines, build-lease return and separate MAIN operating clearance
   precede canonical main promotion or ./deploy.sh.

The frozen native candidate/controller and post-activation compaction work
remain separate. Nothing here authorizes their activation or changes settings.

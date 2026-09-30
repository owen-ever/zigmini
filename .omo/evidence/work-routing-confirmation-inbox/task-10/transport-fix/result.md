# Task10 gateway-only transport fix: verified

The original failure is fixed without an OMO/vendor change. A gateway process
restart keeps the same authenticated requester Unix connection in the surviving
bridge. Pending native UI keeps its exact private ID and is released only after
Hub and WorkRouter owner reconciliation for the current frontend generation.

## Delivered files

Production:

- `host/omo-bridge/bridge.ts`: explicit authenticated UUID transport identity,
  one active frontend, retained requester socket, bounded exact UI retention,
  gated replay, duplicate response suppression, explicit loss/new-epoch behavior,
  and shutdown that closes every owned upstream.
- `src/omo/client.ts`: optional identity opt-in, per-instance command namespaces,
  bridge handshake, explicit UI-resume operation, guarded frontend callbacks
  and cancellation of stopped-client reconnect timers.
- `src/main.ts`: gateway-DB-specific identity and the recovery barrier.

Tests:

- `test/contract/bridge-continuity.contract.test.ts`: eight deterministic wire
  and actual-native cases, including pending private-ID replay, duplicate replies,
  stale command responses, legacy/auth isolation, capacity loss and native exit.
- `test/fixtures/bridge-native.ts`: test-only controllable Unix wire peer.
- `test/fixtures/inbox-server.ts`: identity-transparent observation, raw wire
  evidence and strict owned-gateway cleanup.
- `test/e2e/work-inbox.test.ts`: keeps all original scenarios and assertions;
  additionally waits for exact native receipts and final worker completion.

## Verification

| Check | Result |
| --- | --- |
| Original Task10 E2E | 20 pass, 0 fail, no skips; exit 0 |
| Approved candidate contracts | 49 pass, 0 fail; exit 0 |
| Gateway unit tests | 289 pass, 0 fail; exit 0 |
| `tsc --noEmit` | Exit 0 |
| Bun gateway build | Exit 0 |
| Final diff whitespace check | Exit 0 |
| Exact-owned cleanup audit | 105 roots, zero remaining processes; all roots absent |

`event-order.json` is checked against the actual wire archive. In the complete
20-case run, requester epoch `47651b0e-10cb-4485-8583-85b24cc50503` and worker
`rpc-2` both survived restart. Work `1bbf51c2-2b7f-42d0-90dc-02222c210a9b`
received exact UI IDs `74718679-ddc1-4016-814e-2ade8d2d8714` and
`e61db70b-0f79-48ab-92d7-287a7a8aa14f`; each Allow once produced one matching
native user receipt. Both queued input IDs were consumed in order and the final
work status was `completed`. Ten durable starts were accepted exactly once and
main responded while the admitted worker was held.

The additional real pending-permission reconnect test submits the same answer
twice and observes exactly one native receipt and the actual file write.
The actual native-host SIGKILL case instead observes work/permission `unknown`,
an offline selection stored as `needs_review` with no answer route, zero native
responses, and exactly one original prompt write.

## Decision, assumptions and integration

Preserve the requester transport rather than reconstructing replies from durable
permission IDs. No executor, scheduler, cross-parent migration or native reply API
was added. The bridge and native host must survive the gateway restart for
continuation. Their restart is explicitly a loss boundary, not fabricated resume.

The gateway client and bridge changes must be integrated together. A client
expecting this transport contract does not silently fall back to a legacy bridge.
Retained identities have no work-expiry TTL. Limits fail explicitly rather than
evicting pending approvals: 32 retained identities, 1,024 UI frames per identity,
and 8 MiB byte bounds.

Parent integration with clients-branch `33b5da8` must preserve this sequence:
Hub recovery, WorkRouter reconciliation, same-generation check, then `resumeUi`.
Admission/rotation readiness must not move UI replay ahead of acknowledged owners.

No Hub/WorkRouter edit, Android edit, native/vendor edit, version/pin/auth change,
commit, deployment or live production restart was performed. Existing Android
and other workers' changes remain untouched. Production safe subset `54214ac`
was not changed.

## Residual observations

Two earlier focused runs hit an intermittent pre-existing manual-rotation
timeout, before the restart scenario. It is documented in `runs.md`; no rotation
assertion was removed or skipped. The traced focused run and complete final
20-case run passed. The separate idle/admission policy was not merged here.

The LSP tool could not locate its executable on its PATH. Repository TypeScript
checking and the build passed; no global tooling configuration was changed.

Full commands/exits: `runs.md`. Raw IDs/owners: `event-order.json` and the
`acceptance/` wire/session archives. Native boundary proof:
`contracts-final.log`. Cleanup: `cleanup-audit.jsonl`; the initially retained
stopped fixture was archived before removal as `red-inbox-retained-data.tgz`.

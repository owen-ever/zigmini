# Task11 maintenance guard handoff

## Delivered contract

The old CPU-idle observation is no longer mutation authority. Both explicit
`--accept` and `--nightly` obtain a positively checked ownership hold.

`POST /internal/maintenance` uses the existing trusted listener and internal
bearer token. Origin is forbidden; the gateway LAN listener returns 404 even with
a valid token. The bridge control endpoint remains on its existing localhost
listener with the same token. Docker's existing `host.docker.internal` route is
supported; redirects are refused.

Transaction: `acquire -> checking -> held -> begin -> mutating -> release`.
Only a pre-mutation `checking`/`held` lease can be cancelled. Every operation and
reply is bound to the same ID, bridge epoch and native generation. Restart steps
are idempotent; stale steps cannot restart or release a rollback generation.
There is no lease expiry or automatic unlock.

Gateway admission closes before native checking and before new durable input is
accepted. Text, actions, voice, work operations, decisions, model/command opens,
speech-summary workers, rotation, reconnect recovery and wakes are covered.
Health remains available with CPU/work `busy` separate from `maintenanceHeld`.

The bridge fences mutating RPC on every frontend, including new/unidentified
connections. Pending pre-fence RPC, partial writes, unknown writes and private UI
cannot be assumed drained. The existing large-frame queues, requester identity
and private UI retention are preserved.

Readiness requires the supported full registry with workers included, valid
unique identities/paths, current gateway main ownership, matching durable native
identity, positive continuity readiness and explicitly idle native state.
Gateway active/unknown work, unfinished or unsent inputs, pending/sending/unknown
commands, unreported results and every unresolved decision/approval block it.
The existing continuity extension accounts for goals, selected-branch todos,
initialized task registry, wakes and unresolved/unaccounted asynchronous tools.
Missing or malformed capability/state is not idle.

The native child restarts under the bridge-owned fence, not through the detached,
delayed production restart shell script. Candidate verification and rollback
retain the same fence. After attempting release, the checker never mutates again,
even if the release reply is lost. Manual accept remains pin-only; nightly
restarts and verifies. The original 06:30 cutoff and one-minute operational
verification interval remain. Old installation pruning and automatic Git commits
are not performed by this transaction.

Durable holds: Store setting `maintenance.owner` and host
`$ZGW_HOME/run/maintenance.json`. Corrupt or previous-bridge-epoch state remains
held. The bridge does not auto-respawn a native child while a maintenance hold
is active; intentional restart and rollback own that lifecycle.

## Verification and exits

All commands ran from the acceptance worktree with Bun 1.4.2. No production pin,
data, bridge, plist or notification was used.

| Check | Result | Evidence |
| --- | --- | --- |
| Original checker with controlled fake clock and real local HTTP | exit 0; 2 pass, 0 fail, 6 assertions | `legacy-repro.log` |
| First implementation typecheck | exit 0 | `typecheck.log` |
| First full unit + guard HTTP pass | exit 0; 363 pass, 0 fail | `tests.log` |
| Post-correlation `bun run typecheck && bun test test/unit test/contract/maintenance-guard.contract.test.ts` | exit 0; 364 pass, 0 fail, 1876 assertions | `final-tests.log` |
| `bun test test/contract/bridge-continuity.contract.test.ts` | exit 0; all 9 wire contracts, 50 assertions | `transport.log` |
| `bun build src/main.ts --target=bun --outfile=$out/gateway.js` | exit 0; 18 modules | `build-final.log` |
| `bun build host/omo-bridge/bridge.ts --target=bun --outfile=$out/bridge.js` | exit 0; 3 modules | `build-final.log` |
| `bun build host/omo-check/check.ts --target=bun --outfile=$out/check.js` | exit 0; 2 modules | `build-final.log` |
| `git diff --check` | exit 0 | tool transcript |
| Duplicate-ID controlled red test, before correction | exit 1; expected HTTP 409, received 200 | `duplicate-red.log` |
| Final `bun run typecheck && bun test test/unit test/contract/maintenance-guard.contract.test.ts test/contract/bridge-continuity.contract.test.ts` | exit 0; 374 pass, 0 fail, 1928 assertions | `verified-final.log` |
| Final bridge build after per-ID counter correction | exit 0; 3 modules, 24.80 KB | `verified-final.log` |

One hidden-test-path invocation failed before testing; the corrected explicit
`./.omo/...` path passed. One build wrapper failed before building because of an
incorrectly escaped temp prefix; the corrected owned `/tmp` prefix built all
three entries and cleaned them. Those invocation failures are not concealed.

LSP diagnostics were attempted but the tool could not find
`typescript-language-server` on its PATH. The existing local `tsc --noEmit`
completed successfully; no install or manifest changes were made here.

The real HTTP tests run the actual gateway and bridge against a controlled native
wire process. They prove authentication, known-idle acquisition, negative
ownership cancellation, pre-fence in-flight RPC refusal, all guarded gateway
routes, second-frontend rejection, native-child restart under hold, stale release
rejection, duplicate-RPC-ID accounting and exactly one fresh post-release input. The checker tests execute its
actual CLI logic from copied temporary trees and fake version paths, with real
HTTP and event-controlled time. They prove old/malformed/denied/active/wrong-owner
deferral, manual accept, nightly apply, failure before mutation, rollback and no
rollback after a lost release reply.

The 9 transport cases additionally verify a 12,606,321-byte native history frame,
a 9,437,184-byte accepted client frame, queued-backlog bounds, requester continuity,
exact private UI and no prompt replay. Parent owns the two candidate-native cases
moved out of this production-pin wire lane and the full native/Android gate.
Those are not claimed as newly rerun by this track.

## Source SHA256

```text
a1b39709c8cfca9ef51c92e22038a85ee5ba04a4d12ae975bb320a37351aeebf  src/hub.ts
8f9a2e9f06aab3483ff6274b47526f42e00a116800ce796342edb87e4293e379  src/main.ts
7dce8c56784ee88fbbdd37bed6e94afdb93e21a133be39e2bdcd39ca3eb2c6ad  src/maintenance.ts
121c6d4b32487ddc0bcf76bcb5c41fb171ed6d183dc49d730b778af238a509f5  host/omo-check/check.ts
ea33ba05ef7f914d55f656171489cb986d9c06208f0167d98c96e4d08c9776f0  host/omo-bridge/bridge.ts
c8023e22d96f967c5c4ac2fcc25ef2f0bed3eeb4b114697395276e5a85cb2904  host/omo-bridge/maintenance.ts
b8464638a5db2dd497887a3761418d67afe112be35cf9d8f43cf8643a33e1782  test/unit/maintenance.test.ts
9f67566312e5b0237f90032b9086f39e1fce83cc89e3d48e5fc9e209f50e4238  test/unit/omo-check-maintenance.test.ts
621e98ed67baaa6c150b62606aafc3992c9aa020f60a4b31b027072e62b07b39  test/contract/maintenance-guard.contract.test.ts
edddbc2f2768ba307f895fb57c8a75e711907b98a3fa514881494291f6b88d6f  test/fixtures/maintenance-native.ts
83be242d5b71ed132b09d73d25cc8675fab56a5f572f747057938879f5b1f9ae  test/fixtures/maintenance-server.ts
```

## Integration, backport and policy restoration

1. Parent independently gates these files as a single boundary: gateway
   admission/controller, bridge fence/native-child restart and checker client.
   Do not deploy a checker that treats an old/missing guard endpoint as idle.
2. Keep the temporary production check-only policy during integration. Installing
   source does not load extensions into existing native parents. Missing
   readiness must continue to defer; do not restart/compact the active parent to
   manufacture that capability.
3. At the separately authorized cutover, parent preserves current safe source,
   pin, database and transport policy. Load the matched gateway/bridge/helper
   source through the existing operational process only after proving ownership
   safe. This track performs no deployment or initial cutover.
4. Verify trusted guard availability, LAN denial, existing token use and a
   controlled known-idle acquire/cancel before restoring normal `--nightly`.
   No actual nightly accept was performed here. Parent restores the LaunchAgent
   argument only after its independent gate and operational verification.
5. `/session-continuity-idle` was not edited. If that source can run the checker
   or bridge, backport the complete boundary plus tests, adapting its Hub ledger
   calls to that branch's real data model. Never backport only the health field
   or checker retry policy. Preserve its safe continuity/transport behavior.
6. A bridge-process crash or uncertain release intentionally leaves a durable
   hold. There is no force-unlock endpoint. Prove the checker/operator can no
   longer mutate before any administrative recovery; preserve the hold if that
   cannot be proved. Do not delete a hold or restart a parent merely because a
   deadline passed.

## Limits and ownership

- Known empty native registry and fully accounted quiet current mains are
  positive controls. Workers/non-gateway parents without positive readiness
  remain held, even if a gateway record says completed. Unknown is not idle.
- Private Unix-socket access and OS-owner kill/pin edits are privileged
  out-of-band administration, outside the parent's specified normal-ingress
  contract. Normal automated gateway/bridge writers are fenced.
- Parent owns independent review, full native/Android release gates, commits,
  backport, production cutover and nightly restoration.
- Concurrent Android/package/release and test-classification changes belong to
  the parent/peers. They were neither edited nor reverted by this track.
- All owned temporary fixtures/processes were cleaned; see `journal.md` and the
  cleanup records in the test logs. Code and evidence remain uncommitted.

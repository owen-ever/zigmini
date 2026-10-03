# First-deployment recovery receipt boundary

Command33 authorizes this receipt-only increment, not a deployment or binding
reuse. Baseline dev is aff9e949c34f6c85a53b8119bface537a2e634ce; the old
production gateway source is d6f7ed9d734dcbd46026c34ba7d0c0d0a69cde00.
The native candidate/controller and historical COMPARE_FAIL stay untouched.

## Source proof before implementation

Old `src/main.ts:75-77` reads or creates and immediately persists
`omo.requesterConnectionId`, then supplies that exact value to OmoClient.
All production setSetting call sites were inspected. There is no other writer
for this key; other writers name model, maintenance, cutover and backfill keys.
The stored UUID alone is insufficient: bind the old process's successful ready
state to its exact source, database and startup, with no intervening external DB
replacement/write. Unknown prior state means HOLD.

`deploy.sh:65-83` stops the old gateway before VACUUM INTO. It closes the
connection and prints the backup path before starting the new gateway.
Inspection is only of that completed cold backup, opened read-only and closed;
never of the running gateway database. Bind the backup bytes/path/time and
successful creation receipt to this stop/deploy operation. A historic backup
from another operation cannot substitute.

Serving `host/omo-bridge/bridge.ts` has these complete retained identity routes:

- Lines341-345 authenticate, validate the explicit UUID, and reject a concurrent
  live frontend. Capacity refusal and failed upgrade do not mutate retained.
- Lines347-380 look up the immutable identity. A healthy Link is reused; only a
  missing or failed Link is created/replaced. The sole retained-map mutation is
  set(identity,link); there is no delete, clear, expiry or maintenance eviction.
- Lines160-178 mark failure once, close upstream and keep identified retained
  entries. Only anonymous links are removed from the separate links Set.
- A replacement after failure inherits the old failure as previousFailure.
  Later healthy frontend reconnects retain that value; another failure replaces
  it with another non-null failure. It does not silently become null.
- Lines385-435 create at most one upstream for a healthy Link. Once failed,
  that Link cannot reconnect its upstream under the same epoch.
- Lines529-542 frontend close does not close an identified upstream.
- Native restart (automatic child exit or maintenance restart) changes native
  identity/generation and closes old upstreams. Maintenance changes admission
  and restarts the child, never deletes retained identities.
- Bridge shutdown ends sockets and exits; a new process has a new start identity
  and loses the in-memory map. It cannot satisfy the unchanged-process gate.

Consequently the conjunction below identifies the same healthy upstream without
requiring an old gateway receipt. It is not true for a new UUID whose first
handshake also legitimately reports previousFailure:null.

## Required conjunction

1. Exact old gateway source/start/database and actual ready evidence, with sole
   startup writer provenance and no unaccounted database replacement.
2. Completed cold backup from this stopped gateway contains a valid requester
   UUID; its hash equals the new client's authenticated requester hash.
3. Same bridge PID/start/executable/source and native PID/start/instance/
   protocol generation before and after. No native or bridge restart.
4. The new own handshake has a valid epoch and explicit previousFailure:null.
   Missing, stale or failed handshake is not the null case.
5. Each changed resident path has one actual correlated requested/ACK pair,
   attached:true, unchanged durable UUID/path/routing handle and exactly refs
   1->2. No orphan/ambiguous/failed/incomplete open, extra owner or duplicate.
6. Every other reviewed preservation field passes unchanged. Input/UI effect
   proof is explicit and is separated from the frozen comparison interval.

The numeric native generation is the existing native protocol field, not an
invented bridge maintenance generation. Requester ID, path and arbitrary errors
are hashed; content and credentials are not logged.

Gateway replacement uses an execution identity, not unequal bare PIDs. Different
Docker containers can both report PID1. Bind old/new execution identity to the
actual selected container ID plus StartedAt, or the actual host PID/start record;
the cold backup must name the same old execution and the receipt PID must match
the new log producer. Do not mix PID namespaces or invent an unknown identity.
The receipt-stream gatewayId is independent of the parking logger's gatewayId.
Join the two schemas by their bound process/connection/native provenance, never
by assuming those separately generated IDs are equal.

The supplemental checker is not a collector or completeness attestation.
The operator must still bind source hashes, old endpoint/configuration, actual
database mount, backup completion and log-source selection to the operation.
Its timestamp checks fail closed if the receipt clock cannot be placed inside
the capture interval; do not silently invent offsets or remove that guard.
All previously reviewed frozen fields and later native refs1/drain gates remain.

## Isolated proof and operating boundary

Use the actual retained5.0.1 native plus unchanged bridge. Launch first gateway
from exact old source lacking receipts, stop only that synthetic gateway,
complete its cold backup, launch the receipt-enabled source on the same isolated
DB/upstream. Inspect stdout receipts, resident refs and controls/history prefixes.
Exercise an actual private pending permission through device HTTP with exactly
one accepted effect. Use existing event subscriptions and cleanup, no sleeps.
The passing case closes B0/B1 before intentional private UI input P1. It proves
private delivery with two counted refs; it does not claim an already-pending UI
passed every frozen-field gate across restart. That earlier active-worker setup
produced real main work-update records and remains a retained HOLD, not a waiver.

Counterfactual requester/native generation, failed/unknown/stale/ambiguous ACK
and wrong ref transitions must HOLD. The first-generation absence of receipt
is deliberate; neither a synthetic old receipt nor anonymous observer identity
may fill it. The fixture's transparent proxy is an independent test oracle,
not an operational receipt source.

No production experiment, live SQLite access, stored-binding migration,
counter repair, balancing close, provider call, Docker or lease transfer is
needed for source preparation. Real operating clearance and fresh full
baselines remain later MAIN decisions; the CLI hold remains released.

# Native parking receipt logs

The gateway emits `zgw.native_lifecycle ` followed by one JSON object on its
existing **stdout**. This is an operational log contract, not an HTTP/WebSocket
API or a maintenance controller. It neither opens sessions nor changes RPC/UI
delivery. Only the main gateway OmoClient enables this sink; anonymous clients
do not become observers of private worker RPC events.

## Version 1

Every record has `v: 1`, `gatewayId`, `pid`, `connectionGeneration`, `seq`, `at`,
`event`, `bridgeEpoch`, `nativeInstanceId`, and `nativeGeneration`.

- `gatewayId` is a fresh UUID for the gateway's lifecycle logger lifetime.
  `pid` alone is not a generation identifier.
- `connectionGeneration` increments on each connection attempt; `seq`
  increases across that logger's lifetime. A missing sequence is a HOLD.
- `at` is the gateway receipt timestamp in Unix milliseconds, not the native
  eviction decision time. Gateway and reader must share a trusted clock.
- Source fields come from the already-required transport/protocol handshake.
  They are null while the source is unestablished. The existing bridge closes
  its frontend on native requester failure; it does not silently reuse that
  socket with another native generation.
- `event` is `connecting`, `ready`, `disconnected`, `session_parked`, or
  `observation_invalid`. Unknown source identity, continuity loss or malformed
  parking identifiers cannot establish readiness.
- A valid `session_parked` adds the original native routing `sessionId` and
  `sessionPathSha256`, SHA-256 over the exact UTF-8 native sessionPath. Do not
  normalize the path before hashing it.

Identifiers are bounded ASCII strings. Raw paths, requester connection IDs,
tokens, transcripts, questions, arbitrary RPC fields and errors are excluded.
No event is inferred from idle state, absence, session_closed or generic unbind.
The record is emitted at native ingress, before WorkRouter or Hub can discard it.

## One-shot reader

`bun host/omo-check/observe-parking.ts PLAN.json` reads only stdin and its local
plan file. A plan pins `gatewayId`, `pid`, `connectionGeneration`, `bridgeEpoch`,
`nativeInstanceId`, `nativeGeneration`, `afterSeq`, `timeoutMs`, and
`sessions: [{sessionId, sessionPathSha256}]`. These pins must come from trusted
preflight evidence: the current gateway ready record, independently confirmed
native identity, and the exact expected session rows. A plan is not discovered
or repaired automatically.

Connect a loss-aware **stdout-only**, ordered, unmodified log stream before
the reader's READY/T0 receipt. Do not feed mixed stderr, replay old lines, drop
records, or reconnect a lost stream. EOF, deadline, malformed/stale/gapped
records, source/connection changes and unexpected sessions terminate HOLD.
The reader has no native connection, session monitor, attachment or inference.
It terminates once, removes its input listeners/timer, and returns 0 for
VERIFIED or 2 for HOLD. Its owner must also stop any log-adapter process.

VERIFIED means only that all planned park receipts reached this reader. It
does **not** establish complete maintenance acceptance. Preserve the separate
quiescence, input, identity, history, Goal, model/thinking, protected-file,
owning recovery and attachments-equal-one checks. Normal recovery sends RPC;
the quiet recovery requirement is no extra model inference. Deliberate later
UI checks can cause normal work-update wakes.

## Deployment prerequisite and limits

This increment is validated locally with real Bun gateway stdout, bridge and
immutable shared-auth native, using synthetic HOME/auth/Goals/provider and
fixture-only idle timing. No Docker log adapter or deployed packaging is
validated here. A future integration must deploy the reviewed gateway through
the authorized branch/deploy process and validate its stdout-only log adapter,
generation pins, loss propagation and independent process ownership before
using the route in a live window. No production reader/job is armed here.

The proposed 36-minute parking/recovery abort budget is not a runtime-swap
window, a completion guarantee or authorization. A later OMO swap requires
its own approved plan and fresh readiness. Voluntary quiet is not admission
fencing; synthetic provider success does not prove live Claude cold replay or
durable session-only compaction overrides.

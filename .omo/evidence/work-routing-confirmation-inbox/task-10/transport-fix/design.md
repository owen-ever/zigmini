# Requester transport continuity contract

The native worker may survive a gateway process but its requester-only UI is
addressed to the Unix connection that issued the prompt. Keep that connection,
not a reconstructed permission reply API.

- Only an authenticated, origin-free frontend with an explicit UUID
  `x-zgw-connection-id` opts in. The gateway stores a random UUID in its own DB;
  harness observers and ordinary OmoClient callers stay independent and legacy.
  An active duplicate is rejected, not allowed to steal or share the requester.
- Frontend close detaches the opted-in link. It does not close its Unix socket.
  No TTL closes retained work. Bridge shutdown explicitly closes every link.
- Each OmoClient instance namespaces command IDs with a fresh UUID. No commands
  or accepted prompts are replayed. Old command responses cannot satisfy new calls.
- The bridge retains exact pending dialog/question frames, keyed by native
  session and UI ID. Responses retire that key once; native question resolution,
  permission receipts, session closure and native deadlines retire stale keys.
  Retention does not mint owner authority, permission intent or delivery evidence.
- Each frontend starts with UI delivery paused. The explicit bridge-local
  resume command is sent only after Hub recovery and WorkRouter reconciliation
  finish for the same connection generation. Existing exact path/session/work/
  conversation binding and native permission intent checks remain authoritative.
  Later main-admission changes must preserve this independent barrier.
- Retained transports, pending UI, Unix outbound queues and line buffers have
  explicit capacity limits. Overflow fails the transport visibly; it never
  silently evicts an approval or pretends an answer was delivered. Native socket
  loss discards continuation claims, closes the frontend and forces conservative
  owner/command reconciliation. Failed transport state is reported on reconnect.
  Limits are 32 retained identities, 1,024 pending UI frames per identity, and
  8 MiB each for retained UI, Unix outbound bytes, inbound lines and WebSocket
  backpressure. These are failure bounds, not eviction or work-expiry timers.
- A bridge or native host restart is a distinct continuation-loss boundary.
  It cannot preserve in-memory request maps. Durable accepted commands stay
  accepted/unknown according to existing evidence; old permissions are not
  fabricated or answered using durable IDs.
  A fresh transport gets a new epoch and reports the prior failure. The existing
  decision API may store an offline selection with HTTP 200, but its result is
  `needs_review`, `binding_unknown`, and `answerRoute: null`, never delivery.

Integration with clients-branch 33b5da8: keep `await hub.onOmoStatus("ready")`
followed by `await work.onStatus("ready")` and the connection-generation check
before `omo.resumeUi()`. Main input/rotation admission must not call resume
earlier or turn transport readiness into permission authority. This fix changes
only bridge.ts, client.ts and main.ts in production; Hub and WorkRouter retain
their existing owner and intent checks.

Rejected: rebuilding UI responses from native_permission_asked; keeping only
workers alive while replacing the requester; pooling all authenticated clients;
replaying outbound prompts; automatic expiry of a live requester connection.

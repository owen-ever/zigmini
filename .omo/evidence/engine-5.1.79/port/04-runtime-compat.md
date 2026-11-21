# runtime-compat: port from OMO 5.1.51 to 5.1.79

Files: senpi/dist/core/extensions/builtin/compaction/speculative-summary.js and senpi/dist/modes/rpc/multi-session-host.js.
Absorbed hunks: none. Moved code: none.

## speculative-summary.js (clean merge, meaning checked)
- Gateway patch: passes cwd: options.context.cwd to the summarization stream options.
- Upstream: did not add this field to the call. The call still sets streamKind "auxiliary" in the same place.
- Meaning check: in 5.1.79 the Anthropic subscription stream still calls requireAnthropicSubscriptionCwd(options?.cwd) (anthropic-subscription/stream.js), so the option is still needed. options.context.cwd still exists (the same file builds { ...options, cwd: context.cwd }).
- Resolution: keep the clean merge unchanged.

## multi-session-host.js
Upstream changed connection closing: a connection entry is now { id, sink, socket, detach, close } where close(code) goes through writer.closeConnection(id, code, ...). A peer that selected compact events gets socket_closing first and a half-close through sink.close. Every other peer still gets socket.destroy(). The handoff-park site now calls close("host_handoff").
The gateway patch makes a handoff park end the socket gracefully (socket.end) so bytes already flushed reach the peer. Upstream still destroys for non-compact peers, so the gateway behavior is not absorbed.

### Conflict 1: onHandoffParked
- Upstream: close("host_handoff"). Gateway: await finish().
- Resolution: call finish("host_handoff") so the close code is kept and the gateway graceful end is used.

### Conflict 2: connections.set
- Upstream: new close built on writer.closeConnection, plus a socket field on the entry. Gateway: a finish function that does socket.end(resolve).
- Resolution: keep upstream close, socket field and comment. Add finish(code), which goes through writer.closeConnection so the announced (compact) path keeps upstream behavior (sink.close half-close), and the not-announced path does socket.end(resolve) instead of destroy. It resolves once the end is done and rejects if closeConnection rejects.
- Why: this keeps the 5.1.79 socket_closing announcement while keeping the gateway guarantee that flushed bytes are delivered before the handoff park closes the connection.

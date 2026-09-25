# wave 1 explore lane-omo-surface (claude-haiku-4-5 fallback)
Digest: omo = senpi v5.0.0-beta.90. Four control surfaces: app-server (Codex-compatible JSON-RPC over stdio / ws://127.0.0.1 bearer / unix socket), --mode rpc (JSONL, multi-session, socket host), omo host daemon (ensure/status/stop/handoff, one JSON line), app-server daemon (default ws://127.0.0.1:18800).
Key docs: node_modules/@code-yeongyu/senpi/docs/app-server.md, rpc.md, app-server-daemon.md.
Approval: item/commandExecution/requestApproval, item/fileChange/requestApproval; decisions accept|acceptForSession|decline|cancel. Lane claims response is a *notification* "…/responded" -> SUSPICIOUS (Codex uses server->client request with id) -> verify.
Contamination: lane reported paths under ~/.senpi/agent; this install uses ~/.omo/agent (observed sessions dir) -> verify.
EXPAND (verbatim summary): LEAD four surfaces; DEAD ENDS no REST, no subscription filtering, first approval responder wins.

# brain-actor answer (Fable) - approvals chain, file:line in senpi dist
- permissionPreset resolution: permission-system/settings.js:16-28; DEFAULT full-access (config.js:4); presets full-access / workspace (auto-allows bash+edit!) / read-only (asks edit+bash) / ask (all).
- hasUI true in app-server -> ctx.ui.select 'Permission required: ...' -> approval-ui-context.js -> bridge.requestApproval -> wire: {"id":N,"method":"item/commandExecution/requestApproval","params":{threadId, turnId:"turn-approval"(literal), itemId:"approval-<tool>", reason, command, cwd:null, availableDecisions:[accept,acceptForSession,decline,cancel]}}; fileChange similar.
- Reply = JSON-RPC RESPONSE {"id":N,"result":{"decision":..., "reason"?}}; decline+reason is fed back to model as feedback; acceptForSession remembered per thread+kind+tool+exact command and persisted to permissions-approved.jsonl.
- No subscriber -> auto-decline; pending approvals replayed on thread/resume; cancelled on agent_end.
- Caveats: app-server argv only --listen/--ws-auth/--json-logs -> preset must be in settings.json (user's has none => full-access today). thread/start approvalPolicy is echo-only. omo launcher spawns app-server/host WITHOUT omo plugin (bare senpi); 'omo daemon' path uses plugin/daemon-launch-spec.json (native RPC, plugin loaded, socket <agentDir>/rpc/rpc.sock).
## Lead spot-verification (/tmp/zig-verify3.txt)
- launcher.js: earlyCommands includes app-server, host -> spawnSenpi(args,false) CONFIRMED
- config.js presets CONFIRMED verbatim; index.js hasUI branch CONFIRMED; approval-bridge.js readDecision(result.decision, else cancel) + readReason CONFIRMED; daemon-launch-spec.json CONFIRMED.
- REFUTES lane-omo-surface claim that approval reply is a '/responded' notification.

# verify-omo-app-server

Claim: omo app-server is drivable over stdio JSON-RPC by an external brain; posture is approval_policy=never / danger-full-access.

Env: macOS arm64, omo omo 5.0.0-0.beta.90 (engine: senpi 2026.9.24-3), session dir /var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/jarvis-verify-0kj9eop3/sessions

```
> initialize
{"id":1,"result":{"userAgent":"jarvis-verify/2026.9.24-3 (Darwin 27.0.0; arm64) senpi_app_server","codexHome":"/Users/janos/.omo/agent","platformFamily":"unix","platformOs":"macos"}}
> config/read
{"id":2,"result":{"config":{"model":"claude-opus-5-5","model_provider":"anthropic-subscription","approval_policy":"never","sandbox_mode":"danger-full-access","model_reasoning_effort":null},"origins":{"model":{"name":{"type":"user","file":"/Users/janos/.omo/agent/settings.json","profile":null},"version":"unversioned"},"model_provider":{"name":{"type":"user","file":"/Users/janos/.omo/agent/settings.json","profile":null},"version":"unversioned"}},"layers":null}}
> thread/start
{"method":"extension_event","params":{"type":"extension_event","name":"terminal_monitor_state","data":{"activeCount":0,"monitors":[]},"threadId":"01a0d744-9aca-739c-ae05-d6b9c92d6166"},"emittedAtMs":1790317993202}
{"method":"extension_event","params":{"type":"extension_event","name":"wake_source_state","data":{"source":"senpi-codemode","activeCount":0,"items":[]},"threadId":"01a0d744-9aca-739c-ae05-d6b9c92d6166"},"emittedAtMs":1790317993202}
{"id":3,"result":{"thread":{"id":"01a0d744-9aca-739c-ae05-d6b9c92d6166","sessionId":"01a0d744-9aca-739c-ae05-d6b9c92d6166","forkedFromId":null,"parentThreadId":null,"preview":"","ephemeral":false,"modelProvider":"chatgpt-subscription","createdAt":1790317993.202,"updatedAt":1790317993.202,"recencyAt":1790317993.202,"status":{"type":"idle"},"path":"/Users/janos/.omo/agent/sessions/--var-folders-h5-r1rlnqt13ylcw_zlpvgnbclc0000gn-T-jarvis-verify-0kj9eop3--/2026-09-25T06-33-12-651Z_01a0d744-9aca-739c-ae05-d6b9c92d6166.jsonl","cwd":"/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/jarvis-verify-0kj9
> fs/readFile (expect -32601)
{"method":"thread/started","params":{"thread":{"id":"01a0d744-9aca-739c-ae05-d6b9c92d6166","sessionId":"01a0d744-9aca-739c-ae05-d6b9c92d6166","forkedFromId":null,"parentThreadId":null,"preview":"","ephemeral":false,"modelProvider":"chatgpt-subscription","createdAt":1790317993.202,"updatedAt":1790317993.202,"recencyAt":1790317993.202,"status":{"type":"idle"},"path":"/Users/janos/.omo/agent/sessions/--var-folders-h5-r1rlnqt13ylcw_zlpvgnbclc0000gn-T-jarvis-verify-0kj9eop3--/2026-09-25T06-33-12-651Z_01a0d744-9aca-739c-ae05-d6b9c92d6166.jsonl","cwd":"/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T
{"id":4,"error":{"code":-32601,"message":"Method not found: fs/readFile"}}
```

stderr tail:
```
senpi app-server listening on stdio://
app-server stdio closed: SIGTERM

```

## Verdict
- CONFIRMED: external process drives omo app-server over stdio JSON-RPC (initialize, config/read, thread/start OK; fs/readFile -32601 as documented).
- CONFIRMED: posture approval_policy="never", sandbox_mode="danger-full-access" -> omo will NOT raise approvals by default; gating must live in the brain (zigmini) and/or omo permissionPreset (ask/workspace/read-only) per docs/security.md.
- PARTIAL: session storage override via PI_/SENPI_CODING_AGENT_SESSION_DIR env did NOT take effect; session JSONL landed in ~/.omo/agent/sessions/<encoded-cwd>/. For portability use --session-dir or SENPI_CODING_AGENT_DIR (agent dir) explicitly (to be re-verified).
- Cleanup: test session dir removed.

## Session-dir override probe (retry)
- --session-dir flag: IGNORED -> None | rc 2 | stderr: Error: Unexpected app-server argument: --session-dir
Usage: OmO app-server [--listen <stdio://|unix://|unix:///abs/path|ws://IP:PORT>] [--ws-auth <token-file|off>] [--json-logs]
       OmO app-server daemon <start|stop|status|restart> [--listen <stdio://|unix://|unix:///abs/path|ws://IP:PORT>]
- SENPI_CODING_AGENT_SESSION_DIR env: IGNORED -> /Users/janos/.omo/agent/sessions/--var-folders-h5-r1rlnqt13ylcw_zlpvgnbclc0000gn-T-jarvis-sd-1ucjuel5--/2026-09-25T06-34-00-662Z_01a0d745-5656-7a4e-9514-3b56894d9e7d.jsonl | rc -9 | stderr: senpi app-server listening on stdio://
app-server stdio closed: stdin ended
- OMO_CODING_AGENT_SESSION_DIR env: HONORED -> /var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/jarvis-sd-v17ci80l/sess/2026-09-25T06-34-25-747Z_01a0d745-b853-795c-a963-0a94a4480ae4.jsonl | rc -9 | stderr: senpi app-server listening on stdio://
app-server stdio closed: stdin ended

## Realtime lane probe
thread/realtime/start, thread/realtime/appendAudio -> {"3": {"code": -32601, "message": "Method not found: thread/realtime/start"}, "4": {"code": -32601, "message": "Method not found: thread/realtime/appendAudio"}}

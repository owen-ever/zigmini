# Repro: todo-6 card request answers 409 after merging todo 3

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1, HEAD 862a13889f6a7e78470c2ddc207e186360a9b4c4 (clean tree, no fix applied).

Command (heavy slot, clean env):
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test <wt>/test/contract/zz-w1fix-repro.inproc.ts`
Exit code 0 (1 pass). The scratch probe file was moved to the Trash after the run and is not part of the change.

What the probe did: it used the same fixture (`startAgentToolEngine` with `registered`), the same managed open as `managedOpen()` (fresh session with the agent context, then `bindOpen`), and the same turn as `callTool` (a `message.user` event, then `h.turn(..., "t06-input-N")`). It wrapped the fetch that agent-control uses and decoded the `x-zigmini-managed-call` proof of `/internal/agent-tools/request`.

Observed:
```
W1FIX_REPRO {"pushed":{"state":"applied","revision":0},"before":{"label":"w1fix-before","recordedMainInput":false,"turnClientInputId":"t06-input-1","nativeUserClientInputId":"t06-input-1","signedInputId":"t06-input-1","status":409,"body":{"error":"tool_request_origin_unknown"},"mainInputIdsInConv":[],"inputSeqOf":null,"messageSeq":1},"after":{"label":"w1fix-after","recordedMainInput":true,"turnClientInputId":"t06-input-2","nativeUserClientInputId":"t06-input-2","signedInputId":"t06-input-2","status":200,"body":{"state":"permission_pending","requestId":"5770df87-2ddc-4295-931c-e9c3da92aca2","decisionId":"edcda0a1-9ed9-4fdc-8237-175632898fb1"},"mainInputIdsInConv":["t06-input-2"],"inputSeqOf":2,"messageSeq":2}}
```

## Proven cause (confirmed by run and by code path)
1. The bridge signs the real native input id. `signedToolContext` (host/omo-bridge/agent-tool-request.ts:90) calls `callInputId` (:72), which reads the call's nearest user entry's `clientInputId`. The run shows `signedInputId = nativeUserClientInputId = "t06-input-1"`, which is the id `callTool` passed to `h.turn`.
2. The gateway refuses with `{"error":"tool_request_origin_unknown"}` and HTTP 409. src/hub.ts:4523-4524 calls `ledger.inputSeqOf(call.convId, call.inputId)` and throws on null; the 409 status comes from src/agent/tool-permissions.ts:148.
3. `inputSeqOf` (src/agent/tool-permissions.ts:941) maps an id only through (a) a `main.input` event with `origin = "user"` and that `input_id` in the conversation, (b) a root reply activation, or (c) a continuation id. The conversation held no `main.input` at all (`mainInputIdsInConv: []`), so it returned null.
4. Why the event is missing: `callTool` in test/contract/agent-tool-engine.contract.inproc.ts:56-63 records only half of the Hub's owner prompt. It appends `message.user` and sends the prompt straight to the engine. It skips the `main.input` the Hub records before the RPC write (src/hub.ts:2807-2813: origin user, input_ref.message_seq, session_path, input_id, wire_message, native_identity). Before todo 3 the bridge signed a synthetic id and the Hub did not check the origin, so the missing event went unnoticed.
5. Control in the same process: when the probe also recorded that `main.input` (shape as in todo 3's `ownerInput` helper, test/contract/agent-tool-origin.contract.inproc.ts:48-53), the same request answered 200 `permission_pending`, and `inputSeqOf` returned the message seq (2).

The orchestrator's hypothesis matches the proven cause. No product change is needed: todo 3's origin binding works as designed, and the fixture driver was missing the owner input.

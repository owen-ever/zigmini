# 294 J01 regression (attachment-flow J01-isolation / J01-traversal)

Cause (CONFIRMED by bisect): 57f363bf opens managed agent sessions `full-access` (`agentSessionPreset`, src/hub.ts).
The 293 J01 owner prompt was the native `external_directory` ask of the gateway preset (`read-only` in the test world),
which ran before the agent-control hook that hard-refuses file tools outside knowledge. Under `full-access` the native ask
is gone, the read is refused at once, and no `action.request` arrives (`inbox_event_timeout`). The confinement itself (no
bytes outside knowledge) still held. Not the attachment-engine in-process contamination family.

Bisect: integration copy with only `agentSessionPreset` returning the gateway preset -> J01-isolation, J01-traversal pass.

Fix: the Hub tells a managed session `zgw_tool_authority: "managed"` in its open context; the agent adapter
(host/omo-bridge/agent-control.ts) then asks the owner in the native form (`Permission required: external_directory`,
path named, only "Deny") before refusing a file tool outside knowledge. The call stays refused whatever the answer.
Legacy, main and work sessions unchanged. C6 kept: the session stays full-access; nothing runs without the agent authority.

Results (attachment-flow.contract.test.ts, heavy wrapper, env -i):

| tree | before fix | after fix |
| --- | --- | --- |
| integration 3d4e5d4d (scratch copy for after) | 7 pass, 2 fail (J01-isolation, J01-traversal: inbox_event_timeout) | 9 pass, 0 fail |
| unit 36c76c1a | 7 pass, 2 fail (same) | 9 pass, 0 fail |

Units (env -i): agent-control, agent-tool-production, agent-session, agent-tool-continuation-action, agent-tool-held,
agent-tool-aside-bind, profile-prompt: 159 pass, 0 fail. `tsc --noEmit`: 0 errors.
Contracts agent-control-native + agent-tool-aside-hold: 8 pass, 0 fail (run before the context-key refinement of the gate).

Mutation (test/mutation/agent-control.test.ts, fresh random seed): seed=1339202143 sample=42 killed=42 survived=0 excluded=0.
New watched regions: the managed external_directory gate (3 lines) and `outsideKnowledgePrompt`. New cases: 2 (1 guard = 50%).
The stale anchor `const reminder = remind === kstDate(` (changed by 294 C1, run failed with mutation_anchor_missing before
this fix) now reads `const reminder = writes && remind === kstDate(`.

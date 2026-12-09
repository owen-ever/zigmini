# D-1 runs (H)

Same env and engine clone as ../H.md (heavy slot, foreground, df >= 15 GiB, lowest 31 GiB). Local fixtures only; Cursor was never contacted and no
Cursor server tool was called (the engine fixture lane is a local stream on api cursor-agent).

## Fail-first (same inputs before and after)

| check | before D-1 | after D-1 | log |
|---|---|---|---|
| unit test/unit/agent-model-lanes.test.ts + agent-isolation-t09.test.ts | 18 pass, 2 fail: "T09 D-1 ..." (rule(provider cursor) = null, an agent could save it) and "T09 E2 external agent lanes ..." (engine accepted cursor-agent) | part of 230/230 below | logs/unit-red.log |
| real engine (omo-ai/bin/omo.js --mode rpc), fixture model api cursor-agent; ungoverned set_model, then the gateway policy, then prompt and a switch | governed prompt sent (cursorStreams 1), governed switch success | prompt refused agent_model_lane_unsupported (cursorStreams 0), switch refused, one-shot and resident alike | logs/probe-d1red.log, probe-d1green-off.log, probe-d1green-auto.log; probe-d1red-off.json, probe-d1green-*.json |

(An earlier red probe run is not evidence: the cursor-agent variable did not reach the engine child, so it tested cursor-cli-oauth; fixed and re-run.)

## After D-1 (final code)

| check | command | result | log |
|---|---|---|---|
| gateway lane, web, API, session unit | bun test test/unit/agent-model-lanes.test.ts test/unit/agent-isolation-t09.test.ts test/unit/agent-web.test.ts test/unit/agent-api.test.ts test/unit/agent-session.test.ts | 230 pass, 0 fail | logs/unit-green.log |
| engine lane switch, real process | probe ZV4_ORDER=cursor, ZV4_CURSOR_API=cursor-agent, resume off and auto | refused both; processes left 0 | logs/probe-d1green-*.log |
| typecheck | bunx tsc --noEmit | exit 0 | logs/tsc.log |

Covered by the new guard "T09 D-1 ...": POST, PUT and defaults PUT refused 400 agent_model_lane_unsupported with the stored record and defaults
unchanged; a stored cursor agent is refused before open_session with the error event; main keeps a cursor model; the web editor shows the stored
pair as unavailable (with and without the server's agentUnavailable mark) and offers only other models. "keeps other agent lanes" still passes
for provider-a, devin and anthropic-subscription (cursor removed from that allowed list by this decision).

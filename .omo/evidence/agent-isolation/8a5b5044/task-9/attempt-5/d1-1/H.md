# D1-1 runs (H)

Clean env (env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG; AGENT_TOOL_ENGINE_SOURCE and ZGW_CONTRACT_ENGINE_CACHE on an owned APFS clone of the
E2 root, 91/91 hashes, shared root 91/91 and ZIGMINI-MODIFIED.md e2d89492... unchanged), heavy slot in the foreground, `df -k ~` before each heavy
command (paused while below 15 GiB: only light no-engine unit runs then; resumed at 21.9-33 GiB). Local fixtures only: the gateway's real Hub and
AgentApi over the RPC engine double (test/fixtures/agent-session.ts); Cursor was never contacted.

## Fail-first, identical inputs (user provider relay-a on api cursor-agent; relay-b devin-agent, relay-c claude-sdk-oauth, relay-d openai-completions)

Probe: scripts/d11-probe.test.ts (records each point's outcome; logs/probe-before.log on the pre-D1-1 gateway, logs/probe-after.log on D1-1).

| point | before D1-1 | after D1-1 |
|---|---|---|
| model list (agentUnavailable) | {"relay-a":"agent_model_lane_unsupported","relay-b":"available","relay-c":"available","relay-d":"available"} | {"relay-a":"agent_model_lane_unsupported","relay-b":"available","relay-c":"available","relay-d":"available"} |
| save new / edit / defaults | 201, 200, 200 | 400:agent_model_lane_unsupported, 400:agent_model_lane_unsupported, 400:agent_model_lane_unsupported |
| preview | valid | invalid:agent_model_lane_unsupported |
| stored agent start | opened(1) | refused:agent_model_lane_unsupported |
| other user lanes (save/start) | {"relay-b":"201/relay-b","relay-c":"201/relay-c","relay-d":"201/relay-d"} | {"relay-b":"201/relay-b","relay-c":"201/relay-c","relay-d":"201/relay-d"} |
| global switch (main, open agent before/after) | {"main":"relay-a","openAgentBefore":"provider-a","openAgentAfter":"relay-a"} | {"main":"relay-a","openAgentBefore":"provider-a","openAgentAfter":"provider-a"} |
| agent header switch | refused:agent_model_lane_unsupported | refused:agent_model_lane_unsupported |
| agent follow global | accepted | refused:agent_model_lane_unsupported |
| new agent following global, en | "opened(1) on relay-a" null | "refused:agent_model_lane_unsupported" "relay-a/relay-model: This model runs its own tools outside the gateway's permission checks. Choose another model for this agent. The saved model has not been changed." |
| new agent following global, ko | "opened(1) on relay-a" null | "refused:agent_model_lane_unsupported" "relay-a/relay-model: 이 모델은 게이트웨이의 권한 검사를 거치지 않고 자체 도구를 실행합니다. 이 에이전트에 다른 모델을 선택해 주세요. 저장된 모델은 변경하지 않았습니다." |

Unit fail-first: a scratch APFS copy of the worktree with the D1-1 source edits reversed (D-1 state) and the final D1-1 guards: 217 pass, 5 fail =
exactly the five D1-1 guards (logs/unit-red-full.log). The worktree: 222/222 (logs/unit-green.log; agent-model-lanes, agent-api, agent-session, agent-web).

## Gates (final code)

| check | command | result | log |
|---|---|---|---|
| unit, whole suite | bun scripts/test-split.ts unit | 5696 pass, 1 fail = engine-boundary listing only the inherited host/omo-bridge/agent-execution.ts; alone files all pass. Ran after the last source edit (later edits were test-only and are covered by the row above) | logs/unit-suite.log |
| real-gateway contracts on the changed Hub path | bun test test/contract/session-controls.contract.test.ts test/contract/agent-session.contract.test.ts test/contract/thinking-scope.contract.test.ts | 23/23 | logs/contracts.log |
| typecheck | bunx tsc --noEmit | exit 0 (after the last edit) | logs/tsc.log |

Not changed by D1-1, not re-run: the engine patch and manifest (t09 dispatch.js 59fbb9a2.../083fdd3e..., D-1), Android (D1-2: no agent model screen).

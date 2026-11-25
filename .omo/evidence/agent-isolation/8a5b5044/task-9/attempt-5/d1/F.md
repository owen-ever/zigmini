# D-1: Cursor API lane blocked for registered agents (operator scope, main command_seq 97, decision 63b4cf3f)

Separate from the todo-9 attempt-5 narrow fix (../F.md). Same worktree, HEAD e80fe5afaf07eb0c25cb898c613335dfc2cc2e2b, uncommitted.

## Why (confirmed by code reading of the E2 engine)

The Cursor API lane is api `cursor-agent`, provider `cursor` (@earendil-works/pi-ai dist/providers/cursor.js:39-40). Cursor's server resolves
`connect_scm` (dist/api/cursor-agent.js:2953-2975 start, 3087-3104 result) and `update_todos` / `read_todos` (:3017) itself and stamps
them resolved, so the agent loop never runs them locally and no gateway check sees them. Attempt 2 blocked the Cursor CLI lane for the same
reason (operator decision A, command_seq 67); D-1 extends that one rule.

## Change: one shared lane rule, extended (no parallel path)

- src/agent/model-lanes.ts `agentModelLaneError`: refuses provider `cursor-cli-oauth` or `cursor`, or api `cursor-cli-oauth` or `cursor-agent`
  (an alias provider on either API counts). Every existing caller uses it unchanged: definition POST/PUT and defaults PUT (src/agent/api.ts:152,
  407, 431, 488), model options and selection for agent conversations (src/hub.ts:590, 1323, 1343-1370), and session start for a stored agent
  (src/hub.ts:3919: error event `agent_model_lane_unsupported` and no native open).
- web/agent-model-lanes.js `agentModelLaneError`: the same ids; the web editor shows the stored pair as unavailable and offers only checkable
  models (web/agents.js:742-777), with the existing `agents.model.unavailableHelp` / `agents.model.unavailable` labels in both dictionaries
  (web/i18n/agents.js:43-44, 171-172). The comment that called the Cursor API lane host-run is corrected.
- Engine: host/omo-check/patches/omo-5.1.79-agent-isolation-t09.patch `assertAgentProviderModel` (dispatch.js, used by `_setModel` and the
  last provider check): a governed session refuses a switch to, or a send on, provider `cursor` / api `cursor-agent` with
  `agent_model_lane_unsupported` (turn-retry suppression prefix as before). Ungoverned main/work are unchanged. Same line count; the hunk header is unchanged.
- The rule is written as explicit comparisons (as the Cursor CLI rule was) so the mutation operators reach every id; a Set literal gave no mutants.
- Stored records are never rewritten (refusals return before any write).
- Android: not changed. The app shows no agent definition or its stored model (it lists only tool permissions, Gateway.kt:288-297); its model
  list comes from the server, which already filters agent conversations with this rule (hub.ts:1323). Attempt 2 did not change Android for the
  Cursor CLI lane either, so the existing pattern does not require it and `./android/build.sh test` was not run.

Manifest: test/fixtures/agent-isolation-candidate.manifest.json, only dispatch.js patchedSha256 changed,
re-derived by src/engine/apply-patch.ts t02,t03,t05,t07,t08,t09 (5,2,5,8,7,22 = 40 files, 0 mismatches, 0 unlisted).
Final t09 patch sha256 59fbb9a2052c94752e973fd5484721b2cee62f860aac3d46ad3e79d5353ce1e0; final candidate manifest sha256 083fdd3edb88a2be1774e300718dc1139a5ac163215154fdcc636e3ed3591958. compat.json and the shipped manifest unchanged.

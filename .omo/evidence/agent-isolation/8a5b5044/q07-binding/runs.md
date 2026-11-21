# Steps 3-5: change, fail-first, runs, mutation

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-q07, branch feat/agent-isolation-8a5b5044-q07, HEAD 5968833b (uncommitted change).
Every heavy command ran as `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <kind> -- <cmd>`,
foreground, after `df -k ~` (lowest free space seen: 88850616 KiB, about 84.7 GiB). Logs keep the exact command and exit code in their header.

## Change (test/unit/agent-collaboration-tool-permission.guards.ts only)

- Fixture: the target agent is a real definition (`AgentFileStore.create`), not the bare string "agent", so the Hub can open its session for an
  owner message. Every other guard keeps its assertions; `w.agentId` replaces the literal in Q07-T8/T11 bindings. Q07-T9 is unchanged.
- `signedRequest` takes the signed native input id (`inputId`, default: an id the gateway never recorded, as before).
- Q07-T11 (no owner input): the owner call now expects 409 `{ error: "tool_request_origin_unknown" }` and no card (`agent_tool_requests` count 0).
  The collaboration card part is unchanged.
- Q07-T8 (owner card 200): after the collaboration part, the execution settles, a fake engine is attached, and the owner writes through the
  production path `Hub.sendText` (message.user, then `main.input` origin user with `input_id`). The owner call is signed with that recorded
  input id and expects 200 `permission_pending`, no collaboration link, and `origin_kind = user`, `origin_input_seq = <owner message seq>`,
  `origin_client_input_id = <recorded input id>`.
- Case count unchanged (12 guards); each still asserts a concrete status and body; no skips.
- No consumer code changed (consumers.md: none).

## Fail-first and binding proof

| run | code | result | log |
|---|---|---|---|
| old assertions, current code | 5968833b | T11 fail `409 !== 400` (:277), T8 fail `409 !== 200` (:326) | fail-first-old-assertions.log |
| new assertions, current code | 5968833b + change | T11 pass, T8 pass | guards-full-current-code.log (12/12) |
| new assertions, scratch revert of a3f9d8b2's hub.ts origin lines | revert-a3f9d8b2-origin.diff | T11 fail `400 !== 409` (:282); T8 fail on origin row deep-equal (:347, no `origin_client_input_id`) | revert-a3f9d8b2-new-assertions.log |

The scratch revert was a copy of src/ and host/omo-bridge/ in a temp folder (`COLLAB_TOOL_SOURCE`), since trashed; the worktree's src was never edited.

## Call-path runs (current code + change)

Files found with `git grep -l -E "AgentToolInternalApi|tool_request_origin_unknown|tool_request_invalid|inputSeqOf" -- test`, mapped to their runners.

| command | result | log |
|---|---|---|
| `bun test` unit: agent-collaboration-tool-permission, agent-isolation-t03, agent-tool-edit, agent-tool-migration, agent-tool-permissions, agent-tool-request, agent-tool-production, agent-tool-resume, agent-tool-names, agent-tool-web, agent-tool-client-origin | 273 pass, 0 fail (11 files) | run-unit-call-path.log |
| `bun test test/contract/agent-tool-engine.contract.test.ts` (runs agent-tool-engine.contract.inproc) | exit 0; 22 + 9 + 2 pass | run-contract-agent-tool-engine.log |
| `bun test test/contract/agent-tool-resume.contract.test.ts` (runs agent-tool-origin.contract.inproc) | exit 0; 6 + 8 + 2 pass | run-contract-agent-tool-resume.log |
| `bun test test/contract/agent-tool-aside-hold.contract.test.ts` | exit 0; 5 pass | run-contract-agent-tool-aside-hold.log |
| `bun test test/contract/agent-collaboration-tool-permission.contract.test.ts` | exit 0; 3 pass | run-contract-agent-collaboration-tool-permission.log |
| `bunx tsc --noEmit` | exit 0 | run-tsc.log |

Contract runs used `AGENT_TOOL_ENGINE_SOURCE=~/.zigmini/omo/5.1.51-zgw.8`. No test needed the 5.1.79 engine. The first tsc attempt failed with
TS2688 (no `bun` types) because the worktree had no node_modules; `bun install --frozen-lockfile` (node_modules is gitignored) fixed that, and
the tsc run above is the rerun.

## Mutation (step 5)

The guard file is the sentinel module of test/mutation/agent-collaboration-tool-permission.test.ts.
`bun run heavy mutation -- bun scripts/mutation-run.ts agent-collaboration-tool-permission`, fresh random seed (no ZGW_MUTATION_SEED):
seed 2400947646, sampled 6 of 15 (route-needs-owner-message-for-collaboration, decisions-never-reports-answer, hub-ignores-tool-answers,
store-trusts-signed-activation, check-accepts-native-permission, hub-dispatches-before-settle), all killed, survivors [], control 1371 ms,
watchers 5/14 new cases. Log: mutation.log.

## Notes

- Q07-T8 now prints two console lines that did not appear before the change (fail-first-old-assertions.log has neither): once the Hub is
  marked ready it tries to dispatch the queued request to the fixture's "other-agent", which has no definition
  (`collaboration dispatch failed (other): agent_definition_invalid`), and the fake engine answers `{}` to the startup-warnings request
  (`agent startup warnings failed (target): invalid warnings response`). Neither is asserted on and neither changes the outcome.

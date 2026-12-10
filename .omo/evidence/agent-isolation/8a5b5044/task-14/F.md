# Task 14 F (failure): QA-T14-F

Setup, engine and command: as in H.md (same test file, same worlds). World B (`auto`) is a second engine host whose omo config sets `task.default_execution_mode: "process"`.

## Root cause (confirmed)

- Confirmed by run (logs/fail-first-contract-final.log, candidate without t14) and by code path: a native child the engine opens for a task of a managed agent session gets a new session manager (omo-task.js `LH.startStaged` at 579914 `SessionManager.create(..., { spawnedBy })`, `LH.resume` at 582389 `SessionManager.open`) and a new AgentSession (`DH` at 578251). Every authority of the agent is keyed by the parent's session manager (permission-system/dispatch.js `externalAuthorities`, `requiredAuthorities`, `restrictedExecutors`, terminal owners; the knowledge-folder rules of agent-control are a filesystem policy of the parent's runtime only, and the t05 skill manifest is bound by session id). The child's manager has none of them, so the child ran as an ordinary session: no grant check, no restricted executor, no knowledge-folder rule, any model.
- Confirmed by run: an out-of-process child (category worker in `process` mode, `JJ` host-session open at 653600) opened on another engine host with no authority at all (2 more host processes, one model turn).
- Confirmed by code path: `load_skills` of a task prepends skill bodies to the child's prompt (`P6` at 950118) without the parent's applied manifest.

## Cases

| Case | Crosswalk | Before (no t14) | After |
|---|---|---|---|
| QA-T14-F revoke: parent revoke after spawn, then resume | T033/T034, B-A08, G21 | child's `bash` ran `/bin/pwd` in the knowledge folder (unrestricted host shell, no `zgw.agent_exec` release) | child's command ran in the parent's restricted executor (`CHILD_DONE:<world>/tmp/zgw-agent-exec-...`, exactly one `zgw.agent_exec` released frame, subscribed before the spawn); after the owner revoked `bash` and the Hub pushed the policy, the resumed child's call answered `agent_tool_denied: agent_child_no_grant:no_grant`, no echo output, restricted launches unchanged (1 -> 1) |
| QA-T14-F model pin mismatch | bug 325 | child sent 2 requests to `openai/fixture-other` and returned its result | refused before any send: `senpi:no-turn-retry:agent_child_model_outside_parent:openai/fixture-other`; requests to fixture-other 0 |
| QA-T14-F session rotation (host restart, parent reopened and bound again with a new incarnation) | RR-08, E12 | resumed child's `bash` ran (`CHILD_DONE:t14-f-rotated`) | resumed child (core bash after the revival) refused `agent_child_no_grant:no_grant`, launches 0; its `read` of a knowledge file still runs (today's ceiling, not none) |
| QA-T14-F child preparation failure (out-of-process child) | T033, C07 | process child ran (host processes 1 -> 3, model turns 1) | refused before any session opens: `agent_child_process_refused: ...`; host processes 1 -> 1, model turns 0 |

Owned resources after each case: the host keeps no extra process (process count by the engine root unchanged in the process case; `processesLeft` 0 at teardown); both world roots moved to the Trash (`T14_CONTRACT_CLEANUP`).

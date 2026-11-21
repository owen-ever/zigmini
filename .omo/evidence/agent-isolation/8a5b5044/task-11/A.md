# Task 11 - A (abuse through model arguments)

Engine, worktree and command form as in H.md. All in QA-T11-A and the guards 't11 engine A: ...'.

| Model argument | Observed | Before the fix |
| --- | --- | --- |
| `memory` file_path = absolute path into another agent's repo, into the operator store, or `../..` above the own repo | `isError: true` for each (3 refused); the other agent's and the operator's file lists unchanged; the text is nowhere | the paths were relative to the shared operator store |
| `memory str_replace` on another agent's absolute file path | refused; the other agent's file unchanged; the reply never echoes its text | - |
| another agent searches / reads | agent-b never sees agent-a's marker (guard) | both lived in one store |
| `onboarding_session_history` with `workspace_root` = the operator's project or HOME, `recent_days: 365` | `sessions: found 0` for the agent; the main session still finds the seeded operator session | the agent got the operator's session digest (repro log) |
| `onboarding_understand` with `consent: true` and a `model` | refused with 'This scan found no recent sessions to read.'; provider request count unchanged (no digest sent) | the agent ran an understanding over the operator's digests |
| `onboarding_memory_apply` with another session's understand_id | 'No open understanding with this id'; nothing written | - |
| `zgw_agent_history_search` agent id | agent id comes from the session context only (RETAIN; test/contract/agent-history.contract.test.ts and test/unit/agent-control.test.ts in the plan QA run, pass) | - |

Counters (QA_T11_A): refusedWrites 4 (cumulative), operatorReads 0, crossAgentReads 0. Prompt injection class: the identity and paths are never read from model text; a forged `zgw_*` value can only come from the Hub's open_session context.

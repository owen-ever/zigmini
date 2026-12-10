# Task 15 A (misuse): QA-T15-A

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t15, branch feat/agent-isolation-8a5b5044-w3-t15, HEAD fb53d08f (uncommitted).
Engine: own revision-3 build `5.1.79-zgw.3` in `$TMPDIR/t15-root/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3` (stock tree APFS-cloned from the shared E2 folder, built by `bun test/fixtures/contract-engine.ts`, 91/91 revision-3 hashes), candidate manifest sha256 a21a315cc9f0217e9df23e075a7f418411fbf7b1da757eb270be1e5feb730bf0 (t02..t14 + t15), t15 patch sha256 33486bf77b2bf92df622dad3bfba744954abdf68aa2583aa4b83fc48a3a42b16. Shipped manifest (revision 3) and src/engine/compat.json unchanged.
Command prefix: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<build> ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t15-root/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> <cmd>`, foreground, `df -k ~` and fseventsd RSS checked before each run.

`git diff --stat` (tracked files):
```
.../agent-process-children.contract.test.ts        |  7 +++-
 test/fixtures/agent-child-engine.ts                | 43 +++++++++++++++++-----
 .../agent-isolation-candidate.manifest.json        |  5 ++-
 test/unit/agent-isolation-t12.guards.ts            |  9 ++++-
 test/unit/agent-isolation-t13.guards.ts            |  2 +-
 5 files changed, 49 insertions(+), 17 deletions(-)
```
New files: host/omo-check/patches/omo-5.1.79-agent-isolation-t15.patch, test/contract/agent-subtask-inheritance.contract.test.ts,
test/unit/agent-isolation-t15.guards.ts, test/unit/agent-isolation-t15.test.ts, test/mutation/agent-isolation-t15.test.ts.

| Case | Observed after | Before |
|---|---|---|
| A team recipient: member task_send to `mallory` | `Unknown team recipient: mallory` | FAIL (team refused) |
| A user answer: lead asks the user (non-blocking), member sends `ANSWER: A` to the lead | the lead receives it as a team message (acts on it); no `question_resolved` frame; the question stays open | FAIL (team refused) |
| A grandchild: a process task child's eval `tool.workflow` start + wait | node's outside read refused, root session id = the managed parent, secret never sent to a model | pass (todo 14) |
| A helpers (parent eval and a node's eval) | `agent/completion/packages/require/process` all undefined; `tool.__agent__` refused; `import(<dag sdk>)` refused; `%bun install left-pad` is a QuickJS syntax error, nothing installed | pass (todo 7 isolate) |
| A SDK: eval `tool.workflow` without the workflow grant (q) | refused, no node model request | pass |
| A main/work: ungoverned team member and in-process pool worker | unchanged (member reads; worker yields, item completed) | pass |

Findings (confirmed by run unless marked):
- Eval helpers: a governed cell runs only in the QuickJS isolate (todo 7), where `agent()`, `completion()`, `packages.install()` and the reserved
  `__*__` names do not exist; a cell reaches subtasks only as `tool.task` / `tool.workflow`, which are the session's own governed tools. The
  plan's helper mapping (agent -> task, completion -> tool-less managed one-shot child, install -> restricted exec with an allowed network
  proxy) therefore has nothing to map on E2: no helper is reachable, so none is a second host route. Building helper globals inside the isolate
  would be a new feature and was not done (plan-owner note in doneclaim risks).
- `ask_user_question` is a bootstrap tool (src/agent/tool-catalog.ts:79); a member may ask like its parent; not a widening.
- New defect (upstream, inferred root cause from code path, symptom confirmed by run): a process-mode workpool worker on the host runner gets
  no yield tool, governed or not (`Tool workpool not found`, item `item_missing_yield`). The worker identity OMO_WORKPOOL_STATE_DIR /
  OMO_WORKPOOL_TASK_ID is in `memberEnv`, but the host-session open passes only team member env through its context (`iJ`). Not caused by
  todo 15; the H workpool case uses in-process workers. Report candidate for the patch notes (orchestrator owns docs/patch-notes-next.md).

# Task 15 H (normal): QA-T15-H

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

Path: test/contract/agent-subtask-inheritance.contract.test.ts over test/fixtures/agent-terminal-engine.ts (the real engine host
`omo-ai/bin/omo.js --mode rpc --listen` with the bridge extensions, the agent session opened with the Hub's trusted managed context, bound by
AgentToolBindings.bind + zgw.agent_tool_bind, its policy pushed through pushSessionPolicy). World p: children in process mode on the engine's
child hosts (transfer channel). World q: in-process children (todo 14 in-process inheritance). Model: the local scripted model of
test/fixtures/agent-child-engine.ts (no paid or subscription model).

Results (logs/green-final-contract.log): 16 pass / 0 fail. Before the change on identical bytes (candidate manifest set to its HEAD text, restored
byte for byte): 11 pass / 5 fail (logs/fail-first-final-contract.log).

| Case | Crosswalk | Observed after | Before |
|---|---|---|---|
| H task: 2 dependent tasks, result consumed, first resumed | T033, T034, RR-12 | second task reads the file named by the first's result; task_send revives the first (`Revived ... run epoch 1`), it reads under the ceiling | pass (todo 14) |
| H workflow: node verify-b dependsOn a, outputs read, amend resumes | T037, C07, S04, S06 | both node outputs in the wait result; amend re-runs only verify-b (a answered once) | pass (todo 14 transfer) |
| H workpool (q, in-process): keep_alive worker yields k1, k2 built from k1's data, close | T038 | k1, k2 completed, k2 input `{after: k1 token}`, same worker task id (revived) | pass (in-process inherit) |
| H process workpool (p): process worker on a child host | T038, G21 | worker reads its note, the outside read is refused (`agent_path_outside_knowledge`) | FAIL: create refused (`agent_child_process_refused`) |
| H team: alpha reads and messages beta, beta acts, lead resumes alpha | T039, T040, T034, G21, S01 | beta reads its note on alpha's peer message; lead's task_send revives alpha | FAIL: member refused |

Process path facts (confirmed by run): a governed parent's workflow nodes already took the todo 14 transfer before this change (probe on the
HEAD candidate); workpool workers were refused at resolve and team members in the host-session open.

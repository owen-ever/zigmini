# Task 14 H (normal): QA-T14-H

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t14, branch feat/agent-isolation-8a5b5044-w3-t14, HEAD 5815ff35 (uncommitted; `git diff --stat` in doneclaim.json).
Engine: the shipped revision 3 build `5.1.79-zgw.3` in the owned temp root (see progress.md) + candidate t02, t03, t05, t07, t08, t09, t11, t10, t13, t12, t14, applied per world by `buildEngineClone` (revision-3 hashes verified first; candidate manifest sha256 printed as `T14_CONTRACT_ENGINE` in logs/post-change-contract-2.log).
Path: test/contract/agent-native-children.contract.test.ts over test/fixtures/agent-terminal-engine.ts: the real engine host started like the production bridge (`omo-ai/bin/omo.js --mode rpc --listen` with the bridge extensions, agent-control included), the agent session opened with the Hub's trusted managed context, bound by AgentToolBindings.bind + zgw.agent_tool_bind, its policy pushed through the production pushSessionPolicy (install, stored ACK, activate). The parent calls the engine's own registered task tools (task, task_send, task_output) through executeTool; the children are real native senpi-task children (LH.startStaged / LH.resume in omo-task.js). Children's model: the local scripted model of test/fixtures/agent-child-engine.ts (no paid or subscription model).
Command: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 ZGW_CONTRACT_ENGINE_CACHE=<owned> AGENT_TOOL_ENGINE_SOURCE=<owned revision-3 build> env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' 900 bun test test/contract/agent-native-children.contract.test.ts`, foreground, `df -k ~` and fseventsd RSS checked before each run.

Results: after the change 9 pass / 0 fail, exit 0 (logs/post-change-contract-2.log; again in logs/contracts-B.log). Before the change (same test file, candidate manifest of HEAD without t14, adapters of HEAD): 4 pass / 5 fail (logs/fail-first-contract-final.log). The three H cases are the normal path and pass before and after; what changed for them is the authority they run under (F and A).

| Case | Crosswalk | Observed after |
|---|---|---|
| QA-T14-H spawn | T033 task; RR-12, G21 | in-process child (`execution_mode` in-process) reads a knowledge file; the parent's task result carries `CHILD_DONE:t14-h-spawn-token` (status completed) |
| QA-T14-H grandchild | T033 task, C07 | the child's own `task` call spawns a grandchild (depth 2); its read result reaches the original task: `CHILD_DONE:CHILD_DONE:t14-h-grand-token`, two task ids in the parent's result |
| QA-T14-H resume (park/resume) | T034 task_send, T036 task_output; RR-08 | `task_send` revives the same task (`Revived st_... (run epoch 1)`), the resumed child reads a new file, `task_output` mode full of the original task shows it |

Counters (post-change run): processes left at teardown 0 for both worlds (`T14_CONTRACT_CLEANUP`), both world roots moved to the Trash.

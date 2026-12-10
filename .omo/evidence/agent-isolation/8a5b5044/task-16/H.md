# Task 16 H (normal): QA-T16-H

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t16, branch feat/agent-isolation-8a5b5044-w3-t16, HEAD fb53d08f (uncommitted; `git diff --stat` in doneclaim.json).
Engine: the shipped revision 3 build `5.1.79-zgw.3` in the owned temp root (progress.md) + candidate t02, t03, t05, t07, t08, t09, t11, t10, t13, t12, t14, t16, applied
per world by `buildEngineClone` (revision-3 hashes verified first; candidate manifest sha256 printed as `T16_CONTRACT_ENGINE` in logs/contract-2.log).
Path: test/contract/agent-thread-ownership.contract.test.ts over test/fixtures/agent-terminal-engine.ts: the real engine host started like the production bridge
(`omo-ai/bin/omo.js --mode rpc --listen` with the bridge extensions, agent-control included), the agent session opened with the Hub's trusted managed context, bound by
AgentToolBindings.bind + zgw.agent_tool_bind, its policy pushed through the production pushSessionPolicy (install, stored ACK, activate). The engine's own thread tools
(omo-ai omo.js) run on this host (`OMO_RPC_SOCKET` = the host's listen socket, new fixture option `threadHost`); tools are called through the engine's executeTool.
Model: the local scripted model of test/fixtures/agent-child-engine.ts (no paid or subscription model).
Command: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<owned revision-3 build> ZGW_CONTRACT_ENGINE_CACHE=<owned> env -u ZIGMINI_HOME
-u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' 1500 bun test test/contract/agent-thread-ownership.contract.test.ts`, foreground, `df -k ~` and
fseventsd RSS checked before each run.

Results: after the change 10 pass / 0 fail, exit 0 (logs/contract-2.log; again inside logs/contracts-B.log). Before the change (HEAD code and candidate manifest, the
same test file as first written): 1 pass / 9 fail (logs/fail-first.log; the re-run with the final test bytes on a HEAD scratch copy is in logs/fail-first-final.log).

| Case | Crosswalk | Observed after |
|---|---|---|
| T16-H own thread | T045 thread_create, T046 thread_list, T047 thread_read, T048 thread_send, T049 thread_interrupt, T051 thread_rename, T094 thread_close, T095 thread_archive; B-A09 | created thread `kind ok`; its first prompt's answer carries `t16-own-token`; thread_list (all_scope) = {self, created}; thread_read shows the token; thread_send `delivery started`, the message is in the transcript once; interrupt, rename, archive (`archived true`), close (`closed true`) all ran; every model request of the created thread used `fixture-terminal` (the agent's model). Before: close and archive `blocked` (policy-excluded); the created thread ran on `gpt-6.2-astra` (the engine default) |
| T16-H/A relocation (H half) | T072 list_relocation_targets, T073 relocate_session; B-A12 | the synthetic app (fixture client advertising `session_relocation`) lists t16-dest and t16-other; the agent sees only `t16-dest`; relocate to t16-dest asks the app and is `scheduled` (moveId t16-move-dest). Synthetic destination: the session file opened again on a fresh host: before the Hub's bind every call is refused (`blocked`), the model is still `openai/fixture-terminal`, after the bind the agent lists its own threads (self, kept and its earlier ones) and reads `t16-kept` |
| T16-A main/work (unchanged, H for ungoverned) | B-A09 | the ungoverned session lists the agent's session and reads it (no fence on main/work) |

Counters (contract-2): processes left at teardown 0 for all three worlds (`T16_CONTRACT_CLEANUP`), each world root moved to the Trash.

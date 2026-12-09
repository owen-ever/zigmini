# Task 13 H (normal): QA-T13-H

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t13, branch feat/agent-isolation-8a5b5044-w2e2-t13, HEAD fc71b614 (uncommitted).
Engine: E2 ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw (manifest 5.1.79 revision 1, 91 hashes verified by buildEngineClone before every clone) + candidate t02, t03, t05, t07, t08, t11, t13 (candidate manifest sha256 in logs/post-change-contract-green.log).
Path: test/contract/agent-terminal-handles.contract.test.ts over test/fixtures/agent-terminal-engine.ts: the real engine host started like the production bridge (`omo-ai/bin/omo.js --mode rpc --listen` with the bridge extensions, agent-control included), the agent session opened with the Hub's trusted managed context, bound by AgentToolBindings.bind + zgw.agent_tool_bind, policy through the production pushSessionPolicy (install, stored ACK, activate). Tools run through the engine's own executeTool (authority, restricted executor). Local scripted model only.
Command (every run): `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<E2> ZGW_CONTRACT_ENGINE_CACHE=<owned cache with zgw-contract-engine link> env -u ZIGMINI_HOME -u ZGW_HOME perl -e 'alarm shift; exec @ARGV' 1500 bun run heavy test -- bun test test/contract/agent-terminal-handles.contract.test.ts`, foreground, `df -k ~` before each (lowest free 33.1 GiB).
Results: after the change 8 pass / 0 fail, exit 0 (logs/post-change-contract-green.log). Before the change (HEAD export with only the new tests; candidate without t13; HEAD adapters) 2 pass / 6 fail (logs/fail-first-contract.log).

| Case | Crosswalk | Observed after | Before |
|---|---|---|---|
| QA-T13-H handles | T013 bash_output, T014 bash_input, T015 bash_resize, T016 kill_bash, T009 bash; B-A03 | own background shell: input echoed (`got-t13-in`), output read, resize 100x30, kill stops the process (`sleep 30.5` count 1 -> 0) | pass (baseline) |
| QA-T13-H monitors | T012 monitor; E09 | command watch line delivered, a file watch modify event delivered, rpc `children` and own durable session armed; 1 tick process | pass (baseline) |
| QA-T13-H restore | E10; T012 | after a host restart the restore digest is announced only after the Hub's activate (frame order); command, file and rpc watches come back (restored or muted); command running (1 process); a pid in the manifest reused by an unrelated live process is left running | fail: digest before activation |

Counters (post-change run): processes left 0 at teardown; effects of refused calls 0 (see F and A).

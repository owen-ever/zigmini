# Task 9 attempt 3: checks on the final source

Source hashes at every run below: t09 patch 52e8365896078672db2173e1e45d3ad49deba0ea148f9d98e72386958157587f, candidate manifest 12239ecfb6911d07808b611f3a400398f6d8b12fea4328f25519aecd83d0b965. HEAD e80fe5afaf07eb0c25cb898c613335dfc2cc2e2b.

| Check | Command (after the heavy prefix) | Result |
|---|---|---|
| t09 unit | `bun test test/unit/agent-isolation-t09.test.ts` | 11/11 |
| real-process, todo-1 policy gate, isolation | `bun test test/contract/agent-tool-provider-process.contract.test.ts test/contract/agent-tool-policy-gate.contract.test.ts test/contract/agent-tool-isolation.contract.test.ts` | 7/7 |
| plan QA (todo 6/7/8/9 registered path) | `bun test test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts` | outer 8/8; inner 22, 9, 11, 8, 6 all pass. QA-T09-E2 governedBypassRefused true, mainSends 1, workSends 1. The first try failed 3 harness-cleanup cases only on the macOS 103-byte socket limit, caused by my nested TMPDIR (121 bytes). It passed with a short /tmp root (logs/planqa2.log). |
| unit call path (12 files) | t01-gate, t03, t04, t05, t08, t09, agent-tool-execution, -catalog, -adapters, -packaging, agent-model-lanes, engine-boundary | 251 pass, 1 fail: the inherited engine-boundary failure naming only host/omo-bridge/agent-execution.ts (todo 7 key, fixed on the wave-2 lane at fc71b614). Attempt 3 adds no engine identifier outside the allow-list (only the patch file changed among product inputs). |
| typecheck | `bunx tsc --noEmit` | exit 0 |
| contract sweep | `bun scripts/test-split.ts contract` | shared 99 files: 288 pass, 22 fail; alone 3 files: 17 pass. 19 are the known agent_authority_unsupported group (agent-api 8, collaboration-gaps-restart Q-10 4, agent-maintenance 1, agent-session-resume 1, attachment-flow 5). 3 extra are timeouts before any t09 code ran: policy-gate and provider-process `timeout:session_start` at 60 s, and races Q06/Q12 `timeout:q06:tool_started` at 30 s (sweep took 2494 s vs about 1 h earlier). Re-run alone: races 17/17 (logs/races-alone.log); policy-gate and provider-process 7/7 above. Load is inferred, not proven; candidates for test/timing-sensitive.json, recorded, not edited. |

Home check (names only; ~/.zigmini/data pruned, heavy-slots excluded): newer than my marker were only ~/.zigmini/logs/gateway.log and ~/.zigmini/logs/bridge-b.log (the production gateway's own logs). Nothing in ~/.senpi.

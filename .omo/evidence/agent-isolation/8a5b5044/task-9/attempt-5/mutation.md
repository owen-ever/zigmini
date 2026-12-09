# Todo 9 attempt 5: mutation

Command: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<clone>/omo/5.1.79-zgw ZGW_CONTRACT_ENGINE_CACHE=<temp root>/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation agent-isolation-t09` with ZGW_MUTATION_EVIDENCE_DIR=attempt-5/mutation-runs.

| seed | suite | sample | killed | survivors | log |
|---|---|---|---|---|---|
| 1967968582 (fresh) | engine | 14 of 142 candidates | 14/14 | 0 | logs/mutation-fresh.log |
| 862087331 (fresh) | lanes | 10 | 10/10 | 0 | logs/mutation-fresh.log |
| 1311813693 (replay) | engine | 14 | 14/14 | 0 | logs/mutation-replay.log |
| 1311813693 (replay) | lanes | 10 | 10/10 | 0 | logs/mutation-replay.log |
| 1537454669 (fresh, ZGW_MUTATION_COUNT=60) | engine | 64 | 64/64 | 0 | logs/mutation-fresh-wide.log |
| 513334551 (fresh) | lanes | 10 | 10/10 | 0 | logs/mutation-fresh-wide.log |

Total: engine 92 mutants, lanes 30, survivors 0. EQUIVALENT: empty. ENGINE_MUTATION_REGIONS adds `+function claudeSdkToolList(list) {`
(nativeRequestTool and providerNativeUses were already regions). Mutants on the new check lines (patch lines 68, 100, 110): 5, all killed
(line 68 logical-flip by the new V9-3-N1 guard; line 110 negation-removal and logical-flips by the E2 guards).

New test cases this attempt: 1 (ENGINE_GUARDS "T09 V9-3-N1: ..."), a mutation sentinel (it runs against every engine mutant): 1 of 1 = 100%.
The guard module spawns no process (it loads the engine modules in-process, as the other ENGINE_GUARDS do). Its cases: String object
(WebSearch and a host-prefixed name), nested array, toString object, comma (host prefix and host name), whitespace, own join, a hole with
own join, a hole, array-like, a string as list; each refused native:none without and with a web_search grant and sent ungoverned. Controls: plain
host and custom names sent, no allowedTools sent, WebSearch sent only under its grant, WebFetch refused under a web_search grant.

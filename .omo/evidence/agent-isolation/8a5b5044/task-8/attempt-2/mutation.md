# Task 8 attempt 2 - mutation

- HEAD 6f449242eebaec3592f6ec6bb36d8ee80e4301e8 (uncommitted), candidate engine as in H.md (manifest sha256 2e1c013384df734cee8e2b7081806c93a782eecbc807f44059f64fd6740d5edc, t08 patch sha256 7bab74fb242ed2744deb04dca7723a4f5bfc7bc260c5bc25c1e07dc6657f7c1d).
- Runner test/mutation/agent-isolation-t08.test.ts (unchanged since attempt 1). Regions added in attempt 2: the mention filter (`agentToolGuard(ctx, "mcp_read_resource", "mcp-mention")` + `readable` lines, the `readable().find` line) and `NETWORK_RESOURCES`; the removed whole-tool kind is gone from resourceDecision. EQUIVALENT: none.
- Command: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/agent-isolation/8a5b5044/task-8/attempt-2/mutation-runs ZGW_MUTATION_TOTAL_S=1800 ZGW_MUTATION_FILE_S=1500 ZGW_MUTATION_COUNT=200 bun run heavy mutation -- bun run test:mutation agent-isolation-t08` (logs/mutation-1-sweep.log), exit 0, 601009 ms, disk 22 GiB.

| Suite | Seed | Sampled | Killed | Survivors | JSON |
| --- | --- | --- | --- | --- | --- |
| gateway | 1008982723 | 72 of 72 | 72 | 0 | mutation-runs/2026-11-20T193316.563Z-agent-isolation-t08-gateway-seed1008982723.json |
| engine | 421813955 | 95 of 95 | 95 | 0 | mutation-runs/2026-11-20T194017.044Z-agent-isolation-t08-engine-seed421813955.json |

Full sweep (every candidate) with a fresh random seed: 167 mutants, 0 survivors, nothing excluded.
New test cases for todo 8 now: 18 unit cases (4 gateway guards, 13 engine guards, 1 clone-hash check) + 8 registered-path contract cases = 26; mutation sentinels = the 17 guards = 65% >= ceil(26 x 0.20) = 6.

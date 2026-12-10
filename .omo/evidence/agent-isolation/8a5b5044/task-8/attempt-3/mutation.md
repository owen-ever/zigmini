# Task 8 attempt 3 - mutation

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t08, branch feat/agent-isolation-8a5b5044-w2-t08, HEAD 6f449242eebaec3592f6ec6bb36d8ee80e4301e8 (all lane changes uncommitted).
- Engine: E1 ~/.zigmini/omo/5.1.51-zgw.8 (read only; baseline revision 8 verified by the fixture). Candidate = t02, t03, t05, t08 through test/fixtures/agent-isolation-candidate.manifest.json (sha256 690bc0203bad9d7fce406c2f8ae13034899819a11950652c466da8818cad2fe5); t08 patch sha256 aa78f0dfaf6d9b2a4a3d43d053e6127318a7b8ecb3d5e57f244e2571c6dc7dd1; patched dispatch.js bcee569cd0f7c5b9323dc5e80beb622c46e047a3df49d3b15b9a44b3ebc2f444, resources.js 85a0ea7fda6a59b379f2e0e8befbe405836ab5f9d80f0055a086f59d09ec9927 (other t08 files unchanged from attempt 2).
- src/engine/compat.json, host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json, test/fixtures/agent-isolation-baseline.manifest.json: (no diff). ~/.zigmini/omo untouched.
- Env prefix of every run: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8"`, then `bun run heavy <test|mutation> -- ...`, foreground, from the worktree root. Logs: attempt-3/logs/<name>.log (home paths written as ~).
- git diff --stat (tracked files):
```
 .../agent-isolation/8a5b5044/qa-index.json         | 306 +++++++++++++++++++++
 host/omo-bridge/agent-tool-adapters.ts             | 121 +++++++-
 src/agent/tool-delivery.ts                         |  12 +-
 test/contract/agent-tool-engine.contract.test.ts   |   2 +
 .../agent-isolation-candidate.manifest.json        |  32 ++-
 test/fixtures/agent-tool-engine.ts                 |   8 +-
 test/unit/agent-tool-resume.guards.ts              |   6 +-
 7 files changed, 472 insertions(+), 15 deletions(-)
```

Command: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" ZGW_MUTATION_COUNT=60 ZGW_MUTATION_FILE_S=1800 ZGW_MUTATION_TOTAL_S=2000 ZGW_MUTATION_EVIDENCE_DIR=<EVIDENCE>/task-8/attempt-3/mutation-runs bun run heavy mutation -- bun run test:mutation agent-isolation-t08.test.ts`. Fresh random seed per suite (printed; replay with ZGW_MUTATION_SEED). Not in CI.

Regions added this attempt: adapter WHOLE_WEB_TOOLS, mcpToolServers, unnamedCovers, grantCovers, the two grantCovers call sites, tool-delivery.ts MCP push (3 lines); patch mcpOperation, isMcpGrant, mcpDispatch, the policyGrantMatches MCP branch, UNNAMED_COVERS, grantedMcpServers, grantedMcpServer. Candidates: gateway 101-102, engine 123.

| Run | Suite | Seed | Killed | Survivors |
| --- | --- | --- | --- | --- |
| mutation-t08 (exit 1) | gateway | 1731026468 | 59/60 | agent-tool-adapters.ts:298 statement-deletion of `if (d.restrictionAdapter !== "mcp_resource") return false;` |
| mutation-t08 (exit 1) | engine | 536985494 | 58/60 | patch:70 logical-flip x2 in mcpOperation (`typeof part === "string" \|\| part.length > 0`; `Array.isArray(parsed) \|\| parsed.length === 2 ...`) |
| replay-former-survivors (exit 0) | both | n/a (exact mutants) | 6/6 | none |
| mutation-t08-final (exit 0) | gateway | 1197168135 | 60/60 | none |
| mutation-t08-final (exit 0) | engine | 1416871350 | 60/60 | none |

Survivor handling (no EQUIVALENT entries; EQUIVALENT stays {}):
- Gateway: the class check was only reachable with a want list no other class produces. The check is now part of the return expression (`d.restrictionAdapter === "mcp_resource" && wants.every(...)`), so its flips and deletion change verdicts the guard "an MCP resource grant naming no server..." asserts (replay: all 3 killed).
- Engine: no guard sent an empty server name or a pair of the wrong length. Added to "QA-T08 policy resources": ["", "q"], ["docs","q","extra"], ["docs"] name no server (replay: all 3 killed).

Sentinel count (all attempts): attempts 1-2 had 26 new cases, 17 sentinels. Attempt 3 adds 7 new cases, all mutation sentinels (GUARDS: MCP derived servers, web grant naming no site, document MCP naming nothing, policy push MCP shape; ENGINE_GUARDS: webfetch naming no origin, MCP grant identity, gateway/engine agreement). Total 33 cases, 24 sentinels = 73% >= 20%. Six existing t08 guards were rewritten to the decision (not counted as new); the corrected resume guard (agent-tool-resume.guards.ts:159) is backed by test/mutation/agent-tool-resume.test.ts and by the t08 gateway region on tool-delivery.ts.

Evidence JSON: attempt-3/mutation-runs/*.json (seed, every mutant, survivors).

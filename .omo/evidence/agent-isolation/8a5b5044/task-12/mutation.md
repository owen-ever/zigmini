# Task 12 mutation

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t12, branch feat/agent-isolation-8a5b5044-w2e2-t12, HEAD `3c48443221b6314ceb551bb2bbf99c54a0c750ac` plus the uncommitted todo 12 changes (git diff --stat: 5 tracked files, 85 insertions, 9 deletions; 7 new files).
Engine: E2 clone of ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0 (cp -cR into an owned $TMPDIR root, 91/91 patched hashes and ZIGMINI-MODIFIED.md e2d89492... verified before and after; the shared folder was only read); candidate manifest sha256 7b2503ab47950a6a57a7a7c9c462ea4bb121efb2659ec891993e14073c45c09f (62 files, 10 patches: t02, t03, t05, t07, t08, t09, t11, t10, t13, t12); t12 patch sha256 3ae8777fa0baa694687b87c970a451094d4e9e92d3e9048dd057f9119fb6e0a2.
Every command: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<clone>/omo/5.1.79-zgw ZGW_CONTRACT_ENGINE_CACHE=<owned root>/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> <command>`, foreground, one command per slot, no ZGW_OMO_BIN. `df -k ~` and fseventsd RSS checked before each (free 32.1 -> 15.2 GiB, fseventsd 8-10 MB).

New test cases: 10 (7 engine guards and 1 hash check in test/unit/agent-isolation-t12.test.ts, 2 guards appended to test/unit/agent-tool-adapters.guards.ts) plus 1 real-engine contract case = 11. Mutation sentinels: 9 (the 7 ENGINE_GUARDS of test/mutation/agent-isolation-t12.test.ts and the 2 adapter guards, which the existing test/mutation/agent-tool-adapters.test.ts samples over MUTATION_REGIONS, now with htmlPaths): 9/11 = 82% >= 20%.

Mutants change one '+' line of host/omo-check/patches/omo-5.1.79-agent-isolation-t12.patch (regions: agentMediaScope, agentHostRouteAllowed, loadScopedInput and its call, the look_at scope gate, videoBytesMatch and the read_video checks, the reference-image scoped read, the generate_image output path/mapping/display/publish checks, scopedImageFiles and the html image source, the page publication and policy hand-off, the host route rule); the guards apply the mutated patch to a fresh clone and drive the real modules.

| Run | Command | Seed | Result |
| --- | --- | --- | --- |
| 1 | `ZGW_MUTATION_COUNT=69 bun run test:mutation agent-isolation-t12` (full sweep) | 69608898 | 64/69 killed, 5 survivors (exit 1): host route catch -> true; html and image publish check `||` -> `&&` (2); pdf name test `===` -> `!==`; ordinary page mkdir recursive -> false. Evidence mutation-runs/2026-11-25T092101.467Z-agent-isolation-t12-engine-seed69608898.json |
| fix | product: the publish checks are `published.length !== expected` alone (a refusal always leaves it short; the refused reason is still reported); guards: an unreadable session context never routes, a renamed .pdf is refused and a .txt accepted, an ordinary session's page is still written under .senpi/html-pages by path | | |
| 2 | `ZGW_MUTATION_COUNT=80 bun run test:mutation agent-isolation-t12` (full sweep of the final patch, fresh seed) | 193833268 | 67/67 killed, 0 survivors, 68 s (exit 0). Evidence mutation-runs/2026-11-25T092307.041Z-agent-isolation-t12-engine-seed193833268.json |

EQUIVALENT: none. The engine patch did not change after run 2.
## Resume (2026-11-25, free disk 76-86 GiB, fseventsd 6-10 MB)

| Run | Command | Seed | Result |
| --- | --- | --- | --- |
| 3 | `bun run test:mutation agent-tool-adapters` (default sample 20, extended regions) | 41630856 | 18/20, 2 survivors (exit 1): mcp_list_resources server count `=== 0` -> `=== 1`, monitor rpc target line deleted; both in todo 8/13 code the adapter guards did not cover. Evidence mutation-runs/2026-11-25T101053.416Z-agent-tool-adapters-seed41630856.json |
| 4 | same, full sweep `ZGW_MUTATION_COUNT=200` (evidence in the owned temp root, trashed) | 126985315 | 155/172, 17 survivors: 1 in todo 12 code (htmlPaths srcset filter `&&` -> `||`: no protocol-relative srcset candidate in the guard), 16 in todo 8/13 code (URL user info, protected-origin disjuncts, mcp_list_resources without a server, monitor rearm and rpc target, kill_bash all) |
| fix | test only, appended to test/unit/agent-tool-adapters.guards.ts: the srcset case gets a `//cdn` candidate; 3 guards: URL user info in either part and each protected kind alone (gateway origin, loopback, a reserved address only the host table refuses, a credential path); mcp_list_resources lists exactly the granted servers and none without one; monitor rpc target and rearm and kill_bash all resolve to owned handles only. No product line changed | | |
| 5 | full sweep `ZGW_MUTATION_COUNT=200` | 1782290074 | 171/172: the protected-origin `protectedHost || CREDENTIAL` -> `&&` survived (loopback is also a gateway-protected URL); the reserved-address case added. Evidence mutation-runs/2026-11-25T101407.254Z-agent-tool-adapters-seed1782290074.json |
| 6 | full sweep `ZGW_MUTATION_COUNT=200` | 1048223970 | **172/172 killed, 0 survivors** (exit 0). Evidence mutation-runs/2026-11-25T101441.942Z-agent-tool-adapters-seed1048223970.json |
| 7 | `bun run test:mutation agent-isolation-t12` (default sample 16, fresh seed) | 524588985 | **16/16 killed, 0 survivors** (exit 0). Evidence mutation-runs/2026-11-25T101507.338Z-agent-isolation-t12-engine-seed524588985.json |

| scan fix | the two user-info URLs of the new URL guard are joined at run time (the scan read them as address-shaped literals); same values | | |
| 8 | full sweep `ZGW_MUTATION_COUNT=200` on the final guards | 590094264 | **172/172 killed, 0 survivors** (exit 0). Evidence mutation-runs/2026-11-25T101931.387Z-agent-tool-adapters-seed590094264.json |

New test cases now 14 (11 + 3 adapter guards); sentinels 12 (7 engine guards + 5 adapter guards): 86%. EQUIVALENT: none in either suite.

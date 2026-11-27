# Todo 16 attempt 3: mutation

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t16, branch feat/agent-isolation-8a5b5044-w3-t16, HEAD fb53d08f75565ca46205047868cc39a9834823d3, uncommitted: git diff --stat 19 files, 540 insertions, 107 deletions, plus 6 untracked entries.
Engine: own clone (cp -cR of the shared folder's stock 5.1.79, shared folder verified 91/91 with the revision-1 manifest before and after, 0 entries newer than my marker) built by bun test/fixtures/contract-engine.ts to 5.1.79-zgw.3, verified 91/91 revision 3. Own ZGW_CONTRACT_ENGINE_CACHE (bug 449); no ZGW_OMO_BIN. Candidate manifest sha256 f08d0d4c860b01e5..., t16 patch 4ca6bbd08f8e0aea... (both unchanged in attempt 3). Every command: env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=$TMPDIR/t16c-sgzcwH/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t16c-sgzcwH/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <seconds> <cmd>, foreground, df -k ~ >= 28 GiB and fseventsd RSS checked first (lowest seen 47.6 GiB).

Command: ZGW_MUTATION_EVIDENCE_DIR=<attempt-3>/mutation-runs env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=$TMPDIR/t16c-sgzcwH/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t16c-sgzcwH/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <seconds> 3000 bun run test:mutation agent-isolation-t16

| Run | Seed | Candidates | Sample | Killed | Survivors | Log |
| --- | --- | --- | --- | --- | --- | --- |
| fresh random seed | 1107582675 | gateway 42, hub 14, engine 103 | 10 + 8 + 20 | 38/38 | 0 | logs/mutation-fresh.log |
| sweep (ZGW_MUTATION_COUNT=500) | 1427195681 | gateway 42, hub 14, engine 103 | 42 + 14 + 103 | 159/159 | 0 | logs/mutation-sweep.log |

EQUIVALENT: empty. New suite "hub": src/hub.ts agentSessionIdentityRefusal and its ensureSession call (6 lines), src/store.ts ledgerConversationsOf; killed by HUB_GUARDS (2 guards).
Sentinel share: this todo's tests are 14 contract cases + 20 guards (4 GUARDS + 2 HUB_GUARDS + 14 ENGINE_GUARDS, all run by the mutation suites) + 1 mutation test = 35; sentinels 20 = 57%. Attempt 3 added 1 contract case and 2 guards: 3 new, 2 sentinels = 67% (>= 20%).

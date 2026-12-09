# Todo 16 attempt 4: mutation

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t16, branch feat/agent-isolation-8a5b5044-w3-t16, HEAD fb53d08f75565ca46205047868cc39a9834823d3, uncommitted: 18 files changed, 566 insertions(+), 108 deletions(-); status 6 ??   18 M (src/store.ts is back to HEAD).
Engine: own clone (cp -cR of the shared folder's stock 5.1.79; shared folder 91/91 with the revision-1 manifest before and after, 0 entries newer than my marker), built by bun test/fixtures/contract-engine.ts to 5.1.79-zgw.3, verified 91/91 revision 3. Own ZGW_CONTRACT_ENGINE_CACHE (bug 449); no ZGW_OMO_BIN. t16 patch and candidate manifest unchanged in attempt 4. Every command: env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=$TMPDIR/t16d-CUOABW/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t16d-CUOABW/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <seconds> <cmd>, foreground, df -k ~ >= 28 GiB and fseventsd RSS checked first (one pause at 27.5 GiB, resumed by main at 35 GiB).

Command: ZGW_MUTATION_EVIDENCE_DIR=<attempt-4>/mutation-runs env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=$TMPDIR/t16d-CUOABW/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t16d-CUOABW/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <seconds> 3000 bun run test:mutation agent-isolation-t16

| Run | Seed | Candidates | Killed | Survivors | Log |
| --- | --- | --- | --- | --- | --- |
| first fresh (before the refactor) | 117899821 | gateway 42, hub 14, engine 103 | 37/38 | 1 | logs/mutation-fresh.log |
| first sweep (before the refactor) | 1424504857 | 159 | 158/159 | 1 | logs/mutation-sweep.log |
| fresh (final) | 588809653 | gateway 42, hub 12, engine 103 (sample 10 + 8 + 20) | 38/38 | 0 | logs/mutation-fresh-2.log |
| sweep (final, ZGW_MUTATION_COUNT=500) | 1722966810 | 157 | 157/157 | 0 | logs/mutation-sweep-2.log |

The first survivor was the statement-deletion of `return null;` right after the creation record in admitAgentSessionIdentity: equivalent (the next line read the row just written), so the early return was removed rather than listed; EQUIVALENT stays empty.
Sentinel share: this todo's tests are 15 contract cases + 20 guards (4 GUARDS + 2 HUB_GUARDS + 14 ENGINE_GUARDS, all run by the mutation suites) + 1 mutation test = 36; sentinels 20 = 56%. Attempt 4 added 1 contract case and rewrote the 2 HUB_GUARDS: 3 new, 2 sentinels = 67%.

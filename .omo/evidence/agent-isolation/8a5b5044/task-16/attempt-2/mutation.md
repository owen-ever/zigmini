# Todo 16 attempt 2: mutation

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t16, branch feat/agent-isolation-8a5b5044-w3-t16, HEAD fb53d08f75565ca46205047868cc39a9834823d3, uncommitted: git diff --stat 17 files, 429 insertions, 97 deletions, plus 6 untracked entries (t16 patch, contract, guards, unit, mutation test, task-16 evidence).
Engine: own APFS clone of stock 5.1.79 built to 5.1.79-zgw.3 (revision 3), verified 91/91 original and patched hashes against host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json (ZIGMINI-MODIFIED.md e2d89492...). Candidate: test/fixtures/agent-isolation-candidate.manifest.json (sha256 f08d0d4c860b01e5...), 12 patches with t16 last; t16 patch sha256 4ca6bbd08f8e0aea.... No ZGW_OMO_BIN. Every command: env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=$TMPDIR/t16b-LkTkRJNj/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t16b-LkTkRJNj/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> <cmd>, foreground, df -k ~ and fseventsd RSS checked first.

Command: ZGW_MUTATION_EVIDENCE_DIR=<attempt-2>/mutation-runs env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=$TMPDIR/t16b-LkTkRJNj/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t16b-LkTkRJNj/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> 1500 bun run test:mutation agent-isolation-t16

| Run | Seed | Candidates | Sample | Killed | Survivors | Log / artifact |
| --- | --- | --- | --- | --- | --- | --- |
| fresh random seed | 1398343697 | gateway 42, engine 103 | 10 + 20 | 30/30 | 0 | logs/mutation-fresh.log, mutation-runs/2026-11-25T232530.781Z-agent-isolation-t16-seed1398343697.json |
| sweep (ZGW_MUTATION_COUNT=500) | 222097525 | gateway 42, engine 103 | 42 + 103 | 145/145 | 0 | logs/mutation-sweep-2.log, mutation-runs/2026-11-25T232619.576Z-agent-isolation-t16-seed222097525.json |

EQUIVALENT: empty (no exclusion).

F5: the engine regions now cover every changed engine file's ownership, model and relocation lines that the operators can change:
- dispatch.js: every t16 function, incl. agentSelfThreadOwned and the self_refused branch.
- omo.js: the zgwT16 helper line, and the 13 wiring lines (receipt and exec refusal, obe resolve, thread_list, d_e routing, the two setModel checks, create profile, device and hand-over, confirmation, report, outbox, ack). Each is evaluated whole inside a small completion with stubs by 3 new wiring guards. Mutants in their stock parts (for example "error"===v.kind) are killed too.
- omo-thread-client.js: the hand-over context line (new guard "T16 thread client").
- relocate-session/index.js: both tool bodies.
- gateway-store-worker.mjs thread_creations_of line: no token any operator changes (0 candidates), so the real-engine forge and own-thread cases cover it.
In the sweep, every wiring-line mutant was killed by a wiring guard or the helper guards (killedBy in the artifact).

Sentinel share: this todo's tests are 13 contract cases + 18 guards (4 gateway GUARDS + 14 ENGINE_GUARDS, all run by the mutation suite) + 1 mutation test = 32; sentinels 18 = 56% (>= 20%). Attempt 2 added 3 contract cases (forge, own session, owned binding and handoff) and 8 guards: 11 new, 8 sentinels = 73%.

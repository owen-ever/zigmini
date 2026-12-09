# Task 17 mutation

Command (local only, not CI): env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<rev-3 build> ZGW_CONTRACT_ENGINE_CACHE=<owned>
ZGW_MUTATION_EVIDENCE_DIR=<task-17/mutation-runs> env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- perl -e 'alarm shift; exec @ARGV' 1200 bun test
test/mutation/agent-isolation-t17.test.ts (logs/mutation-fresh.log, exit 0).

- Seed 1765235783 (fresh random), suite engine: 23 candidates, 23 sampled, 23 killed, 0 survivors, 8955 ms
  (mutation-runs/2026-11-27T123305.938Z-agent-isolation-t17-seed1765235783.json lists every mutant, its line, before/after and the guard that killed it).
- Regions: the dispatch.js section of omo-5.1.79-agent-isolation-t17.patch: agentGoverned, agentWakeStopped, agentWakeReleaseNeeded, agentWakeAdmission,
  agentBlockerKey, agentGoalBlockedTurns, agentGoalBlockedRefusal. EQUIVALENT: empty.
- Sentinel ratio: new test cases 17 (contract 10 + engine guards 7); mutation-watched 7 (the guards) = 41% (>= 20%).
- Not mutated (covered by the real-engine contract only): the goal/index.js, tool-registration.js, lifecycle-helpers.js, direct-input-lifecycle.js and
  live-delivery.js wiring hunks.

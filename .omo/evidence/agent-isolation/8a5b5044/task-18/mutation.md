# Task 18 mutation sentinels

Command (local only, not CI): env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<rev-3 build> ZGW_CONTRACT_ENGINE_CACHE=<owned>
ZGW_MUTATION_EVIDENCE_DIR=<owned> ZGW_MUTATION_COUNT=200 env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- perl -e 'alarm shift; exec @ARGV' 1500
bun test test/mutation/agent-isolation-t18.test.ts (ZGW_MUTATION_SEED replays a run; without it every run takes a new random seed).

Suites (test/mutation/agent-isolation-t18.test.ts, guards in test/unit/agent-isolation-t18.guards.ts):
- gateway: src/work-watch.ts cancel evidence in judge() (from the usage-leak-14 line, 19 lines), ownedQuiet, stopItems, ownedStopReceipt,
  storedStopReceipt, setLifecycle, lifecycle(); src/work.ts recordStopReceipt; src/store.ts late-success rule; src/engine/owned-execution.ts
  stopSession (old-engine fallback); host/omo-bridge/agent-aside.ts AsideSession.run (queue drop) and AsideAdapter.cleanup.
- engine: '+' lines of host/omo-check/patches/omo-5.1.79-agent-isolation-t18.patch: the owned-execution registry, stopAll, the session
  Stop of interruptRunningTurn and the interrupt validation; guards import those engine modules with every candidate patch applied to the E2 files.

Wiring reached and killed: the router's Stop command and stored receipt (recordStopReceipt summary/details, the state read's isStreaming and
lifecycle), the lifecycle event that alone schedules the closing evaluation (setLifecycle return), the queue drop and per-tab receipts of the
browser Stop, the engine registry's unregister rules (one source leaving keeps the others; a repeated unregister never drops a newer source).

Runs (mutation-runs/*.json, logs/mutation-*.log): during development seeds 907055063 (33/36), 1396607784 (33/36), 786851507 (35/36),
106645442 (32/36), 2142616891 (35/36) found survivors; each was fixed at its cause (guards that read state and reason, the scheduling
return reduced to `quiet === true`, a registry unregister without a redundant check, a CLI that holds a written script, the receipt summary)
and none was listed as EQUIVALENT. Then 1010561715 36/36, 603258445 106/106 and 2135237378 112/112 (all candidates). The last code edit (the engine hold limited to sessions
that are not registered agents, agent-session.js, outside the mutated regions) was followed by the final run below.

| Run | Seed | Candidates (gateway / engine) | Killed | Survivors | Equivalent |
|---|---|---|---|---|---|
| final (21:49Z, after the last code edit) | 889222373 | 92 / 20 (all candidates, none excluded) | 112/112 | 0 | 0 |

Evidence: mutation-runs/2026-11-27T214953.120Z-agent-isolation-t18-seed889222373.json, logs/mutation-final.txt (exit 0).

Sentinel ratio: new test cases of todo 18 = 15 guard cases (12 GUARDS incl. 3 wiring + 3 ENGINE_GUARDS) + 6 contract cases (5 work, 1 Hub) = 21;
mutation sentinels = the 15 guard cases = 71%.

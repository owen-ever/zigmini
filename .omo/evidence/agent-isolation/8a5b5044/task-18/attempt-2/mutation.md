# Task 18 attempt 2 mutation sentinels

Local only (never CI). Each run takes a new random seed (no ZGW_MUTATION_SEED). Command shape:
`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<my revision-3 build> ZGW_CONTRACT_ENGINE_CACHE=<owned>
ZGW_MUTATION_EVIDENCE_DIR=<owned> ZGW_MUTATION_COUNT=<n> env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- perl -e 'alarm shift; exec @ARGV' 2400 bun test <suite>`

| Suite | Seed | Candidates | Killed | Survivors | Equivalent (excluded) |
|---|---|---|---|---|---|
| test/mutation/agent-isolation-t18.test.ts (gateway + engine) | 1284460307 | 150 + 26 (all) | 176/176 | 0 | 4 |
| test/mutation/agent-isolation-t17.test.ts (engine) | 917654099 | 30 (all) | 30/30 | 0 | 0 |
| test/mutation/reconcile-work.test.ts (classifier + router) | 395806128 | 182 (all) | 182/182 | 0 | 0 |

Evidence: mutation-runs/*seed1284460307.json, *seed917654099.json, *seed395806128.json; logs/final-mutation-*.txt.

An earlier t18 run after adding the q1 regions (seed 1912593591, logs/final-mutation-t18.txt) left 34 survivors. Each was handled at its cause:
- Hub queue gate, requester notice and the prompt's lift call (src/hub.ts): they need the collaboration lifecycle and a real session, so
  no unit guard reaches them; they were taken out of the regions and are covered by agent-stop-evidence and agent-goal-wake-hub on the
  real Hub and engine (both assert the queued state, told == 1 and the owner-then-peer order).
- ownerStop parsing (revision of a malformed marker, the null case) and the router's cooperative-cancel case: guards strengthened.
- The router's state-read `quiet` wiring: new guard "T18 F-D1 wiring" drives the real WorkRouter.
- D1 classifier: refused-alone and closed-alone rows added to the guard.
- 4 mutants listed as EQUIVALENT in test/mutation/agent-isolation-t18.test.ts, each with its no-input reason: the instruct being sent is
  never a cancel nor accepted (`<` vs `<=`), a pending cancel is always sent before any later command (`pending` literal), the stop itself is
  never an owner instruct (`>` vs `>=`), event seqs are unique (`lifted` `>` vs `>=`).

Regions added in this attempt: Hub owner-Stop marker, ownerStop, ownerStopStands, liftOwnerStop; router ownerInstruct, stoppedSince and the
release line; router state-read quiet wiring; D1 classifier lines; engine stoppedAgentInputRefusal (t18 patch); t17 patch
onAgentAuthorityChange and its listener calls.

Sentinel ratio (new test cases of attempt 2): 10 new cases, of which 8 are mutation guard cases (t18: q1 router wiring, q1 Hub, F-D1
classifier, F-D1 router wiring, q1 engine; reconcile-work: two t18-d1 guards; t17: authority-change listeners) and 2 are contract cases
(exit notice after an owner Stop, later instruct to a stopped work) = 80 %; 2 guards reach the wiring (router release, router D1 state read).

# D1-1 mutation

Lane regions (test/unit/agent-model-lanes.guards.ts MUTATION_REGIONS) now cover agentModelLaneIn, Hub.agentModelLane, registry,
recordModelRegistry, readModelRegistry, the open check (src/hub.ts:3965), the pre-open read (:4051), the global-switch lines (:1321, :1327) and the
registry record (:1296): 67 mutants.

| run | result | log |
|---|---|---|
| fresh 1550143890 / 745463203 (first D1-1 run) | engine 14/14, lanes 8/10: 2 survivors on :4051 (pre-open read never needed by the guards) | logs/mutation-fresh.log |
| guard added: a provider the engine lists after the last read; replay 745463203 | lanes 10/10, engine 14/14 | logs/mutation-replay.log |
| fresh 577878551 / 1464204975 | lanes 9/10: :1327 `conv !== "main" \|\|` survived (no check that work follows and an allowed global switch moves the agent) | logs/mutation-fresh2.log |
| guard extended (work follows; plain global switch moves the open agent); replay 1464204975 | 10/10, 14/14 | logs/mutation-replay2.log |
| fresh 1015072098 / 715608981 | lanes 9/10 (:4051 flip) | logs/mutation-fresh3.log |
| ALL 67 lane mutants (scripts/all-lanes.test.ts, the repo's runMutant) | 9 survivors: exact-pair lookup (:30 x3), api key without value (:28), no-model shortcut (hub :1455 x2), pre-open read conditions (:4051 x3) | (first run, superseded) |
| guards added (mixed-api provider, api undefined; new guard: one registry read per agent open, none on later commands, work, main or a model-less save); ALL 67 again | **0 survivors** | logs/mutation-all-lanes.log |
| replay 715608981 | lanes 10/10, engine 14/14 | logs/mutation-replay3.log |
| fresh 1571333224 / 1669536180 | lanes 10/10, engine 14/14, 0 survivors | logs/mutation-fresh4.log |

EQUIVALENT: empty. New test cases in D1-1: 5 (GUARDS "T09 D1-1 ..." at test/unit/agent-model-lanes.guards.ts:85, 103, 144, 177, 201), all
mutation sentinels (the lanes suite runs every GUARDS entry against each lane mutant): 5/5 = 100% (>= 20%). Changed existing tests: none.

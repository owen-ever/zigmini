# F: fail-first and gates (final bytes, run once)

Engines (own, built offline from the shared read-only stock 5.1.79 under ~/Developer/zigmini-gateway-wt/.facts-root, removed at the end): contract engine 5.1.79-zgw.10 (key 5.1.79-3be88f96dda4a94a) as ZGW_CONTRACT_ENGINE_CACHE; E2 revision 3 (5.1.79-zgw.3, patches from `git archive 5a774c7f host/omo-check/patches`) as AGENT_TOOL_ENGINE_SOURCE. Shared engine ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine digest 253e8d12... at start and end. Every heavy command: dev slot launcher, foreground, perl alarm, `env -i` clean env, disk and fseventsd measured before and after (logs/*.log). No bug-449 error occurred.

## Fail-first (d5d3db10 product bytes + the new test and fixture helpers)

| Run | Result | Log |
| --- | --- | --- |
| new contract | exit 1: `agentFactsRequests` 7, 26 facts files under agents/agent-a-... and agents/agent-b-... (facts-queue and facts/runs); main control 16 turns, work 30 turns | logs/ff-facts-pristine.log |

## Fixed bytes

| Gate | Result | Log |
| --- | --- | --- |
| dev check (contract + unit t11) | 10 pass / 0 fail | logs/dev-facts-fixed.log |
| tsc (`./node_modules/.bin/tsc --noEmit -p .`) | tsc_exit=0 | logs/g-tsc.log |
| new contract `--rerun-each 3` | 3 pass / 0 fail; each run agentFactsRequests 0, agentFactsPaths [], sharedFactsPaths 29/28/25, facts requests 4/3/4 | logs/g-facts-x3.log |
| todo 11 memory contract (agent-memory-identity) | 3 pass / 0 fail | logs/g-memory-t11.log |
| todo 11 unit guards incl. the new guard and the manifest hash test | in the unit suite (and dev check) all pass | logs/g-units.log |
| provider-process contract `--rerun-each 3` | 3 pass / 0 fail | logs/g-provider-x3.log |
| todo 9 contracts (agent-tool-engine) | 22+9+11+8+6+5 pass, 0 fail, exit 0 | logs/g-todo9-engine.log |
| ownership `--rerun-each 3` (agent-thread-ownership) | 48 pass / 0 fail | logs/g-ownership-x3.log |
| known-failure group (5 files) | 9 pass / 19 fail; the 19 names equal the pristine 474dcca5 list of gfix verify-attempt-1 (g-known-pristine.fails.txt), 0 added, 0 missing | logs/g-known.log, logs/g-known.fails.txt |
| whole unit suite (`bun scripts/test-split.ts unit`) | main group 6395 pass / 2 fail; all alone files 0 fail. The 2 are the same pre-existing `T12 generate_image ...` and `bug 418 lab engine ...` the gfix verifier recorded on pristine 474dcca5 (6394 pass / 2 fail there; +1 = the new guard) | logs/g-units.log |
| mutation t11 seed 1 | gateway 830644554 1/1, engine 1552191837 10/10 | logs/m-t11-seed-1.log, mutation/ |
| mutation t11 seed 2 | gateway 652635213 1/1, engine 1408415943 10/10 | logs/m-t11-seed-2.log, mutation/ |
| candidate manifests re-derive | only omo.js changed in each; the unit test "candidate manifest's t11 hashes match" passes | H.md |
| zigmini scan | see doneclaim.json `gates.scan` | logs/scan-1.log |

The scratch exhaustive probe of the changed line (logs/m-facts-line-all.log) did not reach a mutant: its control run failed at engine start (`memory_engine_exit:1` at socket creation in a bun-test-launched copy). The probe file was removed. The changed line has exactly 2 mutants (equality-flip, logical-flip), and the two seed runs sampled both: see mutation.md.

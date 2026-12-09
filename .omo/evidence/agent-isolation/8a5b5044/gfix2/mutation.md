# gfix2 mutation evidence (gateway work 8a5b5044, wave 5)

All runs: `bun scripts/mutation-run.ts <spec>` through the dev heavy slot (mutation kind, exclusive), clean `env -i` environment, own engines (E2 r3 as AGENT_TOOL_ENGINE_SOURCE, contract zgw.10 cache), evidence JSON in mutation/ (control runs in mutation/control/). Logs in logs/ (home folder written as ~, temp paths as <tmp>).

## t11 (test/mutation/agent-isolation-t11.test.ts)

Candidates: gateway 1, engine 16 (the t11 patch's '+' lines; regions unchanged). EQUIVALENT: none.

| Run | Bytes | Result | Log |
| --- | --- | --- | --- |
| exhaustive, seed 1111, count 99 | pristine 7e677267 | gateway 1/1, engine 16/16 killed (control 21814 ms); every verdict printed, then the runner's 300 s per-file limit ended the file at 319 s (exit 1, not a survivor) | logs/m-t11-before-all.log |
| exhaustive, seed 1111, slices 1/2 + 2/2 | pristine | gateway 1/1; engine 8/8 + 8/8 (controls 23678, 21744 ms); slice 2 then fails `agent_isolation_t11_mutation_sample_empty:gateway` (the 1-candidate gateway suite has no second slice; a slicing artifact) | logs/m-t11-before-slices.log |
| exhaustive, seed 1111, count 99 | final | gateway 1/1, engine 16/16 killed (control 16165 ms); same 17 candidate ids as pristine, all killed in both; 237 s, exit 0 (inside the 300 s file limit, pristine needed 319 s) | logs/m-t11-after-all.log |
| fresh seeds x2 | final | gateway seed 336268098 1/1 + engine seed 2116652538 10/10 (control 15948 ms); gateway 256549534 1/1 + engine 1330334697 10/10 (control 18282 ms); 0 survivors | logs/m-fresh.log |

### Kill matrix (every guard against every mutant; probes/matrix.ts, not the runner)

Identical per guard on pristine and final: 16/16 mutants, same candidate ids, 0 guard kills lost, 0 gained (logs/matrix-before.jsonl, logs/matrix-after.jsonl). Matrix control 25398 ms -> 18228 ms; every mutant row was faster on final.

### Control time (the runner's MUTATION_CONTROL, limit 24000 ms = 240000/10)

Five pairs in one exclusive mutation slot, pristine then final each time, same seed per pair (2101-2105), count 1 (logs/c-t11-pairs.txt):

| Pair | pristine ms | final ms |
| --- | --- | --- |
| 1 | 25826 (run failed: mutation_control_slow) | 15392 |
| 2 | 22251 | 15438 |
| 3 | 21981 | 15206 |
| 4 | 22392 | 15364 |
| 5 | 21726 | 14978 |

Final: 14978-15438 ms, mean 15276 ms, maximum 15438 ms = 64% of the ceiling (36% margin). Pristine in this session: 21726-25826 ms (plus 21814, 22318-23678 in other runs; one more mutation_control_slow at 24735 ms, logs/c-t11-before-5.log).

## t01 (test/mutation/agent-isolation-t01.test.ts)

Candidates: 163 (regions unchanged; RELATIONAL_FLIP and NUMBER_SHIFT as before). EQUIVALENT: none.

| Run | Bytes | Result | Log |
| --- | --- | --- | --- |
| exhaustive, seed 3333, slices 1..10 | pristine 7e677267 | 159/163: 4 survivors, all in `case "relocation_target"` of host/omo-bridge/agent-tool-adapters.ts: 440 statement-deletion, 440 equality-flip, 441 equality-flip (B-t26-2), 441 statement-deletion | logs/m-t01-before-all.log |
| exhaustive, seed 3333, slices 1..10 | final | 163/163 killed, 0 survivors, same 163 mutants as pristine, all 10 slice files pass; the 4 former relocation survivors are each killed by `T01 relocation: ...` | logs/m-t01-after-all.log |
| fresh seeds x2 | final | seed 1931921401 20/20, seed 14834453 20/20 | logs/m-fresh.log |

Hand mutant (fail-first, logs/ff-t01-*.log): line 441 `===` -> `!==` on the final guards: test/unit/agent-tool-catalog.test.ts 39 pass / 1 fail, only the new guard `T01 relocation: ...`; unmutated 40 / 0.

## Sentinel share of new test cases

New test cases in this change: 1 (the t01 guard `T01 relocation: ...`). It is a mutation sentinel: the t01 mutation spec runs it against every sampled mutant, and it kills the 4 relocation survivors. 1 of 1 = 100% (>= 20%). The t11 changes add no test case (fixture and setup only).

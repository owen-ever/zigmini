# Todo 26 attempt 2: mutation evidence

Runner: `bun scripts/mutation-run.ts <spec>` (existing runner, slot `mutation`, local only). Per-run JSON: mutation-runs/*.json (seed, every mutant, killedBy). This corrects ../mutation.md: there, the agentToolKey and OWNER_GRANT_TOOLS regions of the todo-26 spec, and the re-anchored agentToolKey region of agent-tool-request, gave 0 mutants (verifier N4), so "91/91" covered neither rule.

## N4: regions that watched nothing

Cause (confirmed): test/fixtures/mutation.ts `region()` without `lines:` ends at the first line where `{`/`}` balance. The agentToolKey signature line `export function agentToolKey(name: string, tools: readonly { readonly name: string }[] = AGENT_TOOLS):` opens and closes its own braces, so the region was that one line (no operator applies). OWNER_GRANT_TOOLS and the two-line owner catalog list are data: no fixture operator (equality, logical, negation, boolean, literal swap, return, statement deletion, relational) matches any token in them.

Fix:
- todo-26 spec (test/unit/agent-isolation-t26.guards.ts): agentToolKey region `lines: 9` (the whole function). The OWNER_GRANT_TOOLS region and the owner catalog list region are removed. Both lists stay pinned by exact-equality guards (`OWNER_GRANT_TOOLS` names = the 9, `catalog().tools` names and operations = the 9), and their use sites stay as regions (`ownerGrantable: OWNER_GRANT_TOOLS.some(...)` in toolContract, the owner add lookup `agentToolKey(input.toolName, OWNER_GRANT_TOOLS)` + `if (!known)`).
- agent-tool-request spec: the agentToolKey region gets `lines: 9`.
- New unit test "T26 mutation regions: every region yields at least one mutant" (test/unit/agent-isolation-t26.test.ts), over every todo-26 region and the agent-tool-request agentToolKey region. Fail-first on the attempt-1 snapshot with its own regions: fail-first-regions-a1.log lists 4 empty regions (OWNER_GRANT_TOOLS, both agentToolKey regions, the owner catalog list). Passes on the final bytes (gates/g3).
- Result: agent-tool-request candidates 39 -> 47 (dev-mutation-web-request.log, 20/20, seed 424521595; the verifier's pristine anchor gave 48 with 9 in agentToolKey). The todo-26 spec has 159 candidates.

## Todo-26 spec (test/mutation/agent-isolation-t26.test.ts)

Regions now also cover the attempt-2 code: `toolGrantMark`, `skillsRuntime`, the `skillItems` body of `capabilities` (11 lines), the `toolItem` body (8 lines, with the new waiting line). EQUIVALENT is empty.

| Run | Seed | Sample | Killed | Notes |
| --- | --- | --- | --- | --- |
| dev-mutation-full.log (every candidate) | 674065093 | 159 | 155/159 | 4 real guard gaps: a grant whose tool name is not a string (toolAccess `&&` flip), an applied set with a skill that is not saved (the `&&` flip at the equal-sets check and the `> 0` -> `>= 0` flip both hide there), a null skills report, an unknown report state. Guards added. |
| dev-mutation-full-2.log (every candidate) | 1218302585 | 159 | 159/159 | |
| gates (final bytes) | see "Gate runs" | | | |

## B-t26-1: the three web specs run again

Cause (confirmed): their temp tree lists copy web/agents.js but not web/agent-model-lanes.js, which web/agents.js imports (since improvement 348), so every control run died with `Cannot find module './agent-model-lanes.js'` (fail-first-webspecs-a1.log, 4 control failures on the attempt-1 snapshot). Fix: the file is added to the tree lists of test/mutation/agent-tool-web.test.ts, agent-tool-web-names.test.ts and agent-web.test.ts.

Every candidate of the three specs, attempt-1 snapshot (tree fix only, webspecs-all-a1.log) vs final bytes:

| Spec | Snapshot (attempt-1 code) | Final | Notes |
| --- | --- | --- | --- |
| agent-tool-web-names | 110/110 | 110/110 (webspecs-all-final-3.log) | |
| agent-tool-web | 241/242 | 242/242 (webspecs-all-final-3.log) | The survivor was attempt-1 todo-26 code: grantState's fallback for an ACK state the gateway does not define (`"unknown"` -> `"live"`). The todo-26 spec killed it; this spec's guard lacked the case; added to agent-tool-web.guards.ts. |
| agent-web | 610/617 | 628/632 (webspecs-all-final-2.log) | First final run 619/632 (webspecs-all-final.log): 6 survivors in the new skill and waiting lines of `capabilities`, which this spec's region covers. The agent-web guards now run the three todo-26 capability guards on the module they loaded (guard "todo-26-tool-and-skill-lines-of-the-box"). The 4 remaining survivors are pre-existing (below). |
| agent-web model-select bundle | 114/118 | 114/118 | pre-existing (below) |

Pre-existing survivors, the same mutant text on the attempt-1 snapshot and the final bytes, all in improvement 348's model-lane code of web/agents.js (not todo-26 code; not fixed here, B-t26-3 in progress.md):
- web/agents.js:765 logical-flip `const list = all.filter((option) => !option.agentUnavailable && !agentModelLaneError(option));`
- web/agents.js:781 logical-flip and two equality-flips in `const unavailable = agentModelLaneError(pair) || all.find((option) => option.provider === provider && option.id === modelId && option.agentUnavailable);`
Three further snapshot survivors of agent-web are now killed by the delegated todo-26 guards.

## Test cases and sentinel share (attempt 2)

New in attempt 2: 4 web mutation guards (N1, N2, N3, V2) + 1 delegating agent-web guard = 5 sentinels; 4 other new tests (region check, N2 DOM, N1 runtime load, V1 style). Share 5/9 = 56%. Together with attempt 1 (12 of 21): 17 of 30 = 57%.

## Gate runs (final bytes)

| Log | todo-26 | agent-tool-web-names | agent-tool-web | agent-web | agent-web model-select |
| --- | --- | --- | --- | --- | --- |
| gates/g8-mutation-1.log | 20/20 (1423867529) | 24/24 (918200098) | 24/24 (552925350) | 24/24 (498395402) | 11/12 (1267159917): the survivor is the pre-existing web/agents.js:781 logical flip listed above |
| gates/g8-mutation-2.log | 20/20 (215718478) | 24/24 (2143501057) | 24/24 (672884275) | 24/24 (749135505) | 12/12 (43218931) |

Survivors in todo-26 code on the final bytes: 0 (every candidate run: todo-26 159/159, agent-tool-web 242/242, names 110/110, agent-web 628/632 with only the 4 pre-existing model-lane mutants).

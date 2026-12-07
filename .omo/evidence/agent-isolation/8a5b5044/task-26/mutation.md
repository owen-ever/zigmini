# Todo 26 mutation evidence

Spec: test/mutation/agent-isolation-t26.test.ts (local only; not in test:all or CI). Runner: `bun scripts/mutation-run.ts agent-isolation-t26` (existing runner, slot `mutation`). Operators: the fixture's default set plus RELATIONAL_FLIP. Server mutants run in a mutated copy of src/ (runMutant); web mutants in a temp tree with web/agents.js, its imports and the dictionaries (runGuardsInChild). Per-run JSON: mutation-runs/*.json (seed, every mutant, killedBy).

## Regions (todo-26 code only)

- src/agent/tool-catalog.ts: `OWNER_GRANT_TOOLS`, the `requestable`/`ownerGrantable` lines of toolContract, `agentToolKey`.
- src/agent/tool-permissions.ts: `catalogState`, the owner catalog list (2 lines), the owner add lookup (2 lines).
- web/agents.js: `grantState`, `applicationLine`, `collectToolPage`, `revokeAllAvailable`, `toolAccess`, the `toolItem` body of `capabilities` (7 lines).

91 candidates, EQUIVALENT empty (no exclusion).

## New test cases and sentinel share

Mutation sentinels (guards): 6 server (agent-isolation-t26.guards.ts) + 6 web (agent-isolation-t26-web.guards.ts) = 12. Other new cases: 8 DOM tests (agent-tool-web.test.ts) + 1 contract (agent-thread-owner-grant) = 9. Share 12 / 21 = 57% (>= 20%).

## Runs

| Run | Seed | Sample | Killed | Notes |
| --- | --- | --- | --- | --- |
| dev-mutation-1.log | 1800113038 | 20 | 18/20 | 2 survivors: collectToolPage with a valid policy and non-array items; the managed agent's web tip. Guards extended. |
| dev-mutation-2.log | 622441704 | 20 | 20/20 | |
| dev-mutation-full.log (all candidates) | 1004554579 | 91 | 89/91 | 2 survivors: a non-string nextCursor; applicationLine with a non-numeric revision. Guards extended. |
| dev-mutation-full-2.log (all candidates) | 321925807 | 91 | 91/91 | |
| gates/g9-mutation-t26-1.log (final bytes) | 798062613 | 20 | 20/20 | |
| gates/g9-mutation-t26-2.log (final bytes) | 2049604844 | 20 | 20/20 | |

Survivors in todo-26 regions on the final bytes: 0.

## Existing specs over the changed code (gates/g9b-mutation-touched.log, one run)

| Spec | Result | Cause |
| --- | --- | --- |
| agent-tool-application | 16/16 (seed 2022570665) | |
| agent-tool-request | anchor missing on the first run (`export function agentToolKey(name: string):`; this todo split the signature). Re-anchored (MUTATION_REGIONS only, `export function agentToolKey(name: string, tools:`): gates/g9d-agent-tool-request-mutation.log 20/20 (seed 1740388738); unit file 38/0 (gates/g9d-agent-tool-request-unit.log) | caused here, fixed |
| agent-isolation-t01 | 19/20 (seed 76068730): survivor host/omo-bridge/agent-tool-adapters.ts:441 equality flip (relocation target) | pre-existing: the same seed on pristine 474dcca5 gives the same survivor (gates/g9c-pristine-t01-seed76068730.log). Not todo-26 code. Bug B-t26-2 in progress.md |
| agent-tool-web, agent-tool-web-names, agent-web (incl. model-select bundle) | control killed: `Cannot find module './agent-model-lanes.js'` in the mutant temp tree | pre-existing: the same on pristine (gates/g9c-pristine-agent-tool-web.log). The specs' copied tree lacks web/agent-model-lanes.js, which web/agents.js imports. Bug B-t26-1 in progress.md; the todo-26 web regions are covered by the agent-isolation-t26 spec, whose tree includes that file |

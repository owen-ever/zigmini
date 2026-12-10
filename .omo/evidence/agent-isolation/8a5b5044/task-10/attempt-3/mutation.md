# Todo 10, attempt 3: mutation

Runner: `test/mutation/agent-isolation-t10.test.ts` through `bun run test:mutation agent-isolation-t10` in the mutation slot, fresh random seed each run, `ZGW_MUTATION_EVIDENCE_DIR` = `attempt-3/mutation-runs` (attempt-2 seed files stay in `task-10/mutation-runs`). Regions are two strata, each sampled with the same seed every run (12 mutants each), so every run mutates both:

- CODE: `CodeProject.apply`, `codeCallArgs`, `scopeCodeResult` walk, `codeInitialization`, `astGrepExecutable`, `answersAsAstGrep` (todo 10 launch).
- EXPOSURE: `toolExposure` (tool-catalog), the MCP line of `enginePolicy` and `grantedToolNames` (tool-delivery), `dispatchIdentity`, `registeredAs`, `grantedNames`, `installActiveTools` (agent-control).

F5: the guard module no longer spawns anything (the ast-grep sentinel injects the `--version` probe), so the unmutated control does not depend on process start-up time under load.

New cases (todo 10 total over attempts 2 and 3): 15 sentinels in `agent-isolation-t10.guards.ts` + 8 non-sentinel unit tests + 2 real-engine contract cases = 25 cases, 15 sentinels (60%, at least ceil(25 x 0.2) = 5). Written or rewritten in attempt 3: 3 sentinels (exposure rule, agent-control exposure and active-set source, ast-grep order with an injected probe), 2 contract cases, 1 unit test extended = 6 cases, 3 sentinels (50%).

Todo 2's mutation runner is also run (`bun run test:mutation agent-isolation-t02`): its gateway regions include agent-control's `zgw.agent_tool_tools` handler and the tool-delivery policy lines this attempt changed.

Results: **not run yet** (paused: disk before the boundary run; see `progress.md`). No seed, mutant or survivor verdict exists for attempt 3. The unit control of the guard module ran green in `logs/unit-2.log` and `logs/unit-callpath.log` (23/23 t10 cases).

## Results

### Seed 510802062 (resume, before the dead-branch removal): 19/24 killed, 5 survivors

`logs/resume-mutation-t10.log`, `mutation-runs/seed-510802062.json`. Control 1313 ms against the 20000 ms limit (F5: no spawn in the guard module). All 12 CODE mutants killed; 5 of 12 EXPOSURE mutants survived. Each survivor was read against the code; none was a sentinel gap, all were lines no input can observe:

| Survivor | Why no input observes it | Action |
| --- | --- | --- |
| `tool-delivery.ts:599` `missing !== "deny"` | with no grants both branches return `[]` (`map` over `[]`) | the `deny && empty ? [] :` guard was dead: removed |
| `tool-delivery.ts:599` `grants.length !== 0` | part of the same dead guard | removed with it |
| `agent-control.ts:690` `if (!info) return null` deleted | every caller (`grantedNames`, `cardRequest`) already holds the registry row; `registeredAs` looked the name up a second time | `registeredAs` now takes the row; the lookup and the null branch are gone |
| `agent-control.ts:739` empty-pushed shortcut deleted | an empty pushed set yields `[]` from the same loop | shortcut removed |
| `agent-control.ts:107` trailing `return undefined` deleted | the function falls through to `undefined` | `dispatchIdentity` is now one expression (`map` + `find`) |

No EQUIVALENT entry was added: the unobservable lines were removed instead. tsc, the unit call path and the affected contracts were re-run on the changed code before a new fresh seed (below).

### Seed 1222156617 (after the removal above): 23/24 killed, 1 survivor

`logs/resume-mutation-t10-2.log`, `mutation-runs/seed-1222156617.json`. Control 1408 ms. Survivor: `agent-control.ts:102` logical flip in `dispatchIdentity`'s guard `parameters === null || typeof parameters !== "object"`. No input observes it: the engine's `getDispatchIdentity` is a `WeakMap` read (`dispatch-metadata.js`: `identities.get(parameters)?.(input)`), and `WeakMap.get` answers `undefined` for `null` and every non-object without throwing, so the guard returns what the lookup would. Removed: `dispatchIdentity` is now one expression over the published lookups (`[...lookups ?? []]`). tsc, the unit call path and the affected contracts were re-run again before the next fresh seed.

### Seed 630151416 (final code): 23/23 killed, 0 survivors

`logs/resume-mutation-t10-3.log`, `mutation-runs/seed-630151416.json`. Candidates 56 (CODE) + 11 (EXPOSURE, fewer after the removals); sample 12 + 11; control 1342 ms against 20000 ms. No EQUIVALENT entry was added in attempt 3 (the two existing JSON-text entries from attempt 2 are unchanged).

### Todo 2 runner, seed 796207816 (final code): 32/32 killed, 0 survivors

`logs/resume-mutation-t02.log`, `mutation-runs/2026-11-23T062724.232Z-agent-isolation-t02-seed796207816.json`. Suites: gateway 12 of 146 candidates (tool-delivery policy and push lines, agent-control's `zgw.agent_tool_tools` handler and binding check), hub 8 of 11, engine 12 of 79; controls 135 / 199 / 70 ms.

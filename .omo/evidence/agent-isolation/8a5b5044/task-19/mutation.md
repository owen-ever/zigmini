# Todo 19 mutation (local only, not CI)

Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun test test/mutation/agent-isolation-t19.test.ts` under a clean `env -i`
environment, fresh random seed (no `ZGW_MUTATION_SEED`). The sentinels are the 9 guards of `test/unit/agent-isolation-t19.guards.ts`
(GUARDS), run against each mutant tree by the repo's mutation fixture.

## Final run (after the last code edit)

- seed 576945027, candidates 68, sample 68 (every candidate; the seed orders them), killed 68/68, survivors 0, EQUIVALENT 0, 12.8 s.
- Evidence: `mutation-runs/2026-11-29T104758.035Z-agent-isolation-t19-seed576945027.json` (each mutant with file, line, operator,
  before, after and the guard that killed it). Replay: `ZGW_MUTATION_SEED=576945027`.
- Regions: agent-skill-workspace.ts resolveWorkspace, workspaceWriteDenial, makeWorkspace; agent-execution.ts prepareSkillLaunch, the skill
  profile line of sandboxPrefix, the launch's skill wiring in prepare; agent-control.ts scriptImports, the skill-root reference line,
  the script import graph of bindSkill, workspaceBlock, issueWorkspace, the workspace rule in pathDenial, the executor's workspace.
- New wiring reached: mutants of agent-control.ts issueWorkspace, the pathDenial rule and the executor's workspace are killed by the
  "T19 wiring" and "T19 unbound" guards, which drive agent-control's real hooks (before_agent_start, tool_call, the engine registry's
  restricted executor) through the agent-control fixture.

## Ratio of sentinels

New tests: 7 contract cases (`agent-skill-workspace.contract.test.ts`) + 9 unit guards = 16. Mutation sentinels: the 9 guards
(56% >= 20%).

## Earlier runs (each survivor led to a guard or a code shape that a guard can observe; none was listed as equivalent)

| Run | Seed | Result | Survivors and what was done |
| --- | --- | --- | --- |
| 1 | 581598877 | 22/24 (sample) | executor workspace `return null` -> string; changed-skill filter `return false` -> true: guards for the unbound launch and a changed package added |
| 2 | 2057044699 | 22/24 (sample) | trailing `return undefined` deleted (no observable change): rewritten as one expression; `workspaceIssued = true` -> false: guard for a second turn keeping the run |
| 3 | 1506418909 | 67/70 (all) | filter `return false` deleted: rewritten with an explicit `usable` value; skill-root reference `link: false` -> true: nested-markdown guard; closed-workspace prompt line deleted: workspaceBlock guard |
| 4 | 723605813 | 67/68 (all) | the left-out skill's warning negated: warning assertion added |
| 5 | 576945027 | 68/68 (all) | none |

## Not covered by mutation

The engine patch (QuickJS approved-SDK loader, omo-5.1.79-agent-isolation-t19.patch) has no engine mutation suite in this todo; it is
covered by the real-engine contract (H research, A env/import) and an in-process probe of the patched cell (approved import loads,
`node:fs` and `/etc/hosts` refused). The peer write hook in agent-collaboration-files.ts is covered by the real-engine peer contract.

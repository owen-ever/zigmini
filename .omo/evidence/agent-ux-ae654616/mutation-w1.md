# Mutation, todos 4 and 5 (worker w1)

- Run 1 (`mutation-w1-run1.txt`, HEAD 6693c315 before the guard fix): agent-api seed 557163394, killed 16/16, survived 0. agent-control seed 800801616, killed 26/28, survived 2.
- Survivor 1: `host/omo-bridge/agent-control.ts:200` statement-deletion of `if (inside(join(root, "source"), path)) return "agent_source_read_only";`. After todo 5, a source write is also blocked by the write-area check, and the guard checked only "blocked". Closed: the guard "source and lock files cannot be changed through direct paths or aliases" now also requires the reason `agent_source_read_only` for source/new, source/original and alias/new.
- Survivor 2: `host/omo-bridge/agent-control.ts:355` boolean-flip `userInput = false;` -> `true` in agent_end. Closed: the guard "the daily reminder rises after a missed user turn, shows once and falls after today's note" now runs two turns without user input after the reminder and requires no new reminder.
- Targeted check (each mutant applied by hand, source restored, `bun test test/unit/agent-control.test.ts`):
  - mutant line 200 (deleted): exit 1; (fail) agent guard: source and lock files cannot be changed through direct paths or aliases [8.85ms] | (fail) a write outside the areas returns the reason that names outputs/ and notes/ [2.52ms] | (fail) agent guard: source and lock files cannot be changed through direct paths or aliases [8.85ms] | (fail) a write outside the areas returns the reason that names outputs/ and notes/ [2.52ms] |  2 fail
  - mutant line 355 (userInput = true;): exit 1; (fail) agent guard: the daily reminder rises after a missed user turn, shows once and falls after today's note [11.90ms] | (fail) agent guard: the daily reminder rises after a missed user turn, shows once and falls after today's note [11.90ms] |  1 fail
  - unmutated: exit 0;  34 pass  0 fail
- Run 2 (`mutation-w1-run2.txt`): agent-control seed 1210894372, killed 28/28, survived 0.
- Excluded (EQUIVALENT): none.

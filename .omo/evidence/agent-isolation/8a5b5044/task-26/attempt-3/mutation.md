# Attempt 3 mutation
- todo-26 spec, every candidate: 164/164 (dev-mutation.log, seed 2055870937). New regions: src/hub.ts menuSkillNames, web/agents.js newAgentToolAccess. Region check passes.
- t05 spec (menuSkillNames region added): all 5 menu-rule mutants killed; its other survivors are in host/omo-bridge/agent-control.ts (161, 198, 201, 231, 975-988), unchanged code (B-t25-2 family).
- New tests: 3 sentinels (F1 web guard, F2 server guard, updated N1 guard) + 1 DOM test; 3/4.
- Gate runs: see doneclaim gates (g8-mutation-1, -2): 0 survivors, B-t26-3 mutants not sampled.

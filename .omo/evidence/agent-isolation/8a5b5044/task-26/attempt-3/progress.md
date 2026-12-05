# Todo 26 attempt 3 progress
Scope: F1, F2 of ../verify-attempt-2.json. Attempt-2 bytes kept: fail-first/bytes + fail-first/sha256.json (24 files, hashes equal to ../attempt-2/doneclaim.json, saved before any edit).
Fail-first (attempt-2 product bytes, same inputs): fail-first/unit.log 5 fail (F2 server guard, N1 guard with the hub's menu list [alpha, beta] -> editor [alpha], F1 guard, region check, F1 DOM).
Fix: src/hub.ts `menuSkillNames` (the one rule: ready, missing_resource) used by appliedSkills (the / menu) and returned by agentRuntime as `skills.menu`; web/agents.js skillsRuntime shows `skills.menu` (no rule of its own; an applied answer without it is unknown); `newAgentToolAccess()` = toolAccess of an empty managed list, used by app.js editorToolAccess for a new agent. Tests updated for the added field: t05 guards, todo-25 contract, attempt-2 DOM test body.
Resume point: done, not committed.

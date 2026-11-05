# agent-ux-ae654616 wave 3 fix (todos 11 and 12 after the gate review) - mutation runs

Pairs: agent-web (test/unit/agent-web.guards.ts <-> test/mutation/agent-web.test.ts) and agent-api (test/unit/agent-api.guards.ts <-> test/mutation/agent-api.test.ts), run with scripts/mutation-run.ts inside the heavy mutation slot in a clean env (see the command lines in the run files). New regions: web/agents.js createDraftAutosave (rewritten), effectiveFields, inheritedFields, applyLayer; src/agent/api.ts draftClosed and the draft PUT check line.

| run | seeds | result | file |
| --- | --- | --- | --- |
| 1 random, default sample | agent-api 741625199 (16 of 76), agent-web 1824802837 (24 of 333) | 16/16 and 24/24 killed | mutation-w3-fix-run1.txt |
| 2 exhaustive, before closers | agent-api 1351363241 (76 of 76), agent-web 1563333912 (333 of 333) | 76/76 killed; 327/333 killed, 6 survivors | mutation-w3-fix-run2-exhaustive.txt |
| 3 replay + fresh exhaustive, after closers | agent-web 1563333912 replay; agent-api 795891891 (76 of 76); agent-web 303755061 (333 of 333) | 333/333, 76/76, 333/333 killed | mutation-w3-fix-run3-closed.txt |

The six survivors of run 2 and the guard that now kills each (test/unit/agent-web.guards.ts):
- agents.js createDraftAutosave `let queued = false` -> `true`: the guard checks a fresh controller has nothing pending.
- agents.js saveRequest `typeof state.draftId === "string" && state.draftId` -> `||`: an empty or non-string draft id is not sent.
- agents.js saveRequest `state.kind === "new" || !state.id` -> `&&`: a create keeps POST when there is no id, and a new agent carrying an id is never PUT.
- agents.js editorRows `!own` in fromServer -> `own`: an untouched field of an existing agent keeps the gateway's merged value and origin even without the defaults text.
- agents.js saveErrorLine field check `&&` -> `||` and the `if (field === null) return …` deletion: an invalid definition without a usable field name gets the generic sentence.

Equivalent mutants: none added. Exhaustive evidence JSON of the agent-web runs sits beside this file (moved from .omo/evidence/mutation/).

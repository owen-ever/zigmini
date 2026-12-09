# Todo 21 mutation

Command: clean env, `ZGW_MUTATION_EVIDENCE_DIR=<task-21>/mutation-runs env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation agent-isolation-t21`.
Runner test/mutation/agent-isolation-t21.test.ts; guards test/unit/agent-isolation-t21.guards.ts (GUARDS, real Store + AttachmentService + attachment routes).
Operators: the runner's default set (relational, equality, logical, negation, statement deletion).

| Run | Seed | Regions | Result | Evidence |
| --- | --- | --- | --- | --- |
| 1 | 78619588 | service.ts whole `current()` body; store.ts `modelAccess` | 11/16 killed, 5 survivors: two on service.ts line 120 (pre-existing scope check, not changed by this todo), three on store.ts line 150 (the changed policy-revision validation had no guard feeding a malformed view) | mutation-runs/2026-11-29T104737.035Z-agent-isolation-t21-seed78619588.json (kept, failed run) |
| 2 | 52319166 | service.ts the five changed lines (`const ownerActive ...` to the authority return); store.ts `modelAccess` | 12/12 killed (every candidate sampled), 0 survivors, 0 equivalent | mutation-runs/2026-11-29T104817.846Z-agent-isolation-t21-seed52319166.json |

Change between runs: region narrowed to the changed lines of service.ts (line 120 is unchanged code), and one guard added
("a malformed authority view is a provider fault, policy revision 0 is the first valid revision"). No source change.

New test cases: 6 unit guards + 3 contract cases (T21-F, T21-A in attachment-engine.contract.test.ts; T21-authority in
attachment-flow.contract.test.ts) = 9. Mutation sentinels: the 6 guards = 67% (>= 20%). New wiring reached: yes; run 2 killed mutants of
service.ts lines 122-125 (`if (!row.agent_id) return ...`, the 294 view read and the returned authority).

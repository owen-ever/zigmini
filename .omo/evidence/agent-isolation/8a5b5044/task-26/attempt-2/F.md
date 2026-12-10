# Todo 26 attempt 2: F (failure path)

| Case | Evidence | Result |
| --- | --- | --- |
| Activate refused by the engine (engine double `fail`) | qa.json "N2/N3 refused activate": API pending, rows Applying, search mark Applying, history under CANNOT with the waiting tip | PASS |
| Activate held | qa.json "N2/N3 pending" | PASS |
| /runtime read fails | DOM test "the editor reads GET /api/agents/:id/runtime ...": network error -> session unknown, the skill line in CANNOT with "The gateway couldn't confirm ..." | PASS (unit) |
| /runtime answer unreadable (no session field, skills null, unknown report state, items not a list) | web guard N1 | PASS (unit) |
| An older ACK answer without `application` and a lower appliedRevision | web guard N3: the grant waits, never CAN | PASS (unit) |
| The loaded list holds no grant of a granted catalog tool | DOM tests: the mark is "Not confirmed", never Allowed | PASS (unit) |

Fail-first on the attempt-1 bytes with the same inputs: fail-first-unit.log (10 failing), fail-first-regions-a1.log, fail-first-contract-x10-a1.log (2 of 10), fail-first-webspecs-a1.log.

Not done: an open editor still learns of an ACK only on reload (verifier N6, out of this attempt's scope); the late-event risk N7 is unchanged and unverified.

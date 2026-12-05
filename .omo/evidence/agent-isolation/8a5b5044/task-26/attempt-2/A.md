# Todo 26 attempt 2: A (adversarial)

| Case | Evidence | Result |
| --- | --- | --- |
| A saved, unapplied grant passed off as usable in the search | qa.json pending/refused: mark Applying; DOM test per state | PASS |
| A saved, unapplied grant counted as CAN | qa.json pending/refused; web guard N3 | PASS |
| A saved skill passed off as in the / menu | qa.json N1: no CAN line names beta; web guard: "the menu line never names a saved skill the session did not apply" | PASS |
| A late /runtime answer of an older read | DOM test: the newest read wins | PASS |
| A grant whose tool name is not a string | web guard (survivor of dev-mutation-full.log closed) | PASS |
| Grant order of two grants made in the same millisecond | N5: the contract compares as a set; 10/10 | PASS |
| Thread ownership after an owner pre-grant (real engine) | gates/g3-planqa-t26.log; gates/g5-t16.log 23/0; gates/g6-ownership-x3.log 48/0 | PASS |

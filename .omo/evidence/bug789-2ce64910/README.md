# Bug 789: the check before a publish could not start its fake model (work 2ce64910)

- `before-after.txt`: the new tests with the old way (the file alone is copied: 3 of 5 fail, with the error of the real failure) and with the fix (all pass), then the type check.
- Mutation, every candidate of the script, in `.omo/evidence/mutation/`:
  - seed 2106561822: 254 of 256 caught. The two that were missed sat on new lines: the wait compared clock times, and no test counted the kept error lines. Both were fixed in the code and the tests; nothing was excluded.
  - seed 48679298: 257 of 257 caught. Page path: seeds 1635074825 and 792291288, 27 of 27 each.
- The failed check of 3.2.0-beta that showed the bug: `.omo/evidence/release-gate/3.2.0-beta/20261224233600.json`.

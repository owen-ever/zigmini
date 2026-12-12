# Bug 611 fix (work 1da7cc76)

Base: origin/dev 34fc8dac. Branch: fix/bug611-merge-turn-wake.

- `unit-before-fix.txt`: `bun test test/unit/merge-turn.test.ts` with the new guards and the unchanged `src/merge/queue.ts`. 21 pass, 5 fail (the five bug 611 guards: case 1, case 2, legacy stuck line, self announce, freed turn wakes only the grantable work).
- `unit-after-fix.txt`: the same file after the fix. 26 pass, 0 fail.
- `repro-after-fix.txt`: the work f6f78fe2 reproduction script (`.omo/evidence/bug611-merge-turn-f6f78fe2/repro.ts.txt`) run against the fixed tree. The script prints fixed labels ("DEADLOCK: ... true", "C is now first, waiting=true ...") whatever happens; read the JSON values instead. Case 1 and case 2 now grant the claim made before the announce (ready), and the late announce returns the held entry.
- `mutation-run.raw.txt`: `bun run test:mutation` (files selected from the changed sources) in the heavy mutation slot, with a new random seed per file.

# Bug 611 fix (work 1da7cc76)

Base: origin/dev 34fc8dac. Branch: fix/bug611-merge-turn-wake.

- `unit-before-fix.txt`: `bun test test/unit/merge-turn.test.ts` with the new guards and the unchanged `src/merge/queue.ts`. 21 pass, 5 fail (the five bug 611 guards: case 1, case 2, legacy stuck line, self announce, freed turn wakes only the grantable work).
- `unit-after-fix.txt`: the same file after the fix. 26 pass, 0 fail.
- `repro-after-fix.txt`: the work f6f78fe2 reproduction script (`.omo/evidence/bug611-merge-turn-f6f78fe2/repro.ts.txt`) run against the fixed tree. The script prints fixed labels ("DEADLOCK: ... true", "C is now first, waiting=true ...") whatever happens; read the JSON values instead. Case 1 and case 2 now grant the claim made before the announce (ready), and the late announce returns the held entry.
- `mutation-run.txt`: `bun run test:mutation` (files selected from the changed sources) in the heavy mutation slot, with a new random seed per file. merge-turn seed 529478013 40/40 killed, work-retitle seed 1935822403 20/20, accounts-api seed 460030307 132 mutants 0 survived; exit 0.
- The two test:all files below keep only the decisive lines (split results, tree check, exit code, pass and fail line counts). The full logs hold fixture values that the git security check flags, so they stay out of the repository.
- `test-all-run1-tree-check-exit1.txt`: first `bun run test:all` on 4c9b78dc (this fix plus the bug 610 tested commit 23b1a5e0). Every test passed (unit 419 shared + 5 alone, contract 150 + 3, failed none), but it exited 1: the run wrote its own log into this folder, so the tree check saw that file change. A mistake in how the run was started, not a code failure.
- `test-all.txt`: second `bun run test:all` on the same commit 4c9b78dc, log written outside the worktree. Unit 419 + 5, contract 150 + 3, failed none, `TREE_CHECK result clean`, exit 0. No new file appeared under ~/.zigmini outside heavy-slots, data and logs; one existing file there (run/accounts) changed, written by the running production gateway (estimate; tests use isolated homes).

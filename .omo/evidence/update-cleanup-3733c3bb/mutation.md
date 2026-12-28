# Mutation runs of the cleanup notice (work 3733c3bb, 2026-12-28)

| Run | Seed | Result |
|---|---|---|
| the 17 files that watch a changed line (`bun run test:mutation`) | one per file | 15 passed; `message-line` left 1 alive, `update-cleanup` 2 of 16 |
| `update-cleanup`, 60 mutants | 931035474 | 57 of 60 |
| `update-cleanup`, all 114 | 450626615 | 110 of 114 |
| `update-cleanup`, all 109, after the last change | 701885560 | 109 of 109, none excluded |

- All mutants that lived in the code of this work are caught now. Four came from cases no guard had, the others from checks that were not needed and are gone.
- The survivor of `message-line` (seed 2118116565) is in `src/omo/client.ts`. This work changes neither that file nor its guards. It is recorded as bug 870 and not fixed here.
  `message-line` was not run again with another seed.
- The 15 files that passed ran before the last change of `src/hub.ts` and `src/update/cleanup.ts`. That change is only in `sendCleanup` and `cleanup.ts`, which `update-cleanup` watches.
- 19 of the 27 new guards caught at least one mutant in the last run.

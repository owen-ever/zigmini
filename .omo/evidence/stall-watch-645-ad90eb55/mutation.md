# Bug 645 mutation runs (local, 2026-12-21, work ad90eb55)

Details of each run (mutants, killers): `.omo/evidence/mutation/`, by seed.

| Run | Seed | Result |
| --- | --- | --- |
| 17 files that watch the changed files, 16 per file at most by default | per file, see the files | 15 files clean, 3 survivors in 2 files |
| - session-activity | 1864399163 | 15/16, survivor: `return null;` after a failed parse (equivalent, now excluded with its reason) |
| - work-watch-stall | 1858555754 | 14/16, survivors: `if (!stall) return null;`, `quiet \|\| before !== state` (test gaps, tests added) |
| work-watch-stall, same seed after the added tests | 1858555754 | 16/16 |
| session-activity, every candidate | 965886906 | 39/41, survivors: the early stop of the backward read (test added), `files.delete` (needless code, removed) |
| work-watch-stall, every candidate | 1415732499 | 61/65, survivors: 2 on an unreadable lifecycle, 2 on boundary times (tests added) |
| session-activity, every candidate, final code | 1232908079 | 40/40 |
| work-watch-stall, every candidate, final code | 1565555979 | 65/65 |

`src/work-watch.ts` did not change after the first run, so the 15 clean files were not run again.

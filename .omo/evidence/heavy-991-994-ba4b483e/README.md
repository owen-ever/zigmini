# Heavy slots: improvements 991 and 993, bugs 992 and 994 (work ba4b483e)

Base: origin/dev `005ce4043`. No file here names a home folder; the pictures stay on this Mac because the repository ignores them.

| File | What it shows |
| --- | --- |
| `check-991.txt`, `check-992.txt`, `check-993.txt` | Type check and heavy-slot tests on the tree of each commit, all green |
| `check-994.txt` | The first check of 994: one failing guard. `mkdir -p /tmp/q; /tmp/a/s` hid the script behind the `;` |
| `check-994-fixed.txt` | The tests of 994 on the tree of its commit after the fix, then the guards that were closed later (`TREE5`) |
| `red-before-the-change.txt` | The new tests of 992, 993 and 994 against the old `src` and `web`: seven of seven fail. The tests of 991 are not in this run |
| `changed-lines.ts` | Runs every mutant on a line that this work changed, instead of a seeded sample |
| `mutation-first/` | Its first run: 136 of 144 killed. Three survivors were gaps in the tests, five can't change a result. The group of `src/heavy-slot.ts` did not run, because its control was too slow |
| `mutation-second/` | The groups with survivors and `src/heavy-slot.ts` again, after the gaps were closed |
| `mutation-seeded/` | `bun run test:mutation` with new seeds |
| `web-shots.ts`, `web-shots.json` | The card of the web before and after 993, in the preview server with invented data: the texts, and whether anything leaves the screen |
| `android/run.txt` | The app tests of the work status screen and its heavy slot texts, and the core `WorkStatusTest` with its 20 tests. Gradle ended both runs with success. The mutation run wrote over the result files of the app tests, so their number is not known here; the pictures of the screen test were written during the run |
| `android/heavy-slot.txt`, `android/heavy-slot-text.txt` | Every mutant of the app's heavy slot tag and texts: 8 of 8 and 124 of 124 killed, 24 excluded with reasons |
| `android/javap-heavyCapacityLine.txt` | The compiled code behind the new exclusion `ICONST_3#0`: it is the length of the array for `listOfNotNull` |

The full test (`test:all`) and the full app test did not run here. They run once for the bundle.

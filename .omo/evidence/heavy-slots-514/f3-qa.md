# F3 real manual QA, improvement 514

Run by the root on 2026-12-22, 22:23 to 22:26 KST, at ddc1810e2 (feat/heavy-slots-514-final: the merged tree with the works that go first and the half rule). Every check used an
isolated gateway and home, and one test slot of the known-good launcher. All five ended with exit 0.

| Check | Result | What it shows |
| --- | --- | --- |
| task-9-heavy.ts | 12 of 12 steps | the published total from real samples, switch on and off, files gone at once, the real slot folder untouched |
| task-14a-heavy.ts | 12 of 12 steps, 131 of 131 checks | the settings switch and the tour step, Korean and English, 1440x900 and 390x844, both colour schemes; 12 tabs opened and closed |
| task-14b-heavy.ts | 8 of 8 walks, 48 checks, no problem | the card lines on the page, the same sizes and languages; 16 tabs opened, none left |
| task-22-heavy.ts | 16 of 16 steps | the order tool of main: only in a turn with the operator's own message |
| task-18-heavy.ts | 17 of 17 steps | order, wait line, cancel, changed input, restart, switch off, an engine from before 514 beside the new one |

Stop gate set by main (bound 25 s):

| Case | Time | Exit | Files left |
| --- | --- | --- | --- |
| running command, owner cancel | 522 ms | 143 | 0 |
| running command, SIGTERM | 89 ms | 143 | 0 |
| waiting command, owner cancel | 440 ms | 143 | 0 |
| waiting command, SIGTERM | 2 ms | 143 | 0 |

Claim order with five short commands and one long: s4c-1, s4c-2, s4c-3, s4c-4, l60c, s4c-5. Notices of a changed input before and after a gateway restart: {"atRestart":1,"afterRestart":1}.
Seen by the root: three captures (a held slot at 1440x900, a waiting command with the operator's priority at 390x844, the tour step at 1440x900), no cut or overlapping line.
The captures stay outside the repository, because the pages show account data.

Cleanup: no process with its working directory in the tree, no temp folder, the work tree is clean, no name of these runs in the real slot folder.
Not shown here: a total of three or more with real commands. task-19-gate.ts does that. The Android cards were checked by unit and render tests (task-15-android.txt).

This result stands for the final commit as long as only documents, texts and evidence change after ddc1810e2.

## Run again on the final source, tree 3c9e0521c

2026-12-23 09:20 to 09:26 KST, one test slot of the known-good launcher per check. The source had changed since the first run (the cancel at the last moment, removed checks, the half rule), so all five checks ran again.

| Check | Exit | Steps or checks true | False, non-empty failure lists, errors |
| --- | --- | --- | --- |
| task-9-heavy.ts | 0 | 13 | 0 |
| task-14a-heavy.ts | 0 | 14 | 0 |
| task-14b-heavy.ts | 0 | 9 | 0 |
| task-22-heavy.ts | 0 | 17 | 0 |
| task-18-heavy.ts | 0 | 103 | 0 |

Cleanup receipts of all five: gateways stopped, temp homes removed, 28 of 28 browser tabs closed, no process of the runs left, the real slot folder without a file of these runs. 60 captures.

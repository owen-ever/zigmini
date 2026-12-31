# Improvement 999: the subscription usage unfolds in the app (work 01bbfb90)

Before, the usage took no room until the gateway answered, and then took it in one frame, twice: first the title with "Reading the usage…", then
the values. Now it unfolds once, with the values, by the rule of `ui/Motion.kt` (240 ms open, 180 ms shut).

| File | What it is |
|---|---|
| `run-app.sh` | Runs the new tests on the code before the change and after it, and the tests around them after it. Takes the pictures. |
| `app-runs.txt` | The results: 8 of the 10 new screen tests fail before the change, and all 201 tests pass after it. |
| `UsageUnfoldCaptureTest.kt` | Makes the pictures and the lists of places. It is no part of the app's tests. |
| `places-before.txt`, `places-after.txt` | Where what stands under the usage is on every frame, in dp. |
| `mutants.py`, `run-mutants.sh` | Code mutants of the changed screen lines, all in one build, and the run of `UsageUnfoldScreenTest` against each of them. |
| `screen-mutants.txt`, `motion-mutants.txt` | The seeds, the mutants and what killed them: those screen lines, and the rules in `ui/Motion.kt` (`MotionMutationTest`). |
| `pictures/` | The sheets in the order of time. Git leaves pictures under `.omo` out, so they are only in the worktree of this work. |

## Which way moves least

| Way | Moves when the answer comes | A gateway without the usage |
|---|---|---|
| Unfold the title with "Reading the usage…", then the values | twice | unfolds and folds away again |
| Keep the room of the title from the start, then unfold the values | once | the title folds away |
| Show nothing before the first answer (chosen) | once | nothing moves |

## What the frames say (`places-after.txt`)

What stands under the usage on the work page of a phone goes from 61 to 357 dp.

| Case | Before the change | After it |
|---|---|---|
| Answer after 100, 500 and 3000 ms | one frame of 216 dp, after one of 80 dp when the read began | 15 frames, the largest 32 dp, none upwards |
| A gateway without the usage | 80 dp down and up again | no frame moves |
| The first read fails or is refused | not measured | 15 frames, the largest 12 dp, none upwards |
| **Retry**, and the answer half a second later | not measured | nothing moves until the answer, then 15 frames, the largest 19 dp, none upwards |
| Another gateway is chosen | one frame of 296 dp | 12 frames, all upwards |
| The page is scrolled down | one frame of 296 dp | no frame moves |
| The side column of an unfolded phone | one frame of 209 dp | 14 frames, the largest 29 dp |

## A very late answer (read in the code)

The place of the usage stays empty until the first answer. The gateway answers at once from what it read in the last ten minutes. A new read asks all
accounts at the same time and gives each request up after 10 s (`src/usage.ts`). If the gateway itself says nothing, the app gives up after 90 s
(`readTimeout` in `Gateway.kt`), and the words about the failure unfold. The tests hold the page still for 12 s.

The tests and the pictures use the test's clock and Robolectric. Nothing here was seen on a phone.

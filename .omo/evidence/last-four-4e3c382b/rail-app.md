# Improvement 939, app part: the mark of the left menu glides up and down

Branch `feat/last-four-rail-app-4e3c382b`, base `4a54ea0ba`.

## What changed and why

- `android/app/src/main/kotlin/dev/zigmini/app/ui/Frame.kt`: `PageItems` lays out the four pages for the bar and for the rail, with the
  direction as its parameter, and has the one `PageMark`. `PageBar` and `PageRail` keep their outer modifiers. Before, each item of the rail
  drew the mark itself, so it vanished at one page and appeared at the other. The nullable `cover` of `PageItem` and its own drawing of the
  glass are gone.
- `.../ui/Motion.kt`: `markSize`, the length of the mark between where items begin and where they end. The place comes from `markEdge`.
- `.../PageMarkScreen.kt` (new): the tests of the mark that were in `PageBarScreenTest`, now run for the bar and for the rail, and one more
  for Android's animations off. `PageBarScreenTest` and `PageRailScreenTest` (new) say where the mark is, and keep their own test of size and fold.
- `MotionGuardTest.kt`: guards 15 and 16 for `markSize`. `android/DESIGN.md`: the page bar and rail, and section 6.

## Runs

All in one android slot, 2026-12-30 21:35 to 21:46 KST, each as `./android/build.sh app-test '<filter>'`.

| Code | Filter | Result |
|---|---|---|
| Old `Frame.kt` (base commit) in a copy of `android/`, all else as in this lane | `dev.zigmini.app.PageRail*` | `PageRailScreenTest` 7 tests, 6 failed |
| This lane | `dev.zigmini.app.Page*` | `PageRailScreenTest` 7, `PageBarScreenTest` 7, `PageBarKeyboardTest` 8, `PagesGuardTest` 9: all pass |
| This lane | `FrameScreenTest`, `MotionGuardTest`, `HandScreenTest`, `MoreScreenTest` | 11, 16, 9 and 11: all pass |

78 tests pass on the new code, none skipped. The old code fails since its mark jumps, for example `without a jump: [1.997, 1.997, ...]` and
`the mark went on from 2.997 to 2.997`. The seventh rail test, for Android's animations off, passes on the old code too: it asks for a jump.

Mutation: `ZGW_MUTANTS=all ./android/build.sh mutation "" dev.zigmini.app.MotionMutationTest`, ended 21:56 KST, new seed 112318905800. 72 mutants
of the rules in `Motion.kt`, 68 run and killed, none survived. The 4 excluded ones are the equivalents that were in the list before. The record is
`rail-app-mutation-seed112318905800.txt` in this folder. Two of the four newly written tests are guards of these mutants.

Pictures: the rail at 932dp, each chosen page, light and dark, full and low-spec look, at 320 and 420 dpi, with text 1, 1.5 and 2 times.
All 96 are the same before and after, to the byte. The test that made them was a scratch file and is not committed.

## Differences from the instructions

- The mutation run had a slot of its own: a run of that kind does not go into an android slot (bug 608).
- Text at 1.5 times makes no item higher. Icon, gap and name are then 48.5dp, still under the least height of 54dp. The test has 1.5 times too,
  and fits the mark to the higher item at 2 times.
- Items of different heights do not occur with today's names, which have one line each. Only guard 16 covers the height on the way.

## Not checked

- No phone and no emulator. The whole app suite did not run, as told. `MoreFirstScreenTest` and `WorkStatusScreenTest` also look at the rail
  and were not in the list, so they did not run.

## Suggested CHANGELOG line

- New (improvement 939, app part, work 4e3c382b): in the app on an unfolded phone, the mark under the chosen item of the left menu slides up or
  down to the item you pick. Before, it vanished at one item and appeared at the other. Why: the operator missed the motion that the bottom menu
  already has. It takes 0.24 seconds and turns around when you pick another item on the way. In low-spec mode, and with Android's animations off,
  it changes at once. Nothing to do after the update.

## Open points

- Not from this change, the pictures before it show the same: from 1.5 times text on, the count badge of the inbox covers a part of its name in
  the rail. At 2 times, longer names end in an ellipsis.

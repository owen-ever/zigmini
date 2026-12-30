# Improvement 939, web part: the mark of the menu glides

Lane `feat/last-four-nav-4e3c382b`, base 4a54ea0ba, 2026-12-30 KST. The operator, on an unfolded phone: the left menu has no
slide when the menu changes. This lane makes the mark of the open screen glide in the left menu of the web page.

Scope. By the parent's order of 21:18 KST this lane does the web part only. The app part (`Frame.kt`, `Motion.kt`, their
tests, `android/DESIGN.md`) belongs to another node. This lane had begun three Android changes (a rule in `Motion.kt`, two
guards in `MotionGuardTest.kt`, a new `PageRailScreenTest.kt`); they were taken back before any Android run, and
`git status` showed nothing under `android/` afterwards.

## Files changed, and why

| File | Change | Why |
|---|---|---|
| `web/motion.js`, `web/motion.d.ts` | `slideMark` moves all four edges of the mark, finds the part that was chosen also by `aria-current="page"`, and takes the group as a third argument | One code for the column, the icons and the bar of a phone; the rows of the menu are no siblings |
| `web/pages.js`, `web/pages.d.ts` | `render` gives the mark through `slideMark`, with the new part `menu` as the group; `mark()` (for a row drawn again) stays at once | Another screen lets the mark glide; where the control stays nothing is measured |
| `web/app.js` | `createPages` gets `menu`; `renderConversations` makes the chat's row once and changes it (`keep`) | A row built anew would lose the mark on its way to it |
| `web/style.css` (menu rules) | The mark is the `::before` of the row with `aria-current="page"`, under the words of all rows (`.side-nav` isolates); ink by `--on` | The mechanism of `.segments`, no mark element |
| `web/theme.css` | Token `--ink-main`; what a material draws has two names, `--material` and `--material-edge` | The mark has to wear the main material with its states; a pseudo-element cannot stand in the theme's `:is()` lists |
| `web/DESIGN.md` | Sections 3 and 6: "The mark of the menu" | The rule and its limits |
| `test/fixtures/switch-page.ts` | The fake page knows four edges (`Box`, `box()`) | The guards read the upper and the lower edge |
| `test/unit/motion-web.guards.ts` | Guards G11 to G14; the `edge-swap` operator also swaps top and bottom | Vertical and horizontal glide, turn on the way, at once |
| `test/unit/pages-web.guards.ts` | The fixture has real controls in a menu; guards P10 to P13; two operators for the one call of `slideMark`; a mutation region for `renderConversations` | Glide on another screen only, the row that is kept |
| `test/mutation/pages-web.test.ts` | Copies `web/app.js` too, takes the two operators | P13 runs `renderConversations` of the mutated copy |
| `.omo/evidence/last-four-4e3c382b/nav-walk.js` | The step that measures the mark in a browser | Point 3 of the order |

New tests: 8 (G11 to G14, P10 to P13). All 8 are mutation guards, run on the shipped files by `test/unit/*-web.test.ts` and
on mutated copies by `test/mutation/*-web.test.ts`.

## What differs from the order, and why

1. `web/theme.css` got more than a menu rule. The mark must show the main material with its states (pointer, press, low-spec).
   A pseudo-element cannot be named in `:is(...)`, and its states come from its row, so the row keeps the material's names and
   the mark draws them. For that the two long values moved into `--material` and `--material-edge`; each state says
   `background` and `box-shadow` again, so every rule of style.css that overrides them wins or loses exactly as before.
   No value of a colour, a line or a shadow changed.
2. `web/pages.js` has no "glide or not" flag. `render` always calls `slideMark` with the control of the open screen. Where that
   control already has the mark, `slideMark` measures nothing and starts nothing, so the first drawing, a new layout and a
   resize cannot move the mark. A flag would have been a switch that no input can observe.
3. The row of the open screen under the pointer now shows the material's own hover look on the mark. Before, the flat hover
   ground of `.nav-item:hover` took the place of the material there (the two rules had the same weight and style.css came later).
4. A change of screens that narrows the menu in the same step (the work screen between 901 and 1279px) lets the mark glide
   inside the new layout, from where the row it leaves stands now. The order says that a change of layout puts the mark in
   place at once; a change of layout alone does. Say so if this case must stand at once as well.

## Runs

Every run went through the heavy slot from the worktree root, with `--clean-env`. Times are KST. Free disk before and after
the three commands: 104.8, 101.6, 101.8 and 102.0 GiB; fseventsd between 5 and 8 MB.

1. One `test` command with four parts, queued 21:27, started 21:47 (20 minutes in the queue; the slots were down to one
   for memory pressure), ended 21:48 with exit 0.
   - The new tests on the old web code. A tree with `web/`, `test/unit`, `test/fixtures` and `src` of the base commit
     4a54ea0ba (`git archive`), and over it this lane's `test/unit/motion-web.guards.ts`, `test/unit/pages-web.guards.ts` and
     `test/fixtures/switch-page.ts`. In that tree: `bun test ./test/unit/motion-web.test.ts ./test/unit/pages-web.test.ts`.
     21:47: 33 pass, 10 fail, 43 tests in 2 files, exit 1. The ten: G05, G06, G11, G12, G13, G14, P10, P11, P12, P13.
     G05 and G06 are older guards: they fail there because the fake page now reads four edges of a move and the old
     `slideMark` names two. P13 fails on the old `renderConversations` at its first drawing: it empties the list with
     `innerHTML` and `appendChild`, which the fake list does not have, so the check that the row is the same element is not
     reached there.
   - The related tests on the new code: every unit test whose test file or guards file reads a file this lane changed, 88
     files (found by grep for theme.css, style.css, pages.js, motion.js, web/app.js, index.html, switch-page and the three
     guards files). `bun test <the 88 files>`, 21:48: 1805 pass, 1 fail, 1806 tests, 36.4 s. The one failure:
     `test/unit/agent-web.test.ts` holds the source line `for (const c of mainConversations(state.conversations))`, which
     this lane had written as a `map`. `renderConversations` got that loop back, with the same behaviour (see run 2).
   - `bun run typecheck` (`tsc --noEmit` over src, test and host): exit 0, 21:48. No TypeScript file changed after it.
   - The browser steps of the next section: 10 steps, each exit 0.
2. One `mutation` command, queued 21:49, started 21:56, ended 21:56, exit 0. First the three touched test files
   (`agent-web`, `pages-web`, `motion-web`): 144 pass, 1 fail of 145. The same test of `agent-web.test.ts` holds a second
   source line, `renderAgentGroup();` right before the loop; the two lines got that order back. Then every mutant:
   motion-web seed 1476883421, 50 of 50 killed; pages-web seed 1653113738, 62 of 62 killed. The code of this run was one
   line order away from the last code, so run 3 did all of it again.
3. The same command on the last code, queued 21:57, started at once, ended 21:58, exit 0.
   - The 88 related files: 1806 pass, 0 fail, 38.9 s.
   - Mutation, `ZGW_MUTATION_COUNT=400 bun run test:mutation motion-web` and the same for `pages-web`: every candidate, with
     a new random seed each. motion-web: seed 1789553501, 50 candidates, 50 killed, none survived. pages-web: seed
     1032697977, 62 candidates (web/pages.js with the two new operators, web/menu.js, `renderConversations` of web/app.js),
     62 killed, none survived. No mutant is listed as equivalent. Records:
     `.omo/evidence/mutation/2026-12-30T125808.925Z-motion-web-seed1789553501.json` and
     `.omo/evidence/mutation/2026-12-30T125816.300Z-pages-web-seed1032697977.json`.
4. Security scan of the staged files right before the commit (`zigmini scan` of the worktree): exit 0, `didScan` true,
   total 0.

## The mark in a real browser

Browser: Aside, the first of the order, through `aside repl` (Chrome 159). Each step opened a tab of its own and closed it
(`OWN_TABS_LEFT 0` at the end). The page came from an isolated gateway of this branch with invented data
(`.omo/evidence/switch-slide-2a31df47/qa-host.ts`: a home and a Bun folder in the temporary folder, port 55974, service names
`dev.zigmini.switch-slide-2a31df47`, printed as `QA_ISOLATION ... refused=[]`; it ended with
`QA_CLEANED root_left=false errors=0`). The names at the top of `~/.zigmini` were the same before and after. No headless Chrome was needed: Aside's page takes `emulateMedia` for reduced motion
and for forced colours, and the page heard both.

How (`nav-walk.js`): the step presses the row of a screen, takes the move that `slideMark` started on the row's `::before`,
holds it and puts it at 0, 1/60 s, 2/60 s and so on (15 frames of the 240 ms), and reads the four edges of the mark from
the row's box and the insets of its `::before`. Nothing waits for a clock. Each look walked chat to work status, back to
the chat, chat to settings (past two rows) and settings to inbox. Places are px of the window.

One change of page, chat to work status, frame by frame:

| Look | Rows (left, top, right, bottom) | The edge that moves, frames 0 to 14, then at rest | The other edges |
|---|---|---|---|
| Wide, 1440x900, light and dark | chat 18,127,241,169; inbox 18,174,241,216; work 18,221,241,263; settings 18,268,241,310 | top: 127, 137.6, 147.6, 157.1, 166.1, 174.6, 182.5, 189.9, 196.8, 202.9, 208.4, 213.1, 216.8, 219.5, 220.9; rest 221 | bottom is top + 42 on every frame; left 18 and right 241 on every frame |
| Icons, 800x900, light and dark | chat 8,57,67,111; inbox 8,116,67,170; work 8,175,67,229; settings 8,234,67,288 | top: 57, 70.3, 82.9, 94.8, 106.1, 116.7, 126.7, 136, 144.6, 152.3, 159.2, 165.1, 169.7, 173.1, 174.8; rest 175 | bottom is top + 54; left 8 and right 67 |
| Phone, 390x844, light and dark | chat 18,774,105,826; inbox 107,774,194,826; work 196,774,283,826; settings 285,774,372,826 | left: 18, 38.1, 57.1, 75, 92, 108.1, 123.1, 137.2, 150.1, 161.8, 172.2, 181, 188.1, 193.1, 195.7; rest 196 | right is left + 87; top 774 and bottom 826 |

Light and dark gave the same places in each width. Over all looks with the page's pace (wide, icons and phone in light and
dark, and wide with forced colours: 7 looks, 28 walks) a script checked every walk: the first frame is exactly where the mark
stood on the row it leaves, the moving edge never goes back, the edges of the other direction stand, the mark keeps its size,
it rests on the box of the new row, the move is 240 ms with `cubic-bezier(0, 0, 0.58, 1)`, the row it left has no mark, and
`aria-current="page"` is on the new row alone. No walk failed a check.

Where nothing glides (12 walks, each checked the same way):

| Look | The page says | After the press |
|---|---|---|
| Low-spec, wide light | `data-lite`, `--move-open` 0s | No move exists; the mark is on the new row at once |
| Low-spec, phone dark | `data-lite`, `--move-open` 0s | The same, sideways |
| Reduced motion, wide light (`emulateMedia({ reducedMotion: "reduce" })`) | `prefers-reduced-motion: reduce` matches, `--move-open` 0s | No move exists; the mark is on the new row at once |

The look of the mark and of the words, read from the page:
- The row itself draws no ground and no shadow. The mark has `z-index: -1` and the corners of its row: 11px wide, 14px as
  icons, 26px in the bar of a phone.
- Ink at rest, light: the open row's words and icon #3e22b0, the other rows' words #3a3d47 and icons #686d7c. Dark: #f1edff,
  and #dbdee1 with #a9aeb8. Low-spec: white words and a white icon on the open row.
- Forced colours (an extra step): the mark draws nothing there (no picture, no shadow), all words are the system's text
  colour, and the open row is told by its name in weight 700. The move still runs, unseen.

Pictures were taken at rest and with the mark held half way, and looked at for wide light, phone light, icons dark and
low-spec phone dark: the mark lies between the rows under their words, and the low-spec mark is the plain violet fill with
white ink. The pictures are not in the repository (`.gitignore` drops pictures under `.omo`). No step reported an error of
the page.

## Not checked

- The app part: another node's.
- `test:all` and the whole unit suite: not run, by order. 88 related files ran.
- Safari and Firefox. The page's pace is 0 there (`@supports not (interactivity: inert)`), so by the rule nothing glides;
  this was not looked at in those browsers.
- The pointer over the mark and a press on it: no picture and no measurement; only the rule was read.
- The chat's row drawn again while the mark is on its way: held by the guards P11 and P13, not filmed in a browser.
- The browser steps ran at 21:48, before `renderConversations` got its `for` loop and its line order back (two rewrites
  without a change of behaviour, which the unit tests of run 3 hold). The last code was not opened in a browser again.
- Forced colours before this change: not measured. A guess, not a finding: it looked the same, because the forced colours
  take the picture and the shadow from a button as well.
- Every other button that the two new names of theme.css now paint: the 88 test files and the pages of the browser steps
  showed nothing wrong, but the buttons were not compared one by one with the page before.
- The cost of the move in CPU: not measured.

## Suggested CHANGELOG line (Unreleased)

- New (improvement 939, web): the mark of the open screen in the left menu glides to the row of the new screen, as the mark of
  the phone app's page bar does: down or up the menu, between its icons when the menu is narrow, and sideways in the bar at the
  bottom of a phone. Why: the menu changed without any motion, so the eye lost where it was. The screen itself still changes
  at once. With the low-spec switch, with reduced motion and in a browser without the page's moves the mark changes at once.
  The row of the open screen now shows the pointer on its mark in the button material's own way. No setting, no migration.

## Open points

1. The work screen between 901 and 1279px narrows the menu in the same step. The mark glides inside the new layout then
   (point 4 above). Decide whether it must stand at once.
2. The hover look of the open row changed (point 3 above).
3. `web/theme.css` now paints every button of the page through `--material` and `--material-edge`. The values are the same
   text as before; a look at the buttons in the release's screen check is still worth it.
4. In forced colours the open row has no ground, only its bold name. A ground in a system colour there would be a new
   improvement, not part of this one.
5. As icons (`.app.rail`) the name of the open row has weight 600, as before this work: the rule of the icons is stronger
   than the rule of the open row.

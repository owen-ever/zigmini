# Work 08362dce: first-run tour, step 2 Next button and profile step

Branch `feat/tour-profile-next-08362dce`, from `origin/dev` 5a774c7f.

## Change

- Step 2 (sidebar, `click`) now also shows Next (`next: true`). Hint: `tour.hint.clickNext`.
- New step 3 `profile` (`advance: "edit"`, target `#owner-profile`, `drawer: true`). The element stays usable: no shield, no inert mark.
  A double-click opens the page's own nickname field (`web/profile.js` `editNickname`). The tour saves nothing. Esc inside the
  field keeps the old name and does not end the tour. Only Next goes on.
- Phone: `body[data-tour-step="profile"] .app.tour-drawer .sidebar-foot { display: grid; }`. The step mark is now set in
  `reveal()` before the visibility check, so the phone step is not skipped.
- Position: right after the sidebar step. The name lives in the sidebar foot (same drawer on a phone), and step 2 keeps its number.

## Unit and guard tests

- `bun test test/unit/tour-web.test.ts`: 35 pass, 0 fail.
- New guards (all mutation guards): sidebar Next, profile step, profile step keys, and the bug 431 focus case in the T23-B3 guard.
- New guards on the old code (origin/dev 5a774c7f): `guards-on-origin-dev-5a774c7f.txt`, 18 of 28 guards fail, the new ones included.
- Bug 431 tour mutant (`switchMode` `&&` -> `||`): applied by hand, no guard caught it before; after the change the
  "T23-B3 sidebar step" guard catches it.

## Mutation runs (local, `bun run heavy mutation -- bun run test:mutation tour-web`, clean `env -i`)

- `mutation/*-tour-web-seed409718852.json`: random seed 409718852, 16/16 killed (before the bug 431 guard was added).
- `mutation/*-tour-web-seed1860958640.json`: seed 1860958640 (bug 431 seed), 16/16 killed.

## Screen QA (isolated gateway with the fake model, Aside CLI repl, `test/fixtures/tour-web-qa.ts`)

- `before/`: origin/dev copy. Step 2 shows only Skip, count "2/7". Captures `task-23-desktop-2-sidebar.png`, `task-23-mobile-2-sidebar.png`.
- `after/`: this branch. 4 runs pass (desktop 1440x900, light scheme, mobile 390x844, missing target).
  Captures: `task-23-{desktop,mobile}-2-sidebar.png` (Next shown), `task-23-{desktop,mobile}-3-profile.png`,
  `task-23-{desktop,mobile}-3b-profile-edit.png`, `task-23-desktop-3c-profile-saved.png`.
- PNG files are git-ignored and stay on disk. Raw `run.log` files are not committed (they hold local paths).

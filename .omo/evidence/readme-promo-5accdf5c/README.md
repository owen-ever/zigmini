# Evidence: README promo rewrite and setup guide (work 5accdf5c)

Branch `docs/readme-promo-5accdf5c`. Tested commit `a437bef6` (branch on origin/dev `9a97691e`). Merge of origin/dev `4b8805c9` into the branch: `ac3dd188` (CHANGELOG conflict resolved by keeping both entries).

## Section disposition (old README -> new place)

| Old README section | Now | Reason |
|---|---|---|
| Intro paragraph | README (rewritten) | Project pitch |
| Super quick start | docs/setup.md | Install process |
| Requirements | docs/setup.md (verbatim), README short list | Install process; supported platforms stay in README |
| Permission notice | docs/setup.md (verbatim), README short notice before Install | Consent process; the safety notice stays in README |
| Install, Install without the browser | docs/setup.md | Install process |
| External access, Phone registration, App signing fingerprint | docs/setup.md | Phone setup |
| User manual | README "Documentation" list | Docs list |
| Attaching files from the gateway Mac | Link to docs/manual.md "Files on this Mac" | The manual covers every fact (also 5.4 for Mac access denied) |
| Completed-answer statistics, Voice, Security check, Update, Commands, Agent rules, Troubleshooting, Uninstall | docs/setup.md | Setup and operation reference |
| License | README (verbatim) | Open-source essential |
| (new) Why, Key features, How it works, Install pointer, Documentation, Project status, Contributing, Reporting security problems | README | Open-source essentials |

## Verbatim move

A script compared each moved section of docs/setup.md and docs/setup.ko.md with origin/dev README.md / README.ko.md after rebasing relative links from the repository root to docs/. Result: all 15 sections SAME in both languages. Only relative link paths changed (for example `docs/manual.md#tool-permissions` -> `manual.md#tool-permissions`, `CHANGELOG.md` -> `../CHANGELOG.md`). New text in the setup guides: title, intro paragraph and the contents list.

## Links and code that read the README

- Before the test changes, `bun test test/unit/doc-links.test.ts test/unit/fresh-install-check.test.ts` failed 1 test: `zshrc-bun-lines-are-the-readme-command` (README no longer has the Bun printf line).
- After: 36 pass, 0 fail. doc-links now also covers README.ko.md and checks `zigmini <command>` in README.md and docs/setup.md.
- Probes (temporary, restored, probe file removed): old scope without README.ko.md fails the new assertion; a bogus command in docs/setup.md fails the command check; a broken anchor in README.ko.md fails the link check.
- `bun test test/unit/package-shape.test.ts`: 21 pass, 0 fail. `npm pack --dry-run` ships README.md, README.ko.md, docs/manual.md, docs/manual.ko.md; docs/setup*.md are not shipped (package-shape keeps docs/ to the manual).
- npm page check (own Aside tab, closed): npmjs.com rewrites README relative links to `https://github.com/owen-ever/zigmini/blob/HEAD/<path>`, so the setup guide links work on the npm page once main has the file.

## GitHub rendering (branch view, own Aside tabs, all closed)

| File | h1 | h2 | h3 | tables | images | broken images | visible "IMAGE:" | visible "<!--" |
|---|---|---|---|---|---|---|---|---|
| README.md | 1 | 10 | 4 | 0 | 0 | 0 | no | no |
| README.ko.md | 1 | 10 | 4 | 0 | 0 | 0 | no | no |
| docs/setup.md | 1 | 16 | 2 | 3 | 0 | 0 | no | yes, only inside the `<!--id:...-->` code spans of Agent rules (moved text) |
| docs/setup.ko.md | 1 | 16 | 2 | 3 | 0 | 0 | no | same as above |

README.md at 390 px width: no horizontal overflow. Screenshots (not committed, they show the signed-in GitHub header): `~/Documents/zigmini-output/readme-promo-5accdf5c/`.

## Full test

`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun run test:all` on `a437bef6`: exit 0. Unit `TEST_SPLIT result shared=430 alone=5 failed=none`, contract `TEST_SPLIT result shared=152 alone=3 failed=none`, `TREE_CHECK result clean`. No `(fail)` line. The `~/.zigmini` file list (depth 3, without heavy-slots) was the same before and after.

After the merge of origin/dev `4b8805c9`: `zigmini merge-check --tested a437bef6 --branch HEAD --target origin/dev` -> `{"verdict":"docs_only","files":2,"docs":2}`, exit 0, so no new full test.

## Mutation

`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation --clean-env -- bun run test:mutation` (changed-file selection, new seeds): `MUTATION_RUN files=3 passed=3 failed=0 timedOut=0 notRun=0`, `MUTATION_ANCHORS checked=3250 missing=0`.

| Suite | Target | Seed | Result | Evidence |
|---|---|---|---|---|
| fresh-install-check.test.ts | scripts/fresh-install-check.ts | 1516766772 | killed 20/20 (sample of 222) | `mutation/2026-12-17T173141.033Z-fresh-install-check-seed1516766772.json` |
| fresh-install-page.test.ts | scripts/fresh-install-check.ts | 1701869595 | killed 27/27 | `mutation/2026-12-17T173143.094Z-fresh-install-page-seed1701869595.json` |
| accounts-api.test.ts | targets unknown, selected by rule | 1648440058 | 133 mutants, 0 survived | `mutation/web-onboarding-login-task-4-seed1648440058.json` |

Selection record: `mutation/2026-12-17T173120.221Z-mutation-select.json`.

## Security scan

Before the first commit: `zigmini scan` on the worktree -> exit 0, `didScan:true`, `total:0`, baseline revision 6.

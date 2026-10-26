# UI 185/199 development integration

## Authorization and input

- Work `4848f076`, command 5, received 2026-10-26.
- The user authorized one integration into dev and a normal push after passing checks.
- Checkout: `~/Developer/zigmini-ui-184-185-4848f076`.
- Branch: `fix/header-scroll-184-185`.
- Preserved commits: `23f104d9` (185), `36737ad9` (199).
- Incoming dev: `df09d999ba964479b83688186ac9b78154dc9587`.
- Merge is staged but not committed. Only CHANGELOG conflicted; both Unreleased lists were retained.
- Header reservation and message gutter remain unchanged. Incoming diagram, security inbox, consent and notification behavior is retained.
- Bug 184 remains unconfirmed; bug 202 is recorded only. No release or installation is authorized.

## Verification topology

One native mass-ulw run covers the test phase:

1. Full suite, Android suite and web mutation producers can start independently.
2. Android header mutation follows the Android suite to avoid shared Gradle output races.
3. One receipt verifier depends on all four producers and checks the actual logs and generated receipts.

The producers are mechanical command/evidence tasks, so they use the quick category.
The parent handles the merge, real UI checks, final security gate and Git integration.
Each producer writes only its named report and generated local test output.
No producer changes source, stages files, commits or pushes.

## Commands and pass criteria

All commands use Bun 1.4.2 and the installed OMO 5.1.35-zgw.8 where an engine is needed.
Keep actual USER, LOGNAME and the existing private-list input. Clear only ZIGMINI_HOME and ZGW_HOME before acquiring a heavy slot.

| Target | Command inside the checkout | Pass criterion |
| --- | --- | --- |
| Full combined tree | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` | Exit 0; typecheck, unit and contract suites pass |
| Android combined tree | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test` | Exit 0; core/app tests and debug APK build pass |
| Web 185 source mutations | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation chat-overflow-web` | Fresh seed, 24 selected mutants, zero survivors, exit 0 |
| Android 199 compiled-source mutations | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- ./android/build.sh mutation <fresh-seed> dev.zigmini.app.HeaderLayoutMutationTest` | Fresh seed, zero surviving behavioral mutants, documented equivalent mutants, exit 0 |
| Final proposed files and retained Git history | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/unit/private-strings.test.ts -t 'every file git tracks|every commit, tag and file reachable'` | Both fixed gates pass, zero findings |

Set the existing mutation evidence directory to `.omo/evidence/ui-185-199-dev/mutation`.
Set the web mutation count to 24. The legacy mutation runner's supplemental lock uses an owned path under `.omo/tmp/ui185199-command5`, not the retired global lock.
Each heavy command owns a separate slot. Global maximum is two; mutation maximum is one.
Bound each command to 30 minutes, retain failures and clean owned test resources.
Raw logs belong in ignored `.omo/tmp/ui185199-command5`; public reports use `~` and omit private values.

## Security inputs

All remote PR refs were fetched into this isolated checkout without changing the remote.
The fixed scope in dev excludes only historical PR 1-19 head/merge roots.
Retained branches, tags, PR 20/21, HEAD and shared objects remain inspected.
The original 14,922-finding receipt remains unchanged as historical evidence.

The previous generic package scan incorrectly received all repository files.
Its 74 synthetic fixture-path findings are documented in the incoming
`.omo/evidence/diagrams-180-dev/security-input-correction.md`.
Reassess all proposed repository files with the binding fixed repository gate.
Do not add allow entries, change detection rules or use a one-off privacy checker.
Raw native XML stays local and untracked; the previously reviewed public projection stays proposed.

## UI and completion

Inspect only 185 web navigation and 199 Android header surfaces affected by the combination.
Reuse existing helpers and keep old captures intact by using new capture names.
Check normal and 1.5x Android text, narrow web widths and desktop, existing navigation and control actions.
Browser order is Aside CLI, attached BrowserSkill, then owned headless Chrome with fake media devices.
Use owned background tabs or an owned emulator only; do not install on the phone.

After passing checks, commit the verified merge with the authorized public identity,
integrate it once into local dev and push dev without creating a PR.
Verify remote dev points to the integration commit and the verified tree.
The old refs watcher completed before command 5; its terminal handle is no longer live.
Remove only owned execution resources, preserve code, artifacts and failed-run evidence, then report command 5.

# Bugs 185 and 199: isolated execution plan

## Effective objective after command 3

Fix only web navigation overlap (185) and Android header model-picker width starvation (199).
Keep 184 unconfirmed, preserving the original report and the original-APK/TPS evidence that did not reproduce voice clipping.
Compare the original and fixed APK at the same 360dp width that loses the model picker, including default/1.5 font, voice available, long model name and inbox count.
Reuse all passed web evidence. No work-status user-box fix (198), no third UI fix, no new test category.
The original plan below is retained for provenance: its Android implementation and final QA rows now refer to 199, while the 411dp original-voice investigation remains evidence for unconfirmed 184.
Existing evidence paths named `ui-184-185/android-184` are retained rather than recreated.
All permissions, security gates and single dev integration conditions remain unchanged.

- Work: 4848f076, latest command 3.
- Baseline: remote dev `55fd077a29e5084f84123f5c6cd498918d93a984`, confirmed before cloning.
- Branch: `fix/header-scroll-184-185`.
- Checkout: `~/Developer/zigmini-ui-184-185-4848f076`.
- Only local edits, verification and documentation are authorized. Commits, dev integration and push require a later decision.
- Engine, if needed: installed `5.1.35-zgw.8`. No real model calls.

## Execution graph and ownership

The mass-ulw planning rules produce two independent components. Android is a parallel implementation lane; the parent owns web and shared evidence. These independent lanes use a background task rather than a dependency-free workflow. Each lane owns its implementation and proof. The parent joins both lanes for final checks and documentation. One independent reviewer starts only after that join.

1. Read existing code, tests, original evidence and fixed security/mutation commands.
2. Reproduce 184 and 185 independently, preserving the first failing evidence.
3. Android lane (`visual-engineering`: Compose layout and native accessibility) owns only the header in `Screens.kt`, header regression/mutation tests, relevant Android design text and `android-184/` evidence. It does not change settings, work status or notification behavior.
4. Parent web lane owns `web/style.css`, adjacent scroll regression/mutation tests, relevant web design text and `web-185/` evidence.
5. Each lane captures and directly inspects the real surface after its last product edit.
6. Parent runs the final integrated test gates and fixed security checks, then updates the two numbered backlog entries and `CHANGELOG.md`.
7. One read-only reviewer inspects source, screenshots, test results, accessibility, failure preservation, security boundaries and cleanup. The same reviewer checks any corrections.
8. Report local completion separately from dev integration. Request commit/integration/push authorization only with concrete results. An outstanding full-history security failure blocks integration.

Common documents are parent-owned. Other checkouts are read-only. No commits, version changes, deployment, production database access or phone operations.

## Verification contract

| Item | Target and inputs | Command or surface | Pass condition and evidence | Owner |
| --- | --- | --- | --- | --- |
| 184 reproduction | API 36 arm64 owned emulator, 1080x1920, font scale 1.0 and 1.5, voice available, long model label, inbox count | Actual installed debug app and native hierarchy | Preserve original overflow; fixed voice/inbox/status/model bounds stay in header; actions and accessible names remain usable | Android lane |
| 184 regression | Existing Compose/Robolectric harness | `./android/build.sh app-test dev.zigmini.app.HeaderLayoutTest` | Bounds and action assertions fail on original layout and pass after fix | Android lane |
| 184 final suite | Current combined source | `./android/build.sh test` | Exit 0 for core tests, app unit tests and APK assembly | Parent after lane join |
| 184 mutation | Source mutation with new random seed using existing Android mutation framework | `./android/build.sh mutation` with existing target selection if available | Selected source mutants killed, survivors 0; seed and mutations retained | Android lane, coordinated with parent |
| 185 reproduction and QA | Real web app, synthetic long history, last compaction notice and ordinary message, 320/390/1440 widths, light/dark | Aside CLI/repl first; owned tab only | No text/control rectangle overlap; top/bottom/unread movement and existing scroll behavior work; screenshots directly inspected | Parent |
| 185 regression and mutation | Existing adjacent web test and mutation framework | Focused `bun test` and `bun run test:mutation` target | Regression fails when the source layout defect is restored; new guard tests at least 20% of added tests; seed and mutations retained | Parent |
| Integrated gates | Baseline plus both changes, same runtime/input | `bun run test:all` | Typecheck, units, contracts and integrated security checks pass; first failures remain visible | Parent |
| Security | All intended source/tests/docs/evidence/artifacts, all reachable remote refs | Existing `security-check.test.ts`, private-strings tests and existing artifact scan command after reading CLI | Findings 0; report only categories/counts; full-history failure is never replaced by narrowed refs | Parent |
| Independent review | Final source, complete fresh capture set, checks and cleanup | One read-only reviewer | No blocking findings; same reviewer closes corrections | Reviewer |

Use `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <kind> -- <command>` for heavy commands. Test and capture use test slots; builds use android; mutation uses mutation with the repository's nested-slot rules checked before execution. Global maximum is two. Keep time bounds and exit codes. Read fseventsd and large process memory plus free disk before and after.

No fixed sleeps, retry-until-pass, weakened assertions, security allowlist changes or pure-prose assertions. Reuse successful evidence for identical code/input. A failure warrants only the corresponding minimal fix and rerun.

## Cleanup and conflicts

- Stop only owned servers, emulator, browser tabs, bridges, engine children and monitors. Delete only owned temporary fixtures. Preserve source, APKs, screenshots and test evidence.
- `Screens.kt` also has a separate settings/work-status change in another task. Merge header hunks only.
- Diagram work has its own content-specific spacing in Android and CSS. Do not count or overwrite it as either fix.
- Release-preparation documents have uncommitted post-publication edits. Merge only the 184/185 entries and new Unreleased lines after authorization.
- Home paths in committed evidence use `~`. Never publish local account names, keys, tokens, credentials or internal connection details.

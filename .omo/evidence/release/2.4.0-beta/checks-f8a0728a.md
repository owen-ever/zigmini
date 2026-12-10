# 2.4.0-beta release commit checks (f8a0728a, work d6a14a6d)

Release commit f8a0728a on release/2.4.0-beta, base origin/dev 1d71ff7d. Full logs stay outside the repository.

## Operator decision

Command 7 (operator answer "버전 시험만 돌림", 2026-12-10): stop the full `test:all` of the release commit and run only the tests that read the files the release commit changes. The full `test:all` started at 21:50 KST was stopped (no process of this work left).

## Why the rest reuses 73fbc51f

- `git diff --name-only 73fbc51f 1d71ff7d` lists 0 files: the dev merge 1d71ff7d has the same tree as 73fbc51f, whose `test:all` passed (20:32-21:47 KST, unit 403/5 and contract 143/3 failed=none, tree clean).
- `git diff --name-only 1d71ff7d f8a0728a` lists 7 files: `package.json` (version), `android/app/build.gradle.kts` (versionCode, versionName), `CHANGELOG.md`, `docs/patch-notes-next.md`, `docs/releases/2.4.0-beta.md`, `docs/releases/2.4.0-beta.ko.md`, `.omo/evidence/release/2.4.0-beta/checks-797ef7be.md`.
- Every other test reads none of these files, so its 73fbc51f result stands.
- Android: `android/` other than the version lines has not changed since 797ef7be, whose `./android/build.sh test` passed (BUILD SUCCESSFUL, 15:32-15:38 KST).

## Tests that read the changed files (run on f8a0728a)

Found with `grep` over `test/` for `package.json`, `build.gradle.kts`, `CHANGELOG`, `patch-notes-next`, `docs/releases`, `versionCode`, `versionName` and repository-wide scans, then narrowed to files that read this repository's copy.

| Test file | Reason (file:line) |
|---|---|
| test/unit/release-pack.test.ts | package version equals the Gradle versionName (`:41-43`); release-pack guards read the root package.json (`release-pack.guards.ts:25`) |
| test/unit/package-shape.test.ts | root package.json and `packageVersion()` (`:9`, `:52`) |
| test/unit/document-package.test.ts | root package.json (`:9`, `:32`) |
| test/unit/app-download.test.ts | root package.json files (`:137`) |
| test/unit/enroll.test.ts | VERSION from the root package.json (`:17`) |
| test/unit/generation-snapshot-load.test.ts | guards compare the root package.json version (`generation-snapshot-load.guards.ts:95`) |
| test/unit/agent-rules.test.ts | root package.json files (`:78`) |
| test/unit/ci-workflow.test.ts | root package.json scripts (`:43`) |
| test/unit/consent.test.ts | root package.json zigmini notice (`:29`) |
| test/unit/test-split.test.ts | root package.json scripts (`:21`) |
| test/unit/manual.test.ts | root package.json files (`:22`) |
| test/unit/doc-links.test.ts | links in every tracked document, CHANGELOG and release notes included (`git ls-files`, `:64`) |
| test/unit/private-strings.test.ts | privacy scan of every tracked file (`:91`), run alone (timing list, bug 270) |
| test/unit/hub.test.ts | `/version` text (ambiguous, included) |
| test/unit/fresh-install-check.test.ts | reads repository docs (`fresh-install-check.guards.ts:203`, `:233`) (ambiguous, included) |
| test/contract/housekeeping.contract.test.ts | copies and reads the root package.json version (`:575-577`, `:707`) |
| `tsc --noEmit` | type check of the tree (ambiguous, included) |

Excluded after reading: tests that write their own temporary `package.json` (update-helper, update-text, version, release-publish, docker-image-check, gc, merge-check, merge-turn, security-scan-cli-allow), and fixtures that only copy the file into mutant trees.

## Mutation

Fresh seeds for the eight mutation files the fix branch changed: blocked-main-question, work-question-release, git-guard-allow, git-guard-recheck, private-strings, session-entries, agent-isolation-t04, agent-isolation-t06. private-strings survivors inside the bug 320 list (28 mutants of seed 414842962) count as known (command 4).

## Results

| Check | Time (KST) | Result |
|---|---|---|
| `tsc --noEmit` | 22:30 | pass |
| 14 unit files above (one `bun test`) | 22:30-22:31 | 372 pass, 0 fail |
| test/unit/private-strings.test.ts (alone) | 22:31-22:33 | 28 pass, 0 fail |
| test/contract/housekeeping.contract.test.ts (contract engine 5.1.79-zgw.18) | 22:33 | 4 pass, 0 fail |
| Mutation, 8 changed guard files, fresh seeds | 22:33-22:38 | 8/8 files passed: t04 587948584 12/12, t06 1450981055 12/12, blocked-main-question 1601197595 12/12, git-guard-allow 1075110340 10/10, git-guard-recheck 276215730 16/16, private-strings 999151630 20/20, session-entries 305582482 20/20, work-question-release 1953396161 12/12 |

Command: `bun run heavy test --clean-env -- sh -c "tsc --noEmit && bun test <14 unit files> && bun test test/unit/private-strings.test.ts && ZGW_OMO_BIN=<contract engine> bun test test/contract/housekeeping.contract.test.ts"`, then `bun run heavy mutation --clean-env -- bun run test:mutation <8 files>`. No failure, no known failure needed.

# 0.9.0-beta.3 release verification (local checks replacing CI)

Work beb7346e. Operator permission (decision 6da659a8): "발행까지, 업데이트는 내가"
(PR merge as merge commit, tag v0.9.0-beta.3, npm publish, signed APK on GitHub
Pre-release) and "이번만 로컬 검사" (for this version only, local checks on the same
release source instead of the required GitHub CI; GitHub Actions is not run by hand).
Not permitted: Mac gateway update or restart, production engine replacement, phone
installation.

## Source

- Base: origin/dev `f507d01a` (compaction recovery, bugs 223-227, engine revision 3;
  bug 222 release procedure from `54b90969`). 25 commits ahead of main `78cb593c`.
- Version commit on `release/0.9.0-beta.3`: package 0.9.0-beta.3, Android
  versionName 0.9.0-beta.3, versionCode 29, CHANGELOG section, release notes and user
  documents in English and Korean, patch notes status of 222-227.

## Candidate engine

`5.1.48-zgw.3` built in a work-owned temporary folder with the existing installer
(`installStock("5.1.48")`, `buildPatched("5.1.48")` under `bun run heavy omo-check`).
The manifest (`07e43484…d0d9`), the five patch files and all 67 target files match
`../compaction-recovery-a2a758aa/engine/auto-off-candidate-hashes.json`. The checks
below select it explicitly with `ZGW_OMO_BIN`.

## Checks on the release tree (2026-10-29 KST)

| Check | Result |
| --- | --- |
| `bun run test:all`, clean environment (`env -i`), candidate engine, Git scope = origin mirror (156 refs) + this release branch | EXIT=0. Typecheck pass. Unit 2,837 pass / 0 fail (170 files). Contract 164 pass / 1 opt-in skip / 0 fail (165 tests, 53 files). 23:20:04-23:31:21 |
| Security check inside that run | `every file git tracks …` pass; `every commit, tag and file reachable from the refs …` pass. 0 findings. The real `USER`/`LOGNAME` and the release Mac's private string list were present |
| `./android/build.sh test` (CI `android` job tasks `:core:test :app:testDebugUnitTest :app:assembleDebug`) | BUILD SUCCESSFUL in 5m 3s, EXIT=0. 85 XML suites, 593 cases: 592 pass, 0 failure, 0 error, 1 existing live-only skip. 23:20:05-23:25:10 |
| `bun run test:mutation`, fresh random seeds, clean environment, candidate engine | `MUTATION_RUN files=116 passed=114 failed=2 timedOut=0 notRun=0 seconds=827`. 102 result files, 1,340 sampled mutants, **0 survivors**, 102 distinct fresh seeds. 23:25-23:38:58 |

Commands and raw logs are in the work's results directory (outside the repository):
`logs/release-test-all.log`, `logs/release-android-test.log`, `logs/release-mutation.log`,
`logs/engine-build.log`, `engine-hash-check.json`.

### The two mutation failures are the recorded bugs 228 and 229

Both are control-run failures of unmutated code, not survivors, and both reproduce on
the unchanged base commit `f507d01a` (`logs/base-mutation-2files.log`:
`MUTATION_RUN files=2 passed=0 failed=2`, same two errors):

- `harness-mcp-isolation.test.ts`: `mcp-isolation guard: error: omo bridge exited before
  ready` - the bridge socket path exceeds the 103-byte limit under the runner's per-file
  `TMPDIR` (bug 228).
- `version.test.ts`: `mutation_control_killed: default-compat-pin-is-reported` - the guard
  in `test/unit/version.guards.ts` requires the text `5.1.44 / senpi 2026.10.21-3`, while
  the shipped pin is OMO 5.1.48 / senpi 2026.10.25-2 (bug 229). The ordinary unit suite
  passes; only this mutation guard holds the old pin.

Both are test-harness defects with no product effect, recorded before this release and
unchanged by the version commit.

## Publication

- Published on 2026-10-29 KST: npm `latest` and GitHub Pre-release `v0.9.0-beta.3` (prerelease, not draft; published at 23:51:12 KST).
- Published source: main merge `2c3b0d6a5aa6078593122d32cb19f0cacc4d178d` (PR 24), tree `1b3bdef36ebd01c573a4587288cf7b090208b01e`, equal to the checked release tree; tag `v0.9.0-beta.3` (object `8955a0b0`).
- npm tarball 15563080 bytes, sha256 `c5f50c21304eae4fd671d405be99603d93f00af29930199939921090e9e6b49d`, 231 files, registry shasum `04e68c76…0786`. Signed APK 9466889 bytes, versionCode 29, sha256 `72d0d7e270137e2afd26c76e6bd725fca0ee7d2acbccab2e08769911554e0113`, certificate sha256 `f0abb3b2…778c` (unchanged release key).
- The downloaded npm tarball and the downloaded GitHub asset are byte-identical to the checked local files (`cmp` exit 0). npm `dist-tags.latest` is 0.9.0-beta.3, and the registry document has no location field (`_resolved`, `_from`, `_where`, `_location`).
- This is a post-publication record; the tag and the package bytes are unchanged. No installed gateway or engine was updated or restarted, and no phone app was installed.

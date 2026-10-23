# Local preparation checks

These are bounded metadata and fixed security checks, not final release packaging.
Bun 1.4.2; shared test slot; each monitor bounded to300seconds.
Metadata monitor: mon_MP0RXQS3VF7ACVHD. Security monitor: mon_QPWMNQ11NCPZ176P.

## Package and release metadata

```text
status: completed exit_code: 0
$ bun host/heavy-slot.ts run test -- bun test test/unit/package-shape.test.ts test/unit/release-pack.test.ts
bun test v1.4.2 (744846f84)

test/unit/package-shape.test.ts:
✓ package.json describes an installable public package [0.06ms]
✓ npm pack --dry-run of this repository has every required file and no forbidden one [849.65ms]
✓ a test file added to the files allow list makes the shape check fail [130.81ms]
✓ packDryRun fails loudly when npm cannot pack the directory [124.88ms]
✓ the shipped license files exist and name the right terms [0.14ms]
✓ the CLI answers --version with the package version and --help with the usage [0.13ms]
✓ the CLI refuses an unknown command with exit code 2 and no stdout [0.02ms]
✓ bin/zigmini --version prints the package.json version through Bun [744.96ms]
✓ bin/zigmini without Bun on PATH exits 127 with the install hint [56.91ms]
✓ package.json has no install-time script and bin/zigmini is executable [0.11ms]
✓ guard (unmutated): a complete small package has no violations and the limits are the plan's [0.12ms]
✓ guard (unmutated): each missing required file is reported by name [0.11ms]
✓ guard (unmutated): forbidden paths are reported and near-miss names are not [0.16ms]
✓ guard (unmutated): the size limit is inclusive and one byte over is reported [0.03ms]
✓ guard (unmutated): manifest fields that decide installability are checked one by one [0.06ms]
✓ guard (unmutated): install-time scripts are rejected [0.03ms]
✓ guard (unmutated): npm pack output is parsed and anything else is refused [0.28ms]
✓ guard (unmutated): a missing Bun stops with 127 and the install hint [64.18ms]
✓ guard (unmutated): an unsupported platform stops with 2 before Bun is looked for [683.75ms]
✓ guard (unmutated): the launcher runs src/cli/main.ts of its own package with the arguments, also through symlinks [394.09ms]

test/unit/release-pack.test.ts:
✓ guard (unmutated): a clean tree tagged v<version> passes; a dirty tree and a missing or different tag are reported [0.90ms]
✓ guard (unmutated): npm whoami gives the user only on success with a name [0.02ms]
✓ guard (unmutated): npm view decides free, ours, taken, owner unknown and error [0.13ms]
✓ guard (unmutated): the Gradle versionCode and versionName are read and a missing one gives null [0.08ms]
✓ guard (unmutated): the shipped permission notice must equal the reference in version, text and sha256 [0.17ms]
✓ guard (unmutated): npm pack --json output is parsed and anything else is refused [0.11ms]
✓ guard (unmutated): the tarball checks report size over the limit, forbidden files and a missing or different APK [0.13ms]
✓ guard (unmutated): a clean tagged repository gives a tarball whose APK matches zigmini.apk.json, an evidence file and the publish command [387.17ms]
✓ guard (unmutated): an APK and tarball left by an earlier run are replaced, not packed stale [371.39ms]
✓ guard (unmutated): a logged-in maintainer gets no login hint and an unknown owner only a warning [738.42ms]
✓ guard (unmutated): a dirty tree, a wrong tag, a wrong Android versionName or a changed notice stops before the APK build [464.29ms]
✓ guard (unmutated): a secret in a packed file, a taken name or a registry error stops before the APK build [531.96ms]
✓ guard (unmutated): a failed git, npm pack --dry-run or npm pack stops with the first error line and leaves no tarball [464.65ms]
✓ guard (unmutated): a failed APK build or a secret found in the tarball stops and leaves no tarball [1036.38ms]
✓ the CLI takes no arguments and exits 2 with the usage on stderr [15.01ms]
✓ the release APK and its manifest stay out of git while the files allow list still ships assets/ [0.13ms]
✓ the package version and the Android versionName agree, as release-pack requires [0.07ms]

 37 pass
 0 fail
 39 expect() calls
Ran 37 tests across 2 files. [7.11s]
```

## Fixed file/package security

New preparation files present at this run were included with git add -N in the owned index.
Later handoff/review records will receive a final fixed tracked-file scan.
History is unchanged and its reviewed dev proof is reused, not re-executed here.

```text
status: completed exit_code: 0
$ bun host/heavy-slot.ts run test -- bun test test/unit/private-strings.test.ts -t "every file git tracks|the files npm would pack"
bun test v1.4.2 (744846f84)

test/unit/private-strings.test.ts:
✓ every file git tracks has no private string, home folder path or user name of this Mac [8748.10ms]
✓ the files npm would pack and the APK sources have no private string [1672.80ms]

 2 pass
 18 filtered out
 0 fail
 2 expect() calls
Ran 2 tests across 1 file. [10.44s]
```

## LSP availability

Biome and kotlin-lsp are not installed. No LSP diagnostic pass is claimed.
Existing metadata tests parsed package JSON, matched Android versionName and exercised the actual CLI version.

## Scope

No new test was added. Test filtering selects only the existing required security gates; it changes no test predicate.
The original full implementation, Android and mutation gates remain reused with limits in evidence.md.

## Appended handoff and provenance records

After adding handoff.md, source.json, package-inputs.json and qa.md with
intent-to-add, monitor mon_DEXDHNA08Z51463Q ran the same fixed tracked-file gate.
Result: 1pass,0fail,19filtered,exit0,8.75seconds. This is a new-input scan,
not a repeated implementation gate. A final review report will be included
in the final tracked-file scan after it is saved.

The first all-additions whitespace check found an extra blank line at EOF
in this file and unreleased-history.md (exit2). The lead removed the extra
blank and added an archive end marker without deleting preserved content.
The corrected `git diff --check` returned exit0.

## Resources and cleanup

Before checks: fseventsd RSS10,288KiB,1.4%CPU; largest listed Bun
RSS2,397,568KiB;46GiB disk available.
After checks: fseventsd RSS7,248KiB,0.5%CPU; largest listed Bun
RSS2,449,424KiB,21.8%CPU;46GiB disk available. No resource exhaustion observed.

Both bounded check monitors and the appended-file monitor finished normally.
An obsolete read-only Git pager session was explicitly killed after its
results had been collected with noninteractive commands. No owned gateway,
bridge, browser, emulator or provider session was started. Test fixtures clean
their temporary directories in finally. The worktree and evidence remain.

## Final review and report-file gate

The same independent reviewer returned APPROVE with no blockers after the
documented applicability supplement. Its complete verdict is final-review.md;
the initial REJECT remains in final-review-initial.md.

After saving that verdict, monitor mon_VEYDPY3EX0BVSNJ1 ran the unchanged
tracked-file security test through the shared test slot with a300second bound.
Result: 1pass,0fail,exit0,8.69seconds. The tracked input included all25 local
preparation changes (10product/docs/metadata and15evidence files).
No source, test, rule, allowlist or candidate changed.

The review worktree lock was released after review. All child reviews finished.
This result paragraph is the last authored change; the same fixed test is run
once more over the final bytes before the gateway completion report. That
completion report carries the final monitor result. No further file edit is
planned after that scan.

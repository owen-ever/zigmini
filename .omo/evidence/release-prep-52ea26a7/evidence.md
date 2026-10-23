# Reusable evidence and release dependencies

Audit date: 2026-10-22. This is a local preparation audit, not a release approval.
Only this document is authored by the evidence lane.

## Source and evidence coordinates

- `R` = `~/Developer/zigmini-release-prep-52ea26a7`.
- `E` = `~/Developer/zigmini-tps-4e82ccb4/.omo/evidence/turn-stats-183`.
- Relative product paths below are relative to `R`; captured receipts are relative to `E`.
- Scope: `.omo/evidence/release-prep-52ea26a7/scope.md`, read first.
- Observed detached HEAD: `288e1f8c03e22b1cc5265cc8d05974b42035ba8c`.
- HEAD tree: `45960109e9630e331fb935fc99b951f432b11989`.
- HEAD parents: `bc724db581ddd2c7827c7dcd5f7bc4dabaa7bf99` and `4b7384b64c5b3406a65cf4ee8300a8c57194bdf5`.
- Scope's main baseline: `46f57dd257c4451fbc4f2d9f4022501e20798032`. This lane did not refresh remote refs or registry allocation.

The initial checkout had only the untracked preparation evidence directory.
During the audit, the lead changed `package.json` from beta.6 to beta.7 and
`android/app/build.gradle.kts` from beta.6/code 25 to beta.7/code 26; the
documentation lane also created `docs/releases/`. These are concurrent,
uncommitted preparation changes, not changes made by this lane. The HEAD tree
above does not describe those working-copy changes. Engine compatibility,
installer, updater and patch files had no working-copy diff when checked.

## Reusable proof, with source bindings

| Claim | Captured source | Reusable conclusion and limit |
| --- | --- | --- |
| Typecheck, 2,432 unit passes and 132 contract passes; exit 0 | `E/final-test-all.md:3-20`, monitor `mon_MCETSMDZHCARWVM9` | Combined implementation proof using actual immutable revision8. Not a run on a future release SHA or changed metadata. |
| Android 522 passed, one pre-existing live-only skip, zero failures/errors | `E/android-final.md:3-25`, monitor `mon_TDGRMJ8CEEMKFJXT` | 523 cases in 76 XML suite headers; the live-only `GatewayLiveTest` skip is not a pass. Debug APK hash `f9113fdc38f762419551ee00ee3d0cd5a834bf3052c69b4dcb534ab33eccefd3`. Not a new beta.7 release APK, signing check or phone test. |
| Mutation 103/103 bundles, zero failed/timed-out/unrun bundles, 1,474 detections, zero survivors | `E/final-mutation.md:3-44`, monitor `mon_F69XPYC7Y1G00M37`, seed `2748977175` | Reuse the recorded complete run under its unchanged verdict rules. 107 JSON receipts hold 1,410 entries; stdout-only overlap contributes 64 more. Receipt count is not bundle count. Eight individual mutants were killed by timeout: mutation-safe 1, rotate-main 1, security-check 1, notification-web 5. They are not eight bundle timeouts or eight ordinary assertion kills. |
| Independent final implementation review approved with zero blockers | `E/final-review.md:3-17,58-96` | Review HEAD `0813823aa44f27c9fdbb987be0c89a651a42583c`, tree `07dfbb75be10b1cb98654dbad7f1cea609e2af33`. Approval covers the recorded implementation and limits, not publication or installed operation. |
| Native revision8 engine -> bridge -> gateway transport | `E/candidate8/parent-resolution.md:7-27`; `E/final-gate-matrix.md:10-12` | Typecheck, 14 request-rule tests and two native contracts passed. Actual native processes use a synthetic SSE provider. They cover exact answer identity, authenticated HTTP/WS, replay, separation, omission and no generic TPS notification; they are not subscription calls or UI captures. |
| Real web and Android rendering | `E/final-gate-matrix.md:13-14`; `E/final-review.md:27-30,42-44,89-94` | Actual web captures at 1440/390/320 CSS pixels and emulator default/large-font/reconnect captures used synthetic statistics. Android isolation uses actual AppModel HTTP interceptors, not two concurrently enrolled live servers. No real phone was tested or installed. This lane read the review/capture reports, not every image or XML again. |
| Authorized live query within acceptance bound | `E/live-provider/attempt-4.json:2-50`; `E/live-provider/attempt-4-analysis.md` | One SDK query, one turn, no tools, thinking disabled, output 419/512 tokens, normal completion. Structured model time `488.2093329999998ms` and cache `0%` match stored `message.stats`; `tokensPerSecond` is absent. Since the interval is below 500ms, this is omission/time/cache proof, not numeric live TPS proof. |
| Fixed security gates on captured inputs | `E/final-test-all.md:15-18`; `E/security-integration.md`; `E/final-review.md:63-64` | Preserve recorded DEX/APK and file/history checks. The review's final history PASS is explicitly a parent's monitor receipt, not the reviewer's independent rerun. New metadata/docs/evidence and later artifacts still need their own fixed scans. |

### Independently checked source continuity

`git diff --name-status 0813823a HEAD` showed only the final gate matrix, final
review, CHANGELOG and patch notes. A separate `git diff --quiet 0813823a HEAD --
src web android host scripts assets` returned 0. The reviewed runtime is the
integrated HEAD runtime.

The earlier full-suite index tree `f74e0850ef13ea3bcd4033ece3a6571a8d4123c4`
is not present in `R`'s object store: direct `git diff`/`git cat-file` lookup
failed there. It exists as a tree in the original TPS checkout. Using that
object store, comparison to integrated HEAD found no differences in `src`,
`web`, `android` or `host`. Differences in `scripts`/`test` are only:

- `scripts/check-turn-stats.ts`;
- `test/mutation/engine-compaction-package.test.ts`;
- `test/mutation/engine-turn-stats.test.ts`;
- `test/unit/mutation-runner.guards.ts`;
- `test/unit/private-strings.guards.ts`.

These are the captured test corrections and probe authorization change, not
runtime changes. Comparing mutation source `d73cb78a109f4f7b7137fba8194e6abf5dfef182`
to integrated HEAD over `src web android host scripts test` leaves only
`scripts/check-turn-stats.ts`. Its diff changes the allowed attempt range and
receipt maximum from three to four; it does not change the 512-token bound.
This independently supports reuse without claiming identical full trees.
The later working-copy version changes require metadata checks and invalidate
any claim that the old APK bytes represent the new release.

## Exact engine selection

### Binding to the immutable tested candidate

Candidate: `/tmp/zgw-tps-4e82ccb4/omo/5.1.35-zgw.8`.
The following identities come from `E/candidate8/package.md:49-76,98-135`
and `E/candidate8/prepared-launcher.json:1-7`:

| Binding | SHA-256 |
| --- | --- |
| Current repository manifest, independently recalculated | `10e0ba1b5358611c5224ed95827820f370b183febd97a05a43be2dfa5888ee4e` |
| Prepared complete candidate tree, captured provenance | `a11509af9c3ea4da56e23de4b905bd3cffe5bc7d58ab811e0bb32c6b058e98ed` |
| Prepared launcher graph, captured provenance | `384684cb0533c28d765aed1e06d192fce249fdb9f885f06d8048605be0e74961` |
| TPS patch, independently recalculated | `fd1ff15e02777fc4af7cc7d3501bb54984a4cb53cd5d400ee8156ce75342d044` |
| Actual installed candidate `tps.js`, independently recalculated | `c72d51910bf8e61452cc11d57702075be96d3b5e51c00c30678eb499f2551509` |
| Current `src/engine/install.ts`, matches `E/candidate8/candidate.json` input | `63e3c3c4c88536e6725d7fd8914400af7f77879428772073d1c13ad3d49ff61d` |
| Current `src/engine/apply-patch.ts`, matches the same input packet | `1ef532a8cbc8f2f1dd9772bf52c4026c0e40f92fe129fe225972fc1cb4f66488` |

The manifest has revision 8, eleven ordered patches and 62 full-file bindings.
TPS is appended after the ten revision7 patches. The TPS patched hash above
matches its manifest entry and the installed candidate. Candidate provenance
records full replay and all 62 installed bindings; this audit does not
recalculate the entire candidate tree or launcher graph. The launcher graph
digest is not the JSON file digest (`23841f8b467fa42e296415a031619f77aa4e2ebf2f27983a952a666de6972d42`).
First-RPC preparation is already reflected in the prepared identities.
Do not substitute the as-built identities or rebuild/overwrite .6/.7/.8.

### Package -> update decision -> installer -> launched engine

1. `package.json:8-32` includes `src/`, `host/` and `assets/`.
   `!host/omo-check/*.ts` excludes checker TypeScript, not the nested
   `host/omo-check/patches/` manifest and patch files. The patches README is
   explicitly excluded. Thus the allowlist carries `src/engine/compat.json`,
   `src/engine/install.ts`, `src/engine/build-id.ts`, the revision8 manifest
   and all eleven patches. It does not ship the `/tmp` candidate tree.
   This is source allowlist proof, not a captured final tarball listing.
2. `src/engine/compat.json:2-5` pins upstream OMO `5.1.35`, Senpi
   `2026.10.16`, thread schema 7. The unchanged upstream pin is not a
   selection of `5.1.35-zgw.4`; the patch manifest supplies the revision.
3. `src/update/target.ts:40-84` reads target compat and then the target
   tarball's version-specific patch manifest. It adds manifest revision 8
   to the target engine information. `src/main.ts:135` supplies the current
   package's manifest revision. `src/update/request.ts:92-96` compares
   `engineBuildId` values, not just the common upstream version.
   Therefore .4/.6/.7 versus .8 is an engine change even when compat is unchanged.
   This is conditional on the later tarball retaining the audited manifest.
4. `src/update/helper.ts:144-147` invokes the newly installed CLI's
   `setup --non-interactive --engine-only` when that comparison changes.
   `src/cli/setup.ts:217-225,327-331,429` reaches the same `installEngine`
   used by fresh setup, without overriding the pinned version or patch directory.
5. `src/engine/install.ts:65-79,98-133,274-303` loads the version-specific
   manifest and calls `engineBuildId(version, manifest.revision)`.
   `src/engine/build-id.ts:1-10` yields exactly `5.1.35-zgw.8`.
   Existing .4/.6/.7 directories are not selected by directory ordering.
   Existing .8 must pass patched-file hashes; otherwise installation fails.
   A missing .8 is constructed from verified stock with ordered patches and
   final hashes. There is no downgrade fallback to an older revision.
6. The installer accepts the license, runs the isolated smoke, checks that
   the executable stays inside the candidate, and atomically points `omo/current`
   to `.8` only afterward. `src/engine/omo-ai.ts:37-51` launches from that
   current root; npm mode uses its `node_modules/omo-ai/bin/omo.js`.
   The captured candidate resolves this to the local unbundled
   `node_modules/@code-yeongyu/senpi/dist/cli.js`.
   `ZGW_OMO_BIN` is an explicit test override, not the normal installer choice.

Consequently the audited eventual installer selects revision8, not .4/.6/.7.
This does not assert an installation happened, that the operating current link
already points to .8, or that a future stock dependency resolution reproduces
the exact captured whole-tree digest.

## Discrepancies and retained limitations

- `E/candidate8/package.md:12-19` leaves a revision7 test expectation open.
  `E/candidate8/parent-resolution.md:3-17` closes it by changing 7 to 8,
  retaining assertions and passing 14 related tests plus two native contracts.
  The earlier package receipt is historical, not a current blocker.
- `E/final-gate-matrix.md:21` still says final dev merge/push pending.
  Actual HEAD is merge `288e1f8c` with the two scope parents. The receipt
  predates that integration; it is not evidence of a missing local merge now.
  No new push or remote verification was performed by this lane.
- `E/final-test-all.md` ends with then-pending mutation/review/live gates.
  The later mutation, final review and attempt4 receipts close those specific
  historical pending items. They do not close release-SHA/artifact gates.
- The preceding full-suite steering/second-prompt RPC timeout remains
  unexplained. `E/final-test-all.md:29-35` retains that failure, the unchanged
  isolated pass (one test, 2.93 seconds), and the later unchanged full pass.
  Later passes are not a root-cause finding or evidence that it cannot recur.
- Attempt3 returned 644 output tokens and failed its 512 acceptance bound.
  Attempt4 does not erase it. All four reservations are consumed; no more real
  provider queries are authorized. Numeric TPS is established by controlled
  engine/native/UI evidence, not the successful live query.
- Bug184 remains: Android font scale 1.5 moves the existing voice-answer
  header button off screen; cause unconfirmed. Bug185 remains: mobile web
  navigation buttons overlap the last notice; recorded CSS positioning cause.
  Sources: `docs/patch-notes-next.md`, sections 184 and 185. Neither is fixed here.
- No new full gate, mutation run, provider query, two-live-server Android
  test, phone QA, candidate build, CI, publication or installed update occurred.

## Release dependencies that remain later obligations

The canonical packaging prerequisite is a **clean checkout of the exact
release SHA, with HEAD tagged `v<package.json version>`**, matching Android
`versionName` and the assigned incremented `versionCode`. This preparation
checkout is dirty and untagged for the proposed release; it is not a packaging
substitute. `scripts/release-pack.ts:60-64,169-180` rejects any untracked or
uncommitted files and a missing matching tag. Version allocation must be
rechecked before a later authorized version commit; scope proposes beta.7/code26,
not permission to reserve, tag or publish them.

| Later dependency | Required evidence; not supplied by reused runtime gates |
| --- | --- |
| Complete local preparation | Lead-owned package/release metadata regressions and fixed security checks on the complete final delta, including untracked docs/evidence; paired documentation review. This lane does not claim these passed. |
| Authorized source integration and release | Explicit permissions for commits/external operations; dev-to-main PR, required unit/contract/android CI, merge commit, release version/tag provenance. Bind every result to its actual SHA; old implementation passes are not new-SHA CI. |
| Canonical release pack | At the clean tagged release SHA, run the existing `bun scripts/release-pack.ts` procedure with its existing prerequisites. It checks npm identity/name, permission notice equality/hash, private-list availability and Android metadata; builds the signed release APK through `./android/build.sh release`; scans package/APK sources and final tarball. See `scripts/release-pack.ts:153-230`. Not run here. |
| Final artifact identity | Retain `.omo/evidence/release/<version>/pack.json`, tarball SHA/size/file list, APK versionCode/versionName/hash and `assets/build.json` commit from that same release SHA. Check the real tarball carries compat, revision8 manifest and every patch; verify their hashes against this audit. Existing shape required-files checks alone do not explicitly require each engine patch. Retain the 60 MiB package limit and final APK-in-tarball hash check. |
| Release engine resolution | Inspect the actual packed target manifest and updater's parsed revision, then the later installed current link, executable and applicable file bindings. Future installed bytes require their own provenance; the immutable local .8 candidate is not shipped inside the npm package. Do not alter compat or rebuild candidates to manufacture identity. |
| Authorized publication/update | Separate permission for PR merge, npm publication and operating update; publish the checked artifact, verify registry version and release assets, perform the established update path and `/api/health` check. Confirm installed version/source and revision8. Existing local smoke is not proof of this update. |
| Phone distribution | A newly built release APK, signed/versioned/hash-bound to the release SHA, plus separately authorized installation and actual phone verification. Emulator/debug APK proof is not a phone-install result. |

### Fixed security command choices for the preparation delta

Run in `R`, retaining `GIT_PAGER=cat GH_PAGER=cat`. Do not change scanner rules,
allowlists or private registrations. Do not print private-list contents.

For tracked working-copy files and reachable Git objects, use the existing
tests, not the CLI history mode as a replacement:

```sh
bun test test/unit/private-strings.test.ts -t 'every file git tracks'
bun test test/unit/private-strings.test.ts -t 'every commit, tag and file reachable'
```

`test/unit/private-strings.test.ts:20-30` uses the fixed `withUser`,
`scanTracked` and `scanGitObjects` APIs. Tracked scans omit untracked files;
reachable history omits uncommitted content. `secret-scan.ts --history`
reports personal findings without necessarily failing, so exit 0 from that
CLI alone is not this zero-finding Git-object gate.

For the entire local changed/untracked metadata/docs/evidence delta, invoke
the **existing scanner API** directly, with no new scanner file or matcher:

```sh
(git diff --name-only --diff-filter=ACMR -z HEAD; git ls-files --others --exclude-standard -z) |
  xargs -0 bun -e 'import { scanPrivateFiles, withUser, loadPrivateSet, resolvePrivateList } from "./scripts/private-strings.ts"; const files = process.argv.slice(1); const hits = scanPrivateFiles(process.cwd(), files, withUser(loadPrivateSet(resolvePrivateList()))); console.log(JSON.stringify({ files: files.length, findings: hits.length })); process.exit(hits.length ? 1 : 0);'
```

This preserves registered hashes, the release list, local account detection,
generic exposure rules and existing allowlist semantics
(`scripts/private-strings.ts:18-24,161-190`). It scans untracked release docs
and this evidence even when npm excludes them. Report counts, not values.
The existing CLI is also suitable for a supplied complete file list:
`bun scripts/secret-scan.ts --pack <existing-file-list>`, but it does not add
`withUser`; do not replace the stronger delta check with it. Neither delta
scan is a final tarball/APK scan. No private scanner list was opened for this audit.

## Audit verification and stop boundary

Claim-bearing receipt rows were reread and reconciled against the installer,
build-id, target parser, precheck, helper, adapter, package allowlist and release
builder. Narrow SHA-256 checks and source diffs are fresh; full runtime
results and complete prepared identities are reused with the limits above.
Only this document receives the evidence lane's fixed file scan and
whitespace diff check. No runtime gate is repeated. All later SHA, artifact,
CI, publication and install obligations remain explicitly separate.

Observed validation: the fixed scanner API reported one file and zero findings
(exit 0). `git diff --check` returned 0. Because this document is untracked,
`git diff --no-index --check -- /dev/null
.omo/evidence/release-prep-52ea26a7/evidence.md` also checked its complete
addition: no whitespace diagnostic, exit 1 for the new-file difference.
That no-index exit is a difference status, not a whitespace finding.

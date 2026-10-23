# Beta.7 release-source check reuse matrix

Date: 2026-10-23 KST. Author: evidence lane (read-only). Nothing in this file is a pass
unless a row names the captured receipt. No command below was run by this lane except
the read-only inspections listed in "What this lane read".
Home paths are written as `~`. Original preparation records are unchanged.

## 1. Inputs (frozen coordinates)

| Item | Value | Source |
| --- | --- | --- |
| Base `origin/main` | `46f57dd257c4451fbc4f2d9f4022501e20798032`, tree `3cf95a18393844b68e1c29b763969c6b2fabdce0` | source.json |
| Source `origin/dev` = prep HEAD | `288e1f8c03e22b1cc5265cc8d05974b42035ba8c`, tree `45960109e9630e331fb935fc99b951f432b11989` | source.json; `git rev-parse HEAD HEAD^{tree}` observed identical today |
| Release version | `0.8.0-beta.7`, Android `versionCode` 26, engine `5.1.35-zgw.8` | source.json, publication-scope.md |
| Reused implementation proof | typecheck + 2,432 unit + 132 contract (exit 0); Android 522 pass / 1 live-only skip; mutation 103/103 bundles, 1,474 detections, 0 survivors, seed `2748977175`; independent review APPROVE on `0813823a` | evidence.md table (`E/final-test-all.md`, `E/android-final.md`, `E/final-mutation.md`, `E/final-review.md`), `E` = `~/Developer/zigmini-tps-4e82ccb4/.omo/evidence/turn-stats-183` |
| Authorization | Main authorizes reuse of unchanged product/execution-input evidence instead of repeating full unit/contract/Android/mutation; local checks replace GitHub CI for beta.7 only | publication-scope.md, task text |

Ten original preparation product/doc blobs (matched before publication work).
The authorized date/status changes now alter CHANGELOG, patch notes and the two
release notes. These historical IDs are not the final release-tree claim:

| Path | Blob |
| --- | --- |
| `CHANGELOG.md` | `49dcee9bc14e2ea0b14a6890cff3afe5976bab66` |
| `README.ko.md` | `eb0709cb2aeb9b13839e52ffe42a01e1f0b4ce37` |
| `README.md` | `2d48c1e406dd335906ec4552ba68ededc982c55b` |
| `android/app/build.gradle.kts` | `c5f85babfe89de4f0e6ad61acc38f8be3f2282e8` |
| `docs/operator.ko.md` | `fe6b1f6ae35e9f678fb4c818f4ce801e54ec97f2` |
| `docs/operator.md` | `dac3231385983dd19792f4364139de8ee7026d1d` |
| `docs/patch-notes-next.md` | `1643b8b9bc81657e84309b5efa2b22c7586a0660` |
| `docs/releases/0.8.0-beta.7.ko.md` | `64c2fdfc8c6641f7da12636253e94848a49cf5ab` |
| `docs/releases/0.8.0-beta.7.md` | `a1d770d57ccad10dcfd70abbb5a0ca3479f3ec40` |
| `package.json` | `3ddf0419ec225c3972a9ba4f7e784279f1e69b2b` |

## 2. Proof that runtime is unchanged and only metadata/docs changed

Observed today in the prep checkout (read-only): `git diff HEAD --name-only -- src web android host scripts assets test`
printed exactly `android/app/build.gradle.kts`; the diff of that file and `package.json` is
only `versionCode 25->26`, `versionName 0.8.0-beta.6->0.8.0-beta.7`, and
`"version": "0.8.0-beta.6"->"0.8.0-beta.7"`. `bun.lock` showed no diff.
Note: `lsp`/Biome were not available (checks.md); no LSP pass is claimed.

Commands the parent runs on the **final release head** `<REL>` (the version commit, and again
on the dev-integration commit and on the merge commit `<MERGE>`). `<DEV>` = `288e1f8c03e22b1cc5265cc8d05974b42035ba8c`
until the latest-dev recheck; if remote dev moved, treat the new dev as a changed input (rule R1).

```sh
export GIT_PAGER=cat
cd ~/Developer/zigmini-release-prep-52ea26a7   # or the clean checkout of <REL>

# P1. Runtime/executable inputs byte-identical to the reviewed dev (expect: empty output, exit 0)
git diff --quiet 288e1f8c03e22b1cc5265cc8d05974b42035ba8c <REL> -- src web host scripts assets test bun.lock tsconfig.json Dockerfile compose.yaml bin
# P2. Only the Android version literals differ in android/ (expect exactly: android/app/build.gradle.kts)
git diff --name-only 288e1f8c03e22b1cc5265cc8d05974b42035ba8c <REL> -- android
git diff 288e1f8c03e22b1cc5265cc8d05974b42035ba8c <REL> -- android/app/build.gradle.kts package.json   # expect only the 3 version lines above
# P3. Complete changed-path list (expect only the ten paths in section 1 plus .omo/evidence/release-prep-52ea26a7/*)
git diff --name-status 288e1f8c03e22b1cc5265cc8d05974b42035ba8c <REL>
# P4. Engine pin untouched (expect empty)
git diff --quiet 288e1f8c03e22b1cc5265cc8d05974b42035ba8c <REL> -- src/engine host/omo-check
# P5. Blob equality with source.json for the ten product/doc files (print and compare)
for p in CHANGELOG.md README.ko.md README.md android/app/build.gradle.kts docs/operator.ko.md docs/operator.md docs/patch-notes-next.md docs/releases/0.8.0-beta.7.ko.md docs/releases/0.8.0-beta.7.md package.json; do printf '%s %s\n' "$(git rev-parse <REL>:$p)" "$p"; done
```

P1 includes `test` and `scripts`, which differ from the *full-suite* tree (`f74e0850`) only by the
documented test corrections (evidence.md, "Independently checked source continuity"); those
differences are already bound to `d73cb78a`/`0813823a`. P1 compares against `<DEV>`, so the
reuse ground is `<DEV>` = reviewed integrated HEAD. A non-empty P1 or a P2/P3 path outside the
list **invalidates reuse** for that path (rule R1).

Reuse rules:

- R1. Any runtime/test/script/engine path outside the list, or a moved remote dev, changes the
  execution input. Reuse stops for the affected gate; rerun only that gate class and record why.
- R2. `HEAD` tree/blob equalities (P1, P5) are the reuse key. Same inputs -> reuse captured receipt;
  do not rerun unit/contract/Android/mutation.
- R3. If the lead edits CHANGELOG, patch notes or paired release notes after `source.json`, the P5 blob changes. That is
  a docs-only change: run only section 4 rows M2, M3 (doc links, tracked-file scan) on the new bytes.
  Do not rerun runtime gates.
- R4. Skipped CI (`[skip ci]`) is **not** a pass. Reports name the mapped local evidence, never "CI passed".

## 3. Mandatory CI jobs -> evidence mapping

Workflow `.github/workflows/*.yml`: triggers `push(main)`, `pull_request(main)`, `workflow_dispatch`
(manual input `mutation`). Required by repo rules for dev->main PR: `unit`, `contract`, `android`.
No workflow run is invoked for beta.7 (publication-scope.md). All three stay **unrun CI**.

| CI job (steps) | Status for beta.7 | Reused evidence (grounds) | New check on changed input | Limit |
| --- | --- | --- | --- | --- |
| `unit`: `bun install --frozen-lockfile`; `bun run typecheck`; `bun test test/unit/package-shape.test.ts`; `bun test test/unit` | CI unrun | typecheck + 2,432 unit pass: `E/final-test-all.md:3-20`; same runtime by P1 | M1 package/release metadata tests (37 pass already seen at dirty tree, checks.md); M2 doc links; M3 tracked-file security | Not a run on `<REL>`. Install not rerun: P1 shows `bun.lock` unchanged, `package.json` version-only |
| `contract`: build gateway OMO (npm install of `omo-ai@<compat.omo>` + `buildPatched`), `bun run test:contract` | CI unrun | 132 contract pass: `E/final-test-all.md`; native revision-8 transport `E/candidate8/parent-resolution.md:7-27` | none (engine/compat/patches unchanged by P4); release-pack later resolves the real packed manifest | The CI OMO rebuild from npm is not reproduced; local candidate `.8` is immutable evidence, not shipped |
| `android`: `gradle :core:test :app:testDebugUnitTest :app:assembleDebug` (JDK17, SDK 36) | CI unrun | 522 pass / 1 live-only skip, debug APK `f9113fdc...efccefd3`: `E/android-final.md:3-25`; android source unchanged except version literals (P2) | Signed **release** APK from release-pack (section 5 row A3) | Debug APK bytes do not represent beta.7. Skip is not a pass. `versionName`/`versionCode` equality is checked by M1 + release-pack |
| `mutation` (manual only) | not required | 103/103 bundles, 0 survivors, seed `2748977175`: `E/final-mutation.md` | none | Local pre-dev-merge rule satisfied by the captured run for `<DEV>`; not rerun |

## 4. New checks on changed release inputs (parent runs; none supplied by this lane)

Use the shared slot wrapper as in checks.md. Each row: target, input, command, pass criterion, evidence file.

| ID | Target | Input | Command (run in checkout of `<REL>`) | Pass criterion | Needed when |
| --- | --- | --- | --- | --- | --- |
| M1 | package + release metadata | final `package.json`, gradle, docs/releases | `bun host/heavy-slot.ts run test -- bun test test/unit/package-shape.test.ts test/unit/release-pack.test.ts` | exit 0, 0 fail (prep run: 37 pass at dirty tree, checks.md) | Reusable for `<REL>` only if P5 blobs for `package.json`/gradle equal source.json **and** tree layout of shipped files equals prep; otherwise rerun |
| M2 | doc links and release docs | CHANGELOG, READMEs, operator docs, patch notes, `docs/releases/0.8.0-beta.7(.ko).md` | `bun host/heavy-slot.ts run test -- bun test test/unit/doc-links.test.ts` | exit 0, 0 fail | **Not run in prep** (checks.md lists only M1/M3). Run once on the final bytes. |
| M3 | tracked-file security | every Git-tracked file of `<REL>`, including new `.omo/evidence/release-prep-52ea26a7/*` | `bun host/heavy-slot.ts run test -- bun test test/unit/private-strings.test.ts -t 'every file git tracks'` and `-t 'the files npm would pack'` | 2 pass, 0 fail | Run on the final committed tree (prep scans were on the working copy with intent-to-add) |
| M4 | local delta scan of changed + untracked files | the working copy before the version commit | the `scanPrivateFiles` command in evidence.md ("Fixed security command choices") | `{"files":N,"findings":0}`, exit 0 | Optional before commit; superseded by M3 once committed |
| M5 | `git diff --check` over the release delta | final delta | `git diff --check 288e1f8c03e22b1cc5265cc8d05974b42035ba8c <REL>` | exit 0 | Once |
| M6 | reachable history of new commits/tags/refs | isolated ref set (section 6) | section 6 command | 1 pass, 0 fail | Before first push and again after merge+tag, before npm publish |

The M-rows must not change scanner rules, tests, allowlists, compat or candidates.

## 5. Later SHA-dependent obligations (not satisfiable by reuse)

| ID | Obligation | Depends on | Command / evidence | Notes |
| --- | --- | --- | --- | --- |
| A1 | Clean tagged tree | tagged merge SHA `<MERGE>`, tag `v0.8.0-beta.7` pointing at HEAD | `git status --porcelain --untracked-files=all` empty; `git tag --points-at HEAD` contains `v0.8.0-beta.7` | `scripts/release-pack.ts` `treeProblems` rejects dirty tree or missing tag. Final results must live outside the frozen tagged tree; do not amend or move the tag |
| A2 | Canonical release-pack | A1, npm identity `owen-ever`, name status, permission-notice equality, private list present, Android versionName == package version | `bun scripts/release-pack.ts` (prereqs: private list at `~/.zigmini-release/private-strings` or `ZIGMINI_PRIVATE_STRINGS`) | Order inside: whoami/view, tree+notice+gradle checks, `npm pack --dry-run`, secret scan of package + APK sources, `./android/build.sh release`, APK copy, `assets/build.json` commit, `npm pack`, tarball scan, size <= 60 MiB, APK sha in tarball == manifest. Writes `.omo/evidence/release/0.8.0-beta.7/pack.json` (the `.omo/evidence/` path is **not** gitignored; it is written after the clean check, so treat it as post-tag output) |
| A3 | Signed release APK | A2 | `android/dist/zigmini.apk`; `pack.json` apk `{versionCode:26, versionName:"0.8.0-beta.7", sha256}` | Replaces the debug APK reuse. No phone install claimed |
| A4 | Tarball carries engine files | A2 tarball | `tar -tzf <tarball>` must list `package/src/engine/compat.json`, the revision-8 manifest, all 11 patches; compare hashes with evidence.md section "Exact engine selection" | `package-shape` required-files check does not require each patch (evidence.md) |
| A5 | Same-SHA integrity | A2 | `pack.json.commit` == `<MERGE>`; `pack.json.ok` true | A different SHA invalidates the artifact |
| A6 | Publication | A2-A5 | `npm publish <tarball> --access public --tag latest` (user 2FA as the pack output states); then `npm view zigmini@0.8.0-beta.7 version`; GitHub prerelease `v0.8.0-beta.7` with the same-SHA APK | Remote verification evidence is bound to `<MERGE>`/tarball sha |

SHAs unknown now (must be filled by the parent in its own evidence, not here): version commit,
integration commit, `<MERGE>`, tarball sha256, APK sha256.

## 6. Fixed history test for the intended new refs (isolated copy; no new scanner)

Problem: the default input is `git rev-parse --git-common-dir`, i.e. the shared
`~/Developer/zigmini-gateway/.git` with 389 refs, many unrelated to this release
(test `every commit, tag and file reachable...` in `test/unit/private-strings.test.ts:26-30`;
`scanGitObjects` scans ref names and every blob/commit/tag reachable from `--all`).
The same test already accepts `ZGW_PRIVATE_SCAN_GIT_DIR` "for example a mirror before a push",
so the existing test is the fixed invocation; only the input git directory is isolated.

Proposed parent commands (the parent performs them; this lane did not):

```sh
export GIT_PAGER=cat
SRC="$(git -C ~/Developer/zigmini-release-prep-52ea26a7 rev-parse --path-format=absolute --git-common-dir)"
MIRROR="$(mktemp -d)/release-history.git"          # outside any worktree
git init --bare -q "$MIRROR"

# Stage 1, before the first push: new commits only (release head + integrated dev)
git --git-dir "$MIRROR" fetch -q --no-tags "$SRC" \
  "+<INTEGRATED_DEV_SHA>:refs/heads/dev" \
  "+<RELEASE_HEAD_SHA>:refs/heads/release-head"

# Stage 2, after merge + tag, before npm publish
git --git-dir "$MIRROR" fetch -q --no-tags "$SRC" \
  "+<MERGE>:refs/heads/main" \
  "+refs/tags/v0.8.0-beta.7:refs/tags/v0.8.0-beta.7"

git --git-dir "$MIRROR" for-each-ref --format='%(refname)'   # confirm only the intended refs

ZGW_PRIVATE_SCAN_GIT_DIR="$MIRROR" \
  bun host/heavy-slot.ts run test -- \
  bun test test/unit/private-strings.test.ts -t 'every commit, tag and file reachable'

rm -rf "$(dirname "$MIRROR")"                       # cleanup
```

Pass criterion: `1 pass, 0 fail`; the ref list printed before the test contains only the refs above.
The test reports places (`rule file:line`) and counts, never values. If the release branch has
another name, fetch it under its own `refs/heads/<name>`; branch names are scanned too, so use plain names.
Reuse note: history before `288e1f8c` was already covered by the reviewed dev proof
(checks.md "History is unchanged and its reviewed dev proof is reused"); the mirror above
still includes it because it is reachable, which is the strict and intended behavior.
Remote-visible refs after push can be checked in the same way with
`git clone --mirror`-style input only if the parent chooses; that is a proposal, not required here.

## 7. Release-pack requirements checklist (from `scripts/release-pack.ts`)

1. Clean tree incl. untracked files; HEAD tagged `v<package.json version>`.
2. `package.json` `zigmini.permissionNotice` equals the reference notice (version, text, sha256).
3. Android `versionName` == package version; `versionCode` numeric (26 expected; assigned incrementally).
4. Private-string list available (`~/.zigmini-release/private-strings` or `ZIGMINI_PRIVATE_STRINGS`). Do not read it.
5. npm identity available and name status `ours`/`free`; registry reachable.
6. `./android/build.sh release` succeeds and signs the APK (needs the release signing material; not inspected).
7. Tarball <= 60 MiB, no forbidden files, APK present with matching sha256, secret scan 0 findings.
8. Output: `pack.json` evidence and the publish command; release-pack itself publishes nothing.

## 8. Audit-time non-claims

- No unit, contract, Android, mutation, typecheck or CI was run for beta.7; their pass status is "reused from `<DEV>`" only after P1-P5 hold.
- M2 (doc links) and the post-commit M3/M5/M6 are **unrun** at this time.
- Debug APK evidence is not a release APK; no phone install; no installed-update proof.
- Live provider evidence supports omission/time/cache only; numeric live TPS is not claimed (evidence.md).
- Unexplained earlier steering/second-prompt RPC timeout, Bug 184 and Bug 185 remain open limits.
- This file was written with the `write` tool because no `apply_patch` tool was available to this lane; no other file was touched.

## Parent observations after this audit

The publication doc-link/package/release test command completed with41pass,
0fail,exit0 (monitor mon_5MPEXR62GQJPR85D,6.55seconds).
The exact output is retained outside the eventual tagged tree at
`~/Developer/zigmini-release-results-52ea26a7/source-checks.txt`.
The parent uses an isolated bare clone of the actual remote dev, main and
tags, then fetches only the new release/integration refs for the fixed history
test. This includes remote history, not unrelated stale local branches.
No custom scanner or rule change is involved.

## What this lane read

Original `publication-scope.md`, `source.json`, `evidence.md`, `checks.md` (unmodified); current `git diff`/blob state of the prep checkout;
`.github/workflows/*.yml`; `test/unit/private-strings.test.ts`; `scripts/private-strings.ts` `scanGitObjects`/`scanTracked`;
`scripts/release-pack.ts`; `package.json` scripts; `.gitignore`. No git write, remote call, install, heavy command, provider call or secret read.

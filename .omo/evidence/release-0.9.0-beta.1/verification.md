# 0.9.0-beta.1 release verification

## Authorization and source

The operator authorized npm publication and a GitHub Pre-release with the signed
APK. Required GitHub CI is replaced by local checks for this release only.
No GitHub CI success is claimed. Updating the installed gateway or engine,
restarting production, and installing the phone APK are outside this release.

The frozen remote dev base is
`e36f0ed407b81a6968d12bf6d7f15dc76d02f561`, tree
`f13987d3d3e59cf59f9a086dad43874e08264f50`.
It includes engine preparation commit
`e9e726ce9e78b6da60dd6f0efc022dce541eb0b9`.
The existing engine work performed that integration; this release did not merge
the engine work again.

The previous published source is `v0.8.0-beta.7`,
`e452e86a218e619d9e639cd6a4b3d92c22c33e0c`.
The release uses package and Android versionName `0.9.0-beta.1`, with Android
versionCode 27. The previous source and signed APK both used versionCode 26.
Registry, remote tags and GitHub releases showed no target-version assignment
at the initial check on 2026-10-28 KST.

## Reused equal-input evidence

The complete verified implementation tree was
`9ff7458e257a5f849fccfba2de3d346832cb5e3e`.
A direct diff to the frozen release base reports no changes in `src`, `test`,
`host`, `android`, `scripts`, `package.json`, `bun.lock`, `assets` or `web`.
The final release preparation changes metadata and documentation only.

The following existing receipts remain applicable to unchanged implementation
inputs:

- Type check, 2621 unit tests and 152 candidate contract tests:
  `.omo/evidence/engine-5144-resume9/full-suite-final.log`, exit 0.
- Actual candidate modules: 87 synthetic checks and 47 matching module hashes,
  `.omo/evidence/engine-5144-resume9/candidate-dist.log`.
- Source mutations: seed 1758933808, 47 killed, 0 survived, 0 runner timeouts,
  `.omo/evidence/engine-5144-resume9/mutation.log`.
  One notification mutation was caught by its event deadline guard, not by a
  runner timeout or an ordinary value assertion.
- Independent engine preparation review:
  `.omo/evidence/engine-5144-resume9/gate-review.md`.

The new metadata/package inputs receive their own checks below. Reused source
checks do not prove the contents of the newly built APK or tarball.

## Changed-input checks

Executed from `~/Developer/zigmini-release-090-17e40717`, with the shared heavy
slot and `ZIGMINI_HOME` and `ZGW_HOME` removed at slot acquisition:

- `bun install --frozen-lockfile`: exit 0; 10 packages installed.
- `bun run typecheck`: exit 0.
- `bun test test/unit/version.test.ts test/unit/package-shape.test.ts
  test/unit/release-pack.test.ts test/unit/android-release-signing.test.ts
  test/unit/android-ci-parity.test.ts test/unit/manual.test.ts
  test/unit/engine-compaction-package.test.ts`: 85 passed, 0 failed, exit 0.

Raw local receipts are retained outside the submitted source in
`~/Developer/zigmini-release-results-17e40717/`.
Android, final submitted-file/history checks, release review and actual artifact
checks are recorded only after their results arrive.

## Scope and limits

The release contains the engine 5.1.44 port, diagrams 180, request writing and
diagram rules, security inbox/exact-value consent 203/204, notifications 196/197,
UI 185/199 and related internal checks 200/201/205-211/213.
Diagnostics and the receiver server are excluded.
Bug 80 remains requirements-only, 184 remains unconfirmed and 212's output writer
remains unfixed.

The Git-object policy defers only historical PR 1-19 head/merge traversal roots.
Current refs, HEAD and shared reachable objects remain checked. Historical 14922
findings are not resolved. The Support request remains on hold.

Canonical artifact scanning includes `scanPrivateFiles` and `scanBytes`: APK
entries, DEX strings and other binary printable strings remain in scope.
The text scanner's binary skip is not an exemption from this second path.
No detector or allow-list changes are made for this release.

# 0.9.0-beta.2 release verification (local checks replacing CI)

Work 54120b15 (continues b7a3c601). Operator permission: decision
beta2_hotfix_publication, "검사 후 발행까지": PR merge (merge commit), tag
v0.9.0-beta.2, npm publish, signed APK on GitHub Pre-release, and for this
version only local checks on the same release source instead of GitHub CI.
Not permitted: Mac gateway update or restart, production engine replacement,
phone installation.

## Source

- Hotfix integrated into dev: merge `0750a5ea` (tree `71629fc6`), the same tree
  that passed the checks below.
- Version commit on `release/0.9.0-beta.2`: package 0.9.0-beta.2, Android
  versionName 0.9.0-beta.2, versionCode 28, CHANGELOG section, release notes and
  user documents in English and Korean.

## Checks on the hotfix tree (candidate engine 5.1.48-zgw.2 selected explicitly)

| Check | Result | Evidence |
| --- | --- | --- |
| Typecheck, unit, contract (`env -i`, `ZGW_OMO_BIN` = candidate) | 2766 unit pass; 161 contract pass, 1 opt-in skip, 0 fail | external `logs/fix221-test-all.log`, `qa/fix221-contracts.xml` |
| Security check over every tracked file, evidence included | 20/20, 0 findings | same log; rerun after staging evidence |
| Actual packaged update 0.8.0-beta.7 (schema 7) to candidate (schema 10) | ok, 10 proofs true, cleanup ok | `../schema10-hotfix-b7a3c601/qa-packaged-handoff-wire.json` |
| Forced incompatible update | HTTP 409 schema_incompatible, package and link unchanged | `../schema10-hotfix-b7a3c601/qa-web-incompatible-update.json` |
| senpi RPC bundle after bug 221 fix | 20 consecutive runs, 280/280 | external `qa/rpc-fix-20x-final2/` |
| Mutation, fresh seeds, all changed groups | no survivor | `../schema10-hotfix-b7a3c601/mutation-final/` |
| Independent reviews | APPROVE (hotfix), APPROVE (bug 221 client) | `../schema10-hotfix-b7a3c601-code-review.md`, `../frame-socket-221-code-review.md` |

The external results directory is `~/Developer/zigmini-hotfix-results-b7a3c601`.
## Checks on the version commit (staged release tree)

| Check | Result | Evidence |
| --- | --- | --- |
| Typecheck, unit, contract (`env -i`, candidate engine) | 2766 pass unit; contract 161 pass, 1 opt-in skip, 0 fail; security 0 findings | external `logs/release-test-all.log`, `qa/release-contracts.xml` |
| Android `./android/build.sh test` | BUILD SUCCESSFUL; 85 XML suites, 593 cases: 592 pass, 0 failure/error, 1 existing live-only skip | external `logs/release-android-test.log` |

Checks on the published artifacts follow in the release receipt.

## Publication (post-publication record; the tag and package bytes are unchanged)

- PR 23 merged as merge commit `78cb593c5a3f2599a4196e877f2d07d3e90fd506` (tree
  `bf20b5b9`, equal to the checked dev release tree). GitHub CI run 40827068238
  did not start any job (billing limit); this is not a CI pass. The operator
  authorized the local replacement for this release only.
- Tag `v0.9.0-beta.2`: annotated object `e8c15d83` targets the main merge commit.
- Canonical release-pack on the clean tag checkout exited 0 (`pack.json`):
  tarball 15545647 bytes, sha256 `e8c8c575c69ed3df07364f351093500910eb61a2a0357fc96a5996aced752017`;
  APK 9466889 bytes, versionCode 28, sha256 `3588a9b0124a4d483d84038edf86f68cf3d96e0d071d5eb93ff556908507e012`;
  certificate sha256 `f0abb3b2…778c` (existing release key); secret scan 0.
- npm: `zigmini@0.9.0-beta.2` HTTP 200, dist-tag latest, shasum `22dce13d…074c`,
  integrity `sha512-s3XlQL7f…JUQ==`. The downloaded tarball is byte-identical to the
  local one. The registry has no gitHead for tarball publishes (beta.1 also none);
  the packaged `assets/build.json` names commit `78cb593c`.
- GitHub Pre-release 427519764 (prerelease, not draft) has asset 687558816
  `zigmini.apk`, 9466889 bytes; the downloaded asset is byte-identical to the
  checked local APK.
- Raw responses: `remote/`. No installed gateway or engine was updated or
  restarted, and no phone app was installed.

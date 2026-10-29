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

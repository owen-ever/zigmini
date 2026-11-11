# 294 item 16 - integration evidence

Status: final. Final integration commit `ab89fe4f` = `0afd56dc` + unit `3b8d92e4`/`484842f8` (QA fixtures, D4 guards) + origin/dev `4dd66fac` (docs only). Full gates ran on `0afd56dc`; the `0afd56dc..ab89fe4f` delta (test files, QA fixtures, dev docs) was rechecked with typecheck, D4 units, D4 mutation and scan.

## Merged tree

- Integration branch: `integ/agent-tool-permissions-294-devmerge`
- Final integration commit: `0afd56dc` (origin/dev `09050faf` + 294 unit `653df59f..06b0eda2`)
- Engine manifest revision: 6 (294 authority patch + dev memory-receipts patch)
- Security scan: `zigmini scan --scope all` exit 0, 0 findings on `0afd56dc` and on `ab89fe4f`.

## test:all

Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun run test:all`

| Run | Tree | Result | Log (integration tree, `.omo/evidence/agent-tool-permissions-294/implementation/`) |
|---|---|---|---|
| run4 | `90c796dd` | exit 1: 5 contract fails, all 294-caused (aside-hold 2, attachment-engine 3), later fixed in `57f363bf` | `gate-test-all-run4.log` |
| run5 | `3d4e5d4d` | exit 1: J01-isolation, J01-traversal (294-caused, fixed in `f6499369`) | `gate-test-all-run5.log` |
| run6 | `c83ac5fb` | exit 0: contract 246 pass, 1 skip, 0 fail | `gate-test-all-run6.log` |
| run7 (final) | `0afd56dc` | exit 0: contract 247 pass, 1 skip, 0 fail; isolated files all pass | `gate-test-all-run7.log` |

- Skipped test (dev, not 294): "packaged beta7 live-old/schema10 update preserves real registered state and completes".
- Packaging checks (release-pack, package shape, engine pack) run inside test:all.

## test:mutation

Command (run2): `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- sh -c 'exec env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 ZGW_HEAVY_SLOT="$ZGW_HEAVY_SLOT" bun run test:mutation'`

| Run | Tree | Result | Log |
|---|---|---|---|
| run1 | `c83ac5fb` | exit 1: files=212 passed=208 failed=4 | `gate-test-mutation-run1.log` |
| run2 | `0afd56dc` | exit 1: files=212 passed=211 failed=1 (agent-tool-aside-targets seed 1715383755, 2 survivors: protected_target rechecks at designate; 294-caused) | `gate-test-mutation-run2.log` |
| recheck (final) | `ab89fe4f` | agent-tool-aside-targets: seed 1715383755 killed 16/16; fresh seed 1139463656 killed 16/16 (guards added in `484842f8`); all other 211 files passed in run2 | eval output 2026-11-12 |

### Pre-existing dev failures (operator decision 2026-11-12, work command_seq 16: "기존 실패로 보고 머지")

The operator decided these three are recorded as pre-existing dev failures and do not block the 294 dev merge. The decision covers only these three; any other failure blocks the merge.

| File | Seed | Same seed on origin/dev `09050faf` | Patch-note bug |
|---|---|---|---|
| test/mutation/formal-verification.test.ts | 801014337 | fails the same way (15/16, survivor `src/formal-verification.ts:244`) | 275 |
| test/mutation/mutation-runner.test.ts | 2102809535 (failing sweep; first seed 952430231 passes on both trees) | fails the same way (survivor `scripts/mutation-run.ts:110`, equivalent mutant) | 276 |
| test/mutation/private-strings.test.ts | 30951180 | fails the same way (19/20, survivor `src/security/repo-scan.ts:128`) | 320 (recorded by work a6cc5c86) |

- agent-android (run1) is not covered by the decision: it was a heavy-slot self-deadlock caused by `env -i` dropping `ZGW_HEAVY_SLOT` (bug 273). run2 passes `ZGW_HEAVY_SLOT` through.

### 294 mutation suites

See `mutation.json` in this folder (latest fresh-seed run per suite, 0 survivors). agent-tool-aside-targets is recorded with seed 1139463656 (16/16), and the seed 1715383755 replay (16/16) is its recheck. Both result files are in `.omo/evidence/mutation/`.

### Guard share of the new tests

The counting rule and the commands are in `mutation.json` under `guardShare`. The range is `653df59f..ab96b617`. It covers every test case added in test/unit, test/contract, test/native, test/mutation and the Android tests. A guard case is an entry in a `*.guards.ts` array that a test/mutation suite runs, plus the 3 Android watch guards. Each guard is counted once, even though it also runs as an unmutated unit case. Loops and `test.each` are expanded, and the mutation runners and the isolated-contract wrappers count as non-guard cases.

| Suite | New guard cases | New cases | Share |
|---|---|---|---|
| agent-tool-adapters | 29 | 51 | 56.9% |
| agent-tool-aside | 23 | 28 | 82.1% |
| agent-tool-aside-bind | 8 | 11 | 72.7% |
| agent-tool-aside-targets | 19 | 21 | 90.5% |
| agent-tool-catalog | 10 | 19 | 52.6% |
| agent-tool-client-origin | 10 | 13 | 76.9% |
| agent-tool-continuation-action | 17 | 18 | 94.4% |
| agent-tool-delivery-recovery | 9 | 10 | 90.0% |
| agent-tool-edit | 14 | 20 | 70.0% |
| agent-tool-execution | 8 | 12 | 66.7% |
| agent-tool-held | 5 | 7 | 71.4% |
| agent-tool-migration | 12 | 17 | 70.6% |
| agent-tool-packaging | 12 | 14 | 85.7% |
| agent-tool-permissions-ledger | 26 | 45 | 57.8% |
| agent-tool-resume | 28 | 37 | 75.7% |
| agent-tool-web | 31 | 50 | 62.0% |
| engine-5151-failover | 0 | 0 | n/a (guard names unchanged; only patch-revision lines changed) |
| other: contract | 0 | 45 | 0% |
| other: unit outside the suites | 0 | 12 | 0% |
| other: agent-control guard | 1 | 1 | 100% |
| other: Android | 3 | 18 | 16.7% |
| **Total** | **265** | **449** | **59.0%** |

Every suite with new cases is at 52.6% or more, and the total is 59.0%, so the share is above the 20% minimum.

## Android

`./android/build.sh test` (build.sh takes the android slot itself; do not wrap it in `bun run heavy`).

| Run | Tree | Result | Log |
|---|---|---|---|
| run2 | `0702c7f2` | BUILD SUCCESSFUL, exit 0 | `gate-android-test-run2.log` |
| run3 (final) | `0afd56dc` | BUILD SUCCESSFUL in 2m 6s, exit 0 | `gate-android-test-run3.log` |

## Real QA (item 15)

Committed in `3b8d92e4`: `.omo/evidence/agent-tool-permissions-294/implementation/item15-final/` - web-qa 127/127, aside-qa 27/27 on `06b0eda2`.

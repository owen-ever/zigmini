# Stage 2b gate for security scan unification (feat/security-scan-cli)

Branch HEAD before this commit: 02cab8db. origin/dev (e0340674) had not moved; it is the merge base, so no merge was needed.
Environment: clean `env -i` (no ZIGMINI_HOME/ZGW_HOME/ZGW_PORT), engine `ZGW_OMO_BIN=~/Developer/zigmini-omo-check-ad0b0974/omo/5.1.51-zgw.3/node_modules/.bin/omo`, real legacy baseline through the default lookup (no baseline override variables).

## Full test run
- `bun run heavy test -- bun run test:all`: exit 1. typecheck passed; unit: 3224 pass, 1 fail (3225 tests, 195 files). Contract step was skipped by the `&&` chain.
- The one failure is the KNOWN false positive: "every commit, tag and file reachable from the refs ..." reports blob b1b412cb (test/unit/private-strings.guards.ts lines 462 and 489, from commits 1beea469 and e7498281). The orchestrator removes it by rebuilding the final branch. No other failure.
- Contract run separately: `bun run heavy test -- bun test test/contract`: exit 0, 198 pass, 1 skip (packaged beta7 live-old/schema10), 0 fail.
- Logs (git-ignored, local): stage2b-gate-test-all.log, stage2b-gate-contract.log.

## Mutation (fresh seeds), `bun run heavy mutation -- bun run test:mutation security-scan-cli private-strings security-baseline`: exit 0, 3 passed, 0 failed
| bundle | seed | sample | killed | survivors |
|---|---|---|---|---|
| private-strings | 1982799455 | 20 | 20/20 | 0 |
| security-baseline | 918501788 | 20 | 20/20 | 0 |
| security-scan-cli | 1574420778 | 24 | 24/24 | 0 |
Seeded JSON evidence files are in this folder.

## Acceptance re-check
- 13 PASS: typecheck exit 0; test/unit/security-scan-cli.test.ts 45 pass 0 fail (argument table, exit 2 before baseline read).
- 14 PASS: security-scan-cli-baseline tests pass (part of 122 pass, 0 fail across the six scan-cli suites).
- 15 PASS: security-scan-cli-probe tests pass; `grep -nE "sleep|setTimeout" test/unit/security-scan-cli*.test.ts` is empty.
- 28 PASS: security-scan-cli-allow tests pass (and test/unit/security-scan-repo-allow guards covered by the mutation run).
- 16 PASS: security-scan-cli-report tests pass.
- 17 PASS: security-scan-cli-sync tests pass; private-strings test with default lookup: 23 pass, 1 fail (only the known blob).
- 18 PASS: `scan --help` exit 0; `nosuchcommand` exit 2; `scan --scope bogus` exit 2 with usage; help lists scan; test/unit/cli 154 pass 0 fail.
- 19 PASS: test:all as above (only known failure); with ZGW_SECURITY_BASELINE_FILE and ZIGMINI_PRIVATE_STRINGS set to missing paths in a temp folder, test/unit/private-strings.test.ts FAILS (3 fail, 21 pass) as required; task-19-parallel-compare.md and task-19-allow-e2e.json exist.

## Checks
- git log origin/dev..HEAD: 30 commits, all owen-ever (author and committer); co-authored-by lines: 0.
- Search of `git diff origin/dev...HEAD` for the root-based home path prefix: 0 matches.

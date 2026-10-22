# First integrated mutation run

- Source: `972bc3ed5d4a16d09608495e37988354cd0c2938`.
- Candidate: immutable `5.1.35-zgw.8`.
- Command: unfiltered `bun run test:mutation`, mutation heavy slot.
- Fresh seed: `1369655356`; file limit 300 seconds, total limit 1800 seconds.
- Terminal: `bash_172`, monitor `mon_WJQZPT12YCA002ZQ`, exit 1.
- Result: 103 bundles, 100 passed, 3 failed, zero bundle timeouts,
  zero unrun bundles, 539 seconds.
- Original generated receipts remain in `final-mutation-seed1369655356/`.
  The device-list-refresh receipt remains in `.omo/evidence/mutation/`.

## Confirmed findings

1. `engine-compaction-package.test.ts` failed its unmutated control because
   `test/fixtures/engine/turn-stats/sources.json` was absent from its sandbox.
   The integrated package guards read this fixture, but `SPEC.copy` did not
   include it. Add the required fixture directory only.
2. `private-strings.test.ts` retained a logical-flip mutant of the DEX
   `sourcePackage` filter (`||` to `&&`). Its guard list did not exercise
   actual DEX metadata together with private registrations and an ordinary
   occurrence of the same host. Extend the guard with the existing valid DEX
   builder. Do not change the scanner, detection policy, exclusions or sample.
3. `mutation-runner.test.ts` is the remaining bundle with no receipts for any
   of its six sweeps. A targeted unchanged-code replay with the original seed
   reproduced six `mutation_control_killed` errors: `scripts/private-strings.ts`
   imports `./dex-strings.ts`, but `COPY` omitted that dependency.
   Monitor `mon_1PGS5G0XDS40VXT9`, terminal `bash_182`, exit 1; one bundle
   failed, zero timeouts or unrun bundles. The original full-run middle output
   was unavailable, so this cause is established by the targeted replay,
   not a reconstructed original error message. Add the required parser only.

## Receipt collision

`engine-request-rules.test.ts` and `engine-turn-stats.test.ts` both wrote
`seed1369655356.json` under the shared evidence directory. The latter runs
later and its receipt remains; the former receipt was overwritten. Give the
TPS receipt the distinct name `engine-turn-stats-seed<seed>.json`. Preserve the
first run's existing bytes; the next run must retain both receipts.

## Verified corrections so far

- `mon_ZJJAVN677QP8Y17V` / `bash_179`: the original seed passes the two
  corrected package/private-string bundles, 8/8 and 20/20 mutants killed,
  zero failures/timeouts/unrun bundles, exit 0.
- `mon_HCRNS1BZ1D5MYZT0` / `bash_180`: typecheck and all 89 related
  package/private-string/DEX unit cases pass, exit 0. This includes the fixed
  tracked-file, reachable-history and npm/APK-source security checks.
- `mon_G2CS1A0FAHX5VH37` / `bash_183`: typecheck and the original-seed
  runner/common-rule/TPS replay pass, three bundles, eight tests, 41/41 mutants
  killed, zero failures/timeouts/unrun bundles, 90 seconds, exit 0.
  The runner's six sweeps retain separate receipts; the two engine suites
  now retain `seed1369655356.json` and `engine-turn-stats-seed1369655356.json`.
- `mon_2ZZQP4SEZYWP0BQC` / `bash_185`: the fixed tracked-file security
  check passes for the staged first-run receipts and correction sources.
  Later-added receipts and this updated note require the same check before
  their commit.

These are failed verification evidence, not a passing mutation gate.
The next verification replays the failed sample for the changed guards, then
runs the complete required suite with a new random seed. No live provider call
is part of either check.

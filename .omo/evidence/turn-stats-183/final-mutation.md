# Final integrated mutation gate

Source commit: `d73cb78a109f4f7b7137fba8194e6abf5dfef182`.
Source tree: `ba1733174f317a81474629161dfb30871ee661b8`.
Immutable engine candidate: `5.1.35-zgw.8`.
Fresh seed: `2748977175`.

## Execution

The unfiltered `bun run test:mutation` used the shared mutation heavy slot,
the existing 300-second file limit and 1800-second whole-run limit.
`final-mutation-second-start.json` preserves the pre-execution reservation.
No actual provider request was made.

Monitor `mon_F69XPYC7Y1G00M37`, terminal `bash_191`, exit 0:

```text
MUTATION_RUN files=103 passed=103 failed=0 timedOut=0 notRun=0 seconds=780
```

No selection count, exclusion, scanner rule or timeout predicate was changed.
The first failed full run and its same-seed repair proofs remain committed in
`final-mutation-first-failure.md` and the directories it names.

## Receipt reconciliation

- `final-mutation-seed2748977175/` contains 106 JSON receipts.
- The existing fixed-path device-list-refresh receipt is
  `.omo/evidence/mutation/2026-10-22T141929.890Z-device-list-refresh-seed2748977175.json`.
- These 107 receipts contain 1410 result entries and zero survivors.
- The existing `overlap-policy.test.ts` writes no JSON receipt. Its terminal
  output reports `MUTATION_RESULT seed=2748977175 killed=64/64 ms=4572`.
  Thus the complete run detected 1474/1474 sampled mutants under the existing
  verdict rules, with no surviving mutant.
- The runner's six sweeps account for five extra receipts above one per bundle.
  The stdout-only overlap bundle accounts for one fewer receipt.
- Common-rule `seed2748977175.json` contains seven results. The separate TPS
  `engine-turn-stats-seed2748977175.json` contains 16 results. Neither overwrites
  the other.

Zero **bundle** timeouts does not mean zero **mutant** timeouts. Eight individual
mutants have timeout verdicts and are detected under the unchanged predicate:
one each in mutation-safe, rotate-main and security-check, and five in
notification-web. The receipts preserve the exact mutations and timeout reasons.

## Resource and security boundaries

The completed process released its heavy slot. A process-table check found no
TPS probe/server/browser, candidate-root or mutation-runner marker process.
Free disk space remained 46 GiB; fseventsd RSS was about 13 MiB.
Owned runtime homes are removed by the existing harness; candidate directories,
sources, screenshots and evidence are retained.

The fixed history check of `d73cb78a` passed separately:
`mon_MS5G1DJVF2BBBKDN` / `bash_192`, one passed test, zero failed, exit 0.
These newly generated receipts still require the fixed tracked-file scan before
their evidence commit. Actual subscription verification, independent final
review and the final dev integration remain separate gates.

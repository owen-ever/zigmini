# Actual source mutation results

- Existing command: `bun run test:mutation notification-server`, under one
  shared `mutation` slot with production overrides removed and actual
  USER/LOGNAME retained.
- Scope: existing notification collector plus the new persisted-history
  reader and its Hub/Work call sites. The runner copies and changes real source,
  then imports that mutated source into the existing guards.
- Bound: 16 sampled mutants from 36 candidates; per-run test limit 120 seconds.
  Mutation remains outside normal tests and CI.

| Run | Seed | Result | Evidence directory |
| --- | ---: | --- | --- |
| Initial fresh seed | 1335032750 | 15/16 killed; one survivor; exit 1 | `mutation/` |
| Same-seed regression check after guard correction | 1335032750 | 16/16 killed; exit 0; 11.90 seconds | `mutation-corrected/` |
| Final fresh seed | 664894299 | 16/16 killed; survivors empty; exit 0; 2.11 seconds | `mutation-final/` |

The surviving mutant changed `&&` to `||` in the ENOENT-only catch. The original
guard tested an EISDIR failure during reading, not a failure while opening.
The existing guard now also opens a child path beneath a regular file and
requires ENOTDIR. The same original mutant is killed. No product condition,
assertion suppression or exclusion was added to make the run pass.

The repair adds 15 ordinary cases in total: 10 backend guards, 4 Android screen
cases, and 1 actual-native contract case. The final receipt proves four distinct
new guard cases killed real source mutants: baseline projection/identity,
malformed persisted reads, ENOENT versus other I/O errors, and finished-work
activation. Thus at least 4/15 (26.7%) of the new ordinary cases executed against
real mutants and detected them, above the required 20%. The full guard arrays
also run as unmutated controls. Random input tests are not counted as mutants.

All original failures and corrected/fresh receipts are preserved. The removed
disconnect-condition mutation region followed restoration of the original
production condition, not exclusion of a surviving behavior change.

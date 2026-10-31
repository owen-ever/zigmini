# Todo 19 mutation findings

Initial run: seed `539491132`, 20 mutants, 18 killed, 2 survivors, exit 1.
Receipt: `2026-10-31T122233.083Z-private-strings-seed539491132.json`.
No failed evidence was removed and no mutation was silently excluded.

## Observable guard gap

CONFIRMED: `src/security/repo-scan.ts:293` changes the ref-name scan from text to binary.
This disables generic pattern checks on ref names, including the phone-model rule.
Existing guards cover registered terms in ref names but do not check a generic phone-model tag name.
A runtime-assembled synthetic tag can distinguish the mutant without changing a rule or scanner.
The guard file is within Todo 19's allowed write scope.

The existing `scan-tracked-and-git-objects-read-files-commits-and-tags` guard
now includes the synthetic tag. Its focused run passes (2 pass, 0 fail,
including the hash-only guard).

Same-seed reproduction after the guard change:
`2026-10-31T122655.598Z-private-strings-seed539491132.json`.
Exit 1, seed `539491132`, 19/20 killed, one survivor.
The ref-name mutant is now killed by
`scan-tracked-and-git-objects-read-files-commits-and-tags`.
Only the occurrence-map equivalent candidate below remains.
The fixed seed was used only for this reproduction, not as a fresh gate.

## Equivalent occurrence-map candidate

Candidate:

```text
src/security/repo-scan.ts#logical-flip#1#if (!value || !range || (rule.minEntropy !== undefined && entropy(value) < rule.minEntropy) || isAllowed(rule.id, value, ALLOW, file)) continue;
```

The replacement changes the second `||` to `&&`.

PROPOSED EQUIVALENCE REASON:

1. `src/security/repo-scan.ts:32-33` builds each rule regex with the `d` flag. A nonempty captured value therefore has a defined capture range.
2. With a nonempty value and a defined range, the change only removes the entropy rejection from occurrence-map construction.
3. `scripts/secret-rules.ts:89-98` rejects the same rule and value below its minimum entropy before returning hits. `src/security/terms.ts:99` uses those hits to build the findings.
4. `locatedPrivate` constructs occurrence-map keys from the exact rule and value, then reads only the keys of those previously returned hits (`src/security/repo-scan.ts:131-168`).
5. Every newly inserted below-threshold entry has a key that cannot be read. Entropy depends only on the value, so a second equal value cannot be accepted under the same rule.
6. Empty captures and allowed values remain rejected. The change therefore cannot alter a returned finding or its occurrences for the current rule contract.

Recording this reason in the mutation bundle's `EQUIVALENT` object requires editing
`test/mutation/private-strings.test.ts`, which the Todo 19 write scope does not permit.
The bundle owner must assess and record it, or extend this node's scope.
No exclusion-list edit has been made.

## Owner decision

The orchestrator accepted the equivalence proof and extended Todo 19's scope
for exactly this entry in `test/mutation/private-strings.test.ts`.
The entry is now recorded with the exact candidate key and its invariant.
No other exclusion, sample size, timeout, rule or scanner behavior was changed.
The earlier failed receipts remain available. A new random-seed run is required.

## Fresh-seed result after the accepted exclusion

PASS: seed `547510592`, 20 sampled, 20 killed, 0 survivors, exit 0.
The seed was not supplied in the environment.
Receipt: `2026-10-31T123611.379Z-private-strings-seed547510592.json`.
The candidate count decreased from 277 to 276. The exclusion count increased
from 6 to 7, matching the one accepted equivalent entry.

Command from the assigned worktree:

```sh
env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" TMPDIR="$TMPDIR" \
  PATH="$CLEAN_PATH" LANG=en_US.UTF-8 \
  ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/security-scan-unification \
  perl -e 'alarm shift; exec @ARGV' 900 \
  bun run heavy mutation -- bun run test:mutation private-strings
```

The mutation test reports 1 pass, 0 fail. The runner reports 1 passed file,
0 failed, 0 timed out and 0 not run. No production source was changed.

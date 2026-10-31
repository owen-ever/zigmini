# Todo 5: mutation guard migration

## Scope and result

CONFIRMED: The four existing mutation bundles now mutate the actual files under
`src/security/`, in temporary trees that retain the repository layout. Upstream
commit: `1beea469`. No production code, detector policy, mutation count, time
budget, seed generation, or shared mutation fixture was changed.

`test/unit/private-strings.guards.ts` combines seven pure-term anchors with ten
repository-scanner anchors. The pure-term anchors include `normalizeTerm` and
`machineTerms`. The scanner anchors include `parseObjectExceptions` and
`scanGitObjects`, whose body contains the exact exception-OID membership
predicate. `applyRepoAllow` does not exist at this stage; its later owner must
add its region and guards when implementing that function.

The private-strings bundle now runs the existing `ENGINE_GUARDS` as well as
`GUARDS` and `REPO_GUARDS`. No new test blocks or guard functions were added.
The appendix B new-test ratio therefore has no new denominator for this todo.

## Before-change evidence

Command, from `~/Developer/zigmini-gateway-wt/secscan-1cedcbe3-engine`:

```bash
ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/security-scan-unification \
env -u ZIGMINI_HOME -u ZGW_HOME \
perl -e 'alarm shift; exec @ARGV' 2400 \
bun run heavy mutation -- \
bun run test:mutation private-strings private-git-scope private-dex secret-scan
```

Exit 1: four bundles failed, zero passed. DEX referenced the deleted script.
Private-strings looked for a pure-term anchor in the repository scanner.
The Git-scope bundle wrote mutations to an unused root-level file: seed
729958907 produced nine survivors. Secret-scan loaded the wrong sandbox path.
The retained Git-scope failure receipt ends in `seed729958907.json`.

After the first migration edit, three bundles passed. Private-strings seed
2100412059 killed 19/20 mutants. The survivor changes the initial hash JSON
shape check from OR to AND. It is equivalent: malformed JSON primitives either
fail later validation or throw at the `in` operator; the enclosing catch maps
both paths to the same `private_scan_hashes_invalid` error. Valid objects have
unchanged checks. Its exact key and reason are in `EQUIVALENT`.

## Passing mutation verification

The same four-bundle command above exited 0:

| Bundle | Seed | Mutants | Survivors |
| --- | ---: | ---: | ---: |
| private-dex | 311132918 | 12 | 0 |
| private-git-scope | 1459182972 | 9 | 0 |
| private-strings | 923472469 | 20 | 0 |
| secret-scan | 318059396 | 20 | 0 |

Summary: `MUTATION_RUN files=4 passed=4 failed=0 timedOut=0 notRun=0`.

Final receipts:

- `private-dex-seed311132918.json`
- `2026-10-31T100739.454Z-private-git-scope-seed1459182972.json`
- `2026-10-31T100742.371Z-private-strings-seed923472469.json`
- `2026-10-31T100743.758Z-secret-scan-seed318059396.json`

All receipts are in this directory. Earlier receipts remain as failure and
intermediate-run evidence.

## Reproduction

```bash
ZGW_MUTATION_SEED=923472469 \
ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/security-scan-unification \
env -u ZIGMINI_HOME -u ZGW_HOME \
perl -e 'alarm shift; exec @ARGV' 2400 \
bun run heavy mutation -- bun run test:mutation private-strings
```

Exit 0: 20/20 killed, zero survivors. Receipt:
`2026-10-31T100755.434Z-private-strings-seed923472469.json`.
The original and replay receipts have identical ordered IDs, files, lines,
operators, before/after statements, kill reasons, and verdicts. Only timing
fields differ.

An earlier replay of seed 758486843 reproduced every mutant and verdict but
revealed a changing commit OID inside one kill reason. The existing repository
guard used the wall clock for commit dates. Fixed author and committer dates
now make that fixture deterministic.

## Unit and compiler checks

```bash
env -u ZIGMINI_HOME -u ZGW_HOME \
perl -e 'alarm shift; exec @ARGV' 2400 \
bun run heavy test -- bun test \
test/unit/private-strings.test.ts test/unit/private-git-scope.test.ts \
test/unit/private-dex.test.ts test/unit/secret-scan.test.ts \
test/unit/repo-scan.test.ts
```

Exit 0: 136 passed, zero failed, 143 assertions across five files.
The command used normal baseline lookup, without synthetic baseline or legacy
list overrides. This is focused todo verification, not a full stage gate.

The first unit run passed 135 tests but found two `private-list` source
occurrences in upstream synthetic fixture lines. The public account fragments
are now interpolated at runtime. The resulting test inputs and all assertions
are identical. Rules, exemptions and the real baseline were not changed.

`env -u ZIGMINI_HOME -u ZGW_HOME bun run typecheck` passed.
LSP initialization is unavailable because the installed TypeScript package has
no `tsserver.js`; the compiler supplies the diagnostic check.

The required stale-path grep produced no output (exit 1 means no matches):

```bash
grep -rn "scripts/private-strings\.ts\|scripts/dex-strings\.ts" test/mutation
```

An explicit `enumerateMutants` probe using the nonexistent
`src/security/missing-scanner.ts` asserted `ENOENT` and printed
`MISSING_SCRIPT_FAIL_CLOSED=PASS`. A missing source cannot silently pass.

## Deviations and cleanup

The five original equivalent-mutant explanations remain unchanged. The identity
header key now matches upstream space-preserving masking. One additional
equivalent mutant has the reason documented above.

The fixed Git fixture dates and runtime-only string assembly address observed
reproduction and source-security failures, without changing tested inputs.
The final passing mutation evidence predates only the string assembly edit;
that edit preserves the runtime strings exactly.

All mutation and unit commands finished. Existing supervisors and fixture
cleanup removed their temporary trees. No service, runtime link, production DB,
push, merge, release, or changelog edit was performed.

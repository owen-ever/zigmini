# F2 second-round archive identity and survivor resolution

Work: `1cedcbe3`, improvement 232. Date: 2026-10-31.
Worktree: `~/Developer/zigmini-gateway-wt/secscan-1cedcbe3-fix`.
Branch: `fix/security-scan-f2`.

## Starting state and implementation

The first shell operation was the requested
`GIT_MASTER=1 git merge --ff-only feat/security-scan-unification-v2`.
It fast-forwarded `7339480e` to `7538b28b`. The tracked tree was clean.
The complete BRIEF, `r-review.md` and `r-mutation.md` were read.

The first fix's display suffix was insufficient. A duplicate name, or a
literal delimiter-containing name that flattens to the same nested path,
can produce equal printed locations for independent archive entries.

`scanBytes` now allocates a fresh opaque `Symbol()` for each archive entry.
All findings from that leaf share the identity. A nested leaf retains its
existing identity while outer archives wrap its printed path. Git labeling
preserves the identity through the existing object spread. `applyRepoAllow`
uses that identity as its permission-span key, with the existing filename
key for non-archive findings. No printable location was changed.
Symbol identity cannot collide because names, separators and nesting are
never used to allocate or compare it; `Symbol.for` is not used.
Implementation references: `src/security/repo-scan.ts:42,60,62,67,232-235`.
The actual repository-gate regressions start at
`test/unit/private-strings.test.ts:15`.

Five new mutation guards cover duplicate names, literal/nested delimiter
collisions, nested duplicate names, overlapping findings within one entry,
and accumulation of every approved occurrence in one entry. Two actual
repository-gate regressions cover duplicate names and delimiter/nesting.
Each child gate must fail with one retained finding, while the real CLI
adapter must report one retained and one allowed finding.

New guard ratio: `5 / (5 + 2) = 71.43%`.
Existing mutation regions already include `scanBytes` and `applyRepoAllow`.
Six mandatory identity mutants cover both span lookups, the span write,
name-cached symbols, nested-domain collapse and per-hit allocation.
No test or timeout limit was weakened.

## Reported no-hit survivor

The original seed `2104177461` was reproduced before any source or guard
edit: exit 1, 19/20 killed, exactly the reported shortcut-deletion survivor.
Its receipt is
`2026-10-31T145452.483Z-private-strings-seed2104177461.json`.

The exact mutant is now classified in the private-strings `EQUIVALENT`
list with this source argument:

1. `locatedPrivate` already has the empty array returned by `findPrivate`.
2. Its remaining code builds only a local `positions` map and ends with
   `hits.map`, which returns an empty array without running its callback.
3. The accepted rule captures in `findPrivate`/`scanLine` and `locatedPrivate`
   use the same compiled configuration, capture groups, entropy threshold,
   filename and allowance predicates. The added regex `d` flag supplies
   indices without changing matches. With no hits, no accepted rule can
   reach `canonicalSecurityValue`.
4. Binary-only generic patterns can still populate that local map, but it
   is neither returned nor persisted. `matchAll` does not update the shared
   regex state; entropy and allowance helpers are pure.
5. Therefore valid scanner inputs have the same findings, exceptions and
   external state. Only work and allocation change.

Source: `src/security/repo-scan.ts:141-173`,
`src/security/terms.ts:87-97` and `scripts/secret-rules.ts:23-31,73-102`
(`findPrivate`, `locatedPrivate`, `scanLine`, `entropy`, `isAllowed`).
This is an equivalence classification, not a
timeout exemption or an assertion that an untested performance property
is preserved.

## Environment and exact commands

All commands ran in the assigned worktree. The common prefix was:

```sh
BUN_DIR="$(dirname "$(command -v bun)")"
env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" TMPDIR="$TMPDIR" \
  PATH="$BUN_DIR:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
```

Append each command below to that prefix.

| Check | Command | Exit | Observed result |
| --- | --- | --- | --- |
| Original survivor reproduction | `ZGW_MUTATION_SEED=2104177461 ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/security-scan-unification perl -e 'alarm shift; exec @ARGV' 600 bun run heavy mutation -- bun run test:mutation private-strings` | 1 | 19/20 killed, 1 survivor; control passed |
| Collision regressions before source fix | `perl -e 'alarm shift; exec @ARGV' 180 bun test test/unit/repo-scan.test.ts test/unit/private-strings.test.ts -t f2-fix2` | 1 | 0 pass, 6 fail, 43 filtered |
| Initial collision regressions after fix | Same regression command | 0 | 6 pass, 0 fail |
| Additional accumulation guard against exact mutant | `perl -e 'alarm shift; exec @ARGV' 180 bun test test/unit/repo-scan.test.ts -t accumulates-every-approved-span` | 1 | Fails when the collecting lookup uses printed filename instead of entry identity |
| Final regressions after restoring correct lookup | Full regression command above | 0 | 7 pass, 0 fail |
| Typecheck | `perl -e 'alarm shift; exec @ARGV' 180 bun run typecheck` | 0 | Clean |
| Initial focused suites | `perl -e 'alarm shift; exec @ARGV' 300 bun run heavy test -- bun test test/unit/private-strings.test.ts test/unit/security-scan-cli*.test.ts test/unit/repo-scan.test.ts` | 0 | 171 pass, 0 fail, 163 assertions, 8 files |

All full/focused repository security assertions use the real legacy list
through default lookup. No outer run selects a synthetic baseline,
`ZGW_SECURITY_BASELINE_FILE`, `ZIGMINI_PRIVATE_STRINGS` or hash-only mode.
Only the isolated regression fixtures select synthetic sources.

## Mutation run corrections

The first fresh three-bundle attempt exited 1 before the private-string
control: the new inventory expected six identity mutants but the enumerator
deduplicated two identical source lines to five. The collecting and
filtering span arrays now have distinct local names, so both lookup
mutations remain distinct. The six-mutant assertion was retained.
The other bundles passed: baseline seed `1182465566` killed 20/20;
CLI seed `2122459004` killed 24/24.

The next fresh attempt exited 1: private seed `1270012862` killed 19/20.
Its surviving collecting-lookup mutation discards earlier approved spans
within one archive entry. A new guard was verified to fail on exactly that
mutant and pass on the restored code. No equivalence exemption was added
for this observable defect. Baseline seed `770572735` killed 20/20;
CLI seed `920351441` killed 24/24. These earlier receipts are preserved.

Final fresh three-bundle command:

```sh
ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/security-scan-unification \
  perl -e 'alarm shift; exec @ARGV' 1200 bun run heavy mutation -- \
  bun run test:mutation private-strings security-scan-cli security-baseline
```

Final focused suites: exit 0, 172 pass, 0 fail, 163 assertions, 8 files,
71.28 seconds. All three repository assertions selected `legacy-list`,
with zero security findings. Final regression run: 7 pass, 0 fail,
43 filtered, 12 assertions. The additional guard's exact-mutant run had
0 pass, 1 fail, 22 filtered before the collecting lookup was restored.

Final fresh three-bundle run: exit 0, 3 passed, 0 failed, 64/64 killed,
0 survivors, 28 seconds. No seed was forced for this acceptance run.

| Bundle | Fresh seed | Killed | Survivors | Receipt |
| --- | --- | --- | --- | --- |
| private-strings | 1694171553 | 20/20 | 0 | `2026-10-31T150504.169Z-private-strings-seed1694171553.json` |
| security-baseline | 1682715597 | 20/20 | 0 | `2026-10-31T150507.196Z-security-baseline-seed1682715597.json` |
| security-scan-cli | 1881104080 | 24/24 | 0 | `2026-10-31T150513.778Z-security-scan-cli-seed1881104080.json` |

Receipts are adjacent to this file, including the failed-run receipts
listed above. Logs remain under `/tmp/zgw-secscan-1cedcbe3/`, using the
`f2-fix2-` prefix: `survivor-before.log`, `before.log`, `after.log`,
`after-rev2.log`, `span-mutant-before.log`, `typecheck.log`,
`typecheck-rev2.log`, `focused.log`, `focused-rev2.log`, `mutation.log`,
`mutation-rev2.log`, and `mutation-rev3.log`.

## Full gate command

Append to the clean prefix:

```sh
ZGW_OMO_BIN="$HOME/Developer/zigmini-omo-check-ad0b0974/omo/5.1.51-zgw.3/node_modules/.bin/omo" \
  perl -e 'alarm shift; exec @ARGV' 3000 bun run heavy test -- bun run test:all
```

Completed stages in `f2-fix2-gate.log`: typecheck passed; unit suite
3,258 pass, 0 fail, 7,014 assertions, 195 files, 226.87 seconds.
All three repository assertions selected `legacy-list`, with zero
security findings. Contract suite: 198 pass, 1 unchanged skip, 0 fail,
3,104 assertions, 64 files, 461.50 seconds. The unchanged skip is the
packaged beta7 live-old/schema10 update scenario.
The full command exited 0 (`FIX2_GATE_EXIT=0`).
No command remains running.

## Scope and cleanup

No rules, allowance JSON, salt, registered hashes, scope regex, production
state, other worktree, docs, changelog, web or Android source was changed.
The no-hit shortcut remains in production; only its mutation classification
changed. Temporary mutation injection for the new accumulation guard was
restored before final verification. Test fixtures close their own stores,
repositories and child processes. No persistent service or browser was
started directly.
LSP cannot initialize because the installed TypeScript has no `tsserver.js`;
the repository typecheck is the authoritative type result.

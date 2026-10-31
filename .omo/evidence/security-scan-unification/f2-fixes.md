# F2 fixes and F4-02 initialization safety

Work: `1cedcbe3`, improvement 232. Date: 2026-10-31.
Base: `1c830fd3`. Branch: `fix/security-scan-f2`.
Worktree: `~/Developer/zigmini-gateway-wt/secscan-1cedcbe3-fix`.

## Confirmed changes

- F2-1: Git blob labels retain the archive entry suffix. Permission spans
  cannot cross the approved and unapproved entries of one blob.
- F2-2 / todo 29: `loadPrivateSet` retains the validated allowance snapshot
  and executing-machine inputs. All three repository gate assertions use
  `applyRepoAllow` before checking findings. Legacy and explicit hash-only
  sources retain empty allowance snapshots.
- F2-3: the shared loader rejects an empty selected legacy source before
  adding machine terms. Empty JSON and legacy sources raise the typed
  `private_scan_baseline_empty` error with exit code 3. The legacy scanner
  and release publisher already call this boundary; neither needs a new
  caller check. The CLI's separate reader still validates its own input.
- F2-4: unsupported ZIP methods raise a code-only `RepoScanError`. The
  entry name is not part of its message.
- F4-02 / todo 30: exports contain only explicitly registered terms.
  Automatic identity remains in `home`/`user`; readers still add machine
  terms. Startup and removal of the last explicit term now read as `empty`,
  without falling back to the populated legacy source.

Implementation references: F2-1 `src/security/repo-scan.ts:310`;
F2-2 `src/security/repo-scan.ts:43-44,328,360` and
`test/unit/private-strings.test.ts:47,92`; F2-3
`src/security/repo-scan.ts:326,337`; F2-4
`src/security/repo-scan.ts:209`; F4-02 `src/security-baseline.ts:37`.

Existing export guards and backend tests now assert that an empty export
is unreadable for scanning while preserving physical-file revision,
allowance, permissions, and failed-write assertions.
The existing DEX CLI fixture now supplies a nonmatching synthetic term
instead of an invalid empty legacy list. Every DEX assertion is unchanged.

## Commands and environment

Every command below ran in the assigned worktree. The common clean prefix
was:

```sh
BUN_DIR="$(dirname "$(command -v bun)")"
env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" TMPDIR="$TMPDIR" \
  PATH="$BUN_DIR:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
```

Append the command below to that prefix. No gate command sets
`ZGW_SECURITY_BASELINE_FILE`, `ZIGMINI_PRIVATE_STRINGS`, or hash-only mode.
The real legacy list is selected through default lookup. Only synthetic
fixtures select their own temporary sources inside individual unit tests.

Regression command (before and after):

```sh
perl -e 'alarm shift; exec @ARGV' 180 bun test test/unit/repo-scan.test.ts test/unit/private-strings.test.ts test/unit/security-baseline-export.test.ts -t "f2|f4"
```

| Check | Command after clean prefix | Exit | Result |
| --- | --- | --- | --- |
| Before fix | Regression command above | 1 | 0 pass, 6 fail, 48 filtered |
| After fix | Same regression command | 0 | 6 pass, 0 fail, 48 filtered |
| Typecheck | `perl -e 'alarm shift; exec @ARGV' 180 bun run typecheck` | 0 | TypeScript clean |
| Focused, first run | `perl -e 'alarm shift; exec @ARGV' 300 bun run heavy test -- bun test test/unit/private-strings.test.ts test/unit/security-scan-cli*.test.ts test/unit/repo-scan.test.ts test/unit/security-baseline-export.test.ts` | 1 | 175 pass, 1 stale full-object assertion failed after adding loader snapshot fields |
| Focused, corrected assertion | Same focused command | 0 | 176 pass, 0 fail; tracked, Git-object and package checks selected `legacy-list`, zero findings |
| Existing backend behavior | `perl -e 'alarm shift; exec @ARGV' 180 bun test test/unit/security-baseline-export.backend.test.ts` | 0 | 4 pass, 0 fail, 32 assertions |
| Mutation | `ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/security-scan-unification perl -e 'alarm shift; exec @ARGV' 1200 bun run heavy mutation -- bun run test:mutation private-strings security-scan-cli security-baseline` | 0 | 3 bundles passed, 64/64 killed, 0 survivors |
| Existing DEX behavior | `perl -e 'alarm shift; exec @ARGV' 180 bun test test/unit/private-dex.test.ts` | 0 | 63 pass, 0 fail, 48 assertions |

The six regressions were first executed with production source unchanged
from `1c830fd3`. Their failures showed: shared archive spans, lost loader
allowances, accepted empty legacy list, value-bearing ZIP error, accepted
empty export, and actual repository Git-gate disagreement with the CLI.
The same six passed after the fixes.

Logs are local in `/tmp/zgw-secscan-1cedcbe3/`: `f2-before.log`,
`f2-after.log`, `f2-typecheck-rev2.log`, `f2-focused.log`,
`f2-focused-rev2.log`, `f2-backend.log`, `f2-dex.log`, and `f2-mutation.log`.
Raw failure logs are not committed because test stack traces contain
machine paths.

## Mutation evidence

Five new guard functions and one new `test()` block:
`5 / (5 + 1) = 83.33%`, above the appendix B minimum of 20%.
Existing `MUTATION_REGIONS` already cover `scanGitObjects`, `zipEntries`,
`loadPrivateSet`, and `projectBaseline`. Five F2 mutation operators and
the empty-export operator are mandatory members of every fresh sample.
No mutation timeout or exclusion was relaxed.

| Bundle | Fresh seed | Killed | Survivors | Receipt |
| --- | --- | --- | --- | --- |
| private-strings | 378862372 | 20/20 | 0 | `2026-10-31T142207.884Z-private-strings-seed378862372.json` |
| security-baseline | 2098324792 | 20/20 | 0 | `2026-10-31T142210.917Z-security-baseline-seed2098324792.json` |
| security-scan-cli | 1991704415 | 24/24 | 0 | `2026-10-31T142217.913Z-security-scan-cli-seed1991704415.json` |

Receipts are adjacent to this file. The baseline round-trip guard checks
startup rejection, successful scanning with automatic account protection
after adding an explicit term, and rejection after deleting that term.
The gate parity regression invokes the actual Git-object assertion in
`private-strings.test.ts` as a child against a disposable synthetic repo.

## Full gate

The required final command uses the verified engine candidate:

```sh
ZGW_OMO_BIN="$HOME/Developer/zigmini-omo-check-ad0b0974/omo/5.1.51-zgw.3/node_modules/.bin/omo" \
  perl -e 'alarm shift; exec @ARGV' 3000 bun run heavy test -- bun run test:all
```

This command follows the clean prefix above.
The first run (`f2-gate.log`) exited 1: 3,235 unit tests passed and 16 DEX
CLI cases failed because their shared fixture selected an empty legacy
list. The new loader correctly stopped those cases before DEX parsing.
The fixture was corrected without changing any expected DEX results;
the 63-test DEX suite then passed. Contract tests did not run in that
failed gate because `test:all` chains the suites with `&&`.
The corrected run (`f2-gate-rev2.log`) has completed typecheck and the
unit suite: 3,251 pass, 0 fail, 7,090 assertions, 195 files, 227.38 seconds.
All three repository assertions selected `legacy-list`; no security
finding count was emitted. The contract suite completed with 198 pass,
1 unchanged skip, 0 fail, 3,104 assertions, 64 files, 467.45 seconds.
The existing skip is the packaged beta7 live-old/schema10 update scenario.
The full heavy-wrapper command exited 0 (`F2_GATE_REV2_EXIT=0`).
This is the required real-baseline gate, not a synthetic-baseline run.

## Constraints and cleanup

No rules, allowances JSON, salt, registered hashes, scope regex, production
state, other worktree, other branch tip, or release artifact was changed.
The new unit-test stores and repositories close and remove their own
fixtures in `finally` blocks. No persistent service or browser was started
directly. Existing test suites manage their own temporary servers and
child processes.
LSP could not initialize because this TypeScript installation has no
`tsserver.js`; the repository's TypeScript command passed instead.
No outside-scope bug was found.

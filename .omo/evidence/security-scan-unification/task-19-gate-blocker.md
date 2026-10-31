# Todo 19 real-baseline gate blocker

CONFIRMED: the clean-environment gate selects `legacy-list` through the normal default lookup.
No baseline override or hash-only declaration was supplied.

Command, from the assigned worktree:

```sh
env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" TMPDIR="$TMPDIR" \
  PATH="$CLEAN_PATH" LANG=en_US.UTF-8 \
  ZGW_OMO_BIN="$HOME/Developer/zigmini-omo-check-ad0b0974/omo/5.1.51-zgw.3/node_modules/.bin/omo" \
  perl -e 'alarm shift; exec @ARGV' 3000 bun run heavy test -- bun run test:all
```

Exit 1. Typecheck completed successfully. Unit results: 3,224 pass, 1 fail,
3,225 tests across 195 files. Contract tests did not start because `test:all`
joins its commands with `&&`.

The tracked-file assertion passes. The Git-object assertion finds two `private-list` occurrences:

| Object | Path | Lines |
| --- | --- | --- |
| `b1b412cbd6819e12bbecb627d3cb677850c1f828` | `test/unit/private-strings.guards.ts` | 462, 489 |

Evidence: `/tmp/zgw-secscan-1cedcbe3/task19-test-all.log:2813-2836`.
Only rule category, location and count are recorded; no matched value is included.

The historical object is associated with these commits in the allowed HEAD/dev scope:

- `1beea46905b736eb7a942b6023e5feddb4f9a660`: `refactor(security): point every caller at src/security and delete the old scripts paths`
- `e74982813836cb034821bd5d4a30a58404b3984d`: `test(security): re-point the mutation guards at src/security`

Lookup:

```sh
git log HEAD refs/heads/dev refs/remotes/origin/dev \
  --find-object=b1b412cbd6819e12bbecb627d3cb677850c1f828 \
  --format='%H %s' -- test/unit/private-strings.guards.ts
```

Todo 19 explicitly requires using the worktree HEAD. The repository test now uses
`--absolute-git-dir`, rather than the shared common directory's HEAD.
Editing today's file cannot remove a blob reachable through history.

## Scope conflict

The required gate cannot pass with the current reachable history and real legacy source.
The brief forbids history rewriting, ref deletion and weakening the check.
This node cannot fix the object by editing its allowed test files.

Options for the owner:

1. Preserve the current feature branch and resolve the historical finding in a separately authorized remediation workflow. Todo 19 remains blocked until the real-source gate passes.
2. Stop this rollout and retain the uncommitted implementation and evidence for later resolution.

No history changes, exceptions, source substitutions, rule edits or list changes were made.

## Owner decision

The orchestrator confirmed that both occurrences are false positives on the
public account name in the legacy list. A preceding escaped newline in fixture
source prevents the public-account mask from recognizing it.

The orchestrator will rebuild the final integration on a new branch so this
historical blob does not reach dev. That rebuild is outside Todo 19.
The orchestrator authorized the Todo 19 commit after a fresh mutation pass,
with this exact historical failure disclosed rather than suppressed.

The only failed unit test in the recorded full run is:

```text
every commit, tag and file reachable from the refs has no private string, home folder path or user name
```

The recorded command still exited 1; the v2 integration rebuild and its full
gate remain the orchestrator's work. Contract tests were not reached in this run.

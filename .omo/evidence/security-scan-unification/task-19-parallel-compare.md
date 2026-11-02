# Todo 19: repository test / scan CLI parity

Status: PASS for Appendix C parity. This does not replace the real-source gate,
which is blocked as recorded in `task-19-gate-blocker.md`.

## Execution

```sh
env -i HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" TMPDIR="$TMPDIR" \
  PATH="$CLEAN_PATH" LANG=en_US.UTF-8 \
  perl -e 'alarm shift; exec @ARGV' 600 bun run heavy test -- \
  bun .omo/evidence/security-scan-unification/task-19-checks.ts compare
```

Exit 0. Final cleanup signal: `TASK19_CLEANUP_COMPLETE`.
`CLEAN_PATH` is the Bun binary directory followed by
`/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`.

The driver:

1. Creates a temporary directory and clones the assigned worktree with
   `git clone --no-hardlinks --no-local`.
2. Sets clone `dev` and `origin/dev` to `e03406746361c17af210cc24d6658f227f6e7034`.
3. Overlays only the two uncommitted Todo 19 test files; scanner modules are
   unchanged from clone HEAD. Adds a temporary dependency symlink.
4. Writes a synthetic nonempty baseline outside the clone. No production
   baseline or legacy file is read, copied, moved or changed for this comparison.
5. Runs the two real repository assertions from `private-strings.test.ts` in
   the clone. Collects their same tracked-file, explicit-file and Git-object
   scanner results, without changing their target list.
6. Runs `bun src/cli/main.ts scan <clone> --baseline <fixture> --scope all --json`
   from the assigned worktree. The CLI uses an isolated home and closed port
   18659. Both reports have freshness `unchecked_offline`.
7. Normalizes both sets to `(location, line)`, with blob locations
   `<relative path> @ <first 12 OID characters>`. Rule IDs and values are omitted.
8. Repeats after committing a runtime-assembled synthetic home path only in
   the clone. Finally removes the clone and all temporary data.

No synthetic commit was created on the delivery branch.

## Clean comparison

Clone HEAD: `04d2da739a266f32620b766f1ab622416a74827f`.

- Repository assertions: exit 0; 2 pass, 0 fail.
- CLI: exit 0.
- Repository key set: empty.
- CLI key set: empty.
- Equality: true.

## Synthetic finding comparison

Clone HEAD: `ef57d429449671f08757d49d86ad7826f9bcd84d`.

- Repository assertions: exit 1; 0 pass, 2 expected failures.
- CLI: exit 1.
- Both key sets contain exactly:

```text
task-19-fixture.txt @ c8cdebc83acb:2
task-19-fixture.txt:2
```

Equality: true. Both tracked-file and historical-blob locations are checked,
so this is not merely a comparison of two empty results.

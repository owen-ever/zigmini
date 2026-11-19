# verify-b: stage B of improvement 357 (combined worktree)

Worktree ~/Developer/zigmini-gateway-wt/compaction-intent357-d554746c, branch fix/compaction-intent357-d554746c, HEAD 876248f7.
Handoffs e1c-gaps.md and e2-payload.md: both present and read.

## Verdict: PASS

All commands exited 0, both patches apply in order, the sentinel ratio is 0.71, and both greps are 0.

## 1. git status --porcelain (untracked files expanded) and owner check

```
 M host/omo-check/patches/omo-5.1.51-compaction-original.patch
 M test/fixtures/engine/compaction-original/lab.ts
?? .omo/evidence/compaction-intent357/handoff/e1c-gaps.md
?? .omo/evidence/compaction-intent357/handoff/e2-payload.md
?? host/omo-check/patches/omo-5.1.51-compaction-original-payload.patch
?? test/fixtures/engine/compaction-original/claude.ts
?? test/fixtures/engine/compaction-original/gaps.ts
?? test/fixtures/engine/compaction-original/payload.ts
?? test/unit/engine-compaction-original-claude.guards.ts
?? test/unit/engine-compaction-original-claude.test.ts
?? test/unit/engine-compaction-original-gaps.guards.ts
?? test/unit/engine-compaction-original-gaps.test.ts
?? test/unit/engine-compaction-original-payload.guards.ts
?? test/unit/engine-compaction-original-payload.test.ts
```

| File | Owner | Allowed |
|---|---|---|
| compaction-original.patch (M) | e1c (regenerated), stage A patch | yes (patch file) |
| compaction-original-payload.patch (new) | e2 | yes (patch file) |
| test/fixtures/.../lab.ts (M) | e2 | yes (lab.ts) |
| fixtures gaps.ts, guards+test gaps | e1c | yes (named in e1c handoff) |
| fixtures payload.ts, claude.ts, guards+test payload, claude | e2 | yes (named in e2 handoff) |
| .omo/evidence/.../handoff/e1c-gaps.md, e2-payload.md | e1c, e2 | yes (evidence handoffs) |

Not changed: CHANGELOG.md, docs/**, the manifest JSON, host/omo-check/patches/README.md (none appear in status).
~/.zigmini is outside the repo; I did not inspect it and only ran the commands below. Owner check: no violation found.

## 2. Heavy test run (clean env, one command)

`env -i HOME USER LOGNAME SHELL TMPDIR PATH LANG=en_US.UTF-8 perl -e 'alarm shift; exec @ARGV' 1200 bun run heavy test -- bun test <8 files>`
Exit code 0. Total 94 pass / 0 fail across 8 files (2.97 s).

| File | pass | fail |
|---|---|---|
| engine-compaction-intent.test.ts | 40 | 0 |
| engine-compaction-original.test.ts | 13 | 0 |
| engine-compaction-original-summary.test.ts | 7 | 0 |
| engine-compaction-original-gaps.test.ts | 9 | 0 |
| engine-compaction-original-claude.test.ts | 3 | 0 |
| engine-compaction-original-payload.test.ts | 9 | 0 |
| engine-compaction-original-fallback.test.ts | 8 | 0 |
| engine-5151-thinking-scope.test.ts | 5 | 0 |

Note: the log held one "Unable to write compaction log ... ENOENT" message during the payload behavior test (a test temp folder was removed while the engine's log writer was still draining). No test failed and the exit code was 0. It is a non-blocking observation, not changed here.

## 3. Heavy typecheck

`env -i ... perl -e 'alarm shift; exec @ARGV' 1200 bun run heavy test -- bun run typecheck` (tsc --noEmit): exit code 0.

## 4. Patches apply in order

Throwaway script under $TMPDIR (verify-b-*/chain.ts) called `patchedTexts` from lab.ts, which uses src/engine/apply-patch.ts `applyPatch`.
It applied the 11 revision-7 manifest patches, then compaction-original.patch, then compaction-original-payload.patch.
- Stage A patch alone: 25 files patched. Both patches in order: 32 files in the patched set. Result: APPLY_OK, exit 0.
- The throwaway folder was moved to the trash with /usr/bin/trash (confirmed gone).

## 5. New tests vs mutation sentinels (new files)

Counts come from the test runs above and from the GUARDS / BEHAVIOR_GUARDS split in each test file (GUARDS = sentinels; BEHAVIOR_GUARDS = behavior tests).

| File | new tests | sentinels (GUARDS) |
|---|---|---|
| gaps | 9 | 6 |
| payload | 9 | 6 |
| claude | 3 | 3 |
| Total | 21 | 15 |

Ratio 15 / 21 = 0.714 (>= 0.20). The mutation suite was not run, as instructed.

## 6. Privacy grep over the 14 changed/new files (counts only)

- `/Users/`: 0
- value of $USER: 0

## Open problems

None blocking. Nothing was fixed or edited outside this file.

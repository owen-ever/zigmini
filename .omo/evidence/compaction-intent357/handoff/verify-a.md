# verify-a: stage A of improvement 357 (read-only verification)

Worktree ~/Developer/zigmini-gateway-wt/compaction-intent357-d554746c, branch fix/compaction-intent357-d554746c, HEAD 1965c4941ae0b4d6d57b98cacba3d85d3cb1c31f.

## Verdict: FAIL

Failing items:
1. `bun run typecheck` exits 1 (2 errors, test/fixtures/engine/compaction-original/state.ts:69, PromiseWithResolvers). e1b had already reported this; no node fixed it.
2. Privacy grep: 1 hit for "/Users/" in test/unit/work-watch-compaction-log.guards.ts:93. It is a deliberate fake "Bad Reason /Users/<name>" string in a sanitization test, but the rule is 0 hits, so it is reported as a failure.
3. Scope: docs/patch-notes-next.md is modified (16 insertions, 4 deletions: status lines for bugs 383/385 and improvement 357, plus a 2026-11-19 revision table under 357). None of the four handoffs claims it, and the node rules forbid nodes from editing it. Owner unknown (likely the orchestrator, not proven).

Passing items: all test commands below exit 0; replay counts match; sentinel ratio 0.75; user-name grep 0.

## 1. git status --porcelain (worktree root)
```
 M docs/patch-notes-next.md
 M src/hub.ts
 M src/main.ts
 M src/work-watch.ts
 M src/work.ts
?? .omo/evidence/compaction-intent357/
?? .omo/plans/compaction-intent357-20261116.md
?? host/omo-check/patches/omo-5.1.51-compaction-original.patch
?? src/engine/original-input.ts
?? test/fixtures/compaction-original-input.ts
?? test/fixtures/engine/compaction-original/
?? test/mutation/compaction-original-input.test.ts
?? test/mutation/work-watch-compaction-log.test.ts
?? test/runtime/compaction-replay-385.ts
?? test/unit/compaction-original-input.guards.ts
?? test/unit/compaction-original-input.test.ts
?? test/unit/engine-compaction-original-fallback.guards.ts
?? test/unit/engine-compaction-original-fallback.test.ts
?? test/unit/engine-compaction-original-summary.guards.ts
?? test/unit/engine-compaction-original-summary.test.ts
?? test/unit/engine-compaction-original.guards.ts
?? test/unit/engine-compaction-original.test.ts
?? test/unit/work-watch-compaction-log.guards.ts
?? test/unit/work-watch-compaction-log.test.ts
```

## 2. Ownership check
| Node | Files (from its handoff) | Seen in status |
| --- | --- | --- |
| e1a-core | omo-5.1.51-compaction-original.patch (shared with e1b), test/fixtures/engine/compaction-original/{types,transcript,state,lab}.ts, test/unit/engine-compaction-original.{test,guards}.ts | yes |
| e1b-summary | same patch (regenerated), fixtures summary/persistence/fallback.ts, engine-compaction-original-{summary,fallback}.{test,guards}.ts, test/runtime/compaction-replay-385.ts, replay-385-stageA.json | yes |
| g1-receipts | src/engine/original-input.ts, src/hub.ts, src/work.ts, test/fixtures/compaction-original-input.ts, compaction-original-input.{test,guards}.ts | yes |
| g2-log | src/work-watch.ts, src/main.ts, work-watch-compaction-log.{test,guards}.ts | yes |
| unclaimed | test/mutation/compaction-original-input.test.ts, test/mutation/work-watch-compaction-log.test.ts (both g1 and g2 said they did not write a runner; evidence .omo/evidence/compaction-intent357/mutation/ holds mutation result JSONs, so another actor, likely the orchestrator, created them) | yes |
| unclaimed, forbidden | docs/patch-notes-next.md | yes (see failing item 3) |
| not touched (good) | CHANGELOG.md, host/omo-check/patches/README.md, the manifest JSON, anything under ~/.zigmini (status shows none; not checked outside the worktree) | not in status |
Also present: .omo/plans/compaction-intent357-20261116.md (plan, untracked) and .omo/evidence/ folders.
No tracked file other than the five modified ones changed; src/hub.ts is edited only by g1 (g2 stated it did not).

## 3. Related tests (ONE clean-env heavy run)
Command (from the worktree root):
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 perl -e 'alarm shift; exec @ARGV' 840 bun run heavy test -- bun test <8 files below>`
Exit code 0. 124 pass / 0 fail, 164 expect() calls, 8 files, 2.02 s.
Per file: engine-compaction-original 13, engine-compaction-original-summary 7, engine-compaction-original-fallback 8, engine-compaction-intent 40, engine-5151-thinking-scope 5, compaction-original-input 14, work-watch-compaction-log 6, work-watch 31 (all 0 fail).
Dropped name: test/unit/compaction-notices.test.ts does not exist (the file is not in the worktree; g1 reported the same).

## 4. Typecheck (ONE heavy run)
Command: same clean env, `bun run heavy test -- bun run typecheck` (heavy kind "test", tsc --noEmit).
Exit code 1. Errors (2): test/fixtures/engine/compaction-original/state.ts(69,24) and (69,58) TS2304 Cannot find name 'PromiseWithResolvers'. No other errors. Owner: e1a (file written by e1a); e1b reported it.

## 5. Replay evidence (.omo/evidence/compaction-intent357/replay-385-stageA.json)
- before: 12 responses, 11 failed (all "incomplete", changedProtectedTaskIntent 11), 1 accepted. MATCHES expected 11 failed / 1 accepted.
- lab: 12 accepted, 0 failed, all in empty-record form. MATCHES expected 12 accepted.
- JSON "pass": true. I read the file; I did not re-run the replay.

## 6. New test cases vs mutation sentinels (new files only)
Counted from the passing test run and the handoff declarations (sentinel = GUARDS run through the mutation regions; BEHAVIOR_GUARDS and plain tests are not sentinels):
| Node | New cases | Sentinels |
| --- | --- | --- |
| e1a engine-compaction-original | 13 | 10 |
| e1b summary | 7 | 7 |
| e1b fallback | 8 | 5 |
| g1 compaction-original-input | 14 observed (handoff says 13) | 10 |
| g2 work-watch-compaction-log | 6 | 4 |
| Total | 48 | 36 |
Ratio 36/48 = 0.75 (>= 0.20 even if the g1 handoff figure 13 is used: 36/47 = 0.77). PASS.
Sentinel figures come from the handoffs; I did not run the mutation suite.

## 7. Privacy grep (38 changed/new files, excluding the plan file and evidence folder)
- "/Users/": 1 hit (test/unit/work-watch-compaction-log.guards.ts:93, fake fixture value inside a sanitization test). FAIL under the 0 rule.
- Operator account name taken from $USER: 0 hits.
Scope of the grep: files listed by `git status --porcelain -uall` minus .omo/plans/; it includes the .omo/evidence files.

## Not done
No fix was attempted. The mutation suite was not run. The replay and the engine patch were not re-run.

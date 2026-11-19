# verify-d: stage D (live model check) of improvement 357

Verdict: FAIL (strict rule: greps must be 0; 2 hits, both judged false positives, see Greps). Everything else passes.
Worktree branch fix/compaction-intent357-d554746c, HEAD 0f6be287. Read-only verification; no live command run, nothing fixed.

## Precondition
handoff/l-live.md exists and was read (Status DONE; GPT FAIL assistant_not_normal_stop with HTTP 429 twice; Claude PASS).

## git status --porcelain and owner check
```
 M test/fixtures/compaction-live-boundaries.ts
 M test/fixtures/compaction-live-candidate.ts
 M test/fixtures/compaction-live-native.ts
 M test/fixtures/compaction-live.ts
 M test/runtime/compaction-provider.live.ts
?? .omo/evidence/compaction-intent357/handoff/l-live.md
?? .omo/evidence/compaction-intent357/l-live-offline-test.txt
?? .omo/evidence/compaction-intent357/live-budget.json
?? .omo/evidence/compaction-intent357/live-claude/
?? .omo/evidence/compaction-intent357/live-gpt/
?? test/fixtures/compaction-live-original.ts
?? test/unit/compaction-original-live.test.ts
```
Owner check: PASS. Every path matches test/fixtures/compaction-live*.ts, test/runtime/compaction-provider.live.ts,
test/unit/compaction-original-live.test.ts or the evidence folder. Nothing else is changed.

## Tests (clean env, heavy slot, one run)
`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG ... perl alarm 840 bun run heavy test -- bun test test/unit/compaction-original-live.test.ts test/unit/compaction-live.test.ts`
Exit 0. 32 pass, 0 fail, 127 expect() calls, 2 files. Both named files exist.

## Typecheck (clean env, heavy slot)
`bun run heavy test -- bun run typecheck` (tsc --noEmit): exit 0.

## Live results (live-budget.json, result.json files)
| run | status | failure | sends | queries | HTTP | elapsed ms | input tokens est. | input tokens provider |
|---|---|---|---|---|---|---|---|---|
| live-gpt (chatgpt-subscription, gpt-6-luna) | FAIL | assistant_not_normal_stop (HTTP 429 x2, not rerun) | 2 | 2 | 429, 429 | 4143 | 12546 | null (only all-zero usage of the 429) |
| live-claude (anthropic-subscription, claude-sonnet-5-5) | PASS | none | 6 | 5 | 6 x 200 | 19620 | 57945 | 78407 |

Both result.json files exist (live-gpt/result.json, live-claude/result.json). The GPT FAIL is honestly recorded with a
closed error code, so it is not a verify failure. Claude rounds passed. Claude semanticLiveEvidence is true; GPT is false.

Totals against operator limits:
| measure | total | limit | within |
|---|---|---|---|
| sends | 8 | 12 | yes |
| elapsed ms | 23763 | 720000 | yes |
| input tokens, estimated | 70491 | 120000 | yes |
| input tokens, best available (provider where reported) | 90953 | 120000 | yes |

Note: the Claude run's provider-reported input (78407, includes cache reads) is above its own per-run share of 60000
(estimate 57945 is within it). The operator limit is the total of 120000, which holds.

## Greps (counts only; changed/new files and evidence)
Patterns: home-folder prefix, user name, 3-char API-key prefix, "Bearer ".
- home-folder prefix: 1 hit in handoff/l-live.md (line 84, prose that lists the pattern as text: no path follows it). All other files 0.
- user name: 0 in all 12 files.
- API-key prefix: 1 hit in test/fixtures/compaction-live-native.ts (line 54, a substring inside the module name `task-intent.js`). All other files 0.
- "Bearer ": 0 in all 12 files.
Both hits are false positives (a literal pattern name in prose, and the "sk-" inside "task-intent"). No path, user name or
credential value is present. The brief says greps must be 0, so the verdict is FAIL until the owner decides: either accept
the two false positives, or reword line 84 of l-live.md and restructure the `task-intent.js` import string.
I did not edit anything (read-only scope).

## Summary
- Tests: PASS (exit 0, 32/0). Typecheck: PASS (exit 0). Owner check: PASS.
- result.json files: both present. Totals: within all limits.
- Greps: 2 hits (false positives), strict criterion not met -> FAIL.

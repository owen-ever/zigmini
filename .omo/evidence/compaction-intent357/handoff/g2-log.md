# g2-log handoff (bug 383 direction 1, plan todo 10 + R-12)

Branch fix/compaction-intent357-d554746c, HEAD 1965c494, changes uncommitted.

## Files changed
- src/work-watch.ts: WorkWatcherHooks gains optional `compactionLog(line, fields)` and `describeCompactionFailure(kind, failure)`.
  apply() marks one pending outcome per non-duplicate blocking compaction_end (same requestId dedupe as before):
  failed -> compaction_failed, completed with an event.fallback object -> compaction_fallback (still not a failure state).
  observe() calls emitCompaction(): fields = {workId, route (event.reason if /^[a-z_-]{1,32}$/ else "unknown"), ...described}.
  The compaction_state observation details gain `error`, `provider`, `model` only when the described value is a string. Raw errorMessage is never read.
  A throwing log/describe dependency is logged as compaction_log_failed (error name only) and never stops the watcher.
- src/main.ts: wiring (imports compactionFailureLog, sanitizeProviderError, COMPACTION_FAILURE_KINDS; lazy defaultChecker(); console.error(line, JSON.stringify(fields))).
- test/unit/work-watch-compaction-log.test.ts (new), test/unit/work-watch-compaction-log.guards.ts (new).
- src/hub.ts NOT edited (g1-receipts owns it). No accessor exists for the hub's known model set (private `knownModels`),
  so main.ts reads it with `hub["knownModels"]` (TS-legal bracket access to a private field). Recommendation: replace it with a
  read-only accessor when g1 is merged.

## Tests added: 6 (4 mutation sentinels = 67%)
Sentinels (guards run on real Store + WorkWatcher): failure logs once + observation keeps sanitized error/provider/model and no PRIVATE_FIXTURE;
fallback logs one compaction_fallback and records no failure state; success/speculative/idle/non-blocking/aborted log nothing;
route sanitization and non-string described fields not stored. Plain tests: works without the log deps; a throwing log dep keeps the observation.
MUTATION_REGIONS (4, in the guards file) cover the two pending markers, emitCompaction body and COMPACTION_ROUTE.
Not added (scope): a test/mutation/*.test.ts runner for these regions; the orchestrator should add one like test/mutation/compaction-notices.test.ts. Mutation suite not run.

## Commands (clean env, heavy slot, from worktree root)
1. Before fix: `bun run heavy test -- bun test test/unit/work-watch-compaction-log.test.ts` -> exit 1, 3 pass / 3 fail.
   Failing: failure-logs-once (and sanitized error) [lines 0 !== 1], fallback-logs-one-line [0 !== 1], route-is-sanitized [0 !== 2].
   (The 2 plain tests and the "logs nothing" guard passed on old code, as expected.)
2. After fix: `bun run heavy test -- bun test test/unit/work-watch-compaction-log.test.ts test/unit/work-watch.test.ts` -> exit 0, 37 pass / 0 fail.
3. `bunx tsc --noEmit -p .` filtered to work-watch / main.ts / compaction-log: no errors reported.

## Open problems
- hub["knownModels"] private access (see above).
- Mutation runner file not created; engine must emit event.fallback for fallback lines to appear in production.

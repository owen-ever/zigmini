# Work a2a758aa: gateway fixes for bugs 223 and 224 (2026-10-29)

Branch `fix/compaction-recovery-a2a758aa`, base origin/dev 73d32b9f. Engine changes (bug 225 and the engine half of 223)
are on `fix/compaction-recovery-a2a758aa-engine`; this file covers the gateway only.

## What changed

- A (bug 224): `src/hub.ts` `prompt` closes the input it just wrote with `main.input.handled` reason `prompt_rejected`
  only when the engine's `prompt` answer is an `OmoCommandError` for command `prompt` with the exact code
  `Context remains above the compaction threshold because compaction did not complete`, the input is not a native
  command and nothing consumed it. Every other error (disconnect, other command, other code, plain `Error` with the
  same text, `"."` continuation) keeps the input open. The chat error is `kind: "compaction-required"` with guidance.
- B (bug 224): a manual rotation may proceed when every hold is `main_turn` residue (`unfinished_turn`, or `waking`
  whose send already ended) and no user message waits to be sent; the native idle checks still decide. The residue
  identity is re-checked before close. `finishRetirement` closes what the retired session left (`turn.completed`
  `interrupted`, wake released). Automatic rotations are unchanged.
- B2 (bug 224, user decision 2026-10-29, corrected by command 10): two failed blocking compactions in a row of one
  session (distinct request IDs since the last `session.rotated`; a completed one resets; cancelled neither counts nor
  resets) call `openFreshSession`: detach the old session, close its residue, rotate the thread with reason
  `compaction_failed` and a handoff naming the old file plus the recent exchange, then one best-effort `abort` and
  `close_session` of the old session. Option seam `rotation.freshSessionCompactionFailures` (default 2).
- D (bug 223, gateway half): failure kind `account_blocked` (`src/omo/client.ts`), recovery action `account`, and one
  `compaction_failed {...}` line per failed blocking compaction built by `compactionFailureLog` (provider error text
  through `sanitizeProviderError`: repository security-check values replaced by `[redacted]`, one line, cut at 512
  characters after redaction; provider/model only when the engine listed them, numbers validated). Command 11 replaced
  the first closed-vocabulary version (commit 54ef13aa) with this sanitized original text.

## Tests

- New: `test/unit/compaction-deadlock.guards.ts` (17 guards, bug 224) and `test/unit/compaction-failure-log.guards.ts`
  (5 guards, bug 223), run by `test/unit/compaction-*.test.ts`; every new test is a mutation-watch guard.
- Fail before / pass after (src/hub.ts and src/omo/client.ts stashed to origin/dev, then restored):
  - bug 224 first version (11 guards): 6 fail before (refusal closes input, repeated refusals, manual residue
    rotation, busy-engine refusal reaching the native check, duplicate failure counting, fresh session), 5 pass before
    (safety cases that already held); 11 pass after.
  - bug 223: 5 of 5 fail before; 5 pass after.
- Changed existing tests (behavior changed by the user's request): `test/unit/hub.test.ts` "manual rotation cannot
  retire an ambiguous input" became "manual rotation retires an ambiguous input only on a proven-idle engine and never
  replays it" (still asserts the age refusal, adds a busy-engine refusal, then the idle manual rotation, interrupted
  close, no replay). `test/unit/compaction-notices.guards.ts` pins notices for a run of terminals, so its hub uses
  `rotation.freshSessionCompactionFailures: Infinity`, and its recovery map gains `account_blocked: "account"`.
- Related unit files (hub, rotation-*, forced-rotation, continuity, work*, compaction-*): 410 pass, 0 fail; tsc pass.

## Mutation (bun run heavy mutation -- bun run test:mutation <filter>, 16 mutants per run)

Survivors found on early seeds were fixed by stronger guards (not by exclusions); the same seeds were replayed.

| target | seed | result |
| --- | --- | --- |
| compaction-deadlock | 1179650095 | 6 survivors first run -> replay 16/16 |
| compaction-deadlock | 2123050136 | 3 survivors -> replay 16/16 |
| compaction-deadlock | 1600864444 | 3 survivors -> replay 16/16 |
| compaction-deadlock | 193904027 | 1 survivor -> replay 16/16 |
| compaction-deadlock | 1316998399, 634183831 | survivors -> replay on the final code 16/16 each |
| compaction-deadlock | 1950845457, 751829310, 1740065758 | fresh, 16/16 each (final code) |
| compaction-failure-log | 2109976620 | 2 survivors -> replay 16/16 |
| compaction-failure-log | 32772483 | fresh, 16/16 |

`openFreshSession` first kept the rotation latch; a survivor showed it unobservable (the switch is synchronous), so
the latch was removed rather than excluded. Evidence: `.omo/evidence/mutation/*compaction-deadlock-seed*.json`,
`*compaction-failure-log-seed*.json`.

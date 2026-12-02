# Bug 383 direction 3: real path check (2026-12-02 KST, work ff21c93b)

Isolated test gateway from `test/fixtures/inbox-server.ts` (temp home, own ports, the contract engine, fake models; no paid model).
One work is seeded in the store; the gateway's WorkRouter sends its start command to the engine, the engine runs its own
compaction, the gateway's work watcher judges, and `GET /api/work-status` returns the card. The summary provider refuses.

- `turn_end`: the fake main model reports 125,000 prompt tokens (window 131,072), so the engine's threshold compaction runs
  after the turn and fails. Engine order (work session): agent_start, compaction_start:threshold, compaction_end:threshold
  (failed), agent_settled.
  - before the fix (origin/dev f0971038): `broken`, "Context compaction failed: provider".
  - after the fix: `unknown` (stopped, no report yet), note "Context compaction failed (provider, failures: 1); the work goes on with its previous context".
- `pre_prompt`: the work session is seeded above the compaction threshold, so the engine's required compaction before the
  prompt fails and the engine rejects the command.
  - before the fix: `broken`, "Context compaction failed: refused".
  - after the fix: `broken`, "Context compaction failed: refused (the command did not start)".

The runner script was a scratch file outside the repository (not committed). Each run used `bun run heavy test`.

# A: attacks, scope and open items (reflection/dream gate)

| Question | Answer | Basis |
| --- | --- | --- |
| Does any registered-agent session still start reflection? | No: no runtime is built (`zgwNoRuntime`), so step-count, compaction, `/reflect`, `requestManualReflection` and the memory reflection sink reserve nothing; the sink reports "error: reflection reservation rejected" | code (H.md), contract and guard (confirmed) |
| Dream (idle, shutdown, pressure, manual)? | No: `g(e)` returns no session for an agent; `/dream` answers "dreaming is not available without a bound memory session"; no idle timer is armed | code, contract and guard (confirmed for manual; idle/shutdown/pressure by code flow through the same `g`, estimated by test: their stock triggers need 30 min idle, a shutdown drain, or token pressure) |
| An old queued, parked or stranded agent run from before the change? | Never launched: `reconcile` and `launch` do nothing and the store is never opened for an agent session | code; probe on the final engine: stale `active.lock` and `pending.json` untouched, 0 requests (confirmed); that stock would relaunch it: not shown |
| Agent without a pushed policy, or with an untrusted root? | Fail closed: every agent-role session with a memory component carries the identity key (t11 `zgwMemoryEnv`); an untrusted root has no memory component at all | code; agent-b in the contract has no policy and is off (confirmed) |
| Main, work and unmanaged sessions? | Stock: for an env without the key each changed expression is the stock one | engine byte diff (5 segments), controls in contract (main/work reflection, main dream) |
| Kibitzer? | Unchanged; a managed agent's kibitzer is still sent on its own model | contract: managed agent-a kibitzer model fixture-memory (confirmed) |
| Writes under agent roots by reflection/dream? | None: no `reflection/`, `dream/`, `worktrees/` or `reflection-sessions/` path under either agent root after the fix (stock: dream/state.json, reflection runs, completions) | contract (confirmed) |
| `-p` processes left? | 0 after every contract and probe (`processesLeft` 0); the fixture reaps the world's host tree by exact pid | logs |

## Findings

- F-GATE (confirmed): the operator decision (가) is implemented in the test-only candidate t11 patch for reflection and dream; facts unchanged in behavior (now reads the same flag).
- O-OMO-INIT (confirmed, upstream OMO, pre-existing, not this change): first-use race on a memory repo. A reflection/dream launch that has to create the identity's repo can fail with "initialize local memory failed: nothing to commit", leaving `active.lock` without a run; a facts run that finds the repo without its seed commit fails ("your current branch 'main' does not have any commits yet") and leaves the facts queue pending ("facts run reconciliation remains pending", repeated). Seen in about 1 of 5 runs here on stock paths (main/work). Production effect (estimated): an operator identity's first background memory run can stall until a later reconcile. Tests now seed the repo first (F.md). Owner: OMO upstream / omo-check follow-up; not fixed here (no gateway or engine code for it in scope).
- I-MANUAL (info): `/reflect` and `/dream` typed in an agent conversation are refused as well (fail closed); agents keep MEMORY.md and the memory tool.
- I-PALACE (info): the `/palace` command's `-p` process (omo-memory-palace.js, `--tools none`) is an operator command, not reflection or dream; not changed.
- I-T9-SLOT (info): the first todo-9 gate step spent its whole alarm waiting for a heavy slot; rerun with a longer alarm passed 61/0.

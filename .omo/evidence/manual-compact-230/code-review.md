# Code review: improvement 230 `/compact` (worktree ~/Developer/zigmini-gateway-wt/manual-compact-01990eb3, base origin/dev 55517235)

Reviewer: omo-native-code-reviewer (st_01a18882). Read-only review of the uncommitted diff.

- codeQualityStatus: WATCH
- recommendation: APPROVE
- blockers: none

## Evidence I collected myself
- `git diff` of src/hub.ts, src/store.ts, src/compact.ts and the docs. I read store.mainTurn, pendingMainUsers, securityReceipt, SecurityGuard.dispatch/reconcile, blockingCompaction/compactionOutcome, and the OmoClient disconnect rejection.
- `bun test test/unit/manual-compact.test.ts` gave 19 pass, 0 fail, in 166 ms.
- The tests use no wall-clock sleeps. The only `setTimeout` (guards.ts:122) is a 2 s rejection bound on a subscribe-before-trigger event waiter, which is allowed.
- Skill-perspective check (remove-ai-slops / programming): I could not load the skills in this session, so I applied the criteria from the task text. I found no deletion-only, tautological or constant-mirroring tests. The production code adds no needless parsing: `compactInstructions` is a single regex at the input boundary. Neither perspective is violated.

## CRITICAL
None.

## HIGH
None.

## MEDIUM
1. Security hold receipt for a refused `/compact` (src/hub.ts:939 and :1914-1931; src/security-check.ts:434-451). CONFIRMED by reading the code.
   - Scenario: a guarded `/compact <secret-looking text>` is approved, and the send is then refused. One path is a rotation, where the message is never stored and the receipt is never called. The other is a refusal after the message is stored, where the receipt is linked but there is no `main.input` or ack.
   - Result: `send` resolves normally, `reconcile` finds no receipt (or `securityReceipt` returns null), and the hold stays in "processing". After `receiptTimeoutMs` (30 s) it becomes "unconfirmed / dispatch_unknown", even though the gateway definitely did not send it.
   - No data loss and no replay. The cost is a misleading hold status.
   - Minimal fix: when a receipt is present, have the refusal throw `SecurityRuntimeError("dispatch_failed")`, which maps to "failed". Or treat a stored-and-handled message with a `compact-refused` notice as terminal.

## LOW
1. The `main.input`, `ackMainInput` and `main.input.handled` writes are three separate statements (src/hub.ts:1951-1956), not one transaction. They run synchronously with no await between them, so only a SQLite error mid-way could leave an unhandled acked `main.input` that `mainTurn` would treat as an open turn. GUESS (theoretical). Wrapping them in one store transaction would close the gap.
2. Nothing on the gateway side stops a normal message sent while the `/compact` RPC is in flight. `prompt()` does not consult `manualCompactions`, so engine behaviour for a prompt that arrives during `isCompacting` decides the outcome. GUESS. This matches the existing auto-compaction exposure, so it is not a regression.
3. For engine "Nothing to compact" / "Already compacted", `compactionOutcome` returns failureKind "provider" (src/omo/client.ts:46-51). The user then sees the provider recovery text ("원인을 해결한 뒤 다시 진행해 주세요"), which is slightly off for a benign refusal. The docs disclose this ("usual failure notice"). CONFIRMED.
4. In the docs (README/manual), the refusal list omits "session close unconfirmed" and "unsent input / work wake". Both are folded under "answer running" / "session replacement" notices, so this is accurate enough and not misleading.

## Checked and found correct
- Replay safety. `acceptMainUser(..., handled=true)` writes `main.user.dispatched` in the same transaction, so `pendingMainUsers` excludes the message. `main.input.handled` excludes the input from `mainTurn`. A rotation refusal returns before anything is stored.
- After the awaits, `held()`, the `omoStatus` check and the generation/session check all re-run before the RPC. The in-flight set is added synchronously and cleared in `finally`. A disconnect rejects pending commands (client.ts:216), so the set cannot leak.
- The catch path suppresses its notice when a terminal `session.compaction` event was already recorded or the session/generation changed. A trailing `.catch` covers failures from the lazy import or the emit.
- Bug 224: manual failures are skipped, and a completed manual summary still breaks the streak, as documented. Rotation's own get_state busy check (hub.ts:1311-1313) refuses to rotate while the engine compacts.
- Existing commands: /version and /usage still match first. Engine-listed `compact` is de-duplicated in `commands()`. `/compactX` does not match. A `/compact` with images or references stays ordinary input.

## Resolution by the implementer (work 01990eb3)

- Note 1 (security-held /compact refused -> hold "unconfirmed"): FIXED. `refuseCompact` now throws `SecurityRuntimeError("dispatch_failed")` when the message came through a security hold, so the hold ends as "failed" (nothing sent). Guard "a security-held /compact ends its hold as unsent when refused and as sent when the RPC goes out" in test/unit/manual-compact.guards.ts; mutation operator `held-refusal-unconfirmed`.
- Notes 2-5: not changed (no blocking defect). Note 4 is disclosed in docs/manual.md and docs/manual.ko.md.
- The report was first written to the main checkout by the reviewer; the implementer moved it here.
